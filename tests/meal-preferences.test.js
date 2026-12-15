import { test } from "node:test";
import assert from "node:assert/strict";
import {
  learnMealPreferences,
  mainIngredients,
} from "../backend/services/planning/meal-preferences.js";

const recipe = (id, origin, minutes, ...foods) => ({
  id,
  origin,
  minutes,
  ingredients: foods.map((foodId, index) => ({ foodId, quantity: 40 - index })),
});

test("meal reviews transfer ingredient and cuisine preferences to unfamiliar recipes", () => {
  const familiar = recipe(
    "soup",
    "Tunisia",
    25,
    "olive_oil",
    "lentils",
    "onions",
    "lentils",
  );
  assert.deepEqual(mainIngredients(familiar), ["lentils", "onions"]);
  const learnt = learnMealPreferences([
    {
      recipeId: familiar.id,
      origin: familiar.origin,
      rating: "like",
      ingredients: mainIngredients(familiar),
    },
    {
      recipeId: "fish",
      origin: "Portugal",
      rating: "dislike",
      ingredient: "sardine",
    },
  ]);
  assert.ok(learnt(familiar) < learnt(recipe("new", "Tunisia", 25, "lentils")));
  assert.ok(
    learnt(recipe("new", "Tunisia", 25, "lentils")) <
      learnt(recipe("new", "Peru", 25, "lentils")),
  );
  assert.ok(
    learnt(recipe("new", "Peru", 25, "sardine")) >
      learnt(recipe("new", "Peru", 25, "lentils")),
  );
});

test("effort feedback favours faster cooking without penalizing related ingredients", () => {
  const learn = learnMealPreferences([{ recipeId: "roast", rating: "effort" }]);
  assert.equal(learn(recipe("salad", "Italy", 10, "onions")), 0);
  assert.ok(learn(recipe("stew", "Italy", 45, "onions")) > 0);
  assert.ok(
    learn(recipe("roast", "Italy", 45, "onions")) >
      learn(recipe("stew", "Italy", 45, "onions")),
  );
});
