import { Router } from "express";
import { IngredientLink, Product, Recipe } from "./models.js";
import { memberState, requireUser } from "./auth.js";
import {
  availablePrices,
  recipeCanBePriced,
  usableProductPrice,
} from "./prices.js";
export { priceIsUsable } from "./prices.js";

export const normalUnit = (unit) => ({ kg: "g", l: "ml" })[unit] || unit;
export const normalQuantity = (value, unit) =>
  value === null ? null : value * (["kg", "l"].includes(unit) ? 1000 : 1);
export const ingredientKey = (ingredient) =>
  JSON.stringify([
    ingredient.ingredient_id,
    ingredient.unit,
    ingredient.weight_basis,
  ]);

export function recipeView({ raw, recipeId, contentVersion, reviewStatus }) {
  const n = raw.nutrition_per_serving;
  const servingCount = raw.yield.servings;
  return {
    id: recipeId,
    version: contentVersion,
    name: raw.name,
    emoji: raw.emoji,
    category: raw.meal_type[0].toUpperCase() + raw.meal_type.slice(1),
    origin: raw.country_of_origin.country,
    originDetails: raw.country_of_origin,
    culture: raw.cultural_background,
    servings: servingCount,
    servingSize: raw.serving_size,
    prep: raw.prep_time_minutes,
    cook: raw.cook_time_minutes,
    minutes: raw.prep_time_minutes + raw.cook_time_minutes,
    time: raw.prep_time_minutes + raw.cook_time_minutes,
    ingredients: raw.ingredients.map((part) => ({
      ...part,
      foodId: part.ingredient_id,
      key: ingredientKey(part),
    })),
    instructions: raw.instructions.map((part) => part.text),
    tags: raw.dietary_tags,
    reviewStatus,
    nutrition: {
      calories: n.calories_kcal,
      protein: n.protein_g,
      carbs: n.carbohydrates_g,
      fat: n.fat_g,
    },
    nutritionDetails: n,
    knownAllergens: raw.known_allergens,
    allergenUncertainty: raw.allergen_uncertainty,
    uncertainties: raw.uncertainties,
    goalTags: raw.goal_tags,
    suggestedPortions: raw.suggested_portions,
    editorialStatus: raw.editorial_status,
    description: raw.cultural_background.paragraph,
  };
}

export function catalogueFoods(recipes) {
  const found = new Map();
  for (const recipe of recipes)
    for (const part of recipe.ingredients) {
      if (found.has(part.foodId)) continue;
      const n = part.reference_nutrients_per_100g;
      found.set(part.foodId, {
        id: part.foodId,
        name: part.name,
        unit: part.unit,
        basis: part.weight_basis,
        emoji: "🥄",
        allergens: part.known_allergens,
        estimate: true,
        gramsPerPiece: part.estimated_grams_per_piece,
        gramsPerUnit: part.nutrition_calculation_weight_g / part.quantity,
        nutrition: {
          calories: n.calories_kcal,
          protein: n.protein_g,
          carbs: n.carbohydrates_g,
          fat: n.fat_g,
        },
      });
    }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function productView(product, date) {
  const usable = usableProductPrice(product, date);
  const price =
    usable || product.priceOverride || product.observedPrice || product.price;
  return {
    id: product.sourceId,
    store: product.store,
    name: product.displayOverride?.name || product.name,
    category: product.displayOverride?.category || product.category,
    brand: product.raw?.brand,
    packageSize: price?.quantity,
    unit: price?.unit,
    price: price?.millimes ?? null,
    priceDetails: price,
    currentEstimate: Boolean(usable),
    confidence: product.raw?.confidence,
    raw: product.raw,
    source: product.source,
    priceHistory: product.priceHistory,
  };
}

export async function loadCatalogue() {
  const records = await Recipe.find({ active: true })
    .sort({ recipeId: 1 })
    .lean();
  const recipes = records.map(recipeView);
  return { recipes, foods: catalogueFoods(recipes) };
}

export const catalogueRouter = Router();
catalogueRouter.get("/featured", async (_req, res) => {
  const [{ recipes }, prices] = await Promise.all([
    loadCatalogue(),
    availablePrices(),
  ]);
  const rows = recipes.filter(
    (recipe) =>
      recipe.reviewStatus !== "rejected" && recipeCanBePriced(recipe, prices),
  );
  res.json({
    recipe:
      rows.find((recipe) => recipe.id === "WEL-D-053") ||
      rows.find((recipe) => recipe.category === "Dinner") ||
      rows[0] ||
      null,
  });
});
catalogueRouter.use(requireUser);
catalogueRouter.get("/recipes", async (req, res) => {
  const [catalogue, prices, state] = await Promise.all([
    loadCatalogue(),
    availablePrices(),
    memberState(req.user),
  ]);
  const { stores, storePolicy } = state.profile || {};
  const pricedRecipeIds = catalogue.recipes
    .filter(
      (recipe) =>
        recipe.reviewStatus !== "rejected" &&
        recipeCanBePriced(recipe, prices, stores, storePolicy),
    )
    .map((recipe) => recipe.id);
  res.json({ ...catalogue, pricedRecipeIds });
});
catalogueRouter.get("/products", async (req, res) => {
  const where = { active: true };
  const search =
    typeof req.query.q === "string" ? req.query.q.trim().slice(0, 90) : "";
  if (search) {
    const query = {
      $regex: search.replace(/[.*+?^$${}()|[\]\\]/g, "\\$&"),
      $options: "i",
    };
    where.$or = [{ name: query }, { "displayOverride.name": query }];
  }
  if (["Carrefour", "Monoprix"].includes(req.query.store))
    where.store = req.query.store;
  const page = Math.max(
    1,
    Math.min(150, Number.parseInt(req.query.page, 10) || 1),
  );
  const [total, products] = await Promise.all([
    Product.countDocuments(where),
    Product.find(where)
      .sort({ name: 1, sourceId: 1 })
      .skip((page - 1) * 50)
      .limit(50)
      .lean(),
  ]);
  res.json({
    page,
    total,
    products: products.map((product) => productView(product)),
  });
});
catalogueRouter.get("/ingredient-links", async (_req, res) => {
  const links = await IngredientLink.find().sort({ ingredientId: 1 }).lean();
  res.json({
    links: links.map(({ reviewedCandidates, ...link }) =>
      reviewedCandidates?.length
        ? {
            ...link,
            status: "reviewed_basis",
            candidates: [
              ...new Map(
                [...link.candidates, ...reviewedCandidates].map((candidate) => [
                  candidate.productId,
                  candidate,
                ]),
              ).values(),
            ],
          }
        : link,
    ),
  });
});
