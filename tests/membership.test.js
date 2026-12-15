import assert from "node:assert/strict";
import test from "node:test";
import { membership, subscriptionExpiry } from "../backend/services/accounts/subscriptions.js";

test("renewing periods stay anchored across short months and leap years", () => {
  const user = (id, start, autoRenew) => {
    const startedAt = new Date(start);
    return {
      subscription: {
        id,
        startedAt,
        expiresAt: subscriptionExpiry(id, startedAt),
        autoRenew,
      },
    };
  };
  const monthly = user("monthly", "2024-01-31T12:00:00Z", true);
  assert.equal(
    membership(
      monthly,
      new Date("2024-02-29T12:00:00Z"),
    ).expiresAt.toISOString(),
    "2024-03-31T12:00:00.000Z",
  );
  const yearly = user("yearly", "2024-02-29T12:00:00Z", true);
  assert.equal(
    membership(yearly, new Date("2027-03-01")).expiresAt.toISOString(),
    "2028-02-29T12:00:00.000Z",
  );
  for (const flag of [false, undefined]) {
    assert.equal(
      membership(
        user("monthly", "2024-01-31T12:00:00Z", flag),
        new Date("2024-02-29T12:00:00Z"),
      ).tier,
      "free",
    );
  }
});
