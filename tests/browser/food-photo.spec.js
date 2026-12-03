import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { termsVersion } from "../../frontend/src/lib/terms.js";

test("the panda answers its own photo and a normal estimate can still be saved", async ({
  page,
}) => {
  const suffix = randomUUID().slice(0, 8);
  const registration = await page.request.post("/api/auth/register", {
    data: {
      firstName: "Photo Test",
      username: `photo-${suffix}`,
      email: `photo-${suffix}@example.test`,
      password: randomUUID(),
      adult: true,
      termsVersion,
    },
  });
  expect(registration.ok()).toBe(true);
  try {
    const checkout = await page.request.post("/api/billing/simulate", {
      data: { plan: "monthly" },
    });
    expect(checkout.ok()).toBe(true);
    if (process.env.WELLORA_LIVE_VISION !== "1") {
      await page.route("**/api/ai", (route) =>
        route.fulfill({ json: { photos: true, foodPresets: [] } }),
      );
    }
    await page.goto("/food-log");
    await page.getByRole("button", { name: "Log food" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Estimate from a photo" })
      .click();
    const dialog = page.getByRole("dialog");
    const picker = dialog.getByLabel("Food-only photo", { exact: true });
    const submit = dialog.getByRole("button", { name: "Estimate from photo" });
    await picker.setInputFiles("frontend/public/brand/coach-panda.webp");
    await submit.click();
    const pandaReply = dialog
      .getByRole("status")
      .filter({ hasText: "SIX SEEVEN" });
    await expect(pandaReply).toHaveText(
      "hey!! that's me^^..I'm not food...oh and SIX SEEVEN",
    );
    await expect(submit).toBeDisabled();
    await expect(dialog.getByLabel("Meal or drink name")).toHaveCount(0);

    if (process.env.WELLORA_LIVE_VISION !== "1") {
      await page.route("**/api/ai/food-photo", (route) =>
        route.fulfill({
          json: {
            name: "Vegetable couscous",
            assumptions: "One bowl with chickpeas and olive oil.",
            nutrition: { calories: 550, protein: 18, carbs: 88, fat: 14 },
            provider: "Groq",
          },
        }),
      );
    }
    await picker.setInputFiles("frontend/public/editorial/couscous.webp");
    await expect(pandaReply).toHaveCount(0);
    await expect(submit).toBeEnabled();
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    const received = page.waitForResponse((r) =>
      r.url().endsWith("/api/ai/food-photo"),
    );
    await submit.click();
    const response = await received;
    expect(response.ok()).toBe(true);
    const draft = await response.json();
    expect(draft.nutrition.calories).toBeGreaterThan(0);
    await expect(dialog.getByLabel("Meal or drink name")).toHaveValue(
      draft.name,
    );
    const calories = dialog.getByLabel("Calories (kcal)");
    await expect(calories).toHaveValue(String(draft.nutrition.calories));
    const entries = (await (await page.request.get("/api/auth/session")).json())
      .user.logs;
    expect(entries).toHaveLength(0);
    await dialog.getByLabel("Meal or drink name").fill("My couscous portion");
    const adjusted = Math.round(draft.nutrition.calories) + 10;
    await calories.fill(String(adjusted));
    await dialog.getByRole("button", { name: "Add to food log" }).click();
    await expect(dialog).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByText("My couscous portion", { exact: true }),
    ).toBeVisible();
    const saved = (await (await page.request.get("/api/auth/session")).json())
      .user.logs;
    expect(saved).toHaveLength(1);
    expect(saved[0].nutrition.calories).toBe(adjusted);
  } finally {
    await page.request.delete("/api/account");
  }
});
