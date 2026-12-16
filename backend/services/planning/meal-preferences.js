export const stapleIds = new Set([
  "water",
  "table_salt",
  "black_pepper",
  "olive_oil",
  "sunflower_oil",
  "sugar",
  "garlic",
  "cumin",
  "paprika",
  "cinnamon",
]);

// Focus comparisons on ingredients that distinguish one dish from another.
export function mainIngredients(recipe) {
  // Ignore staples so salt and oil don't make unrelated dishes look similar.
  return [
    ...new Set(
      [...(recipe.ingredients ?? [])]
        .filter(({ foodId }) => foodId && !stapleIds.has(foodId))
        .sort(
          (a, b) =>
            (b.nutrition_calculation_weight_g ?? b.quantity) -
            (a.nutrition_calculation_weight_g ?? a.quantity),
        )
        .map(({ foodId }) => foodId),
    ),
  ].slice(0, 4);
}

// Turn past reviews into a scoring function reusable across candidate meals.
export function learnMealPreferences(reviews = []) {
  const recipes = new Map();
  const origins = new Map();
  const ingredients = new Map();
  let effort = 0;
  const add = (map, key, amount) => {
    if (key) map.set(key, (map.get(key) ?? 0) + amount);
  };
  // Every recent review contributes. Older feedback gradually has less influence.
  reviews.forEach((review, index) => {
    // A review at index 25 contributes half the weight of the first review.
    const weight = 1 / (1 + index / 25);
    // An effort complaint affects prep time without penalizing the cuisine.
    if (review.rating === "effort") {
      effort += weight;
      add(recipes, review.recipeId, -weight * 0.35);
      return;
    }
    const direction = review.rating === "like" ? weight : -weight;
    add(recipes, review.recipeId, direction);
    // A named ingredient narrows the feedback to that ingredient.
    const features = review.ingredient
      ? [review.ingredient]
      : review.ingredients;
    add(origins, review.origin, direction * (review.ingredient ? 0.12 : 0.34));
    for (const key of features ?? [])
      add(ingredients, key, direction * (review.ingredient ? 0.85 : 0.27));
  });
  // Limit how strongly repeated reviews can sway the ranking.
  const bounded = (value, limit) => limit * Math.tanh(value / limit);
  // Reuse the learned weights when comparing many candidate recipes.
  return (recipe, keys = mainIngredients(recipe)) => {
    const signals = [...keys].map((key) => ingredients.get(key) ?? 0);
    const flavor =
      signals.reduce((sum, value) => sum + value, 0) /
      Math.max(1, Math.sqrt(signals.length));
    const preference =
      bounded((recipes.get(recipe.id) ?? 0) * 2.1, 3.5) +
      bounded(origins.get(recipe.origin) ?? 0, 1.1) +
      bounded(flavor, 1.5);
    const time = Math.max(0, (recipe.minutes ?? recipe.time ?? 0) - 15);
    return -preference + Math.min(1.5, effort * 0.25) * Math.min(1, time / 40);
  };
}
