import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { termsVersion } from "../../frontend/src/lib/terms.js";

test("members can compare plans, play the farewell or cancel directly", async ({
  page,
}) => {
  const username = "farewell-" + randomUUID().slice(0, 8);
  const signup = await page.request.post("/api/auth/register", {
    data: {
      firstName: "Membership",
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
    await page.goto("/settings#membership");
    await expect(page).toHaveURL(/\/my-plan$/);
    const accountNav = page.getByRole("navigation", {
      name: "Account settings",
    });
    await accountNav.getByRole("link", { name: "Profile" }).click();
    await expect(
      page.getByRole("heading", { name: "Profile", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Appearance" })).toHaveCount(
      0,
    );
    await accountNav.getByRole("link", { name: "Settings" }).click();
    await expect(
      page.getByRole("heading", { name: "Appearance" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Finish setup" }),
    ).toHaveCount(0);
    await accountNav.getByRole("link", { name: "Coach" }).click();
    await expect(page).toHaveURL(/\/coach$/);
    await page.goto("/my-plan");
    const dialog = page.getByRole("dialog");
    await page.getByRole("button", { name: "Explore Pro" }).click();
    await expect(dialog.getByRole("table")).toBeVisible();
    await expect(
      dialog.getByRole("cell", { name: "350 more unique recipes" }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("cell", { name: "Open-ended AI chat" }),
    ).toBeVisible();
    await expect(dialog.getByText(/Renews automatically/)).toBeVisible();
    await expect(dialog.getByText("9.99 TND", { exact: true })).toBeInViewport();
    await expect(dialog.getByText("Save 19.89 TND", { exact: true })).toBeVisible();
    await dialog.getByRole("radio", { name: /Lifetime/ }).check();
    await expect(
      dialog.getByText(/One payment for lifetime access/),
    ).toBeVisible();
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await dialog.getByRole("radio", { name: /Yearly/ }).check();
    await dialog.getByRole("button", { name: "Continue to checkout" }).click();
    await expect(
      dialog.getByRole("heading", { name: "Review your order" }),
    ).toBeVisible();
    await expect(
      dialog.getByText(/No payment is collected/),
    ).toHaveCount(1);
    await expect(dialog.getByText("99.99 TND")).toBeVisible();
    await dialog.getByRole("button", { name: "Activate Pro" }).click();
    await expect(page.getByText(/Renews on/)).toBeVisible();
    await expect(page.getByText("99.99 TND", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Renews on/)).toBeVisible();
    await page
      .getByRole("button", { name: "Cancel automatic renewal" })
      .click();
    await dialog
      .getByRole("button", { name: "Turn off renewal", exact: true })
      .click();
    for (let index = 1; index <= 15; index++) {
      await expect(
        dialog.getByRole("button", {
          name: "Skip farewell and confirm cancellation",
        }),
      ).toBeVisible();
      await expect(dialog.getByText(/Task \d+ of/)).toHaveCount(0);
      const choices = dialog.locator(".farewell-choices button");
      if (index === 1) {
        await expect(
          dialog.getByRole("heading", { name: "Why are you leaving?" }),
        ).toBeVisible();
        await choices.filter({ hasText: "I want to make Bamboo cry" }).click();
      } else if (index === 3) {
        for (const ingredient of ["Bread", "Lettuce", "Lid"])
          await choices.getByText(ingredient, { exact: true }).click();
      } else if (index === 2) {
        await choices.first().click();
        await expect(dialog.getByRole("alert")).toContainText("circled B");
        await choices.nth(1).click();
      } else if (index === 10) {
        const answer = dialog.getByRole("textbox", { name: "Your answer" });
        await expect(dialog.locator("math")).toHaveCount(2);
        await answer.fill("66");
        await dialog.getByRole("button", { name: "Check answer" }).click();
        await expect(dialog.getByRole("alert")).toContainText("integrand");
        await answer.fill("67");
        await answer.press("Enter");
      } else {
        if (index === 6 || index === 13)
          await dialog
            .getByRole("textbox")
            .fill(await dialog.locator("q").innerText());
        if (index === 8) await choices.first().click();
        await choices.first().click();
      }
    }
    await expect(
      dialog.getByRole("heading", { name: "Renewal is off" }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Back to my plan" }).click();
    await expect(page.getByText("Off", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Pro expires on/)).toBeVisible();
    await page.getByRole("button", { name: "Cancel subscription" }).click();
    await dialog
      .getByRole("button", { name: "End Pro now", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: "Skip farewell and confirm cancellation" })
      .click();
    await expect(
      dialog.getByRole("heading", { name: "You’re on Free" }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Back to my plan" }).click();
    await expect(
      page.locator("#membership").getByText("Free", { exact: true }),
    ).toBeVisible();
  } finally {
    await page.request.delete("/api/account");
  }
});
