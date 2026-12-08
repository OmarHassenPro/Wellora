import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { termsVersion } from "../../frontend/src/lib/terms.js";

test("Profile updates sign-in details and manages active sessions", async ({
  page,
  playwright,
}) => {
  const username = "identity-" + randomUUID().slice(0, 8);
  const email = username + "@example.test";
  const password = randomUUID();
  const nextPassword = randomUUID();
  const finalPassword = randomUUID();
  let currentPassword = password;
  const other = await playwright.request.newContext({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  });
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
    const origin = new URL(page.url()).origin;
    const otherSession = await other.post(origin + "/api/auth/login", {
      data: { identifier: email, password },
    });
    expect(otherSession.ok()).toBe(true);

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
    expect((await changed).status()).toBe(200);
    currentPassword = nextPassword;
    const passwordPopup = page.getByRole("dialog", {
      name: "Password changed",
    });
    await expect(
      passwordPopup.getByRole("button", { name: "Check sessions" }),
    ).toBeVisible();
    await expect(
      passwordPopup.getByRole("button", { name: "Sign out of all sessions" }),
    ).toBeVisible();
    await passwordPopup
      .getByRole("button", { name: "Keep all sessions open" })
      .click();
    expect((await other.get(origin + "/api/auth/session")).status()).toBe(200);
    await expect(page).toHaveURL(/\/profile$/);
    await details
      .getByRole("button", { name: "View sign-in sessions" })
      .click();
    const sessions = page.getByRole("dialog", { name: "Sign-in sessions" });
    await expect(sessions.getByText("This session")).toHaveCount(0);
    await sessions.getByLabel("Password", { exact: true }).fill(password);
    await sessions.getByRole("button", { name: "View sessions" }).click();
    await expect(sessions.getByRole("alert")).toContainText(
      "could not be verified",
    );
    await sessions.getByLabel("Password", { exact: true }).fill(nextPassword);
    await sessions.getByRole("button", { name: "View sessions" }).click();
    await expect(sessions.getByText("This session")).toBeVisible();
    const otherDevice = sessions
      .getByRole("listitem")
      .filter({ hasText: /Safari.*iOS/ });
    await expect(otherDevice.locator("time")).toBeVisible();
    const location = otherDevice.locator("p");
    if (new URL(origin).hostname === "127.0.0.1") {
      await expect(location).toHaveText("Local network");
    } else {
      await expect(location).not.toHaveText(/Local network|Location unavailable/);
    }
    await otherDevice
      .getByRole("button", { name: /Sign out of .*Safari/ })
      .click();
    await expect(otherDevice).toHaveCount(0);
    expect((await other.get(origin + "/api/auth/session")).status()).toBe(401);
    await sessions.getByRole("button", { name: "Close" }).click();

    async function changePassword(current, next) {
      await details.getByLabel("Current password").fill(current);
      await details.getByLabel("New password", { exact: true }).fill(next);
      await details.getByLabel("Confirm new password").fill(next);
      await details.getByRole("button", { name: "Update password" }).click();
      await expect(passwordPopup).toBeVisible();
      currentPassword = next;
    }
    await changePassword(nextPassword, finalPassword);
    await passwordPopup.getByRole("button", { name: "Check sessions" }).click();
    await expect(
      sessions.getByLabel("Password", { exact: true }),
    ).toBeVisible();
    await expect(sessions.getByText("This session")).toHaveCount(0);
    await sessions.getByRole("button", { name: "Close" }).click();

    await changePassword(finalPassword, nextPassword);
    await passwordPopup
      .getByRole("button", { name: "Sign out of all sessions" })
      .click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText("Signed out of all sessions.")).toBeVisible();
    expect((await page.request.get("/api/auth/session")).status()).toBe(401);
    expect(
      (
        await page.request.post("/api/auth/login", {
          data: { identifier: username + "-paid", password: nextPassword },
        })
      ).ok(),
    ).toBe(true);
  } finally {
    await other.dispose();
    if (!(await page.request.get("/api/auth/session")).ok())
      await page.request.post("/api/auth/login", {
        data: { identifier: email, password: currentPassword },
      });
    await page.request.delete("/api/account");
  }
});
