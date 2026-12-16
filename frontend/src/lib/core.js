// Pure calculations are shared by every screen; amounts of money use integer millimes.
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ||
  `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const round = (n, digits = 0) =>
  Math.round((Number(n) || 0) * 10 ** digits) / 10 ** digits;
export function today() {
  // Use the same calendar boundary for members in different browser zones.
  return new Intl.DateTimeFormat("en-CA", {
    // Keep calendar keys aligned with Tunisian shopping days across browser time zones.
    timeZone: "Africa/Tunis",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
export const addDays = (date, n) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  // Discard the time portion after calendar arithmetic.
  return d.toISOString().slice(0, 10);
};
// Use a common week key to group plans, shopping lists and activity days.
export function weekStart(date = today()) {
  // Use UTC noon to avoid date rollover during calendar calculations.
  const d = new Date(`${date}T12:00:00Z`);
  return addDays(date, -((d.getUTCDay() + 6) % 7));
}
export const niceDate = (date, options = {}) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...options,
  });
// Count completed birthdays instead of dividing elapsed days by 365.
export function ageOn(birthDate, date = today()) {
  // A missing birth date must not produce an invalid age.
  if (!birthDate) return 0;
  const b = new Date(`${birthDate}T12:00:00Z`),
    d = new Date(`${date}T12:00:00Z`);
  if (
    !Number.isFinite(b.getTime()) ||
    b.toISOString().slice(0, 10) !== birthDate
  )
    return NaN;
  return (
    d.getUTCFullYear() -
    b.getUTCFullYear() -
    (d.getUTCMonth() < b.getUTCMonth() ||
    (d.getUTCMonth() === b.getUTCMonth() && d.getUTCDate() < b.getUTCDate())
      ? 1
      : 0)
  );
}
export function adultBirthDateLimit(date = today()) {
  const limit = new Date(`${date}T12:00:00Z`);
  // Remember the month before shifting the date.
  const month = limit.getUTCMonth();
  limit.setUTCFullYear(limit.getUTCFullYear() - 18);
  if (limit.getUTCMonth() !== month) limit.setUTCDate(0);
  return limit.toISOString().slice(0, 10);
}
// Amounts arrive in millimes, including budgets and package prices.
export function money(millimes = 0) {
  return `${(millimes / 1000).toLocaleString("en-GB", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} TND`;
}
export const toMillimes = (value) => Math.round(Number(value) * 1000);
export const nutrients = ["calories", "protein", "carbs", "fat"];
export const emptyNutrition = () => ({
  calories: 0,
  protein: 0,
  carbs: 0,
  fat: 0,
});
// Combine nutrition fields across records that already represent consumed portions.
export function sumNutrition(rows) {
  // Accumulate each nutrient independently across the selected rows.
  return rows.reduce((out, row) => {
    nutrients.forEach((k) => (out[k] += Number(row[k]) || 0));
    return out;
  }, emptyNutrition());
}
export function scaleNutrition(n, factor) {
  // Round each nutrient after scaling the original value.
  return Object.fromEntries(nutrients.map((k) => [k, round(n[k] * factor, 1)]));
}
// A recipe's serving count determines how much of each ingredient contributes.
export function recipeNutrition(recipe, foods, servings = 1) {
  // Scale existing nutrition directly when the recipe supplies it.
  if (recipe.nutrition) return scaleNutrition(recipe.nutrition, servings);
  const total = emptyNutrition();
  for (const ingredient of recipe.ingredients) {
    const food = foods.find((item) => item.id === ingredient.foodId);
    for (const nutrient of nutrients)
      total[nutrient] += (food.nutrition[nutrient] * ingredient.quantity) / 100;
  }
  return scaleNutrition(total, servings / recipe.servings);
}
export function recipeAllergens(recipe, foods) {
  if (recipe.knownAllergens) return recipe.knownAllergens;
  // Derive a unique allergen list when recipe metadata is missing.
  return [
    ...new Set(
      recipe.ingredients.flatMap(
        (i) => foods.find((f) => f.id === i.foodId)?.allergens || [],
      ),
    ),
  ];
}
export function isSafeRecipe(recipe, foods, allergies = []) {
  if (recipe.allergenUncertainty && allergies.length) return false;
  // A single matching allergen rules out the recipe.
  return !recipeAllergens(recipe, foods).some((a) =>
    allergies.map((v) => v.toLowerCase()).includes(a.toLowerCase()),
  );
}
export function periodKey(date, frequency) {
  // Monthly records share a year-month key.
  return frequency === "monthly" ? date.slice(0, 7) : weekStart(date);
}
export function currentStreak(logs, at = today()) {
  // Several meals on one date count as a single day of the streak.
  const days = new Set(logs.map((l) => l.date));
  // Allow a streak through yesterday when today has no logged meals yet.
  let date = days.has(at) ? at : addDays(at, -1),
    count = 0;
  while (days.has(date)) {
    count++;
    date = addDays(date, -1);
  }
  return count;
}
export function validateProfile(p) {
  const errors = {};
  // Reject whitespace-only names even when the field is present.
  if (!p.firstName?.trim()) errors.firstName = "Enter your first name.";
  if (!p.lastName?.trim()) errors.lastName = "Enter your last name.";
  if (
    !p.birthDate ||
    !Number.isFinite(ageOn(p.birthDate)) ||
    ageOn(p.birthDate) < 18
  )
    errors.birthDate = "Wellora is for adults aged 18 and over.";
  if (!["male", "female"].includes(p.sex))
    errors.sex = "Choose an option for energy estimates.";
  if (!(p.height >= 100 && p.height <= 250))
    errors.height = "Enter a height from 100 to 250 cm.";
  if (!(p.weight >= 35 && p.weight <= 350))
    errors.weight = "Enter a weight from 35 to 350 kg.";
  // Check the goal weight independently of the current measurement.
  if (!(p.targetWeight >= 35 && p.targetWeight <= 350))
    errors.targetWeight = "Enter a target from 35 to 350 kg.";
  if (!p.targetDate || p.targetDate < today())
    errors.targetDate = "Choose today or a future date.";
  if (p.goal === "loss" && Number(p.targetWeight) >= Number(p.weight))
    errors.targetWeight =
      "A weight-loss target must be below your current weight.";
  if (
    ["gain", "bulk"].includes(p.goal) &&
    Number(p.targetWeight) <= Number(p.weight)
  )
    errors.targetWeight =
      "A weight-gain target must be above your current weight.";
  if (!(p.budget >= 10 && p.budget <= 5000))
    errors.budget = "Enter a weekly budget from 10 to 5,000 TND.";
  // Require a store before estimating a basket.
  if (!p.stores?.length) errors.stores = "Select at least one store.";
  if (
    !Number.isInteger(Number(p.stepGoal)) ||
    p.stepGoal < 100 ||
    p.stepGoal > 100000
  )
    errors.stepGoal = "Enter a whole number from 100 to 100,000 steps.";
  if (
    p.checkinFrequency === "monthly" &&
    (!Number.isInteger(Number(p.monthlyDay)) ||
      p.monthlyDay < 1 ||
      p.monthlyDay > 28)
  )
    errors.monthlyDay = "Choose a day from 1 to 28.";
  return errors;
}
export const minimumDailyCalories = 1200;
// Validate manual edits independently of the automatic target calculation.
export function validateTargets(t) {
  return (
    t.calories >= minimumDailyCalories &&
    t.calories <= 6000 &&
    ["protein", "carbs", "fat"].every(
      (k) => Number.isFinite(Number(t[k])) && t[k] >= 0 && t[k] <= 1000,
    ) &&
    Math.abs(t.calories - (t.protein * 4 + t.carbs * 4 + t.fat * 9)) <=
      t.calories * 0.15
  );
}
export function estimateMaintenanceCalories(p) {
  const rmr =
    10 * p.weight +
    6.25 * p.height -
    5 * ageOn(p.birthDate) +
    (p.sex === "male" ? 5 : -161);
  const factors = {
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    active: 1.725,
  };
  // Scale resting energy by the selected activity factor.
  return rmr * (factors[p.activity] || 1.375);
}

// Compare edited targets against the profile's estimated needs.
export function calorieTargetFeedback(profile, calories) {
  if (!Number.isFinite(calories)) return null;
  if (calories < minimumDailyCalories) {
    return {
      kind: "low",
      title:
        calories <= 1000
          ? "This target is very low for most adults."
          : "This target is below Wellora’s minimum.",
      message:
        "Eating this little can be unsafe and make it difficult to get enough nutrients. Enter at least 1,200 kcal to continue. A clinician can help you choose a target that fits you.",
    };
  }
  const maintenance = profile ? estimateMaintenanceCalories(profile) : NaN;
  if (
    profile?.goal === "loss" &&
    Number.isFinite(maintenance) &&
    calories >= maintenance
  ) {
    // Flag a mismatch between the requested deficit and estimated maintenance.
    return {
      kind: "goal",
      title: "This calorie target is unlikely to support weight loss.",
      message: `Your estimated maintenance intake is about ${round(maintenance / 10) * 10} kcal per day at your usual activity level. Review your calorie target or choose a different goal.`,
    };
  }
  return null;
}

// Calories are a starting estimate, never a promise about weight on a target date.
export function estimateTargets(p) {
  // Apply the goal adjustment relative to maintenance calories.
  const delta =
    { loss: -300, maintenance: 0, gain: 200, bulk: 250 }[p.goal] || 0;
  const calories =
    round(
      Math.max(
        p.sex === "male" ? 1500 : 1200,
        estimateMaintenanceCalories(p) + delta,
      ) / 10,
    ) * 10;
  return {
    calories,
    // Convert the protein calorie share into grams.
    protein: round((calories * 0.25) / 4),
    carbs: round((calories * 0.45) / 4),
    fat: round((calories * 0.3) / 9),
  };
}
export const activityTypes = [
  { id: "walk", name: "Walking · moderate pace", emoji: "🚶", met: 3.8 },
  { id: "brisk", name: "Walking · brisk pace", emoji: "👟", met: 4.8 },
  { id: "stair", name: "Stair climbing · slow pace", emoji: "🚶", met: 4.5 },
  { id: "stretch", name: "Stretching · gentle", emoji: "🙆", met: 2.3 },
  { id: "run", name: "Running · 8 km/h", emoji: "🏃", met: 8.5 },
  { id: "cycle", name: "Cycling · easy pace", emoji: "🚲", met: 4 },
  { id: "strength", name: "Weights · general session", emoji: "🏋️", met: 3.5 },
  {
    id: "strength-hard",
    name: "Weights · vigorous session",
    emoji: "💪",
    met: 6,
  },
  { id: "yoga", name: "Yoga · Hatha", emoji: "🧘", met: 2.3 },
  { id: "swim", name: "Swimming · leisurely", emoji: "🏊", met: 6 },
  { id: "other", name: "Other activity", emoji: "👣" },
];
export function activityCalories(type, weight, minutes) {
  // Use the intensity attached to the activity type.
  const met = activityTypes.find((a) => a.id === type)?.met;
  if (
    !met ||
    !Number.isFinite(Number(weight)) ||
    !Number.isFinite(Number(minutes)) ||
    weight <= 0 ||
    minutes <= 0
  )
    return 0;
  // Subtract resting expenditure and convert minutes to hours.
  return round(((met - 1) * weight * minutes) / 60);
}
// A historical activity may need a different weight from today's check-in.
export function activityWeight(user, date, entryWeight) {
  if (Number(entryWeight) > 0) return Number(entryWeight);
  if (date >= today()) return Number(user.profile?.weight) || null;
  // Find a check-in relevant to the activity date.
  const latest = (user.progress || [])
    .filter((p) => p.date <= date && Number(p.weight) > 0)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return (
    Number(
      latest?.weight || user.profile?.startingWeight || user.profile?.weight,
    ) || null
  );
}
// A supplied stride can refine the distance inferred from the step count.
export function stepDistance(steps, height, stride) {
  // Prefer an explicit stride over the height estimate.
  return round((steps * (stride || (height / 100) * 0.413)) / 1000, 2);
}
export function buildShopping(
  plan,
  recipes,
  products,
  pantry,
  stores,
  policy,
  referenceDate = today(),
) {
  // Accumulate demand before rounding anything to whole packs.
  const required = {};
  plan.forEach((entry) => {
    const r = entry.snapshot || recipes.find((x) => x.id === entry.recipeId);
    if (!r) return;
    r.ingredients.forEach((i) => {
      required[i.foodId] =
        (required[i.foodId] || 0) + (i.quantity * entry.servings) / r.servings;
    });
  });
  const buildFor = (allowed) =>
    Object.entries(required).map(([foodId, amount]) => {
      const stock = pantry
        // Ignore stock that expires before the reference date.
        .filter(
          (p) =>
            p.foodId === foodId && (!p.expiry || p.expiry >= referenceDate),
        )
        // Sum stock across separate batches of the same food.
        .reduce((n, p) => n + Number(p.quantity), 0);
      const needed = Math.max(0, amount - stock);
      const candidates = products
        .filter(
          (p) =>
            p.foodId === foodId && p.enabled !== false && p.packageSize > 0,
        )
        .flatMap((product) =>
          Object.entries(product.prices)
            .filter(
              ([store, price]) =>
                allowed.includes(store) &&
                Number.isInteger(price) &&
                price >= 0,
            )
            .map(([store, unitPrice]) => ({
              product,
              store,
              unitPrice,
              // Summing fractional servings can put a mathematically exact package
              // boundary a few floating-point ulps above its integer.
              count: Math.ceil(
                needed / product.packageSize -
                  Number.EPSILON * (needed / product.packageSize) * 8,
              ),
            })),
        );
      candidates.sort(
        (a, b) =>
          a.count * a.unitPrice - b.count * b.unitPrice ||
          a.unitPrice - b.unitPrice,
      );
      // Keep unpriced ingredients visible instead of dropping them.
      if (!candidates.length)
        return {
          id: foodId,
          foodId,
          required: round(amount, 1),
          pantryUsed: Math.min(stock, amount),
          needed,
          missing: needed > 0,
          count: 0,
          unitPrice: 0,
          subtotal: 0,
        };
      const { product, store, unitPrice, count } = candidates[0];
      // Return the winning offer with the original food identity.
      return {
        id: foodId,
        foodId,
        productId: product.id,
        name: product.name,
        packageSize: product.packageSize,
        unit: product.unit,
        required: round(amount, 1),
        pantryUsed: round(Math.min(stock, amount), 1),
        needed: round(needed, 1),
        count,
        unitPrice,
        store,
        subtotal: count * unitPrice,
        purchased: false,
        actualCost: null,
      };
    });
  if (!stores.length) return [];
  // Allow mixed-store baskets to compare all eligible products together.
  if (policy !== "single") return buildFor(stores);
  const options = stores.map((s) => buildFor([s]));
  // Prefer fewer missing items before comparing total cost.
  options.sort(
    (a, b) =>
      a.filter((x) => x.missing).length - b.filter((x) => x.missing).length ||
      a.reduce((n, x) => n + x.subtotal, 0) -
        b.reduce((n, x) => n + x.subtotal, 0),
  );
  return options[0];
}
// Track purchased amounts separately from items still to buy.
export function shoppingTotals(items) {
  return {
    // Estimate from quoted quantities even before receipts exist.
    estimated: items.reduce(
      (n, i) => n + (i.count || 0) * (i.unitPrice || 0),
      0,
    ),
    actual: items
      // Only receipts contribute to actual spending.
      .filter((i) => i.purchased)
      // Fall back to the quoted cost only when the receipt lacks an amount.
      .reduce((n, i) => n + (i.actualCost ?? i.count * i.unitPrice), 0),
    purchased: items.filter((i) => i.purchased).length,
    missing: items.filter((i) => i.missing).length,
  };
}
export function profileSnapshot(p) {
  return {
    goal: p.goal,
    weight: p.weight,
    // Store the goal separately from the measured weight.
    targetWeight: p.targetWeight,
    targetDate: p.targetDate,
  };
}

// Consume stock once, oldest valid batch first. Never consume expired stock.
export function deductPantry(pantry, recipe, servings, date = today()) {
  const remaining = {};
  recipe.ingredients.forEach(
    (i) =>
      (remaining[i.foodId] =
        (remaining[i.foodId] || 0) + (i.quantity * servings) / recipe.servings),
  );
  const used = new Map();
  [...pantry]
    .sort((a, b) => (a.expiry || "9999").localeCompare(b.expiry || "9999"))
    .forEach((p) => {
      // Stock remains eligible through its stated expiry date.
      if (p.expiry && p.expiry < date) return;
      const quantity = Math.min(p.quantity, remaining[p.foodId] || 0);
      used.set(p.id, quantity);
      remaining[p.foodId] = (remaining[p.foodId] || 0) - quantity;
    });
  return pantry.map((p) => ({
    ...p,
    quantity: round(p.quantity - (used.get(p.id) || 0), 1),
  }));
}
