import { expect, test } from "@playwright/test";

test("tree previews and replay preserve the saved stage and respect reduced motion", async ({
  page,
}) => {
  const user = {
    id: "tree-fixture",
    firstName: "Tree",
    lastName: "Fixture",
    role: "user",
    revision: 0,
    progress: [],
    notifications: [],
    membership: { tier: "free" },
    progression: { stage: 5, points: 16, next: 20, awards: [] },
  };
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user } }),
  );
  await page.route("**/api/catalogue/recipes", (route) =>
    route.fulfill({
      json: { recipes: [], foods: [], ingredientBases: [] },
    }),
  );
  await page.goto("/progress");
  const garden = page.locator(".tree-panel");
  const current = garden.locator(".tree-art");
  await expect(
    garden.getByRole("heading", { name: "Young tree" }),
  ).toBeVisible();
  await expect(current.locator(".tree-leaf")).toHaveCount(5);
  await current.evaluate((element) =>
    element.setAttribute("data-before-replay", "true"),
  );
  await garden.getByRole("button", { name: "Replay growth" }).click();
  await expect(garden.locator("[data-before-replay]")).toHaveCount(0);
  await expect(current.locator(".tree-plant")).toHaveCSS(
    "animation-name",
    "tree-sway",
  );

  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await expect(
    garden.getByRole("button", { name: "Replay growth" }),
  ).toBeHidden();
  await expect(current.locator(".tree-plant")).toHaveCSS(
    "animation-name",
    "none",
  );
  await garden.getByRole("button", { name: "Explore growth stages" }).click();
  const preview = page.getByRole("dialog", {
    name: "Wellora Tree growth stages",
  });
  await expect(
    preview.getByText("Stage 6 of 10 · Your current stage"),
  ).toBeVisible();
  const next = preview.getByRole("button", { name: "Next stage" });
  for (let step = 5; step < 9; step++) await next.click();
  await expect(
    preview.getByRole("heading", { name: "Magnificent tree" }),
  ).toBeVisible();
  await expect(preview.locator(".tree-fruit")).toHaveCount(2);
  await expect(next).toBeDisabled();
  expect(
    await preview.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await expect(garden.getByText("Stage 6 of 10")).toBeVisible();
});

test("earned badges default to the latest three and members can pin or reset their shelf", async ({
  page,
}) => {
  let user = {
    id: "badge-shelf-fixture",
    firstName: "Bamboo",
    lastName: "Tester",
    role: "user",
    revision: 0,
    progress: [],
    notifications: [],
    membership: { tier: "free" },
    progression: {
      stage: 0,
      points: 0,
      next: 1,
      awards: ["food-1", "food-3", "food-5", "food-7"].map((id, i) => ({
        id,
        date: `2026-12-0${i + 1}`,
      })),
    },
  };
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user } }),
  );
  await page.route("**/api/catalogue/recipes", (route) =>
    route.fulfill({ json: { recipes: [], foods: [], ingredientBases: [] } }),
  );
  await page.route("**/api/records/displayed-badges", (route) => {
    const { badges, revision } = route.request().postDataJSON();
    expect(revision).toBe(user.revision);
    user = { ...user, displayedBadges: badges, revision: revision + 1 };
    return route.fulfill({ json: { user } });
  });

  await page.goto("/progress");
  const shelf = page.locator(".badge-collection");
  await expect(shelf.locator(".progress-badge-tile strong")).toHaveText([
    "A Week of Bites",
    "Kitchen Notes",
    "Three Good Days",
  ]);
  await shelf.getByRole("button", { name: "Customize display" }).click();
  const dialog = page.getByRole("dialog", { name: "Customize badge display" });
  await expect(
    dialog.getByRole("checkbox", { name: "First Good Bite" }),
  ).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Three Good Days" }).uncheck();
  await dialog.getByRole("checkbox", { name: "First Good Bite" }).check();
  await dialog.getByRole("button", { name: "Save display" }).click();
  await expect(shelf.getByText("Your selected badges")).toBeVisible();
  await page.reload();
  await expect(
    shelf.getByRole("button", { name: /First Good Bite/ }),
  ).toBeVisible();
  await shelf.getByRole("button", { name: /First Good Bite/ }).click();
  await expect(
    page
      .getByRole("dialog", { name: "First Good Bite" })
      .locator(".badge-cheek"),
  ).toHaveText(["6", "7"]);
  await page.keyboard.press("Escape");
  await shelf.getByRole("button", { name: "Customize display" }).click();
  await dialog.getByRole("button", { name: "Show latest earned" }).click();
  await expect(shelf.locator(".progress-badge-tile strong")).toHaveText([
    "A Week of Bites",
    "Kitchen Notes",
    "Three Good Days",
  ]);
});
