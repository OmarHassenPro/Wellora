import test from "node:test";
import assert from "node:assert/strict";
import {
  ageOn,
  adultBirthDateLimit,
  validateProfile,
  addDays,
  today,
  weekStart,
  periodKey,
  currentStreak,
  recipeNutrition,
  isSafeRecipe,
  toMillimes,
  money,
  buildShopping,
  shoppingTotals,
  deductPantry,
  activityCalories,
  activityWeight,
  stepDistance,
  validateTargets,
  estimateTargets,
} from "../frontend/src/lib/core.js";
const foods = [
  {
    id: "oats",
    allergens: ["Gluten"],
    nutrition: { calories: 400, protein: 10, carbs: 60, fat: 10 },
  },
];
const recipe = {
  id: "porridge",
  servings: 2,
  ingredients: [{ foodId: "oats", quantity: 300 }],
};
const plan = [{ recipeId: "porridge", servings: 4 }];
const products = [
  {
    id: "small",
    name: "Oats",
    foodId: "oats",
    packageSize: 250,
    unit: "g",
    prices: { Carrefour: 2000, Monoprix: 2500 },
  },
];
test("18+ gate checks exact birthday, not just year", () => {
  assert.equal(ageOn("2008-11-07", "2026-11-06"), 17);
  assert.equal(ageOn("2008-11-06", "2026-11-06"), 18);
});
test("profile entry enforces the same adult boundary as the calendar", () => {
  const limit = adultBirthDateLimit();
  const profile = { birthDate: limit, sex: "female", stepGoal: 7100 };
  assert.equal(validateProfile(profile).birthDate, undefined);
  assert.ok(
    validateProfile({ ...profile, birthDate: addDays(limit, 1) }).birthDate,
  );
  assert.ok(validateProfile({ ...profile, birthDate: "2000-02-31" }).birthDate);
  assert.equal(adultBirthDateLimit("2024-02-29"), "2006-02-28");
  assert.ok(validateProfile({ ...profile, sex: "", stepGoal: 2000.5 }).sex);
  assert.ok(validateProfile({ ...profile, stepGoal: 2000.5 }).stepGoal);
});
test("week and month keys cross year boundaries correctly", () => {
  assert.equal(weekStart("2027-01-01"), "2026-12-28");
  assert.equal(periodKey("2027-01-01", "monthly"), "2027-01");
});
test("food streak allows yesterday and ignores duplicate meals", () => {
  assert.equal(
    currentStreak(
      [{ date: "2026-11-05" }, { date: "2026-11-05" }, { date: "2026-11-04" }],
      "2026-11-06",
    ),
    2,
  );
  assert.equal(currentStreak([{ date: "2026-11-03" }], "2026-11-06"), 0);
});
test("recipe portions scale the total recipe by servings", () => {
  assert.deepEqual(recipeNutrition(recipe, foods, 2), {
    calories: 1200,
    protein: 30,
    carbs: 180,
    fat: 30,
  });
});
test("recipe nutrients are rounded after the full portion is calculated", () => {
  const small = {
    servings: 1,
    ingredients: [
      { foodId: "oats", quantity: 0.4 },
      { foodId: "oats", quantity: 0.4 },
    ],
  };
  assert.equal(recipeNutrition(small, foods).protein, 0.1);
});
test("allergy matching is case insensitive", () => {
  assert.equal(isSafeRecipe(recipe, foods, ["gluten"]), false);
  assert.equal(isSafeRecipe(recipe, foods, ["Milk"]), true);
});
test("TND uses millimes without floating point basket totals", () => {
  assert.equal(toMillimes(1.005), 1005);
  assert.equal(money(1005), "1.005 TND");
});
test("shopping deducts valid pantry, rounds whole packages, excludes expired stock", () => {
  const pantry = [
    { foodId: "oats", quantity: 150, expiry: "2026-11-09" },
    { foodId: "oats", quantity: 500, expiry: "2026-11-01" },
  ];
  const [item] = buildShopping(
    plan,
    [recipe],
    products,
    pantry,
    ["Carrefour", "Monoprix"],
    "multiple",
    "2026-11-06",
  );
  assert.equal(item.needed, 450);
  assert.equal(item.count, 2);
  assert.equal(item.subtotal, 4000);
  assert.equal(item.store, "Carrefour");
});
test("package choice compares actual basket cost across products", () => {
  const large = {
    ...products[0],
    id: "large",
    packageSize: 1000,
    prices: { Carrefour: 3500 },
  };
  const [item] = buildShopping(
    plan,
    [recipe],
    [...products, large],
    [],
    ["Carrefour"],
    "single",
  );
  assert.equal(item.productId, "large");
  assert.equal(item.subtotal, 3500);
});
test("fractional servings at an exact package boundary use one package", () => {
  const r = {
    id: "r",
    servings: 1,
    ingredients: [{ foodId: "oats", quantity: 5.5 }],
  };
  const p = { ...products[0], packageSize: 16.5 };
  const planned = Array.from({ length: 10 }, () => ({
    snapshot: r,
    servings: 0.3,
  }));
  const [item] = buildShopping(planned, [], [p], [], ["Carrefour"], "single");
  assert.equal(item.count, 1);
});
test("single-store and multi-store policies choose different valid baskets", () => {
  const r = {
    id: "r",
    servings: 1,
    ingredients: [
      { foodId: "a", quantity: 100 },
      { foodId: "b", quantity: 100 },
    ],
  };
  const ps = [
    {
      id: "a",
      foodId: "a",
      packageSize: 100,
      prices: { Carrefour: 1000, Monoprix: 5000 },
    },
    {
      id: "b",
      foodId: "b",
      packageSize: 100,
      prices: { Carrefour: 4000, Monoprix: 1000 },
    },
  ];
  const multi = buildShopping(
    [{ snapshot: r, servings: 1 }],
    [],
    ps,
    [],
    ["Carrefour", "Monoprix"],
    "multiple",
  );
  const single = buildShopping(
    [{ snapshot: r, servings: 1 }],
    [],
    ps,
    [],
    ["Carrefour", "Monoprix"],
    "single",
  );
  assert.equal(shoppingTotals(multi).estimated, 2000);
  assert.equal(shoppingTotals(single).estimated, 5000);
  assert.equal(new Set(single.map((x) => x.store)).size, 1);
});
test("missing catalogue data is flagged, not invented", () => {
  const [item] = buildShopping(plan, [recipe], [], [], ["Carrefour"], "single");
  assert.equal(item.missing, true);
  assert.equal(shoppingTotals([item]).missing, 1);
});
test("actual spending is distinct from estimates", () => {
  assert.deepEqual(
    shoppingTotals([
      { count: 2, unitPrice: 1500, purchased: true, actualCost: 2800 },
      { count: 1, unitPrice: 1000, purchased: false },
    ]),
    { estimated: 4000, actual: 2800, purchased: 1, missing: 0 },
  );
});
test("pantry consumption spans batches once and ignores expired batches", () => {
  const pantry = [
    { id: "1", foodId: "oats", quantity: 100, expiry: "2026-12-01" },
    { id: "2", foodId: "oats", quantity: 100, expiry: "" },
    { id: "3", foodId: "oats", quantity: 100, expiry: "2026-01-01" },
  ];
  const out = deductPantry(pantry, recipe, 1, "2026-11-06");
  assert.deepEqual(
    out.map((x) => x.quantity),
    [0, 50, 100],
  );
  assert.equal(pantry[0].quantity, 100);
});
test("movement calories subtract resting energy and use duration and weight", () => {
  assert.equal(activityCalories("walk", 80, 30), 112);
  assert.equal(activityCalories("walk", 80, 60), 224);
  assert.equal(activityCalories("unknown", 80, 30), 0);
  assert.equal(stepDistance(10000, 180), 7.43);
});
test("activity estimates keep the saved weight on edits and use past check-ins for new logs", () => {
  const user = {
    profile: { startingWeight: 89, weight: 79 },
    progress: [
      { date: "2020-03-12", weight: 84 },
      { date: "2020-03-01", weight: 85 },
      { date: "2020-03-13", weight: 83 },
    ],
  };
  assert.equal(activityWeight(user, "2020-03-12"), 84);
  assert.equal(activityWeight(user, "2020-03-12", 81), 81);
  assert.equal(activityWeight(user, "2020-02-01"), 89);
  assert.equal(activityWeight(user, today()), 79);
  assert.equal(activityWeight({ profile: null, progress: [] }, today()), null);
  assert.equal(activityCalories("walk", Infinity, 30), 0);
});
test("targets reject implausible macro totals and estimates stay consistent", () => {
  assert.equal(
    validateTargets({ calories: 2200, protein: 138, carbs: 248, fat: 73 }),
    true,
  );
  assert.equal(
    validateTargets({ calories: 2200, protein: 0, carbs: 0, fat: 0 }),
    false,
  );
  assert.equal(
    validateTargets({ calories: 1100, protein: 100, carbs: 100, fat: 30 }),
    false,
  );
  const t = estimateTargets({
    weight: 80,
    height: 180,
    birthDate: "2000-01-01",
    sex: "male",
    goal: "maintenance",
    activity: "light",
  });
  assert.equal(validateTargets(t), true);
});
