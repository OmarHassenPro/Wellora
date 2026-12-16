import { round } from "../../../frontend/src/lib/core.js";

// Normalize stock and recipe demand to the same measurement scale.
export const normalUnit = (unit) => ({ kg: "g", l: "ml" })[unit] || unit;
export const normalQuantity = (value, unit) =>
  value === null ? null : value * (["kg", "l"].includes(unit) ? 1000 : 1);

// Work with a separate pool while simulating a shopping list.
export function stockPool(pantry) {
  // Use the earliest expiry first and leave undated batches for last.
  return pantry
    .map((stock) => ({
      ...stock,
      // Convert the stock amount once before matching it to recipe quantities.
      available: normalQuantity(stock.quantity, stock.unit),
    }))
    .sort((a, b) => (a.expiry || "9999").localeCompare(b.expiry || "9999"));
}

// Consume available batches against one requirement and track the uncovered amount.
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
    // Take only the quantity still needed from this batch.
    const used = Math.min(remaining, batch.available);
    remaining -= used;
    // Reserve this amount so later meals can't reuse it.
    batch.available -= used;
    // Ignore tiny rounding errors that would create a shopping item.
    if (remaining < 1e-7) return 0;
  }
  // The remainder is the amount still needed after using eligible batches.
  return remaining;
}

// Scale ingredient demand by the servings actually being logged.
export function deductRecipe(pantry, recipe, servings, date) {
  const pool = stockPool(pantry);
  // List any measured ingredients the pantry could not cover.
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
  // Read the remaining quantity by batch ID when rebuilding the pantry.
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
  // Return any shortage alongside the updated stock for the caller to handle.
  return { pantry: remaining, uncovered };
}
