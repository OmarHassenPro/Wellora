import { expect, test } from "@playwright/test";

test("weekly menu can jump days, inspect a dish, swap and reprice a serving before saving", async ({
  page,
}) => {
  test.setTimeout(100_000);
  const login = await page.request.post("/api/auth/login", {
    data: { identifier: "amine", password: "12345678" },
  });
  expect(login.status()).toBe(200);
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/planner");
    await page.getByRole("button", { name: "Generate week" }).click();
    await page
      .getByRole("dialog")
      .getByLabel("Budget for this week (TND)")
      .fill("1500");
    const quote = page.waitForResponse("**/api/planner/preview");
    await page.getByRole("button", { name: "Preview plan" }).click();
    const initial = await (await quote).json();
    expect(initial.entries).toHaveLength(21);
    const menu = page.getByRole("dialog", { name: "Your weekly menu" });
    await expect(menu).toBeVisible();
    await expect(menu.getByText("Estimated weekly checkout")).toBeVisible();
    await expect(menu.getByText("Daily average per person")).toBeVisible();
    const friday = menu.getByRole("button", { name: "Jump to Friday" });
    await friday.click();
    await expect(friday).toHaveAttribute("aria-pressed", "true");
    const day = menu.getByRole("region", { name: "Friday", exact: true });
    await expect(day.getByRole("heading", { name: "Friday" })).toBeInViewport();
    const firstMeal = day.getByRole("article").first();
    const flag = await firstMeal.locator(".recipe-image-flag").boundingBox();
    expect(flag?.width).toBeLessThan(48);
    await expect(firstMeal.locator(".recipe-artwork")).toBeVisible();
    await firstMeal.getByRole("button", { name: /^View / }).click();
    const recipe = page
      .getByRole("dialog")
      .filter({ has: page.getByText("The story behind the dish") });
    await expect(recipe).toBeVisible();
    await recipe.getByRole("button", { name: "Close", exact: true }).click();
    await expect(menu).toBeVisible();
    await firstMeal.getByText("Meal options").click();
    const swapResponse = page.waitForResponse("**/api/planner/preview");
    await firstMeal.getByRole("button", { name: /Replace breakfast/ }).click();
    const swapped = await (await swapResponse).json();
    const index = initial.picks.findIndex(
      (pick) =>
        pick.date === initial.entries[12].date && pick.slot === "Breakfast",
    );
    expect(swapped.picks[index].recipeId).not.toBe(
      initial.picks[index].recipeId,
    );
    expect(
      swapped.picks.filter(
        (pick, i) => pick.recipeId !== initial.picks[i].recipeId,
      ),
    ).toHaveLength(1);
    await firstMeal.getByText("Meal options").click();
    await firstMeal.getByLabel("Servings").fill("3");
    const portionResponse = page.waitForResponse("**/api/planner/preview");
    await firstMeal
      .getByRole("button", { name: "Update", exact: true })
      .click();
    const updated = await (await portionResponse).json();
    expect(updated.picks[index].servings).toBe(3);
    expect(updated.picks.map(({ recipeId }) => recipeId)).toEqual(
      swapped.picks.map(({ recipeId }) => recipeId),
    );
    await expect(firstMeal.getByText(/3 servings/)).toBeVisible();
    await expect(
      menu.getByRole("button", { name: "Save plan and shopping list" }),
    ).toBeInViewport();
    await page.setViewportSize({ width: 1366, height: 900 });
    await expect(menu).toBeVisible();
    await expect(
      menu.getByRole("button", { name: "Save plan and shopping list" }),
    ).toBeInViewport();
    await menu.getByRole("button", { name: "Close", exact: true }).click();
    await expect(menu).toHaveCount(0);
    const session = await page.request.get("/api/auth/session");
    expect((await session.json()).user.revision).toBe(initial.revision);
  } finally {
    await page.request.post("/api/auth/logout");
  }
});
