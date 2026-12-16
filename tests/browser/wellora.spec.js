import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { termsVersion } from "../../frontend/src/lib/terms.js";
import { coachSuggestions } from "../../frontend/src/data/coachSuggestions.js";
import { balanceTargets } from "../../frontend/src/lib/targetBalance.js";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/ai", (route) =>
    route.fulfill({
      json: {
        publicCoach: false,
        text: false,
        photos: false,
        foodPresets: [],
        topics: [],
        entries: [],
      },
    }),
  );
  await page.route("**/api/ai/**", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "AI is disabled for this test." },
    }),
  );
});

test("the reveal lasts about three seconds, replays, skips and respects reduced motion", async ({
  page,
}) => {
  const sessionResponse = Promise.withResolvers();
  await page.route("**/api/auth/session", async (route) => {
    await sessionResponse.promise;
    return route.continue();
  });
  await page.addInitScript(() => {
    let started;
    new MutationObserver(() => {
      const reveal = document.querySelector(".brand-reveal[open]");
      if (reveal && started === undefined) started = performance.now();
      else if (
        !reveal &&
        started !== undefined &&
        !window.welloraRevealDuration
      ) {
        window.welloraRevealDuration = performance.now() - started;
      }
    }).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
  });
  await page.goto("/");
  const loading = page.locator(".session-loading");
  try {
    await expect(loading.getByRole("status")).toHaveText("Opening Wellora…");
    await expect(loading.locator(".brand-wordmark")).toBeVisible();
  } finally {
    sessionResponse.resolve();
  }
  await expect(loading).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Skip intro" })).toBeVisible();
  await expect(page.locator(".brand-reveal")).toHaveCSS(
    "animation-duration",
    "3s",
  );
  await expect(page.locator(".brand-reveal")).toHaveCount(0, { timeout: 4500 });
  const duration = await page.evaluate(() => window.welloraRevealDuration);
  expect(duration).toBeGreaterThanOrEqual(2800);
  expect(duration).toBeLessThanOrEqual(3100);
  console.log(`Observed reveal duration: ${Math.round(duration)} ms`);
  await page.reload();
  await page.getByRole("button", { name: "Skip intro" }).click();
  await expect(
    page.getByRole("heading", { name: "A better everyday. One meal at a time." }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /explore.*demo/i }),
  ).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "A better everyday. One meal at a time." }),
  ).toBeVisible();
  await expect(page.locator(".brand-reveal")).toHaveCount(0);
  const couscous = "Tunisian Roasted Pumpkin Chickpea Couscous";
  const feature = page.getByRole("button", {
    name: `View recipe for ${couscous}`,
  });
  const kitchenNote = "We think Tunisian couscous is better.";
  await expect(feature).toHaveAccessibleDescription(kitchenNote, {
    timeout: 15_000,
  });
  const header = page.getByRole("banner");
  await expect(header.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(header).not.toContainText(
    /Overview|The toolkit|Featured recipe/,
  );
  await expect(feature.locator("img")).toHaveAttribute(
    "src",
    "/editorial/couscous.webp",
  );
  await feature.click();
  const featuredRecipe = page.getByRole("dialog", { name: couscous });
  await expect(featuredRecipe).toBeVisible();
  await expect(featuredRecipe.getByText(kitchenNote)).toBeVisible();
  await expect(
    featuredRecipe
      .locator(".ingredient-list li")
      .filter({ hasText: "dried chickpeas" }),
  ).toBeVisible();

  await page.route("**/api/catalogue/featured", (route) =>
    route.fulfill({ json: { recipe: null } }),
  );
  await page.reload();
  await expect(
    page.getByRole("button", { name: couscous, exact: true }),
  ).toBeDisabled();
});

test("signup checks usernames as they change and can recover after a service outage", async ({
  page,
}) => {
  let sessionFailed = true;
  let lookupFailed = true;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/auth/session", (route) =>
    sessionFailed
      ? route.fulfill({ status: 502, body: "Bad gateway" })
      : route.fulfill({ status: 401, json: { error: "Sign in to continue." } }),
  );
  await page.route("**/api/catalogue/featured", (route) =>
    route.fulfill({ json: { recipe: null } }),
  );
  await page.route("**/api/auth/username-availability", (route) => {
    const { username } = route.request().postDataJSON();
    if (lookupFailed)
      return route.fulfill({
        status: 503,
        json: { error: "Database unavailable." },
      });
    return route.fulfill({ json: { available: username !== "taken-name" } });
  });
  await page.goto("/");
  const banner = page
    .getByRole("alert")
    .filter({ hasText: "temporarily unavailable" });
  await expect(banner).toBeVisible();
  sessionFailed = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(banner).toHaveCount(0);
  await page.getByRole("button", { name: "Get started" }).click();
  const dialog = page.getByRole("dialog");
  const field = dialog.getByLabel("Username", { exact: true });
  const submit = dialog.getByRole("button", {
    name: "Create account",
    exact: true,
  });
  await field.fill("test-name");
  await expect(
    dialog.getByText("Username check is unavailable right now."),
  ).toBeVisible();
  await expect(submit).toBeDisabled();
  lookupFailed = false;
  await dialog.getByRole("button", { name: "Retry username check" }).click();
  await expect(dialog.getByText("Username available.")).toBeVisible();
  await expect(submit).toBeDisabled();
  const termsLink = dialog.getByRole("link", {
    name: "Read the Terms of Service and Privacy Notice",
  });
  const termsTabPromise = page.waitForEvent("popup");
  await termsLink.click();
  const termsTab = await termsTabPromise;
  await expect(
    termsTab.getByRole("heading", {
      name: "Terms of Service and Privacy Notice",
    }),
  ).toBeVisible();
  await termsTab.close();
  await expect(field).toHaveValue("test-name");
  await dialog.getByLabel(/I agree to the Terms of Service/).check();
  await expect(submit).toBeEnabled();
  await field.fill("taken-name");
  await expect(
    dialog.getByText("That username is already taken."),
  ).toBeVisible();
  await expect(submit).toBeDisabled();
});

test("a member can paste a one-time recovery code and confirm a new password", async ({
  page,
}) => {
  const token = "a".repeat(43);
  const password = "test-recovery-password";
  let requestBody;
  await page.route("**/api/auth/reset-password", async (route) => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({ status: 204 });
  });

  await page.goto("/reset-password");
  await page.getByLabel("Recovery code").fill(token);
  await page.getByLabel("New password", { exact: true }).fill(password);
  const confirmation = page.getByLabel("Confirm new password");
  await confirmation.fill("different-password");
  const submit = page.getByRole("button", { name: "Update password" });
  await submit.click();
  await expect(page.getByRole("alert")).toHaveText(
    "The passwords do not match.",
  );
  expect(requestBody).toBeUndefined();

  await confirmation.fill(password);
  await submit.click();
  await expect(page.getByRole("status")).toHaveText(
    /Your password has been updated/,
  );
  expect(requestBody).toEqual({ token, password });
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await expect(page).toHaveURL("/");
});

test("the sign-in toolkit opens a centered dialog only on activation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const planner = page.getByRole("button", {
    name: "Meal planner",
    exact: true,
  });
  const shopping = page.getByRole("button", { name: "Shopping & pantry" });
  const preview = page.getByRole("dialog");
  await expect(page.getByText(/for adults|18\+/i)).toHaveCount(0);
  await planner.hover();
  await expect(preview).toHaveCount(0);
  await planner.click();
  await expect(preview).toHaveAccessibleName("Meal planner");
  await expect(preview).toHaveAccessibleDescription(/four servings/);
  await expect(preview.locator(".modal-content")).toBeInViewport({ ratio: 1 });
  const placement = await preview
    .locator(".modal-content")
    .evaluate((modal) => {
      const { top, height, left, width } = modal.getBoundingClientRect();
      return {
        vertical: Math.abs(top + height / 2 - innerHeight / 2),
        horizontal: Math.abs(left + width / 2 - innerWidth / 2),
      };
    });
  expect(placement.vertical).toBeLessThan(3);
  expect(placement.horizontal).toBeLessThan(3);
  await page.mouse.click(12, 12);
  await expect(preview).toHaveCount(0);
  await expect(planner).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(shopping).toBeFocused();
  await expect(preview).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(preview).toHaveAccessibleDescription(/remaining 400 g/);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(shopping).toBeFocused();

  await page.keyboard.press("Space");
  await preview.getByText(/remaining 400 g/).click();
  await expect(preview).toHaveCount(0);
});

test.describe("sign-in on a phone", () => {
  test.use({
    hasTouch: true,
    viewport: { width: 360, height: 740 },
    colorScheme: "dark",
    reducedMotion: "reduce",
  });

  test("tapping a card opens a dialog that fits the phone screen", async ({
    page,
  }) => {
    await page.goto("/");
    const activity = page.getByRole("button", { name: "Activity tracker" });
    const journal = page.getByRole("button", { name: "Progress journal" });
    const preview = page.getByRole("dialog");
    await activity.tap();
    await expect(preview).toHaveAccessibleDescription(
      /how many minutes you walked/,
    );
    await page.touchscreen.tap(12, 12);
    await expect(preview).toHaveCount(0);
    await journal.tap();
    await expect(preview).toHaveAccessibleDescription(/three months/);
    await expect(preview.locator(".modal-content")).toBeInViewport({
      ratio: 1,
    });
    await preview.getByRole("button", { name: "Close" }).tap();
    await expect(preview).toHaveCount(0);
  });
});

test("an isolated account can finish setup and use the main features", async ({
  page,
  browser,
}) => {
  test.setTimeout(230_000);
  const id = `browser-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const password = "wellora-browser-test-123";
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Get started" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("First name").fill("Browser");
  const username = dialog.getByLabel("Username");
  await username.fill("AMINE");
  const feedback = dialog.locator("#signup-username-status");
  await expect(feedback.locator("[data-expression=thinking]")).toBeVisible();
  await expect(
    dialog.getByText("That username is already taken."),
  ).toBeVisible();
  await expect(feedback.locator("[data-expression=sad]")).toHaveJSProperty(
    "naturalWidth",
    256,
  );
  await username.fill(id);
  await expect(dialog.getByText("Username available.")).toBeVisible();
  await expect(feedback.locator("[data-expression=happy]")).toHaveJSProperty(
    "naturalWidth",
    256,
  );
  await dialog.getByLabel("Email address").fill(email);
  await dialog.getByLabel("Password", { exact: true }).fill(password);
  await dialog.getByLabel(/at least 18/).check();
  await dialog.getByLabel(/I agree to the Terms of Service/).check();
  await dialog.getByLabel("Remember me").check();
  await dialog
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page).toHaveURL(/\/today$/);
  try {
    const cookie = (await page.context().cookies()).find(
      (row) => row.name === "wellora_session",
    );
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.expires).toBeGreaterThan(Date.now() / 1000);
    await page.getByRole("link", { name: "Finish setup" }).last().click();
    await expect(
      page.getByRole("heading", { name: "Finish setup" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Finish setup" }).last().click();
    await expect(page.getByLabel("First name")).toHaveValue("Browser");
    await expect(page.getByLabel("Last name")).toHaveValue("");
    await page.getByLabel("Last name").fill("Ben Ali");
    await page.getByLabel("Date of birth").fill("2000-05-18");
    await page.getByLabel("Sex used for energy estimates").selectOption("male");
    await page.getByLabel("Height (cm)").fill("175");
    await page.getByLabel("Current weight (kg)").fill("75");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Lose weight" }).click();
    await page.getByLabel("Target weight (kg)").fill("70");
    await page.getByRole("button", { name: "Continue" }).click();
    const stove = page.getByRole("button", { name: "Stove", exact: true });
    await stove.click();
    await expect(
      page.getByRole("checkbox", { name: "Stove", exact: true }),
    ).toBeChecked();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.route("**/api/ai/targets", (route) =>
      route.fulfill({
        json: {
          targets: balanceTargets(
            route.request().postDataJSON().previous,
            route.request().postDataJSON().field,
            route.request().postDataJSON().value,
          ),
          mode: "ai",
        },
      }),
    );
    const calories = page.getByLabel("Calories (kcal)", { exact: true });
    const finishSetup = page.getByRole("button", { name: "Finish setup" });
    await calories.fill("1000");
    await expect(
      page.getByText("This target is very low for most adults."),
    ).toBeVisible();
    await expect(
      page.locator("#calorie-feedback [data-expression=worried]"),
    ).toHaveJSProperty("naturalWidth", 256);
    await expect(finishSetup).toBeDisabled();
    await calories.fill("3600");
    await expect(
      page.getByText("This calorie target is unlikely to support weight loss."),
    ).toBeVisible();
    const highProtein = Number(
      await page.getByLabel("Protein (g)", { exact: true }).inputValue(),
    );
    await calories.fill("1900");
    await expect(page.getByText("Balancing your daily targets…")).toBeVisible();
    await expect(finishSetup).toBeEnabled();
    await expect(calories).toHaveValue("1900");
    const protein = Number(
      await page.getByLabel("Protein (g)", { exact: true }).inputValue(),
    );
    expect(protein).toBeLessThan(highProtein);
    await page
      .getByRole("checkbox", {
        name: "Update estimates after check-ins and notify me",
      })
      .check();
    await finishSetup.click();
    await expect(page).toHaveURL(/\/profile$/);
    const { user: finished } = await (
      await page.request.get("/api/auth/session")
    ).json();
    expect(finished.targets.calories).toBe(1900);
    expect(finished.profile.autoTargets).toBe(true);
    await expect(
      page.getByRole("heading", { name: "Profile and preferences" }),
    ).toBeVisible();
    const avatar = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#347247" },
    })
      .png()
      .toBuffer();
    await page.getByLabel("Profile photo").setInputFiles({
      name: "avatar.png",
      mimeType: "image/png",
      buffer: avatar,
    });
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(
      page.getByRole("img", { name: "Profile photo" }),
    ).toHaveJSProperty("naturalWidth", 64);
    await page.reload();
    await expect(
      page.getByRole("img", { name: "Profile photo" }),
    ).toHaveJSProperty("naturalWidth", 64);

    await page.goto("/planner");
    await page.getByRole("button", { name: "Plan a meal" }).click();
    await expect(dialog.getByLabel("Meal", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Generate week" }),
    ).toBeVisible();
    const freeDraftResponse = await page.request.post("/api/planner/preview", {
      data: { weeklyBudget: 350000, people: 1, variant: 1 },
      timeout: 50000,
    });
    expect(freeDraftResponse.ok(), await freeDraftResponse.text()).toBe(true);
    const freeDraft = await freeDraftResponse.json();
    expect(freeDraft.picks).toHaveLength(21);
    await page.goto("/my-plan");
    await expect(page).toHaveURL(/\/my-plan$/);
    await page.getByRole("button", { name: "Explore Pro" }).click();
    const membership = page.getByRole("dialog");
    await expect(membership.getByText("9.99 TND", { exact: true })).toBeVisible();
    await expect(membership.getByText("299 TND", { exact: true })).toBeVisible();
    await membership
      .getByRole("button", { name: "Continue to checkout" })
      .click();
    await expect(
      membership.getByRole("heading", { name: "Review your order", exact: true }),
    ).toBeVisible();
    await expect(membership.getByText(/No payment is collected/)).toBeVisible();
    await expect(membership.getByText("99.99 TND")).toBeVisible();
    const paymentRequest = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/billing/simulate",
    );
    await membership
      .getByRole("button", { name: "Activate Pro" })
      .click();
    expect((await paymentRequest).postDataJSON()).toEqual({
      plan: "yearly",
      revision: expect.any(Number),
    });
    await expect(page.getByText("Pro · Yearly")).toBeVisible();
    await page
      .getByRole("button", { name: "Account menu", exact: true })
      .click();
    await expect(
      page.locator("#account-options").getByText("Premium", { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByText("Pro · Yearly")).toBeVisible();
    await page.goto("/planner");
    await expect(
      page.getByRole("button", { name: "Generate week" }),
    ).toBeVisible();

    await page.goto("/recipes");
    const { recipes, pricedRecipeIds } = await (
      await page.request.get("/api/catalogue/recipes")
    ).json();
    expect(recipes).toHaveLength(500);
    expect(pricedRecipeIds).toContain("WEL-B-001");
    const resultCount = page.locator(".recipe-results [aria-live] strong");
    const collection = page.getByLabel("Recipe collection", { exact: true });
    await collection.selectOption("occasions");
    await expect(resultCount).toHaveText("6");
    const brik = page.getByRole("button", {
      name: "View Tunisian Baked Potato and Egg Brik",
      exact: true,
    });
    await brik.scrollIntoViewIfNeeded();
    await expect(brik.locator("img.recipe-artwork")).not.toHaveJSProperty(
      "naturalWidth",
      0,
    );
    await collection.selectOption("vegan");
    await expect(resultCount).toHaveText("10");
    await expect(
      page
        .getByRole("button", {
          name: "View Senegalese-Inspired Peanut Chickpea Stew",
        })
        .locator("img.recipe-artwork"),
    ).toHaveJSProperty("complete", true);
    await collection.selectOption("budget");
    const budgetCount = recipes.filter((recipe) =>
      recipe.tags.includes("Budget-friendly collection"),
    ).length;
    await expect(resultCount).toHaveText(String(budgetCount));
    await collection.selectOption("premium");
    const premiumCount = recipes.filter((recipe) =>
      recipe.tags.includes("Premium collection"),
    ).length;
    await expect(resultCount).toHaveText(String(premiumCount));
    const salmonPhoto = page
      .getByRole("button", {
        name: "View Smoked Salmon and Whipped Ricotta Toasts",
        exact: true,
      })
      .locator("img.recipe-artwork");
    await salmonPhoto.scrollIntoViewIfNeeded();
    await expect(salmonPhoto).not.toHaveJSProperty("naturalWidth", 0);
    await collection.selectOption("");
    const active = recipes.filter((recipe) =>
      pricedRecipeIds.includes(recipe.id),
    );
    expect(
      active.every((recipe) =>
        recipe.ingredients.every((part) => part.groceryProducts.length),
      ),
    ).toBe(true);
    const toast = active.find((recipe) => recipe.id === "WEL-B-011");
    expect(toast?.ingredients.map((part) => part.foodId)).toContain("parsley");
    expect(toast.ingredients.map((part) => part.foodId)).not.toContain("basil");
    expect(toast.instructions.join(" ")).toContain("chopped parsley");
    await expect(
      page.getByText(`${recipes.length} recipes`, { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("combobox", { name: "Access", exact: true })
      .selectOption("free");
    await expect(resultCount).toHaveText("150");
    await page
      .getByRole("combobox", { name: "Access", exact: true })
      .selectOption("pro");
    await expect(resultCount).toHaveText("350");
    await page
      .getByRole("combobox", { name: "Access", exact: true })
      .selectOption("");
    await page
      .getByRole("combobox", { name: "Country", exact: true })
      .selectOption("Tunisia");
    await page
      .getByRole("combobox", { name: "Order by", exact: true })
      .selectOption("price-asc");
    await expect(page.locator(".recipe-card").first()).toContainText("Tunisia");
    await page.getByRole("button", { name: "Clear filters" }).click();
    const ojja = page.getByRole("button", {
      name: "View Tunisian Ojja with Eggs",
    });
    const flag = ojja.locator("img.recipe-image-flag");
    await expect(flag).toHaveAttribute("src", "/flags/tn.png");
    await expect
      .poll(() => flag.evaluate((image) => image.naturalWidth))
      .toBeGreaterThan(0);
    await expect(
      page
        .locator(".recipe-card")
        .filter({ has: ojja })
        .locator(".recipe-story-preview"),
    ).toContainText("Bread is part of the ritual");
    await page.getByRole("button", { name: "Breakfast", exact: true }).click();
    await page.getByLabel("Search recipes").fill("ojja");
    await ojja.click();
    await expect(page).toHaveURL(
      (url) => url.pathname === "/recipes/WEL-B-001",
    );
    await expect(
      dialog.getByRole("heading", { name: "The story behind the dish" }),
    ).toBeVisible();
    await expect(dialog.getByText(/Sodium is unknown/)).toBeVisible();
    const productLink = dialog.locator(".ingredient-grocery-link").first();
    const groceryPath = await productLink.getAttribute("href");
    expect(groceryPath).toMatch(/^\/groceries\?product=/);
    await productLink.click();
    await expect(
      page.getByRole("link", { name: "Browse all groceries" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add to list" }),
    ).toBeVisible();
    await expect(page.locator(".shopping-record")).toHaveCount(1);
    await page.goBack();
    await expect(dialog.getByText("The story behind the dish")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel("Search recipes")).toHaveValue("ojja");
    await expect(
      page.getByRole("button", { name: "Breakfast", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page
      .getByRole("button", { name: "Clear filters", exact: true })
      .click();
    await expect(page.getByLabel("Search recipes")).toBeFocused();
    await expect(
      page.getByText(`${recipes.length} recipes`, { exact: true }),
    ).toBeVisible();
    await page.goto("/planner");
    await page.getByRole("button", { name: "Next week" }).click();
    await page.getByRole("button", { name: "Generate week" }).click();
    await expect(dialog.getByLabel("People")).toHaveValue("1");
    const weeklyBudget = dialog.getByLabel("Budget for this week (TND)");
    await expect(weeklyBudget).toHaveValue("");
    await expect(
      dialog.getByRole("button", { name: "Preview plan" }),
    ).toBeDisabled();
    await weeklyBudget.fill("350");
    await expect(dialog.getByLabel("Days from Monday")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Preview plan" }).click();
    await expect(
      dialog.getByRole("heading", { name: "Your weekly menu" }),
    ).toBeVisible({ timeout: 50_000 });
    await expect(dialog.getByText("Estimated weekly checkout")).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Refresh meals" }),
    ).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Monday" })).toBeVisible();
    await expect(dialog.getByText("Meal options").first()).toBeVisible();
    await expect(dialog.getByLabel("Save with incomplete pricing")).toHaveCount(
      0,
    );
    await dialog
      .getByRole("button", { name: "Save plan and shopping list" })
      .click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Meal plan and shopping list saved." }),
    ).toBeVisible();

    await page.goto("/groceries");
    await page.getByLabel("Store", { exact: true }).selectOption("Monoprix");
    await page.getByLabel("Search product names").fill("Ricotta");
    await expect(page.getByText(/Dated promotion/).first()).toBeVisible();
    await page.getByLabel("Store", { exact: true }).selectOption("Carrefour");
    await page.getByLabel("Search product names").fill("Tomate allongée");
    const { products } = await (
      await page.request.get(
        `/api/catalogue/products?${new URLSearchParams({ store: "Carrefour", q: "Tomate allongée" })}`,
      )
    ).json();
    const tomatoProduct = products.find(
      (row) => row.priceDetails?.retailerId === "2800233000000",
    );
    expect(tomatoProduct?.currentEstimate).toBe(true);
    const tomatoPrice = `${(tomatoProduct.price / 1000).toFixed(3)} TND`;
    const tomato = page
      .locator(".shopping-record")
      .filter({ hasText: tomatoPrice })
      .first();
    await expect(tomato.getByText("Sold in 500 g increments")).toBeVisible();
    await tomato.getByRole("button", { name: "Add to list" }).click();
    await expect(dialog.getByLabel("Weight to buy (g)")).toHaveValue("500");
    await dialog.getByLabel("Weight to buy (g)").fill("1000");
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    await page.goto("/pantry");
    await page.getByRole("button", { name: "Add pantry stock" }).click();
    await dialog.getByLabel("Quantity").fill("200");
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(
      page.getByText(/200 g|200 ml|200 piece/).first(),
    ).toBeVisible();

    await page.goto("/shopping");
    await expect(page.getByText("Refresh needed", { exact: true })).toHaveCount(
      2,
    );
    await expect(
      page.getByRole("button", { name: "Export PDF" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Refresh from plan" }).click();
    await expect(page.getByText("Refresh needed", { exact: true })).toHaveCount(
      0,
    );
    const tomatoLine = page.locator(".shopping-record").filter({
      has: page.getByRole("heading", { name: "Tomate allongée", exact: true }),
    });
    await expect(tomatoLine.getByText(/1000 g by weight/)).toBeVisible();
    await expect(
      tomatoLine.getByText(tomatoPrice, { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Add item" }).click();
    await dialog.getByLabel("Item name").fill("Browser sample grocery");
    await dialog.getByLabel("Price per item in TND").fill("2.15");
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await page
      .getByRole("button", { name: "Mark Browser sample grocery purchased" })
      .click();
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(
      page.getByText("Paid 2.150 TND", { exact: true }),
    ).toBeVisible();
    for (const format of ["PDF", "XLSX"]) {
      const downloading = page.waitForEvent("download");
      await page.getByRole("button", { name: `Export ${format}` }).click();
      expect((await downloading).suggestedFilename()).toMatch(
        /wellora-shopping\.(pdf|xlsx)/i,
      );
    }

    await page.goto("/food-log");
    await page.getByRole("button", { name: "Log food" }).click();
    await dialog.getByRole("button", { name: "From meal plan" }).click();
    await expect(
      dialog.getByRole("link", { name: "Open meal planner" }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Manual entry" }).click();
    await expect(dialog.locator("input[type=file]")).toHaveCount(0);
    await dialog.getByLabel("Meal or drink name").fill("Browser lunch");
    await dialog.getByLabel("Calories (kcal)").fill("340");
    await dialog.getByLabel("Save this meal for next time").check();
    await dialog.getByRole("button", { name: "Add to food log" }).click();
    await expect(
      page.getByText("Browser lunch", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "AI estimate" }).click();
    await expect(
      dialog.getByText(/AI food estimation is unavailable/),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Log manually" }).click();
    await expect(
      dialog.getByRole("heading", { name: "Log food" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/activity");
    await page
      .getByRole("button", { name: /update.*steps|log steps|record steps/i })
      .first()
      .click();
    await dialog.getByLabel(/total steps/i).fill("3100");
    await dialog.getByRole("button", { name: "Save steps" }).click();
    const formattedSteps = await page.evaluate(() => (3100).toLocaleString());
    await expect(
      page.getByRole("heading", { name: formattedSteps, exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Log activity", exact: true })
      .click();
    await dialog.getByLabel("Duration (minutes)").fill("25");
    await dialog.getByRole("button", { name: "Save activity" }).click();
    await expect(page.getByText("25 minutes", { exact: true })).toBeVisible();
    await page.goto("/progress");
    await page.getByRole("button", { name: "Add check-in" }).click();
    await dialog.getByLabel("Weight (kg)").fill("74.5");
    await dialog.getByRole("button", { name: "Save my check-in" }).click();
    await expect(
      page.getByText("74.5", { exact: false }).first(),
    ).toBeVisible();
    await page.goto("/coach");
    await expect(
      page.getByRole("heading", { name: "Coach is unavailable in this setup" }),
    ).toBeVisible();
    await page.goto("/");
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.locator(".brand-reveal")).toHaveCount(0);
    await expect(page.getByText(/3100|3,100/).first()).toBeVisible();

    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    try {
      const second = await mobile.newPage();
      await second.goto("/");
      await second.getByRole("button", { name: "Sign in" }).first().click();
      const signIn = second.getByRole("dialog");
      await signIn.getByLabel("Email or username").fill(id);
      await signIn.getByLabel("Password", { exact: true }).fill(password);
      await signIn
        .getByRole("button", { name: "Sign in", exact: true })
        .click();
      await expect(second).toHaveURL(/\/today$/);
      await second.getByRole("button", { name: "Open navigation" }).click();
      await expect(
        second.getByRole("navigation", { name: "Mobile navigation" }),
      ).toBeVisible();
      await second
        .getByRole("link", { name: "Food log", exact: true })
        .first()
        .click();
      await expect(
        second.getByText("Browser lunch", { exact: true }),
      ).toBeVisible();
      expect(
        await second.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(392);
    } finally {
      await mobile.close();
    }
    expect(errors).toEqual([]);
  } finally {
    await page.request.delete("/api/account");
  }
});

test("Settings downloads a data copy, unlocks spreadsheets and deletes the account", async ({
  page,
}) => {
  const username = `export-${randomUUID().slice(0, 8)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      firstName: "Export test",
      username,
      email: `${username}@example.com`,
      password: "wellora-export-test-password",
      adult: true,
      termsVersion,
    },
  });
  expect(registered.ok()).toBe(true);
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/settings");
    const panel = page.getByRole("region", { name: "Account data" });
    const [copy] = await Promise.all([
      page.waitForEvent("download"),
      panel.getByRole("button", { name: "Download my data" }).click(),
    ]);
    expect(copy.suggestedFilename()).toBe("Wellora-my-data.json");
    const format = panel.getByLabel("Export format");
    await format.selectOption("csv");
    await panel
      .getByRole("button", { name: "Unlock spreadsheet exports" })
      .click();
    const checkout = page.getByRole("dialog", { name: "Spreadsheet exports" });
    await expect(
      checkout.getByText("Demo checkout"),
    ).toBeVisible();
    await expect(checkout.getByText("0.99 TND", { exact: true })).toBeVisible();
    const [spreadsheet] = await Promise.all([
      page.waitForEvent("download"),
      checkout
        .getByRole("button", { name: "Unlock exports" })
        .click(),
    ]);
    expect(spreadsheet.suggestedFilename()).toBe("Wellora-my-data.csv");
    await format.selectOption("xlsx");
    const [workbook] = await Promise.all([
      page.waitForEvent("download"),
      panel.getByRole("button", { name: "Download my data" }).click(),
    ]);
    expect(workbook.suggestedFilename()).toBe("Wellora-my-data.xlsx");
    await panel.getByRole("button", { name: "Delete account" }).click();
    const confirmation = page.getByRole("dialog", {
      name: "Delete your Wellora account?",
    });
    const remove = confirmation.getByRole("button", {
      name: "Permanently delete account",
    });
    await expect(remove).toBeDisabled();
    await confirmation.getByLabel("Type DELETE to confirm").fill("DELETE");
    await remove.click();
    await expect(page).toHaveURL("/", { timeout: 20_000 });
    expect((await page.request.get("/api/auth/session")).status()).toBe(401);
  } finally {
    await page.request.delete("/api/account");
  }
});

test("cook mode scales ingredients and the offline checklist syncs after reconnecting", async ({
  page,
  context,
}) => {
  const username = `kitchen-${randomUUID().slice(0, 8)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      firstName: "Kitchen test",
      username,
      email: `${username}@example.test`,
      password: randomUUID(),
      adult: true,
      termsVersion,
    },
  });
  expect(registered.ok()).toBe(true);
  try {
    const { user } = await registered.json();
    await page.goto("/recipes?q=no-results-for-browser-check&meal=Lunch");
    const empty = page
      .locator(".empty-state")
      .filter({ hasText: "No matching recipes" });
    await expect(empty.locator(".panda")).toHaveAttribute(
      "data-expression",
      "thinking",
    );
    await expect(
      empty.getByRole("button", { name: "Reset search" }),
    ).toBeVisible();
    await expect(page.locator(".recipe-results")).toContainText(
      /0 of \d+ recipes/,
    );
    const search = page.getByRole("textbox", { name: "Search recipes" });
    await search.press("Escape");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(page).toHaveURL(/\/recipes\?meal=Lunch$/);
    await page.setViewportSize({ width: 390, height: 844 });
    const filters = page.getByRole("button", { name: "Filters", exact: true });
    const country = page.getByRole("combobox", {
      name: "Country",
      exact: true,
    });
    await expect(country).toBeHidden();
    await filters.click();
    await expect(country).toBeVisible();
    await filters.click();
    await expect(country).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/recipes?recipe=WEL-B-401");
    await page.getByRole("button", { name: "Cook now" }).click();
    const cooking = page.getByRole("dialog", { name: /Cook now/ });
    await expect(
      cooking.getByRole("progressbar", { name: "Current cooking step" }),
    ).toHaveJSProperty("value", 1);
    await cooking.getByLabel("Servings").fill("4");
    await expect(cooking.getByText("440 g", { exact: true })).toBeVisible();
    await cooking.getByRole("button", { name: "Next step" }).click();
    await expect(cooking.getByText("Step 2 of 2")).toBeVisible();
    await expect(
      cooking.getByRole("progressbar", { name: "Current cooking step" }),
    ).toHaveJSProperty("value", 2);
    await cooking.getByRole("button", { name: "Start timer" }).click();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await cooking.getByRole("button", { name: "Finish cooking" }).click();
    await expect(
      cooking.getByRole("heading", { name: "Cooking complete" }),
    ).toBeFocused();
    await expect(cooking.locator(".cook-finished .panda")).toHaveAttribute(
      "data-expression",
      "happy",
    );
    await expect(cooking.locator(".cook-finished .panda")).toHaveCSS(
      "animation-name",
      "none",
    );
    await expect(cooking.getByRole("timer")).toBeVisible();
    const custom = await page.request.post("/api/shopping/custom", {
      data: {
        name: "Bring apples",
        count: 1,
        unitPrice: 1000,
        revision: user.revision,
      },
    });
    expect(custom.ok()).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/shopping");
    await expect(
      page.getByRole("progressbar", { name: "Estimated budget use" }),
    ).toBeVisible();
    const searchBasket = page.getByRole("searchbox", { name: "Search your shopping list" });
    await searchBasket.fill("BRING APPLES");
    const appleRow = page.locator(".shopping-record").filter({ hasText: "Bring apples" });
    await expect(appleRow.locator(".ingredient-icon")).toHaveText("🍎");
    await searchBasket.fill("missing-item-xyz");
    await expect(page.getByText("No items match these filters.", {exact:false})).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.getByRole("button", { name: "Open offline checklist" }).click();
    await expect(page).toHaveURL(/offline-shop/);
    const item = page.getByRole("checkbox", { name: /Bring apples/ });
    await expect(item).toBeVisible();
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded", timeout: 12000 });
    await page.getByRole("searchbox", {name:"Search checklist"}).fill("APPLES");
    await page.getByLabel("Hide checked items").check();
    await item.check();
    await expect(page.getByRole("status")).toContainText(
      "saved on this device",
    );
    await expect(item).toBeHidden();
    await page.getByLabel("Hide checked items").uncheck();
    await expect(item).toBeChecked();
    await context.setOffline(false);
    await expect(page.getByRole("status")).toHaveText("Checkmarks synced.");
    await page.goto("/shopping");
    await page.getByRole("button",{name:"All bought",exact:true}).click();
    const confirmation = page.getByRole("dialog",{name:"Record all remaining purchases?"});
    await expect(confirmation.getByText("Additional spend")).toBeVisible();
    await confirmation.getByRole("button",{name:"Confirm",exact:true}).click();
    await expect(confirmation).toBeHidden();
    await expect(appleRow.getByRole("button",{name:"Uncheck purchase"})).toBeVisible();

  } finally {
    await context.setOffline(false);
    await page.request.delete("/api/account");
  }
});

test("the seed is shared and the administration data is role-protected", async ({
  page,
}) => {
  const login = await page.request.post("/api/auth/login", {
    data: { identifier: "amine@wellora.com", password: "12345678" },
  });
  expect(login.ok()).toBe(true);
  const { user } = await login.json();
  expect(user.demo).toBe(true);
  expect(user.firstName + " " + user.lastName).toBe("John Smith");
  expect(user.simulatedCheckout).toBe(true);
  expect(user.logs.some((entry) => entry.id.startsWith("john-food-"))).toBe(
    true,
  );
  expect(user.plan.length).toBeGreaterThan(0);
  expect((await page.request.get("/api/admin")).status()).toBe(403);
  await page.goto("/today");
  await page.getByRole("button", { name: "Account menu", exact: true }).click();
  await expect(
    page.locator("#account-options").getByText("John Smith", { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator("#account-options").getByText("Premium", { exact: true }),
  ).toHaveCount(user.membership.tier === "pro" ? 1 : 0);
  await page.keyboard.press("Escape");
  await expect(page.locator("#account-options")).toHaveCount(0);
  await expect(
    page.getByText("Shared classroom account", { exact: false }).first(),
  ).toBeVisible();
  if (process.env.WELLORA_CAPTURE === "1") {
    await mkdir(".wellora/qa", { recursive: true });
    await page.screenshot({ path: ".wellora/qa/today.png" });
    await page.goto("/recipes");
    await page
      .getByRole("button", { name: "View Tunisian Ojja with Eggs" })
      .click();
    await expect(page.getByRole("dialog")).toHaveCSS("opacity", "1");
    await page.screenshot({
      path: ".wellora/qa/recipe.png",
      animations: "disabled",
    });
  }
});

test("AI coach and food estimates handle retries and editable drafts without per-request consent boxes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const login = await page.request.post("/api/auth/login", {
    data: { identifier: "amine@wellora.com", password: "12345678" },
  });
  expect(login.ok()).toBe(true);

  const availability = {
    publicCoach: true,
    coachText: false,
    coachUpgrade: true,
    text: true,
    photos: false,
    foodPresets: [{ id: "lentil-soup", label: "Lentil soup · 1 bowl" }],
    topics: Object.keys(coachSuggestions),
    entries: [],
  };
  await page.route("**/api/auth/session", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    if (data.user) {
      data.user.termsAcceptedVersion = termsVersion;
      data.user.pantry = [{ key: "coach-fixture", foodId: "split peas", quantity: 250, unit: "g" }];
    }
    return route.fulfill({ response, json: data });
  });
  await page.route("**/api/ai", (route) =>
    route.fulfill({ json: availability }),
  );

  const coachRequests = [];
  const coachResponse = Promise.withResolvers();
  await page.route("**/api/ai/coach", async (route) => {
    const input = route.request().postDataJSON();
    coachRequests.push(input);
    if (coachRequests.length === 1)
      return route.fulfill({
        status: 503,
        json: { error: "Coach is temporarily unavailable." },
      });
    if (input.message) await coachResponse.promise;
    return route.fulfill({
      json: {
        entry: {
          topic: input.message || "Using pantry staples",
          topicKey: input.topic,
          answer: "Try **lentils** with rice and the vegetables you have.",
          provider: "Groq",
          date: "2026-11-19T12:00:00.000Z",
        },
      },
    });
  });

  let draftRequest;
  const estimateResponse = Promise.withResolvers();
  await page.route("**/api/ai/food", async (route) => {
    draftRequest = route.request().postDataJSON();
    await estimateResponse.promise;
    return route.fulfill({
      json: {
        name: "Lentil soup",
        assumptions: "One bowl without a side.",
        nutrition: { calories: 230, protein: 12, carbs: 29, fat: 7 },
        provider: "OpenRouter",
      },
    });
  });

  await page.goto("/coach");
  await expect(
    page.getByRole("heading", { name: "Wellness coach" }),
  ).toBeVisible();
  const panel = page.getByRole("complementary", { name: "Suggested questions" });
  const topicButtons = panel.locator(".coach-topic-list button");
  const more = panel.getByRole("button", { name: "Show all suggestions" });
  await expect(topicButtons).toHaveCount(6);
  const firstSix = await topicButtons.allTextContents();
  await more.click();
  await expect(topicButtons).toHaveCount(18);
  await page.keyboard.press("Tab");
  await expect(topicButtons.nth(6)).toBeFocused();
  await panel.getByRole("button", { name: "Show fewer suggestions" }).click();
  await expect(topicButtons).toHaveCount(6);
  expect(await topicButtons.allTextContents()).toEqual(firstSix);
  await more.click();
  const suggestion = page.getByRole("button", { name: "Use pantry staples" });
  await suggestion.click();
  await expect(page.getByRole("alert")).toHaveText(
    "Coach is temporarily unavailable.",
  );
  const message = page.getByLabel("Message", { exact: true });
  await expect(message).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Explore Pro" })).toHaveAttribute(
    "href",
    "/my-plan",
  );
  if (!(await suggestion.isVisible())) await more.click();
  await suggestion.click();
  const reply = page.getByRole("log", { name: "Coach messages" });
  await expect(reply.locator("strong")).toHaveText("lentils");
  await expect(reply.getByRole("link", { name: "Open pantry" })).toHaveAttribute("href", "/pantry");
  await expect(reply.getByText("Your pantry has 250 g of split peas.")).toBeVisible();
  availability.coachText = true;
  availability.coachUpgrade = false;
  await page.reload();
  await message.fill("What can I make with lentils?");
  await expect(
    page.getByRole("button", { name: "Send", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("checkbox", { name: /Share my message/ }),
  ).toHaveCount(0);
  await message.press("Enter");
  try {
    const waiting = reply.getByRole("status");
    await expect(waiting).toHaveText("The coach is preparing a reply…");
    await expect(
      waiting.locator("[data-expression=thinking]"),
    ).toHaveJSProperty("naturalWidth", 256);
    await expect(waiting.locator("[data-expression=thinking]")).toHaveCSS(
      "animation-name",
      "none",
    );
  } finally {
    coachResponse.resolve();
  }
  await expect(reply.getByText(/Groq/)).toHaveCount(0);
  await expect(reply.getByText("What can I make with lentils?")).toBeVisible();
  await expect(reply.getByRole("status")).toHaveCount(0);
  await expect(reply.locator("strong")).toHaveText("lentils");
  expect(coachRequests).toEqual([
    { topic: "pantry" },
    { topic: "pantry" },
    { message: "What can I make with lentils?" },
  ]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(392);

  await page.goto("/food-log");
  await page.getByRole("button", { name: "AI estimate" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Common meal")).toHaveValue("lentil-soup");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Get estimate" }).click();
  try {
    await expect(dialog.getByRole("status")).toHaveText(
      "Estimating nutrition…",
    );
  } finally {
    estimateResponse.resolve();
  }
  await expect(dialog.getByRole("heading", { name: "Log food" })).toBeVisible();
  await expect(dialog.getByLabel("Meal or drink name")).toHaveValue(
    "Lentil soup",
  );
  await expect(dialog.getByLabel("Calories (kcal)")).toHaveValue("230");
  await expect(dialog.getByText(/One bowl without a side/)).toBeVisible();
  expect(draftRequest).toEqual({ preset: "lentil-soup" });
  await page.keyboard.press("Escape");

  availability.text = true;
  await page.getByRole("button", { name: "AI estimate" }).click();
  await dialog.getByRole("button", { name: "Description" }).click();
  const description = dialog.getByLabel("Food and approximate quantity");
  await description.fill("One bowl of lentil soup");
  const analyze = dialog.getByRole("button", { name: "Analyze" });
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await expect(analyze).toBeEnabled();
  await description.fill("Two bowls of lentil soup");
  await expect(analyze).toBeEnabled();
});

test("signed-out visitors return to sign-in on protected deep links", async ({ page }) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ status: 401, json: { error: "Sign in to continue." } }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/planner", "/recipes/WEL-B-001", "/admin", "/onboarding"]) {
      await page.goto(path);
      await expect(page).toHaveURL(new URL("/", page.url()).href);
      await expect(page.getByRole("button", { name: "Sign in", exact: true }).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
});
