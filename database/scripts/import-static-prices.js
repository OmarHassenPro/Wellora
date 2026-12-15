import { readFile } from "node:fs/promises";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDatabase } from "../../backend/config.js";
import { priceIsUsable } from "../../backend/services/planning/prices.js";
import { IngredientLink, Product } from "../models.js";

// Each row is a pack and its canonical measurement basis. Existing source IDs
// are reused only for reviewed matches. Reference prices leave source data intact.
const storeField = z.enum(["Carrefour", "Monoprix"]);
const ingredientField = z.string().regex(/^[a-z0-9_]+$/);
const unitField = z.enum(["g", "ml", "piece"]);
const basisField = z.string().min(1);
const rowSchema = z.tuple([
  storeField,
  ingredientField,
  unitField,
  basisField,
  z.string().min(1),
  z.string().min(1),
  z.number().int().min(1).max(100_000),
  z.number().int().min(1).max(5_000_000),
  z.string().min(1).nullable(),
  z.url({ protocol: /^https$/ }).nullable(),
  z.array(z.tuple([ingredientField, unitField, basisField])).optional(),
]);
const snapshot = new URL(
  "../data/retail-prices/static-reference-2026-12-08.json",
  import.meta.url,
);

async function applyCataloguePrices(dryRun) {
  const rows = z
    .array(rowSchema)
    .min(1)
    .parse(JSON.parse(await readFile(snapshot, "utf8")));
  await connectDatabase();
  const ids = rows.map((row) => row[8]).filter(Boolean);
  const candidates = await Product.find({
    sourceId: { $in: ids },
    active: true,
  }).lean();
  const byId = new Map(candidates.map((p) => [p.sourceId, p]));
  const productOps = new Map();
  const links = new Map();

  for (const [
    store,
    id,
    unit,
    basis,
    name,
    category,
    quantity,
    millimes,
    matchedId,
    url,
    aliases = [],
  ] of rows) {
    const sourceId =
      matchedId || `reference-${store.toLowerCase()}-${id}-${quantity}-${unit}`;
    if (productOps.has(sourceId))
      throw new Error(`Duplicate reference product ${sourceId}.`);
    if (matchedId && byId.get(matchedId)?.store !== store)
      throw new Error(
        `The expected active ${store} product ${matchedId} is unavailable.`,
      );
    const referencePrice = {
      kind: "catalogue-reference",
      sale: "pack",
      millimes,
      quantity,
      unit,
      ...(url ? { url } : {}),
    };
    if (!priceIsUsable(referencePrice))
      throw new Error(`Invalid reference package ${sourceId}.`);
    productOps.set(sourceId, {
      updateOne: {
        filter: { sourceId },
        update: {
          $set: { referencePrice },
          ...(matchedId
            ? {}
            : {
                $setOnInsert: {
                  store,
                  name,
                  category,
                  active: true,
                  source: {
                    type: "static-catalogue",
                    snapshot: "2026-12-08",
                    ...(url ? { url } : {}),
                  },
                },
              }),
        },
        upsert: !matchedId,
      },
    });

    for (const [ingredientId, ingredientUnit, ingredientBasis] of [
      [id, unit, basis],
      ...aliases,
    ]) {
      if (ingredientUnit !== unit)
        throw new Error(`Incompatible unit for ${sourceId}.`);
      const key = JSON.stringify([
        ingredientId,
        ingredientUnit,
        ingredientBasis,
      ]);
      const link = links.get(key) ?? {
        ingredientId,
        unit: ingredientUnit,
        basis: ingredientBasis,
        candidates: [],
      };
      link.candidates.push({
        productId: sourceId,
        status: "reviewed_basis",
        allergensVerified: false,
        evidence:
          "Compatible static catalogue package and canonical measurement basis.",
      });
      links.set(key, link);
    }
  }

  const summary = {
    dryRun,
    referencePacks: productOps.size,
    linkedBases: links.size,
    stores: Object.fromEntries(
      storeField.options.map((store) => [
        store,
        rows.filter((row) => row[0] === store).length,
      ]),
    ),
  };
  if (dryRun) return summary;

  await Promise.all([Product.init(), IngredientLink.init()]);
  const products = await Product.bulkWrite([...productOps.values()]);
  const result = await IngredientLink.bulkWrite(
    [...links].map(([key, link]) => {
      const { candidates, ...basis } = link;
      return {
        updateOne: {
          filter: { key },
          update: {
            $setOnInsert: { ...basis, status: "reviewed_basis" },
            $addToSet: { reviewedCandidates: { $each: candidates } },
          },
          upsert: true,
        },
      };
    }),
  );
  return {
    ...summary,
    newProducts: products.upsertedCount,
    newBases: result.upsertedCount,
  };
}

try {
  console.log(
    JSON.stringify(
      await applyCataloguePrices(process.argv.includes("--dry-run")),
    ),
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
