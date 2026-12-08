import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { termsVersion } from "../../frontend/src/lib/terms.js";

test("setup resumes and a new Pro member can view the badge and resume a cooking timer", async ({
  page,
}) => {
  const username = "expansion-" + randomUUID().slice(0, 8);
  const signup = await page.request.post("/api/auth/register", {
    data: {
      firstName: "Expansion",
      username,
      email: username + "@example.test",
      password: randomUUID(),
      adult: true,
      termsVersion,
    },
  });
  expect(signup.ok()).toBe(true);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/onboarding");
    await page.getByLabel("Last name").fill("Check");
    await page.getByLabel("Date of birth").fill("1997-05-24");
    await page
      .getByLabel("Sex used for energy estimates")
      .selectOption("female");
    await page.getByLabel("Height (cm)").fill("168");
    await page.getByLabel("Current weight (kg)").fill("66");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(
      page.getByRole("heading", { name: "Your goal" }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Your goal" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.getByLabel("Last name")).toHaveValue("Check");
    expect(
      (
        await page.request.post("/api/billing/simulate", {
          data: { plan: "monthly" },
        })
      ).status(),
    ).toBe(200);
    await page.goto("/progress");
    await expect(
      page.getByRole("heading", { name: "Seed", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Going Premium/ }).click();
    const badge = page.getByRole("dialog", { name: "Going Premium" });
    await expect(badge.getByText(/Earned /)).toBeVisible();
    await expect(badge.locator("img")).toHaveJSProperty("complete", true);

    await page.goto("/recipes?recipe=WEL-L-601");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Cook now" })
      .click();
    const cooking = page.getByRole("dialog", { name: /Cook now/ });
    await cooking.getByLabel("Timer name").fill("Prepare sauce");
    await cooking.getByLabel("Minutes").fill("2");
    await cooking
      .getByRole("button", { name: "Start timer", exact: true })
      .click();
    await expect(cooking.getByText("Prepare sauce")).toBeVisible();
    await expect(cooking.getByRole("timer")).toHaveCount(1);
    await cooking.getByRole("button", { name: "Pause", exact: true }).click();
    await page.reload();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Cook now" })
      .click();
    await expect(cooking.getByText("Prepare sauce")).toBeVisible();
    await cooking.getByRole("button", { name: "Resume", exact: true }).click();
    await expect(
      cooking.getByRole("button", { name: "Pause", exact: true }),
    ).toBeVisible();
  } finally {
    await page.request.delete("/api/account");
  }
});
