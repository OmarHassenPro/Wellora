import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { recipeTier, hasRecipeAccess } from "../backend/recipe-access.js";
import { kitchenFits, applianceName } from "../frontend/src/data/kitchen.js";
import { balanceTargets } from "../frontend/src/lib/targetBalance.js";
import { recipeCheckout } from "../backend/prices.js";
import notes from "../database/data/recipes/kitchen-notes.json" with { type: "json" };
import added from "../database/data/recipes/kitchen-collection.json" with { type: "json" };

test("all 300 dishes have a picture, kitchen requirements, a distinct fact and stable membership", () => {
  const items = {
    ...notes,
    ...Object.fromEntries(
      added.map((r) => [
        r.recipe_id,
        { fact: r.fun_fact, equipment: r.kitchen_requirements },
      ]),
    ),
  };
  assert.equal(added.length, 19);
  assert.equal(Object.keys(items).length, 300);
  assert.equal(
    Object.keys(items).filter((id) => recipeTier(id) === "free").length,
    100,
  );
  assert.equal(new Set(Object.values(items).map((v) => v.fact)).size, 300);
  for (const [id, item] of Object.entries(items)) {
    assert.ok(
      item.fact.length > 25 &&
        item.equipment.every(
          (group) => group.length && group.every((x) => applianceName[x]),
        ),
      id,
    );
    assert.ok(
      existsSync(
        new URL(
          id === "WEL-D-053"
            ? "../frontend/public/editorial/couscous.webp"
            : `../frontend/public/recipes/${id}.webp`,
          import.meta.url,
        ),
      ),
      id,
    );
    assert.equal(
      hasRecipeAccess({ role: "user" }, id),
      recipeTier(id) === "free",
    );
    assert.ok(
      hasRecipeAccess({ role: "user", subscription: { id: "lifetime" } }, id),
    );
  }
});
test("kitchen selection distinguishes no appliances, missing older inventories, and alternatives", () => {
  const groups = [["oven"], ["stove", "kettle"]];
  assert.equal(kitchenFits(groups, []), false);
  assert.equal(kitchenFits(groups, undefined), true);
  assert.equal(kitchenFits(groups, ["oven", "kettle"]), true);
  assert.equal(kitchenFits(groups, ["oven"]), false);
  assert.equal(kitchenFits([], []), true);
});
test("profile edits hold the edited target and reconcile energy including zero and impossible inputs", () => {
  const before = { calories: 2000, protein: 100, carbs: 220, fat: 80 };
  for (const [field, value] of [
    ["calories", 2400],
    ["protein", 150],
    ["carbs", 0],
    ["fat", 75],
  ]) {
    const t = balanceTargets(before, field, value);
    assert.equal(t[field], value);
    if (field !== "calories") assert.equal(t.calories, 2000);
    assert.ok(
      Math.abs(t.protein * 4 + t.carbs * 4 + t.fat * 9 - t.calories) < 1,
    );
  }
  assert.throws(() => balanceTargets(before, "fat", 400), /exceeds/);
});
test("catalogue checkout rounds combined quantities and leaves unavailable store quotes unknown", () => {
  const part = { key: "oats", quantity: 260, unit: "g" };
  const prices = new Map([
    [
      "oats",
      [
        {
          unit: "g",
          packageSize: 500,
          unitPrice: 3450,
          store: "Carrefour",
          productId: "oats",
        },
      ],
    ],
  ]);
  assert.equal(
    recipeCheckout({ ingredients: [part, part] }, prices, ["Carrefour"]),
    6900,
  );
  assert.equal(
    recipeCheckout({ ingredients: [part] }, prices, ["Monoprix"]),
    null,
  );
});
