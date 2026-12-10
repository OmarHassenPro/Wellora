import { expect, test } from "@playwright/test";
import { today } from "../../frontend/src/lib/core.js";

test("next meal skips logged dishes and every ingredient can be edited together", async ({
  page,
}) => {
  const login = await page.request.post("/api/auth/login", {
    data: { identifier: "amine", password: "12345678" },
  });
  expect(login.ok()).toBe(true);
  try {
    const { user } = await login.json();
    const catalogue = await (
      await page.request.get("/api/catalogue/recipes")
    ).json();
    const recipe = catalogue.recipes.find(
      (row) => !row.locked && row.ingredients?.length,
    );
    const date = today();
    const entry = {
      id: "up-next",
      date,
      slot: "Lunch",
      servings: 1,
      snapshot: recipe,
      recipeId: recipe.id,
    };
    const breakfast = { ...entry, id: "already-logged", slot: "Breakfast" };
    user.membership = { tier: "pro" };
    user.plan = [entry, breakfast];
    user.logs = [
      { id: "logged", date, planId: breakfast.id, nutrition: recipe.nutrition },
    ];
    await page.route("**/api/auth/session", (route) =>
      route.fulfill({ json: { user } }),
    );
    await page.route("**/api/catalogue/recipes", (route) =>
      route.fulfill({ json: catalogue }),
    );
    const ingredients = Array.from({ length: 9 }, (_, index) => ({
      ...recipe.ingredients[0],
      key: "test-" + index,
      removable: true,
      alternatives: [],
    }));
    await page.route("**/api/recipe-variations/*/options", (route) =>
      route.fulfill({ json: { ingredients } }),
    );
    await page.route("**/api/recipe-variations/preview", (route) => {
      const { edits } = route.request().postDataJSON();
      expect(edits).toEqual(
        ingredients.map((row, index) => ({ index, key: row.key, scale: 0.5 })),
      );
      return route.fulfill({
        status: 422,
        json: { error: "Fixture preview checked." },
      });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/today");
    const upcoming = page.getByRole("region", { name: "Next planned meal" });
    await expect(upcoming).toContainText("Today · Lunch");
    await expect(
      upcoming.getByRole("heading", { name: recipe.name }),
    ).toBeVisible();
    await expect(
      upcoming.getByRole("button", { name: "Start cooking" }),
    ).toBeInViewport();
    await page.locator(".journal-recipe").first().click();
    await page
      .getByRole("button", { name: "Customize with AI", exact: true })
      .click();
    const editor = page.getByRole("dialog", { name: "Customize with AI" });
    await expect(editor.getByRole("combobox")).toHaveCount(9);
    for (const select of await editor.getByRole("combobox").all())
      await select.selectOption("half");
    const submitted = page.waitForResponse((res) =>
      res.url().endsWith("/recipe-variations/preview"),
    );
    await editor.getByRole("button", { name: "Check changes" }).click();
    expect((await submitted).status()).toBe(422);
  } finally {
    await page.request.post("/api/auth/logout", { data: {} });
  }
});
