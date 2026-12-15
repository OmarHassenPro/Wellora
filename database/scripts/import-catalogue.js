import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import ExcelJS from "exceljs";
import mongoose from "mongoose";
import { connectDatabase } from "../../backend/config.js";
import { IngredientLink, Product, Recipe, Store } from "../models.js";
import {
  ingredientKey,
  normalQuantity,
  normalUnit,
} from "../../backend/routes/catalogue.js";
import { groceryEditionIngredients } from "../../backend/services/recipes/recipe-editions.js";

export const headers = [
  "store",
  "name",
  "brand",
  "price_tnd",
  "quantity",
  "unit",
  "category",
  "category_group",
  "card_price_tnd",
  "discount_pct",
  "loyalty_credit_tnd",
  "flyer_ref",
  "barcode",
  "product_id",
  "sold_by_weight",
  "confidence",
  "dup_check",
  "notes",
  "quantity_text",
  "old_price_tnd",
  "name_from_file",
  "source_file",
  "source_page",
];
const numberFields = new Set([
  "price_tnd",
  "quantity",
  "card_price_tnd",
  "loyalty_credit_tnd",
  "discount_pct",
  "old_price_tnd",
]);
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const [kind, ...args] = process.argv.slice(2);
const path = args.find((arg) => !arg.startsWith("--"));
const dry = args.includes("--dry-run");
const operations = [];
const rejects = [];
const totals = {};
const importedAt = new Date();
const add = (key, data) =>
  operations.push({
    updateOne: {
      filter: key,
      update: { $set: data, $setOnInsert: { createdAt: importedAt } },
      upsert: true,
      timestamps: false,
    },
  });
const count = (key) => {
  totals[key] = (totals[key] || 0) + 1;
};

async function grocery() {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  const sheet = workbook.getWorksheet("ALL");
  if (!sheet) throw new Error("The workbook must have an ALL sheet.");
  const columns = sheet.getRow(1).values;
  if (
    columns.length !== headers.length + 1 ||
    new Set(columns.slice(1)).size !== headers.length ||
    headers.some((name) => !columns.includes(name))
  ) {
    throw new Error("ALL headers do not match the expected workbook schema.");
  }
  const seen = new Map();
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    const raw = Object.fromEntries(
      headers.map((name) => {
        const value = row.getCell(columns.indexOf(name)).value;
        // Keep the displayed Excel error token in the workbook's text column.
        return [
          name,
          name === "quantity_text" && value?.error
            ? value.error
            : (value ?? null),
        ];
      }),
    );
    const valid = headers.every(
      (name) =>
        raw[name] === null ||
        (numberFields.has(name)
          ? typeof raw[name] === "number" && Number.isFinite(raw[name])
          : typeof raw[name] ===
            (name === "sold_by_weight" ? "boolean" : "string")),
    );
    if (
      !valid ||
      !["Carrefour", "Monoprix"].includes(raw.store) ||
      !raw.name ||
      (raw.discount_pct !== null && !Number.isInteger(raw.discount_pct)) ||
      typeof raw.sold_by_weight !== "boolean"
    ) {
      rejects.push(index);
      return;
    }
    count(raw.store);
    if (raw.confidence === "low") count("lowConfidence");
    if (raw.sold_by_weight) count("soldByWeight");
    const signature = hash([
      raw.store,
      raw.source_file,
      raw.source_page,
      raw.barcode,
      raw.product_id,
      raw.name_from_file,
      raw.name,
      raw.brand,
      raw.quantity_text,
    ]);
    const ordinal = (seen.get(signature) || 0) + 1;
    seen.set(signature, ordinal);
    const sourceId = `gro-${signature}-${ordinal}`;
    const price = {
      millimes:
        raw.price_tnd === null ? null : Math.round(raw.price_tnd * 1000),
      unit: normalUnit(raw.unit),
      quantity: normalQuantity(raw.quantity, raw.unit),
      kind: raw.store === "Monoprix" ? "dated-promotion" : "site",
      flyer: raw.flyer_ref,
      validFrom: null,
      validUntil: null,
      confidence: raw.confidence,
      sourceFile: raw.source_file,
      sourcePage: raw.source_page,
    };
    for (const name of [
      "price_tnd",
      "quantity",
      "card_price_tnd",
      "loyalty_credit_tnd",
    ]) {
      if (raw[name] !== null) raw[name] = new mongoose.mongo.Double(raw[name]);
    }
    add(
      { sourceId },
      {
        store: raw.store,
        name: raw.name,
        category: raw.category,
        raw,
        price,
        source: { file: basename(path), sheet: "ALL", row: index },
      },
    );
  });
  return Product;
}

async function recipes() {
  const rows = JSON.parse(
    (await readFile(path, "utf8")).replace(/^\uFEFF/, ""),
  );
  if (!Array.isArray(rows))
    throw new Error("The recipe catalogue must be an array.");
  const ids = new Set();
  rows.forEach((raw, index) => {
    if (
      !raw ||
      !/^WEL-[BLDS]-\d+$/.test(raw.recipe_id) ||
      ids.has(raw.recipe_id) ||
      !raw.name ||
      !raw.emoji ||
      !["breakfast", "lunch", "dinner", "snack"].includes(raw.meal_type) ||
      !(raw.yield?.servings > 0) ||
      !raw.cultural_background?.paragraph ||
      !raw.nutrition_per_serving ||
      !raw.ingredients?.length ||
      !raw.ingredients.every(
        (part) =>
          part.ingredient_id &&
          part.name &&
          part.quantity > 0 &&
          ["g", "ml", "piece"].includes(part.unit) &&
          part.weight_basis &&
          part.reference_nutrients_per_100g,
      ) ||
      !raw.instructions?.every((part) => typeof part.text === "string")
    ) {
      rejects.push({ position: index + 1, id: raw?.recipe_id });
      return;
    }
    ids.add(raw.recipe_id);
    count(raw.meal_type);
    totals.ingredientEntries =
      (totals.ingredientEntries || 0) + raw.ingredients.length;
    add(
      { recipeId: raw.recipe_id },
      {
        name: raw.name,
        mealType: raw.meal_type,
        raw,
        contentVersion: hash(raw).slice(0, 16),
        source: { file: basename(path), recipeId: raw.recipe_id },
      },
    );
  });
  return Recipe;
}

const normalizeName = (name) =>
  name
    .toLowerCase()
    .replaceAll("œ", "oe")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
// Exact product-name families inspected in the workbook. These establish units
// and identity only. An explicit package-label check is a separate decision.
const rules = {
  oats: ["breakfast", /^flocons d avoine( petites feuilles)?$/],
  olive_oil: ["oils", /^huile d olive( vierge| extra vierge| vierge extra)?$/],
  sunflower_oil: ["oils", /^huile de tournesol$/],
  milk: ["milk", /^lait demi ecreme u h t$/],
  plain_yogurt: ["yogurt_and_desserts", /^yaourt nature( light)?$/],
  harissa: ["sauces_and_seasonings", /^harissa du cap bon$/],
  rice_dry: ["pasta_couscous_and_rice", /^riz( basmati| long| blanc)?$/],
  couscous_dry: ["pasta_couscous_and_rice", /^couscous( fin| moyen| gros)?$/],
  sugar: [
    "sugar_flour_and_baking",
    /^sucre( blanc| en poudre| cristallise| en morceaux?)?$/,
  ],
  flour: ["sugar_flour_and_baking", /^farine( de ble| blanche)?$/],
  butter: ["butter_and_cream", /^beurre( doux| pasteurise)?$/],
  honey: ["breakfast", /^miel( naturel| de fleurs| mille fleurs)?$/],
  soy_sauce: ["sauces_and_seasonings", /^sauce soja( salee| classique)?$/],
  egg: [
    "eggs",
    /^(?:oeufs|ufs) (?:el firma|ovolina frais jaune orange|fermiers|frais omega 3)$/,
  ],
  red_lentils_dry: ["vegetables", /^lentilles rouges$/],
  almonds: ["snacks", /^amandes decortiquees bio$/],
  peanut_butter: ["biscuits", /^beurre de cacahuetes$/],
  cocoa_powder: ["coffee", /^cacao en poudre sans sucre( mille recettes)?$/],
  chickpeas_dry: ["vegetables", /^pois chiches$/],
  oregano: ["spices_olives_and_condiments", /^origan$/],
  water: ["water", /^eau minerale (?:aqualine|brima|cristaline|safia)$/],
};
const ambiguous = {
  egg: /\b(?:oeuf|oeufs)\b/,
  tomato: /\btomates?\b/,
  onion: /\boignons?\b/,
  banana: /\bbananes?\b/,
  apple: /\bpommes?\b/,
  potato: /pommes? de terre/,
  chicken_breast: /(?:blanc|escalope) de poulet/,
  red_lentils_dry: /lentilles? corail/,
  dates: /\bdattes\b/,
  chickpeas_cooked: /pois chiches/,
  canned_tuna_water: /thon (naturel|au naturel)/,
};

async function links() {
  const [recipeDocs, products] = await Promise.all([
    Recipe.find({ active: true }).lean(),
    Product.find({ active: true, "source.sheet": "ALL" }).lean(),
  ]);
  if (!recipeDocs.length || !products.length)
    throw new Error("Import the recipe and grocery sources first.");
  const ingredients = new Map();
  for (const recipe of recipeDocs)
    for (const ingredient of recipe.raw.ingredients)
      ingredients.set(ingredientKey(ingredient), ingredient);
  for (const ingredient of groceryEditionIngredients)
    ingredients.set(ingredientKey(ingredient), ingredient);
  for (const [key, part] of ingredients) {
    const rule = rules[part.ingredient_id];
    const exact = rule
      ? products.filter(
          (product) =>
            product.category === rule[0] &&
            rule[1].test(normalizeName(product.name)),
        )
      : [];
    const suitableBasis =
      ["dry/uncooked", "as sold or ready to use"].includes(part.weight_basis) ||
      (part.ingredient_id === "egg" && part.unit === "piece");
    const verified = exact.filter(
      (product) =>
        suitableBasis &&
        !product.raw.sold_by_weight &&
        product.raw.confidence === "high" &&
        product.price.unit === part.unit &&
        product.price.quantity > 0,
    );
    const review = exact
      .filter((product) => !verified.includes(product))
      .concat(
        ambiguous[part.ingredient_id]
          ? products
              .filter((product) =>
                ambiguous[part.ingredient_id].test(normalizeName(product.name)),
              )
              .slice(0, 12)
          : [],
      );
    const status = verified.length
      ? "reviewed_basis"
      : review.length
        ? "needs_review"
        : "unresolved";
    count(status);
    add(
      { key },
      {
        ingredientId: part.ingredient_id,
        unit: part.unit,
        basis: part.weight_basis,
        status,
        candidates: [
          ...verified.map((product) => ({
            productId: product.sourceId,
            status: "reviewed_basis",
            allergensVerified: false,
            evidence: "Exact catalogue name and compatible as-sold quantity.",
          })),
          ...review.map((product) => ({
            productId: product.sourceId,
            status: "needs_review",
            allergensVerified: false,
            evidence:
              "Identity, preparation yield, or price basis requires review.",
          })),
        ],
      },
    );
  }
  return IngredientLink;
}

async function run() {
  if (
    !["grocery", "recipes", "links"].includes(kind) ||
    (kind !== "links" && !path)
  ) {
    throw new Error(
      "Provide grocery <workbook>, recipes <json>, or links. Add --dry-run to preview.",
    );
  }
  if (kind === "links") await connectDatabase();
  const Model = await { grocery, recipes, links }[kind]();
  console.log(
    JSON.stringify({
      kind,
      dryRun: dry,
      valid: operations.length,
      rejected: rejects,
      totals,
    }),
  );
  if (rejects.length) throw new Error("Fix rejected rows before importing.");
  if (dry) return;
  if (kind !== "links") await connectDatabase();
  await Model.init();
  if (kind === "grocery") {
    await Store.init();
    for (const name of ["Carrefour", "Monoprix"])
      await Store.updateOne(
        { name },
        { $setOnInsert: { name } },
        { upsert: true },
      );
  }
  let inserted = 0;
  let matched = 0;
  for (let i = 0; i < operations.length; i += 500) {
    const result = await Model.bulkWrite(operations.slice(i, i + 500), {
      ordered: true,
    });
    inserted += result.upsertedCount;
    matched += result.matchedCount;
  }
  console.log(
    JSON.stringify({ inserted, matched, collection: Model.collection.name }),
  );
}

try {
  await run();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
