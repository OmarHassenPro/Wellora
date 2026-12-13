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
    user.profile.stepGoal = 8000;
    user.stepLogs = [{ date, steps: 6240 }];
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
    await page.route("**/api/planner/entry/skip", (route) => {
      const { id, skipped } = route.request().postDataJSON();
      expect(id).toBe(entry.id);
      entry.skipped = skipped;
      user.revision++;
      return route.fulfill({ json: { user } });
    });
    await page.goto("/today");
    const upcoming = page.getByRole("region", { name: "Next planned meal" });
    await expect(upcoming).toContainText("Today · Lunch");
    await expect(
      upcoming.getByRole("heading", { name: recipe.name }),
    ).toBeVisible();
    await expect(
      upcoming.getByRole("button", { name: "Start cooking" }),
    ).toBeInViewport();
    await checkDashboard(page, upcoming);
    await upcoming.getByRole("button", { name: "Start cooking" }).click();
    const cookArt = page.locator(".cook-pro-art img");
    await expect(cookArt).toBeVisible();
    expect((await cookArt.boundingBox()).width).toBeLessThan(80);
    await page.keyboard.press("Escape");
    await upcoming
      .getByRole("button", { name: "Skip meal", exact: true })
      .click();
    await expect(upcoming).toContainText("What’s on the menu next?");
    await page.getByRole("button", { name: "Restore meal" }).click();
    await expect(upcoming).toContainText("Today · Lunch");
    await page.locator(".journal-recipe").first().click();
    await page
      .getByRole("button", { name: "Customize with AI", exact: true })
      .click();
    const editor = page.getByRole("dialog", { name: "Customize with AI" });
    await expect(editor.getByRole("combobox")).toHaveCount(9);
    const editorArt = editor.locator(".recipe-editor-heading img");
    await expect(editorArt).toBeVisible();
    expect((await editorArt.boundingBox()).width).toBeLessThan(90);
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

async function checkDashboard(page, upcoming) {
  await page.evaluate(() => document.fonts.ready);
  const original = page.viewportSize();
  for (const width of [320, 390, 790, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(upcoming.getByRole("link", { name: "Meal planner" })).toBeVisible();
    const positions = await upcoming.getByRole("button").evaluateAll((buttons) =>
      buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
    );
    expect(positions).toHaveLength(3);
    expect(new Set(positions).size).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.setViewportSize(original);
  const movement = page.locator(".journal-movement");
  await expect(movement).toContainText("1,760 left");
  await movement.getByRole("button", { name: "Activity", exact: true }).click();
  await expect(movement).toContainText("active minutes");
  await expect(movement).not.toContainText("1,760 left");
  const days = page.getByRole("group", { name: "Select a journal day" });
  await days.getByRole("button").first().click();
  await expect(upcoming).toHaveCount(0);
  await days.locator('[aria-current="date"]').click();
  await expect(upcoming).toBeVisible();
}
