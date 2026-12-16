import mongoose from "mongoose";
import { loadCatalogue } from "../../backend/routes/catalogue.js";
import { connectDatabase } from "../../backend/config.js";
import {
  availablePrices,
  recipeCanBePriced,
  retailStores,
} from "../../backend/services/planning/prices.js";
import { recipeTier } from "../../backend/services/recipes/recipe-access.js";
import { IngredientLink, Product } from "../models.js";

try {
  await connectDatabase();
  const [{ recipes }, prices, linkRows, products] = await Promise.all([
    loadCatalogue(),
    availablePrices(),
    IngredientLink.find().select("key candidates reviewedCandidates").lean(),
    Product.aggregate([
      { $match: { active: true } },
      { $group: { _id: "$store", total: { $sum: 1 } } },
    ]),
  ]);
  const links = new Map(linkRows.map((link) => [link.key, link]));
  const gaps = [];
  const free = recipes.filter(({ id }) => recipeTier(id) === "free").length;
  const bases = new Set();
  for (const recipe of recipes) {
    for (const part of recipe.ingredients) {
      bases.add(part.key);
      const link = links.get(part.key);
      const options = prices.get(part.key) ?? [];
      const reasons = [];
      if (!link) reasons.push("Missing canonical measurement basis");
      else if (
        ![...link.candidates, ...(link.reviewedCandidates ?? [])].some(
          (item) => item.status === "reviewed_basis",
        )
      )
        reasons.push("Missing reviewed grocery product match");
      // A price is usable only in the ingredient's measurement unit.
      if (!options.some((option) => option.unit === part.unit))
        reasons.push("Missing usable package price");
      if (
        !Number.isFinite(part.quantity) ||
        part.quantity <= 0 ||
        !Number.isFinite(part.nutrition_calculation_weight_g) ||
        part.nutrition_calculation_weight_g <= 0 ||
        !["g", "ml", "piece"].includes(part.unit)
      )
        reasons.push("Invalid ingredient quantity or conversion to grams");
      if (reasons.length)
        gaps.push({ recipe: recipe.id, ingredient: part.key, reasons });
    }
  }
  // Check each store separately to catch recipes that require two shops.
  const fullyPriceableByStore = Object.fromEntries(
    retailStores.map((store) => [
      store,
      recipes.filter((recipe) => recipeCanBePriced(recipe, prices, [store]))
        .length,
    ]),
  );
  console.log(
    JSON.stringify(
      {
        products: Object.fromEntries(
          products.map(({ _id, total }) => [_id, total]),
        ),
        recipes: {
          total: recipes.length,
          free,
          premium: recipes.length - free,
        },
        linkedBases: links.size,
        recipeBases: bases.size,
        fullyPriceable: recipes.filter((recipe) =>
          recipeCanBePriced(recipe, prices),
        ).length,
        fullyPriceableByStore,
        gaps,
      },
      null,
      2,
    ),
  );
  if (
    gaps.length ||
    (process.argv.includes("--target") &&
      (recipes.length !== 500 || free !== 150))
  )
    process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
