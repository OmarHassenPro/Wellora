import { Router } from "express";
import { z } from "zod";
import { IngredientLink, Product, Recipe } from "../../database/models.js";
import { memberState, requireUser } from "./auth.js";
import { hasRecipeAccess, recipeTier } from "../services/recipes/recipe-access.js";
import kitchenNotes from "../../database/data/recipes/kitchen-notes.json" with { type: "json" };
import { foodSearchTerms } from "../../frontend/src/data/foodSearch.js";
import {
  availablePrices,
  recipePriceBreakdown,
  recipeCanBePriced,
  retailStores,
  usableProductPrice,
} from "../services/planning/prices.js";
import {
  applyRecipeEdition,
  editionIngredientIds,
  editionIngredientReferences,
} from "../services/recipes/recipe-editions.js";
import { HttpError, parse } from "../utils/http.js";
import { today } from "../../frontend/src/lib/core.js";
export { priceIsUsable } from "../services/planning/prices.js";

export { normalUnit, normalQuantity } from "../services/planning/pantry-stock.js";
export const ingredientKey = (ingredient) =>
  JSON.stringify([
    ingredient.ingredient_id,
    ingredient.unit,
    ingredient.weight_basis,
  ]);

function recipeView(record, references) {
  const { raw, recipeId, contentVersion, reviewStatus, adaptations } =
    applyRecipeEdition(record, references);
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
    equipment:
      raw.kitchen_requirements ?? kitchenNotes[recipeId]?.equipment ?? [],
    funFact: raw.fun_fact || kitchenNotes[recipeId]?.fact,
    funFactSource: kitchenNotes[recipeId]?.source,
    adaptations,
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
      // Keep recipe-specific portions out of the shared ingredient list.
      if (part.recipe_only_portion || found.has(part.foodId)) continue;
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
  // Historical prices can still be displayed with currentEstimate set to false.
  const price =
    usable ||
    product.priceOverride ||
    product.observedPrice ||
    product.referencePrice ||
    product.price;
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

let ongoingCatalogue;
export function loadCatalogue() {
  if (!ongoingCatalogue) {
    ongoingCatalogue = Recipe.find({ active: true })
      .select("recipeId raw contentVersion reviewStatus adaptations")
      .sort({ recipeId: 1 })
      .lean()
      .then((records) => {
        const references = editionIngredientReferences(records);
        const recipes = records.map((record) => recipeView(record, references));
        return { recipes, foods: catalogueFoods(recipes) };
      })
      .finally(() => {
        ongoingCatalogue = null;
      });
  }
  return ongoingCatalogue;
}

export async function findRecipe(recipeId) {
  const record = await Recipe.findOne({ recipeId, active: true }).lean();
  if (!record) return null;
  const ids = editionIngredientIds(recipeId);
  if (!ids.length) return recipeView(record);
  const ingredients = await Recipe.find({
    active: true,
    "raw.ingredients.ingredient_id": { $in: ids },
  })
    .sort({ recipeId: 1 })
    .select("raw.ingredients")
    .lean();
  return recipeView(record, editionIngredientReferences(ingredients, ids));
}

function withGroceryProducts(
  recipe,
  prices,
  stores = retailStores,
  policy = "multiple",
) {
  const eligibleStores =
    policy === "single"
      ? stores.filter((store) => recipeCanBePriced(recipe, prices, [store]))
      : stores;
  return {
    ...recipe,
    ingredients: recipe.ingredients.map((part) => ({
      ...part,
      groceryProducts: eligibleStores.flatMap((store) => {
        const product = prices
          .get(part.key)
          ?.find((row) => row.store === store && row.unit === part.unit);
        return product
          ? [
              {
                id: product.productId,
                name: product.name,
                store,
                priceDetails: product.priceDetails,
              },
            ]
          : [];
      }),
    })),
  };
}

export const catalogueRouter = Router();
catalogueRouter.get("/featured", async (_req, res) => {
  const [recipe, prices] = await Promise.all([
    findRecipe("WEL-D-053"),
    availablePrices(),
  ]);
  const available =
    recipe &&
    recipe.reviewStatus !== "rejected" &&
    recipeCanBePriced(recipe, prices);
  res.json({ recipe: available ? recipe : null });
});
catalogueRouter.use(requireUser);
catalogueRouter.get("/recipes", async (req, res) => {
  const [catalogue, prices, state] = await Promise.all([
    loadCatalogue(),
    availablePrices(),
    memberState(req.user),
  ]);
  const { stores, storePolicy } = state.profile || {};
  const date = today();
  const pricedRecipeIds = [];
  const recipes = catalogue.recipes
    .filter((r) => r.reviewStatus !== "rejected")
    .map((recipe) => {
      const { lines, ...pricing } = recipePriceBreakdown(recipe, prices, {
        stores,
        policy: storePolicy,
        pantry: state.pantry,
        date,
      });
      const { checkout } = pricing;
      if (recipeCanBePriced(recipe, prices, stores, storePolicy))
        pricedRecipeIds.push(recipe.id);
      pricing.pantryCovered = lines.filter(
        (line) => line.pantryUsed > 0,
      ).length;
      const tier = recipeTier(recipe.id);
      if (hasRecipeAccess(req.user, recipe.id))
        return {
          ...withGroceryProducts(recipe, prices, stores, storePolicy),
          tier,
          locked: false,
          checkout,
          pricing,
        };
      const {
        id,
        name,
        category,
        origin,
        originDetails,
        time,
        tags,
        nutrition,
        servings,
        equipment,
        reviewStatus,
      } = recipe;
      return {
        id,
        name,
        category,
        origin,
        originDetails,
        time,
        tags,
        nutrition,
        servings,
        equipment,
        reviewStatus,
        knownAllergens: recipe.knownAllergens,
        allergenUncertainty: recipe.allergenUncertainty,
        ingredientNames: recipe.ingredients.map((part) => part.name),
        locked: true,
        checkout,
        pricing,
        tier,
      };
    });
  const displayBases = new Map(
    catalogue.recipes.flatMap((r) =>
      r.ingredients.map(({ key, name, unit, foodId, weight_basis }) => [
        key,
        { key, name, unit, foodId, weight_basis },
      ]),
    ),
  );
  for (const [key, options] of prices) {
    if (!options.length || displayBases.has(key)) continue;
    const [foodId, unit, weight_basis] = JSON.parse(key);
    displayBases.set(key, {
      key,
      name: foodId.replaceAll("_", " "),
      unit,
      foodId,
      weight_basis,
    });
  }
  const ingredientBases = [...displayBases.values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  res.json({
    foods: catalogue.foods,
    ingredientBases,
    recipes,
    pricedRecipeIds,
  });
});
catalogueRouter.get("/recipes/:id/price", async (req, res) => {
  const { servings } = parse(
    z.object({
      servings: z.coerce.number().min(0.1).max(30).optional(),
    }),
    req.query,
  );
  const recipe = await findRecipe(req.params.id);
  if (!recipe || recipe.reviewStatus === "rejected")
    throw new HttpError(404, "This recipe is unavailable.");
  if (!hasRecipeAccess(req.user, recipe.id))
    throw new HttpError(403, "This recipe is included with Wellora Pro.");
  const [prices, state] = await Promise.all([
    availablePrices(),
    memberState(req.user),
  ]);
  res.json(
    recipePriceBreakdown(recipe, prices, {
      servings,
      pantry: state.pantry,
      stores: state.profile?.stores,
      policy: state.profile?.storePolicy,
    }),
  );
});
catalogueRouter.get("/products", async (req, res) => {
  const where = { active: true };
  if (typeof req.query.product === "string" && req.query.product.trim())
    where.sourceId = req.query.product.trim().slice(0, 100);
  const search =
    typeof req.query.q === "string" ? req.query.q.trim().slice(0, 90) : "";
  if (search) {
    const query = {
      $regex: foodSearchTerms(search)
        .map((word) => word.replace(/[.*+?^$${}()|[\]\\]/g, "\\$&"))
        .join("|"),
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
