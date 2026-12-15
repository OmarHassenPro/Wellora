import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { recipeTier } from "../backend/services/recipes/recipe-access.js";
import recipes from "../database/data/recipes/international-expansion.json" with { type: "json" };

test("the international collection adds 37 Free and 117 Pro recipes with matching artwork", () => {
  assert.equal(recipes.length, 154);
  assert.equal(
    recipes.filter((row) => recipeTier(row.recipe_id) === "free").length,
    37,
  );
  assert.equal(new Set(recipes.map((row) => row.recipe_id)).size, 154);
  assert.equal(new Set(recipes.map((row) => row.name)).size, 154);
  assert.ok(
    new Set(recipes.map((row) => row.country_of_origin.country)).size >= 25,
  );
  for (const recipe of recipes) {
    const artwork = new URL(
      `../frontend/public/recipes/${recipe.recipe_id}.webp`,
      import.meta.url,
    );
    assert.ok(existsSync(artwork), recipe.recipe_id);
    const flag = Array.from(recipe.country_of_origin.flag_emoji, (item) =>
      String.fromCharCode(item.codePointAt(0) - 127365),
    ).join("");
    assert.ok(
      existsSync(
        new URL(`../frontend/public/flags/${flag}.png`, import.meta.url),
      ),
      flag,
    );
    assert.ok(recipe.instructions.length >= 2, recipe.recipe_id);
    assert.ok(
      recipe.ingredients.every(
        (part) => part.nutrition_calculation_weight_g > 0,
      ),
      recipe.recipe_id,
    );
    assert.ok(recipe.nutrition_per_serving.calories_kcal > 0, recipe.recipe_id);
  }
});
