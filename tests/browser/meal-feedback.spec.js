import { expect, test } from "@playwright/test";
import { addDays, today, weekStart } from "../../frontend/src/lib/core.js";

test.use({ actionTimeout: 10000 });

test("Free members can review a meal, repair their week and inspect grocery quantities on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  const date = today();
  const nutrition = { calories: 300, protein: 12, carbs: 44, fat: 8 };
  const recipe = {
    id: "WEL-B-003",
    name: "Oat bowl",
    time: 10,
    servings: 1,
    nutrition,
    ingredients: [{ foodId: "oats", name: "Oats" }],
  };
  const entry = {
    id: "meal",
    date: addDays(weekStart(date), 6),
    slot: "Breakfast",
    servings: 1,
    snapshot: recipe,
    recipeId: recipe.id,
  };
  const log = {
    id: "log",
    date,
    slot: "Breakfast",
    servings: 1,
    name: recipe.name,
    nutrition,
    snapshot: recipe,
    recipeId: recipe.id,
  };
  let user = {
    id: "feedback-test",
    firstName: "Test",
    lastName: "Member",
    username: "meal-test",
    email: "meal@example.test",
    role: "user",
    onboarded: true,
    revision: 0,
    membership: { tier: "free" },
    profile: { stores: ["Monoprix"], allergies: [] },
    plan: [entry],
    logs: [log],
    planHistory: [],
    notifications: [],
    savedMeals: [],
    pantry: [],
    shoppingHistory: [],
    progress: [],
    goalHistory: [],
    targetHistory: [],
    progression: { stage: 0, points: 0, next: 1, awards: [] },
    shopping: {
      week: weekStart(date),
      budget: 30000,
      stores: ["Monoprix"],
      items: [
        {
          id: "oats",
          ingredientName: "Oats",
          name: "Oat pack",
          unit: "g",
          count: 1,
          needed: 40,
          required: 60,
          pantryUsed: 20,
          packageSize: 500,
          purchaseQuantity: 500,
          subtotal: 4400,
          mealUses: [
            {
              id: "another-meal",
              name: "Banana porridge",
              date: entry.date,
              slot: "Breakfast",
              required: 60,
              pantry: 20,
              purchased: 0,
              toBuy: 40,
            },
          ],
        },
      ],
      totals: { total: 4400, estimated: 4400, actual: 0, missing: [] },
    },
  };
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user } }),
  );
  await page.route("**/api/catalogue/recipes", (route) =>
    route.fulfill({
      json: { recipes: [recipe], foods: [], ingredientBases: [] },
    }),
  );
  await page.route("**/api/ai**", (route) =>
    route.fulfill({ status: 503, json: {} }),
  );
  await page.route("**/api/records/meal-review", (route) => {
    const body = route.request().postDataJSON();
    expect(body).toEqual({
      id: log.id,
      rating: "like",
      ingredient: "oats",
      revision: 0,
    });
    user = { ...user, revision: 1, mealReviews: [body] };
    return route.fulfill({ json: { user } });
  });
  await page.route("**/api/planner/repair/preview", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      id: entry.id,
      reason: "out",
    });
    return route.fulfill({
      json: {
        revision: 1,
        checkoutVersion: "a".repeat(64),
        changes: [
          {
            id: entry.id,
            date: entry.date,
            slot: entry.slot,
            before: recipe.name,
            after: null,
          },
        ],
        basketChanges: [],
        before: { total: 4400 },
        after: { total: 4400 },
        paid: 0,
      },
    });
  });
  await page.route("**/api/planner/repair", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      id: entry.id,
      reason: "out",
      revision: 1,
      checkoutVersion: "a".repeat(64),
    });
    user = { ...user, revision: 2, plan: [] };
    return route.fulfill({ json: { user } });
  });

  await page.goto("/food-log");
  await page.getByRole("button", { name: "Review Oat bowl" }).click();
  await page.getByRole("radio", { name: "I'd make it again" }).check();
  await page
    .getByLabel("Was there a particular ingredient?")
    .selectOption("oats");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(
    page.getByRole("button", { name: "Edit review for Oat bowl" }),
  ).toBeVisible();

  await page.goto("/planner");
  await expect(
    page.getByRole("link", { name: "Meal reviews guide your picks" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save my week" }).click();
  const repair = page.getByRole("dialog", { name: "Save my week" });
  await repair.getByLabel("What happened?").selectOption("out");
  await repair.getByRole("button", { name: "Preview changes" }).click();
  await expect(repair.getByText("Remove from plan")).toBeVisible();
  expect(
    await repair.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await repair.getByRole("button", { name: "Confirm changes" }).click();
  await expect(repair).toBeHidden();

  await page.goto("/shopping");
  await page.getByText("Which meals use this?").click();
  await expect(page.getByText("Banana porridge")).toBeVisible();
  await expect(page.getByText("20 g from pantry · 40 g to buy")).toBeVisible();
  await expect(page.getByText(/460 g left after these meals/)).toBeVisible();

  await page.goto("/progress");
  await page.getByRole("button", { name: "Browse badges" }).click();
  const collection = page.getByRole("dialog", {
    name: "Achievement collection",
  });
  await expect(collection.locator(".badge-art img")).toHaveCount(100);
  await collection.getByRole("button", { name: /First Good Bite/ }).click();
  const badge = page.getByRole("dialog", { name: "First Good Bite" });
  await expect
    .poll(() => badge.locator("img").evaluate((img) => img.naturalWidth))
    .toBeGreaterThan(100);
});
