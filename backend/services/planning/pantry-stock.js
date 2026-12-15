import { round } from "../../../frontend/src/lib/core.js";

export const normalUnit = (unit) => ({ kg: "g", l: "ml" })[unit] || unit;
export const normalQuantity = (value, unit) =>
  value === null ? null : value * (["kg", "l"].includes(unit) ? 1000 : 1);

export function stockPool(pantry) {
  // Use the earliest expiry first and leave undated batches for last.
  return pantry
    .map((stock) => ({
      ...stock,
      available: normalQuantity(stock.quantity, stock.unit),
    }))
    .sort((a, b) => (a.expiry || "9999").localeCompare(b.expiry || "9999"));
}

export function useStock(pool, ingredient, amount, date) {
  let remaining = amount;
  for (const batch of pool) {
    if (
      batch.foodId !== ingredient.foodId ||
      batch.key !== ingredient.key ||
      normalUnit(batch.unit) !== ingredient.unit ||
      (batch.expiry && batch.expiry < date)
    )
      continue;
    const used = Math.min(remaining, batch.available);
    remaining -= used;
    // Reserve this amount so later meals can't reuse it.
    batch.available -= used;
    // Ignore tiny rounding errors that would create a shopping item.
    if (remaining < 1e-7) return 0;
  }
  return remaining;
}

export function deductRecipe(pantry, recipe, servings, date) {
  const pool = stockPool(pantry);
  const uncovered = recipe.ingredients.flatMap((part) => {
    const quantity = useStock(
      pool,
      part,
      (part.quantity * servings) / recipe.servings,
      date,
    );
    return quantity > 0
      ? [{ key: part.key, foodId: part.foodId, unit: part.unit, quantity }]
      : [];
  });
  const stock = new Map(pool.map((entry) => [entry.id, entry.available]));
  // Convert the remaining stock back to each batch's original unit.
  const remaining = pantry
    .map((entry) => ({
      ...entry,
      quantity: round(
        stock.get(entry.id) / (["kg", "l"].includes(entry.unit) ? 1000 : 1),
        4,
      ),
    }))
    .filter((entry) => entry.quantity > 0);
  return { pantry: remaining, uncovered };
}
