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

// Map stored recipe data into the fields the frontend consumes.
function recipeView(record, references) {
  const { raw, recipeId, contentVersion, reviewStatus, adaptations } =
    applyRecipeEdition(record, references);
  const n = raw.nutrition_per_serving;
  // Read the original recipe yield for the catalogue response.
  const servingCount = raw.yield.servings;
  return {
    id: recipeId,
    version: contentVersion,
    name: raw.name,
    emoji: raw.emoji,
    // Match the meal slot capitalization used by the planner.
    category: raw.meal_type[0].toUpperCase() + raw.meal_type.slice(1),
    origin: raw.country_of_origin.country,
    originDetails: raw.country_of_origin,
    culture: raw.cultural_background,
    servings: servingCount,
    servingSize: raw.serving_size,
    // Keep prep time separate from total duration.
    prep: raw.prep_time_minutes,
    cook: raw.cook_time_minutes,
    minutes: raw.prep_time_minutes + raw.cook_time_minutes,
    time: raw.prep_time_minutes + raw.cook_time_minutes,
    ingredients: raw.ingredients.map((part) => ({
      ...part,
      foodId: part.ingredient_id,
      key: ingredientKey(part),
    })),
    // Flatten structured steps for the cooking view.
    instructions: raw.instructions.map((part) => part.text),
    equipment:
      raw.kitchen_requirements ?? kitchenNotes[recipeId]?.equipment ?? [],
    funFact: raw.fun_fact || kitchenNotes[recipeId]?.fact,
    // The catalogue fact source is separate from private journal notes.
    funFactSource: kitchenNotes[recipeId]?.source,
    adaptations,
    tags: raw.dietary_tags,
    reviewStatus,
    nutrition: {
      // Expose energy in the unit expected by the food log.
      calories: n.calories_kcal,
      protein: n.protein_g,
      carbs: n.carbohydrates_g,
      fat: n.fat_g,
    },
    nutritionDetails: n,
    knownAllergens: raw.known_allergens,
    allergenUncertainty: raw.allergen_uncertainty,
    uncertainties: raw.uncertainties,
    // Keep dietary goals separate from meal categories.
    goalTags: raw.goal_tags,
    suggestedPortions: raw.suggested_portions,
    // Keep editorial metadata distinct from nutrition.
    editorialStatus: raw.editorial_status,
    description: raw.cultural_background.paragraph,
  };
}

// Build the food lookup used when calculating recipe nutrition and allergens.
export function catalogueFoods(recipes) {
  // Build the shared foods list by keeping one row per ingredient ID.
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
        // Preserve whether weights refer to raw or cooked food.
        basis: part.weight_basis,
        emoji: "🥄",
        allergens: part.known_allergens,
        estimate: true,
        gramsPerPiece: part.estimated_grams_per_piece,
        gramsPerUnit: part.nutrition_calculation_weight_g / part.quantity,
        nutrition: {
          calories: n.calories_kcal,
          protein: n.protein_g,
          // Map source nutrient names to the journal format.
          carbs: n.carbohydrates_g,
          fat: n.fat_g,
        },
      });
    }
  // Sort the deduplicated ingredients once before sending them to pickers.
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// Adapt store records to the public product shape.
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
    // Expose the catalogue identifier across store queries.
    id: product.sourceId,
    store: product.store,
    name: product.displayOverride?.name || product.name,
    category: product.displayOverride?.category || product.category,
    brand: product.raw?.brand,
    packageSize: price?.quantity,
    // Missing prices can leave the selling unit unknown.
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
// Overlapping catalogue requests can share the same in-flight database read.
export function loadCatalogue() {
  // Share the in-flight query and release it when it settles.
  if (!ongoingCatalogue) {
    ongoingCatalogue = Recipe.find({ active: true })
      .select("recipeId raw contentVersion reviewStatus adaptations")
      // Make catalogue ordering independent of insertion order.
      .sort({ recipeId: 1 })
      // Read plain objects because these results are only displayed.
      .lean()
      .then((records) => {
        // Build ingredient references once for the entire result set.
        const references = editionIngredientReferences(records);
        const recipes = records.map((record) => recipeView(record, references));
        return { recipes, foods: catalogueFoods(recipes) };
      })
      .finally(() => {
        ongoingCatalogue = null;
      });
  }
  // Concurrent callers await the same catalogue result.
  return ongoingCatalogue;
}

// Look up a single active recipe when the caller already knows its ID.
export async function findRecipe(recipeId) {
  // Skip disabled recipes when resolving a single ID.
  const record = await Recipe.findOne({ recipeId, active: true }).lean();
  if (!record) return null;
  const ids = editionIngredientIds(recipeId);
  if (!ids.length) return recipeView(record);
  // Replacement references can come from other recipes.
  const ingredients = await Recipe.find({
    active: true,
    "raw.ingredients.ingredient_id": { $in: ids },
  })
    .sort({ recipeId: 1 })
    .select("raw.ingredients")
    .lean();
  // Include edition references in single-recipe reads as well as catalogue reads.
  return recipeView(record, editionIngredientReferences(ingredients, ids));
}

function withGroceryProducts(
  recipe,
  prices,
  stores = retailStores,
  policy = "multiple",
) {
  // Single-store options must cover the entire dish.
  const eligibleStores =
    policy === "single"
      ? stores.filter((store) => recipeCanBePriced(recipe, prices, [store]))
      : stores;
  return {
    ...recipe,
    ingredients: recipe.ingredients.map((part) => ({
      ...part,
      groceryProducts: eligibleStores.flatMap((store) => {
        // Match both store and measurement unit before suggesting a product.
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
// This public route supplies the landing page before a member signs in.
catalogueRouter.get("/featured", async (_req, res) => {
  // Overlap the recipe lookup with price loading.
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
// Routes below this point need a member session.
catalogueRouter.use(requireUser);
catalogueRouter.get("/recipes", async (req, res) => {
  const [catalogue, prices, state] = await Promise.all([
    loadCatalogue(),
    availablePrices(),
    memberState(req.user),
  ]);
  // Use the member's store policy when quoting.
  const { stores, storePolicy } = state.profile || {};
  // Use a single pricing date across the response, even if the query runs past midnight.
  const date = today();
  // Track recipes the current store policy can price completely.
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
      // Checkout reflects whole purchases, including unused portions.
      const { checkout } = pricing;
      if (recipeCanBePriced(recipe, prices, stores, storePolicy))
        pricedRecipeIds.push(recipe.id);
      pricing.pantryCovered = lines.filter(
        (line) => line.pantryUsed > 0,
      ).length;
      // Use the recipe tier to choose between full details and a locked preview.
      const tier = recipeTier(recipe.id);
      if (hasRecipeAccess(req.user, recipe.id))
        return {
          ...withGroceryProducts(recipe, prices, stores, storePolicy),
          tier,
          locked: false,
          checkout,
          pricing,
        };
      // Limit locked previews to explicitly selected fields.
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
        // Expose searchable labels separately from ingredient quantities.
        ingredientNames: recipe.ingredients.map((part) => part.name),
        locked: true,
        checkout,
        pricing,
        tier,
      };
    });
  // Collect ingredient bases for the frontend's pantry and grocery tools.
  const displayBases = new Map(
    catalogue.recipes.flatMap((r) =>
      r.ingredients.map(({ key, name, unit, foodId, weight_basis }) => [
        key,
        { key, name, unit, foodId, weight_basis },
      ]),
    ),
  );
  for (const [key, options] of prices) {
    // Skip unavailable or already indexed ingredient bases.
    if (!options.length || displayBases.has(key)) continue;
    // Recover all parts of the ingredient identity, including its measurement basis.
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
// Price a requested serving separately from loading the recipe collection.
catalogueRouter.get("/recipes/:id/price", async (req, res) => {
  const { servings } = parse(
    z.object({
      // Convert URL quantities before checking serving bounds.
      servings: z.coerce.number().min(0.1).max(30).optional(),
    }),
    req.query,
  );
  const recipe = await findRecipe(req.params.id);
  if (!recipe || recipe.reviewStatus === "rejected")
    throw new HttpError(404, "This recipe is unavailable.");
  // Check entitlement before releasing recipe details.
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
// Limit product searches to one page per request.
catalogueRouter.get("/products", async (req, res) => {
  // Exclude hidden products from catalogue search.
  const where = { active: true };
  if (typeof req.query.product === "string" && req.query.product.trim())
    where.sourceId = req.query.product.trim().slice(0, 100);
  // Limit search length before constructing the database filter.
  const search =
    typeof req.query.q === "string" ? req.query.q.trim().slice(0, 90) : "";
  if (search) {
    // Escape search terms before combining them as alternatives.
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
  // Bound page offsets even for hand-edited URLs.
  const page = Math.max(
    1,
    Math.min(150, Number.parseInt(req.query.page, 10) || 1),
  );
  // Fetch the count and the visible page concurrently.
  const [total, products] = await Promise.all([
    Product.countDocuments(where),
    Product.find(where)
      // Break name ties by ID to keep pagination stable.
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
// Resolve grocery candidates separately from recipe text.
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
