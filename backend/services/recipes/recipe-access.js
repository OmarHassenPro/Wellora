import { membership } from "../accounts/subscriptions.js";
import { HttpError } from "../../utils/http.js";

// Stable IDs keep the same recipes Free when prices, filters or the catalogue order change.
const selection = {
  B: [
    1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 15, 17, 19, 23, 30, 35, 42, 50, 54, 101,
    104, 201, 301, 303, 401, 423, 632, 644, 680, 740, 748,
  ],
  L: [
    1, 2, 3, 4, 5, 7, 8, 14, 16, 19, 20, 23, 25, 26, 33, 37, 40, 49, 101, 107,
    201, 203, 211, 301, 303, 405, 425, 433, 501, 604, 608, 616, 624, 660, 672,
    688, 700, 704, 712, 716, 720, 736,
  ],
  D: [
    1, 2, 3, 5, 6, 8, 9, 11, 14, 16, 20, 21, 28, 32, 38, 42, 47, 53, 103, 110,
    123, 201, 205, 301, 304, 411, 413, 429, 503, 612, 620, 640, 648, 656, 664,
    668, 676, 708, 724, 728,
  ],
  S: [
    1, 2, 3, 4, 5, 6, 8, 9, 11, 12, 13, 15, 16, 17, 18, 19, 20, 22, 24, 26, 29,
    101, 201, 301, 303, 418, 422, 506, 628, 636, 652, 684, 692, 696, 732, 744,
  ],
};
// Stable recipe IDs keep free access independent of catalogue order.
const freeIds = new Set(
  Object.entries(selection).flatMap(([meal, numbers]) =>
    numbers.map((number) => `WEL-${meal}-${String(number).padStart(3, "0")}`),
  ),
);
export const recipeTier = (id) => (freeIds.has(id) ? "free" : "pro");
export const hasRecipeAccess = (user, id) =>
  freeIds.has(id) || user.role === "admin" || membership(user).tier === "pro";
// Resolve a variation from the owner's journal instead of the shared catalogue.
export function findOwnedVariation(user, state, recipeId, variantId) {
  if (membership(user).tier !== "pro")
    throw new HttpError(
      403,
      "Personal recipe variations are included with Wellora Pro.",
    );
  // Look up variations only within the member's own saved recipes.
  const saved = state.recipeVariations?.find(
    ({ id, recipe }) => id === variantId && recipe.id === recipeId,
  );
  // An unknown variation ID cannot stand in for a saved member recipe.
  if (!saved)
    throw new HttpError(404, "This personal recipe variation is unavailable.");
  return saved.recipe;
}

// Guard direct recipe requests even when the UI hides locked actions.
export function requireRecipeAccess(user, id) {
  if (!hasRecipeAccess(user, id))
    throw new HttpError(403, "This recipe is included with Wellora Pro.", {
      code: "RECIPE_PRO_REQUIRED",
    });
}
