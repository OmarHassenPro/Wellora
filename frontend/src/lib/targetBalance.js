import { minimumDailyCalories } from "./core.js";

// Energy conversion factors translate between grams and calories in both directions.
const energy = { protein: 4, carbs: 4, fat: 9 };
const defaultShares = { protein: 0.25, carbs: 0.48, fat: 0.27 };
const macroKeys = Object.keys(energy);

// Allocate energy after honouring the edited field. Values are kept to a tenth of a gram.
export function balanceTargets(previous, field, value, proposal = previous) {
  const calories = field === "calories" ? value : previous.calories;
  if (
    !Number.isFinite(value) ||
    !Number.isFinite(calories) ||
    calories < minimumDailyCalories ||
    calories > 6000 ||
    (field !== "calories" &&
      (!Object.hasOwn(energy, field) || value < 0 || value > 1000))
  )
    throw new Error("Enter 1,200–6,000 kcal and up to 1,000 g per macro.");
  // Reserve energy for a fixed macro before allocating the remainder.
  let remaining = calories - (energy[field] || 0) * value;
  if (remaining < 0)
    throw new Error(
      "That macro alone exceeds the calorie target. Lower it or raise daily calories.",
    );
  const result = {
    calories,
    ...(field === "calories" ? {} : { [field]: value }),
  };
  // A calorie edit leaves all three macros available for redistribution.
  let open = macroKeys.filter((key) => key !== field);
  while (open.length) {
    let weights = open.map(
      // Compare energy shares because a gram of fat carries more energy than a gram of protein.
      (key) => Math.max(0, Number(proposal[key]) || 0) * energy[key],
    );
    // Use default proportions when the proposal supplies no usable weights.
    if (!weights.some(Boolean)) weights = open.map((key) => defaultShares[key]);
    const sum = weights.reduce((a, b) => a + b, 0);
    const shares = open.map(
      (key, i) => (remaining * weights[i]) / sum / energy[key],
    );
    // Cap one oversized allocation and redistribute its excess among the remaining macros.
    const capped = shares.findIndex((g) => g > 1000);
    if (capped < 0) {
      open.forEach((key, i) => {
        result[key] = Math.round(shares[i] * 10) / 10;
      });
      break;
    }
    // Fix this macro at its limit and redistribute the remaining calories on the next pass.
    const [key] = open.splice(capped, 1);
    result[key] = 1000;
    remaining -= 1000 * energy[key];
  }
  return result;
}
