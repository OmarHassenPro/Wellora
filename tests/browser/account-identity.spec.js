import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { termsVersion } from "../../frontend/src/lib/terms.js";

test("Profile updates a username and requires a fresh session after a password change", async ({
  page,
}) => {
  const username = "identity-" + randomUUID().slice(0, 8);
  const email = username + "@example.test";
  const password = randomUUID();
  const nextPassword = randomUUID();
  let currentPassword = password;
  expect(
    (
      await page.request.post("/api/auth/register", {
        data: {
          firstName: "Test",
          username,
          email,
          password,
          adult: true,
          termsVersion,
        },
      })
    ).ok(),
  ).toBe(true);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/profile");
    const details = page.locator("#sign-in-details");
    await details.getByText("Change username", { exact: true }).click();
    await expect(
      details.getByText("Your next username change is free."),
    ).toBeVisible();
    await details.getByLabel("New username").fill(username + "-free");
    await details.getByRole("button", { name: "Save username" }).click();
    await expect(
      details.getByText(`You sign in with @${username}-free or ${email}.`),
    ).toBeVisible();

    await details.getByLabel("New username").fill(username + "-paid");
    await details
      .getByRole("button", { name: "Review username change" })
      .click();
    const checkout = page.getByRole("dialog", {
      name: "Confirm username change",
    });
    await expect(
      checkout.getByText("$0.99 USD", { exact: true }),
    ).toBeVisible();
    await checkout.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(
      details.getByText(`You sign in with @${username}-free or ${email}.`),
    ).toBeVisible();
    await details
      .getByRole("button", { name: "Review username change" })
      .click();
    await checkout.getByRole("button", { name: "Confirm $0.99 USD" }).click();
    await expect(
      details.getByText(`You sign in with @${username}-paid or ${email}.`),
    ).toBeVisible();

    await details.getByText("Change password", { exact: true }).click();
    await details.getByLabel("Current password").fill(password);
    await details
      .getByLabel("New password", { exact: true })
      .fill(nextPassword);
    await details.getByLabel("Confirm new password").fill("wrong-confirmation");
    await details.getByRole("button", { name: "Update password" }).click();
    await expect(details.getByRole("alert")).toContainText("don’t match");
    await details.getByLabel("Confirm new password").fill(nextPassword);
    const changed = page.waitForResponse((response) =>
      response.url().endsWith("/api/auth/change-password"),
    );
    await details.getByRole("button", { name: "Update password" }).click();
    expect((await changed).status()).toBe(204);
    currentPassword = nextPassword;
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByText("Password changed. Sign in with your new password."),
    ).toBeVisible();
    expect((await page.request.get("/api/auth/session")).status()).toBe(401);
    expect(
      (
        await page.request.post("/api/auth/login", {
          data: { identifier: username + "-paid", password: nextPassword },
        })
      ).ok(),
    ).toBe(true);
  } finally {
    if (!(await page.request.get("/api/auth/session")).ok())
      await page.request.post("/api/auth/login", {
        data: { identifier: email, password: currentPassword },
      });
    await page.request.delete("/api/account");
  }
});
