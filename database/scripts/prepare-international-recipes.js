import { readFile, writeFile, access } from "node:fs/promises";
import mongoose from "mongoose";
import { loadCatalogue } from "../../backend/routes/catalogue.js";
import { connectDatabase } from "../../backend/config.js";
import { availablePrices, recipeCanBePriced } from "../../backend/services/planning/prices.js";

const regions = new Intl.DisplayNames(["en-GB"], { type: "region" });
const meals = {
  B: ["breakfast", "🍳"],
  L: ["lunch", "🥗"],
  D: ["dinner", "🍲"],
  S: ["snack", "🍪"],
};
const nutrientFields = [
  "calories_kcal",
  "protein_g",
  "carbohydrates_g",
  "fat_g",
  "fibre_g",
  "sugar_g",
  "sodium_mg",
];
const addedRefs = {
  tofu: ["firm tofu", ["soy"], [144, 17.3, 2.8, 8.7, 2.3, 0.6, 14]],
  miso: ["miso paste", ["soy"], [198, 12.8, 25.4, 6, 5.4, 6.2, 3728]],
  rice_flour: ["rice flour", [], [366, 6, 80.1, 1.4, 2.4, 0.1, 0]],
  cornmeal: ["cornmeal", [], [370, 7.1, 79.5, 1.8, 3.9, 1.6, 7]],
  apple_cider_vinegar: ["apple cider vinegar", [], [21, 0, 0.9, 0, 0, 0.4, 5]],
  lime: ["lime", [], [30, 0.7, 10.5, 0.2, 2.8, 1.7, 2]],
  banana: ["banana", [], [89, 1.1, 22.8, 0.3, 2.6, 12.2, 1]],
  strawberries: ["strawberries", [], [32, 0.7, 7.7, 0.3, 2, 4.9, 1]],
  chia: ["chia seeds", [], [486, 16.5, 42.1, 30.7, 34.4, 0, 16]],
  tomato_paste: ["tomato paste", [], [82, 4.3, 18.9, 0.5, 4.1, 12.2, 59]],
  black_pepper: ["black pepper", [], [251, 10.4, 64, 3.3, 25.3, 0.6, 20]],
  bulgur_dry: [
    "dry bulgur",
    ["wheat_gluten"],
    [342, 12.3, 75.9, 1.3, 18.3, 0.4, 17],
  ],
  pita_bread: ["pita", ["wheat_gluten"], [275, 9.1, 55.7, 1.2, 2.2, 1.3, 536]],
  panko: ["panko", ["wheat_gluten"], [395, 13.4, 72, 5.3, 4.5, 6, 575]],
  curry_powder: ["curry powder", [], [325, 14.3, 55.8, 14, 53.2, 2.8, 52]],
  allspice: ["ground allspice", [], [263, 6.1, 72, 8.7, 21.6, 0, 77]],
  nori: ["dried nori", [], [300, 41, 44, 4, 33, 0, 700]],
  tapioca_starch: ["tapioca starch", [], [358, 0.2, 88.7, 0.02, 0.9, 3, 1]],
  zaatar: ["zaatar seasoning", ["sesame"], [391, 12, 41, 24, 11, 2, 1330]],
};
const input = new URL(
  "../data/recipes/international-expansion.psv",
  import.meta.url,
);
const output = new URL(
  "../data/recipes/international-expansion.json",
  import.meta.url,
);
// Convert country letters to Unicode regional indicators.
const flags = (code) =>
  Array.from(code, (letter) =>
    String.fromCodePoint(letter.charCodeAt(0) + 127397),
  ).join("");
const round = (value, digits = 1) => Number(value.toFixed(digits));
const compactPart = ({ key, foodId, quantity, groceryProducts, ...part }) =>
  part;
const sentences = (paragraph) =>
  paragraph.split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);

try {
  await connectDatabase();
  const [{ recipes }, prices, source] = await Promise.all([
    loadCatalogue(),
    availablePrices(),
    readFile(input, "utf8"),
  ]);
  const references = new Map();
  for (const recipe of recipes.filter(
    ({ id }) => Number(id.split("-").at(-1)) < 601,
  )) {
    for (const part of recipe.ingredients) {
      const previous = references.get(part.foodId);
      if (
        !prices.get(part.key)?.length ||
        !part.reference_nutrients_per_100g ||
        !part.nutrition_calculation_weight_g
      )
        continue;
      // Prefer a sourced reference when the same ingredient appears twice.
      if (!previous || (part.source_url && !previous.source_url))
        references.set(part.foodId, part);
    }
  }
  for (const [ingredientId, [name, known_allergens, values]] of Object.entries(
    addedRefs,
  )) {
    for (const [key, products] of prices) {
      const [id, unit, weight_basis] = JSON.parse(key);
      if (id !== ingredientId || !products.length || references.has(id))
        continue;
      references.set(id, {
        key,
        ingredient_id: id,
        name,
        unit,
        weight_basis,
        quantity: 100,
        nutrition_calculation_weight_g: 100,
        substitutions: [],
        known_allergens,
        source_id: "USDA_FDC_REFERENCE_ESTIMATE",
        source_url: "https://fdc.nal.usda.gov/",
        reference_nutrients_per_100g: Object.fromEntries(
          nutrientFields.map((key, i) => [key, values[i]]),
        ),
      });
    }
  }
  const normalized = (name) =>
    name
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const existingNames = new Set(
    recipes
      .filter(({ id }) => Number(id.split("-").at(-1)) < 601)
      .map(({ name }) => normalized(name)),
  );
  const rows = source
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#"));
  const catalogue = await Promise.all(
    rows.map(async (line, index) => {
      const [country, slot, name, amounts, times, tools, method, fact] =
        line.split("|");
      const recipe_id = `WEL-${slot}-${601 + index}`;
      if (!fact || !meals[slot] || !/^[A-Z]{2}$/.test(country) || !name)
        throw new Error(`Invalid recipe row ${index + 1}.`);
      if (existingNames.has(normalized(name)))
        throw new Error(`Duplicate dish: ${name}.`);
      existingNames.add(normalized(name));
      const [meal_type, emoji] = meals[slot];
      const [prep_time_minutes, cook_time_minutes] = times
        .split(",")
        .map(Number);
      const ingredients = amounts.split(" ").map((pair) => {
        const [id, amount] = pair.split(":");
        const reference = references.get(id);
        const quantity = Number(amount);
        if (!reference || !Number.isFinite(quantity) || quantity <= 0)
          throw new Error(
            `Missing priced nutrition reference for ${name}: ${id}.`,
          );
        return {
          ...compactPart(reference),
          quantity,
          nutrition_calculation_weight_g: round(
            (reference.nutrition_calculation_weight_g * quantity) /
              reference.quantity,
            3,
          ),
        };
      });
      const keys = ingredients.map((part) => ({
        key: JSON.stringify([part.ingredient_id, part.unit, part.weight_basis]),
        unit: part.unit,
      }));
      if (!recipeCanBePriced({ ingredients: keys }, prices))
        throw new Error(`No complete catalogue pricing for ${name}.`);
      const servings = 4;
      const allergens = [
        ...new Set(ingredients.flatMap((part) => part.known_allergens ?? [])),
      ].sort();
      const suffix =
        /(?:beef|chicken|fish|turkey|sardine|mackerel|salmon|shrimp|tuna|merguez|bream|veal)/;
      const meat = ingredients.some((part) =>
        suffix.test(part.ingredient_id.replaceAll("_", " ")),
      );
      const vegetarian = !meat;
      const vegan =
        vegetarian &&
        !allergens.some((item) => ["milk", "egg"].includes(item)) &&
        !ingredients.some((part) => part.ingredient_id === "honey");
      const nutrition_per_serving = Object.fromEntries(
        nutrientFields.map((field) => [
          field,
          ingredients.some(
            (part) => part.reference_nutrients_per_100g[field] == null,
          )
            ? null
            : round(
                ingredients.reduce(
                  (sum, part) =>
                    sum +
                    (part.reference_nutrients_per_100g[field] *
                      part.nutrition_calculation_weight_g) /
                      100,
                  0,
                ) / servings,
              ),
        ]),
      );
      nutrition_per_serving.status = "illustrative_unverified_estimate";
      nutrition_per_serving.basis = "One of four equal portions";
      if (!process.argv.includes("--allow-missing-images"))
        await access(
          new URL(
            `../../frontend/public/recipes/${recipe_id}.webp`,
            import.meta.url,
          ),
        );
      return {
        recipe_id,
        name,
        meal_type,
        emoji,
        country_of_origin: {
          country: regions.of(country),
          flag_emoji: flags(country),
          association_not_exclusive_birthplace: true,
        },
        cultural_background: {
          paragraph: fact,
          verification_status: "editorial_context",
        },
        fun_fact: fact,
        yield: { servings, description: "Four equal portions" },
        serving_size: {
          description: "One quarter of the prepared recipe.",
          fraction_of_batch: 0.25,
        },
        prep_time_minutes,
        cook_time_minutes,
        ingredients,
        nutrition_per_serving,
        instructions: sentences(method).map((step, i) => ({
          step: i + 1,
          text: step,
        })),
        known_allergens: allergens,
        allergen_uncertainty:
          "Check actual product labels and cross-contact information.",
        dietary_tags: [
          "International collection",
          ...(vegan ? ["vegan"] : vegetarian ? ["vegetarian"] : []),
        ],
        goal_tags: [],
        suggested_portions: {},
        kitchen_requirements: tools
          ? tools.split(",").map((tool) => [tool])
          : [],
        uncertainties: ["Nutrition and cooked yields are estimates."],
        editorial_status: "draft_requires_nutrition_and_allergen_review",
        review_status: "draft",
        schema_version: "1.0.0",
      };
    }),
  );
  if (process.argv.includes("--target") && catalogue.length !== 154)
    throw new Error(`Expected 154 new recipes. Found ${catalogue.length}.`);
  if (process.argv.includes("--write")) {
    if (process.argv.includes("--allow-missing-images"))
      throw new Error(
        "All matching images are required to write a publishable collection.",
      );
    await writeFile(
      output,
      `[${catalogue.map((row) => `\n  ${JSON.stringify(row)}`).join(",")}\n]\n`,
    );
  }
  console.log(
    JSON.stringify({
      validated: catalogue.length,
      status: "catalogue checks passed",
    }),
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
