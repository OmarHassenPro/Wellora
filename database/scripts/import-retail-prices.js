import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import mongoose from "mongoose";
import { z } from "zod";
import { addDays, today } from "../../frontend/src/lib/core.js";
import { connectDatabase } from "../../backend/config.js";
import { IngredientLink, Product } from "../models.js";
import { priceIsUsable } from "../../backend/services/planning/prices.js";

const unit = z.enum(["g", "ml", "piece"]);
const quantity = z.number().int().min(1).max(100_000);
const text = z.string().trim().min(1);
const observation = z
  .object({
    id: z
      .string()
      .regex(/^[a-z0-9-]+$/i)
      .max(70),
    store: z.enum(["Carrefour", "Monoprix"]),
    name: text,
    category: text,
    millimes: z.number().int().min(1).max(5_000_000),
    quantity,
    unit,
    sale: z.enum(["pack", "by-weight", "rate-only"]),
    increment: quantity.optional(),
    minQuantity: quantity.optional(),
    url: z.url({ protocol: /^https$/ }),
    observedAt: z.iso.date(),
    validFrom: z.iso.date().optional(),
    validUntil: z.iso.date().optional(),
    location: text.optional(),
    availability: text.optional(),
    ingredients: z.array(
      z.object({ ingredientId: text, unit, basis: text, evidence: text }),
    ),
  })
  .superRefine((row, context) => {
    const invalid = (message) => context.addIssue({ code: "custom", message });
    if (row.observedAt > today())
      invalid("A retail observation cannot be in the future.");
    if (row.validFrom && (!row.validUntil || row.validFrom > row.validUntil))
      invalid("Enter the advertised start and end dates.");
    if (row.validUntil && row.validUntil < (row.validFrom || row.observedAt))
      invalid("The price validity interval is inconsistent.");
    if (row.sale !== "pack" && row.unit !== "g")
      invalid("A weighed price requires a gram basis.");
    if (
      row.sale === "by-weight" &&
      (!row.increment || (row.minQuantity && row.minQuantity % row.increment))
    )
      invalid(
        "A weighed price needs a verified sale increment and compatible minimum.",
      );
    // A rate alone cannot tell us how much the store will sell.
    if (row.sale === "rate-only" && row.ingredients.length)
      invalid("A rate without a sale quantity cannot price a recipe.");
    if (row.ingredients.some((part) => part.unit !== row.unit))
      invalid("An ingredient and product must use matching units.");
  });

const ingredientKey = ({ ingredientId, unit: basisUnit, basis }) =>
  JSON.stringify([ingredientId, basisUnit, basis]);
const sourceKey = ({ store, id }) =>
  `retail-${store.toLowerCase()}-${id.toLowerCase()}`;

export async function importPrices(paths, dryRun = false, { seedLinks = false } = {}) {
  const rows = (
    await Promise.all(
      paths.map(async (file) =>
        z
          .array(observation)
          .parse(
            JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, "")),
          ),
      ),
    )
  ).flat();
  if (!rows.length || new Set(rows.map(sourceKey)).size !== rows.length)
    throw new Error(
      "Provide unique retail observations by store and product ID.",
    );
  const keys = [
    ...new Set(rows.flatMap((row) => row.ingredients.map(ingredientKey))),
  ];
  await connectDatabase();
  const linkedKeys = new Set(
    await IngredientLink.distinct("key", { key: { $in: keys } }),
  );
  const missing = keys.filter((key) => !linkedKeys.has(key));
  if (missing.length && !seedLinks)
    throw new Error(
      `Import ingredients first or correct these keys: ${missing.join(", ")}`,
    );
  const summary = {
    dryRun,
    observedProducts: rows.length,
    ingredientBases: keys.length,
    insertedProducts: 0,
    updatedPrices: 0,
    unchangedPrices: 0,
    keptNewerPrices: 0,
  };
  if (dryRun) return summary;

  // Seed only missing links to preserve earlier reviews.
  if (seedLinks && missing.length) {
    const additions = new Map(
      rows.flatMap((row) =>
        row.ingredients.map((part) => [ingredientKey(part), part]),
      ),
    );
    await IngredientLink.init();
    await IngredientLink.bulkWrite(missing.map((key) => {
      const { ingredientId, unit, basis } = additions.get(key);
      return {
        updateOne: {
          filter: { key },
          update: { $setOnInsert: { ingredientId, unit, basis, status: "unresolved" } },
          upsert: true,
        },
      };
    }));
  }
  await Product.init();
  for (const row of rows) {
    const sameObservation = await Product.findOne({
      store: row.store,
      "observedPrice.retailerId": row.id,
    })
      .sort({ sourceId: 1 })
      .lean();
    const imported =
      sameObservation ||
      (await Product.findOne({
        store: row.store,
        active: true,
        $or: [{ "raw.product_id": row.id }, { "raw.barcode": row.id }],
      })
        .sort({ sourceId: 1 })
        .lean());
    const sourceId = imported?.sourceId || sourceKey(row);
    const existing = imported || (await Product.findOne({ sourceId }).lean());
    const price = Object.fromEntries(
      Object.entries({
        kind: row.validFrom ? "dated-promotion" : "retailer-observation",
        sale: row.sale,
        millimes: row.millimes,
        quantity: row.quantity,
        unit: row.unit,
        increment: row.increment,
        minQuantity: row.minQuantity,
        retailerId: row.id,
        url: row.url,
        observedAt: row.observedAt,
        validFrom: row.validFrom || row.observedAt,
        validUntil: row.validUntil || addDays(row.observedAt, 6),
        location: row.location,
        availability: row.availability,
      }).filter(([, value]) => value !== undefined),
    );
    if (row.sale !== "rate-only" && !priceIsUsable(price, price.validFrom))
      throw new Error(`Invalid checkout basis for ${row.store} ${row.id}.`);
    if (existing?.observedPrice?.observedAt > row.observedAt)
      summary.keptNewerPrices++;
    else if (isDeepStrictEqual(existing?.observedPrice, price))
      summary.unchangedPrices++;
    else {
      const result = await Product.updateOne(
        { sourceId },
        {
          $setOnInsert: {
            store: row.store,
            name: row.name,
            category: row.category,
            source: { type: "retail-listing", url: row.url },
            active: true,
          },
          $set: { observedPrice: price },
        },
        { upsert: true },
      );
      summary.insertedProducts += result.upsertedCount;
      summary.updatedPrices += result.matchedCount;
    }
    for (const part of row.ingredients) {
      await IngredientLink.updateOne(
        { key: ingredientKey(part) },
        {
          $addToSet: {
            reviewedCandidates: {
              productId: sourceId,
              status: "reviewed_basis",
              allergensVerified: false,
              evidence: part.evidence,
            },
          },
        },
        { timestamps: false },
      );
    }
  }
  return summary;
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const paths = process.argv.slice(2).filter((arg) => arg !== "--dry-run");
    if (!paths.length)
      throw new Error(
        "Provide one or more retail price JSON files and optionally --dry-run.",
      );
    console.log(
      JSON.stringify(
        await importPrices(paths, process.argv.includes("--dry-run")),
      ),
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
