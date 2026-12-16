import { kitchenFits } from "../data/kitchen.js";

// This planning guard requires more information than displaying a recipe card.
export function allowRecipe(recipe, profile) {
  if (
    !recipe ||
    !profile ||
    !kitchenFits(recipe.equipment, profile.kitchenTools) ||
    recipe.reviewStatus === "rejected" ||
    profile.allergies.length
  )
    return false;
  const diet = profile.diet.toLowerCase();
  // Normalize dietary tags once before checking the different diet rules.
  const tags = new Set(recipe.tags.map((tag) => tag.toLowerCase()));
  if (diet === "vegan" && !tags.has("vegan")) return false;
  // Vegan dishes also qualify for vegetarian plans.
  if (diet === "vegetarian" && !tags.has("vegan") && !tags.has("vegetarian"))
    return false;
  // Fish can qualify an untagged dish only if no listed meat appears.
  if (
    diet === "pescatarian" &&
    !["vegan", "vegetarian", "pescatarian"].some((tag) => tags.has(tag)) &&
    !(
      recipe.knownAllergens.includes("fish") &&
      !recipe.ingredients.some((item) =>
        /beef|chicken|turkey|lamb|pork|veal/.test(item.foodId),
      )
    )
  )
    return false;
  const names = [recipe.name, ...recipe.ingredients.map((item) => item.name)]
    .join(" ")
    .toLowerCase();
  return !profile.dislikes
    .toLowerCase()
    .split(/[,;\n]/)
    .map((word) => word.trim())
    .filter(Boolean)
    .some((word) => names.includes(word));
}
