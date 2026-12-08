import { expect, test } from "@playwright/test";

test("daily shortcuts, account details and desktop navigation fit across screen sizes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const login = await page.request.post("/api/auth/login", {
    data: { identifier: "amine", password: "12345678" },
  });
  expect(login.ok()).toBe(true);
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/today");
    const shortcuts = page.getByRole("navigation", { name: "Daily shortcuts" });
    await page.locator("main h1").waitFor();
    await page.evaluate(() => window.scrollTo(0, 380));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(shortcuts).toBeInViewport();
    await shortcuts.getByRole("link", { name: "Recipes" }).click();
    await expect(shortcuts.locator('[aria-current="page"]')).toHaveText(
      "Recipes",
    );
    const toggle = page.getByRole("button", { name: "Open navigation" });
    await toggle.click();
    const menu = page.getByRole("navigation", { name: "Mobile navigation" });
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await toggle.click();
    await menu.getByRole("link", { name: "Profile" }).click();
    const details = page.getByRole("button", { name: "Account details" });
    await details.click();
    await expect(page.locator("#account-summary")).toBeVisible();
    await page.getByRole("button", { name: "Hide details" }).click();
    await expect(page.locator("#account-summary")).toBeHidden();
    const account = page.getByRole("navigation", { name: "Account settings" });
    await account.getByRole("link", { name: "Settings" }).click();
    await expect(page.locator("main h1")).toBeInViewport();
    for (const width of [320, 390, 768, 901, 1024, 1440]) {
      await page.setViewportSize({ width, height: 812 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width);
      if (width <= 900) await expect(shortcuts).toBeVisible();
      else {
        await expect(
          page.getByRole("navigation", { name: "Main navigation" }),
        ).toBeVisible();
        await expect(shortcuts).toBeHidden();
        await expect(page.locator("#account-summary")).toBeVisible();
      }
    }
  } finally {
    await page.request.post("/api/auth/logout");
  }
});
