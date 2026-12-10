import { expect, test } from "@playwright/test";

for (const mobile of [false, true]) {
  test(`notification reads and queued badge reveals on ${mobile ? "mobile" : "desktop"}`, async ({
    page,
  }) => {
    if (mobile) {
      await page.setViewportSize({ width: 375, height: 700 });
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    }
    let user = {
      id: "unlock-fixture",
      firstName: "Bamboo",
      lastName: "Tester",
      role: "user",
      revision: 0,
      progress: [],
      membership: { tier: "free" },
      notifications: [
        {
          id: "welcome",
          title: "Welcome",
          text: "Your planner is ready.",
          date: "2026-12-08",
          read: false,
        },
        {
          id: "check-in",
          title: "Weekly check-in",
          date: "2026-12-09",
          read: false,
        },
      ],
      progression: { stage: 0, points: 0, next: 1, awards: [] },
    };
    await page.route("**/api/auth/session", (route) =>
      route.fulfill({ json: { user } }),
    );
    await page.route("**/api/catalogue/recipes", (route) =>
      route.fulfill({ json: { recipes: [], foods: [], ingredientBases: [] } }),
    );
    await page.route("**/api/records/update", (route) => {
      const { readNotifications } = route.request().postDataJSON();
      user = {
        ...user,
        revision: user.revision + 1,
        progression: {
          ...user.progression,
          awards: ["food-1", "food-3"].map((id) => ({
            id,
            date: "2026-12-09",
          })),
        },
        notifications: user.notifications.map((n) => ({
          ...n,
          read: n.read || readNotifications.includes(n.id),
        })),
      };
      return route.fulfill({ json: { user } });
    });
    await page.goto("/progress");
    await page.getByRole("button", { name: "Notifications, 2 unread" }).click();
    const inbox = page.getByRole("dialog", { name: "Your notifications" });
    await inbox
      .getByRole("button", { name: "Unread (2)", exact: true })
      .click();
    await inbox.getByRole("button", { name: "Mark Welcome as read" }).click();
    await expect(inbox.getByText("Welcome", { exact: true })).toHaveCount(0);
    await inbox.getByRole("button", { name: "Mark all as read" }).click();
    await expect(inbox.getByText("You’re all caught up.")).toBeVisible();
    await expect(
      page.getByRole("dialog", { name: "Badge unlocked" }),
    ).toHaveCount(0);
    await inbox.getByRole("button", { name: "View all notifications" }).click();
    await inbox.getByRole("button", { name: "Open progress" }).click();

    const reveal = page.getByRole("dialog", { name: "Badge unlocked" });
    await expect(
      reveal.getByRole("heading", { name: "First Good Bite" }),
    ).toBeVisible();
    await expect(reveal.locator(".badge-art")).toHaveCSS(
      "animation-name",
      mobile ? "none" : "medal-arrive",
    );
    expect(
      await reveal
        .locator("img")
        .evaluate((img) => img.complete && img.naturalWidth > 0),
    ).toBe(true);
    await reveal.getByRole("button", { name: "Next unlock" }).click();
    await expect(
      reveal.getByRole("heading", { name: "Three Good Days" }),
    ).toBeVisible();
    await reveal.getByRole("button", { name: "Done" }).click();
    await expect(reveal).toBeHidden();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Notifications, 0 unread" }),
    ).toBeVisible();
    await expect(reveal).toHaveCount(0);
    await page.getByRole("button", { name: /First Good Bite/ }).click();
    await page.getByRole("button", { name: "Replay unlock" }).click();
    await expect(reveal).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(reveal).toBeHidden();
  });
}
