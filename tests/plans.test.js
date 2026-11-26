import { test } from "node:test";
import assert from "node:assert/strict";
import { foods, recipes, products } from "../frontend/src/data/catalog.js";
import { addDays, weekStart, today, shoppingTotals } from "../frontend/src/lib/core.js";
import {
  fitsProfile,
  listFromPlan,
  revisePlan,
  reviseTargetPlan,
} from "../frontend/src/lib/plans.js";

const date = today(),
  week = weekStart(date);
const catalog = { recipes, products };
const snack = recipes.find((recipe) => recipe.id === "apple-snack");
const base = {
  profile: {
    stores: ["Carrefour", "Monoprix"],
    storePolicy: "multiple",
    budget: 100,
  },
  targets: { calories: 2000, protein: 100, carbs: 250, fat: 56 },
  plan: [],
  planHistory: [],
  logs: [],
  targetHistory: [],
  pantry: [],
};
const planned = {
  id: "snack",
  recipeId: snack.id,
  snapshot: snack,
  slot: "Snack",
  servings: 1,
  date,
};

test("manual planning honours allergens, diets and ingredient dislikes", () => {
  assert.equal(fitsProfile(snack, foods, { diet: "Vegan" }), true);
  assert.equal(fitsProfile(snack, foods, { allergies: ["Tree nuts"] }), false);
  assert.equal(fitsProfile(snack, foods, { dislikes: "apples, milk" }), false);
  assert.equal(
    fitsProfile(
      recipes.find((r) => r.id === "couscous-bowl"),
      foods,
      { diet: "Pescatarian" },
    ),
    false,
  );
  assert.equal(
    fitsProfile(
      recipes.find((r) => r.id === "ojja"),
      foods,
      { diet: "Vegan" },
    ),
    false,
  );
});

test("serving edits recalculate package quantities and preserve both snapshots", () => {
  const first = revisePlan(base, catalog, planned, "Add snack");
  const second = revisePlan(
    first,
    catalog,
    { ...planned, servings: 8 },
    "Change snack",
  );
  assert.equal(second.planHistory[0].entries[0].servings, 1);
  assert.equal(
    second.shoppingHistory[0].items.find((item) => item.foodId === "apple")
      .count,
    1,
  );
  assert.equal(
    second.shopping.items.find((item) => item.foodId === "apple").count,
    2,
  );
  assert.equal(second.shopping.budget, 100000);
});

test("refresh retains receipts, manual items and actual spending without buying the same package twice", () => {
  const first = revisePlan(base, catalog, planned, "Add snack");
  const custom = {
    id: "water",
    custom: true,
    purchased: false,
    count: 1,
    unitPrice: 1100,
  };
  const bought = {
    ...first.shopping.items.find((item) => item.foodId === "apple"),
    purchased: true,
    actualCost: 2999,
    actualCount: 1,
    addedToPantry: false,
  };
  const user = {
    ...first,
    shopping: { ...first.shopping, items: [bought, custom] },
  };
  const full = listFromPlan(
    user,
    catalog,
    week,
    user.profile.stores,
    "multiple",
  );
  assert.equal(full.items.filter((row) => row.foodId === "apple").length, 1);
  assert.equal(shoppingTotals(full.items).actual, 2999);
  assert.ok(full.items.includes(custom));
  const more = revisePlan(
    user,
    catalog,
    { ...planned, servings: 8 },
    "Change snack",
  );
  const apples = more.shopping.items.filter((row) => row.foodId === "apple");
  assert.equal(apples.length, 2);
  assert.equal(new Set(apples.map((row) => row.id)).size, 2);
  assert.equal(apples.find((row) => !row.purchased).count, 1);
});

test("target revisions scale only pending portions and retain the previous plan", () => {
  const first = revisePlan(base, catalog, planned, "Add snack");
  const past = { ...planned, id: "past", date: addDays(date, -1) };
  const done = { ...planned, id: "done" };
  const revised = reviseTargetPlan(
    {
      ...first,
      targets: { ...base.targets, calories: 2400 },
      targetHistory: [{ id: "revision" }],
      plan: [past, done, planned],
      logs: [{ id: "log", planId: "done" }],
    },
    catalog,
    base.targets,
  );
  assert.equal(revised.plan[0], past);
  assert.equal(revised.plan[1], done);
  assert.equal(revised.plan[2].servings, 1.2);
  assert.equal(revised.plan[2].targetRevisionId, "revision");
  assert.equal(revised.planHistory[0].entries[2].servings, 1);
});
