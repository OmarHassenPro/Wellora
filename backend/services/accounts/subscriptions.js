import { proPlans } from "../../../frontend/src/data/plans.js";

export function membership(user, now = new Date()) {
  const plan = user.subscription;
  if (!plan || plan.endedAt || !Object.hasOwn(proPlans, plan.id))
    return { tier: "free" };
  let expiresAt = plan.expiresAt;
  const recurring = plan.autoRenew === true && plan.id !== "lifetime";
  if (recurring && expiresAt && expiresAt <= now && plan.startedAt) {
    // Anchor renewals to the original date to avoid month-end drift.
    const anchor = plan.startedAt;
    const interval = proPlans[plan.id].months;
    const months =
      (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 +
      now.getUTCMonth() -
      anchor.getUTCMonth();
    const periods = Math.max(1, Math.floor(months / interval));
    expiresAt = subscriptionExpiry(plan.id, anchor, periods);
    // The billing day may already have passed this month.
    if (expiresAt <= now)
      expiresAt = subscriptionExpiry(plan.id, anchor, periods + 1);
  }
  if (plan.id === "lifetime" || expiresAt > now) {
    return {
      tier: "pro",
      plan: plan.id,
      expiresAt,
      ...(plan.id === "lifetime" ? {} : { autoRenew: recurring }),
      simulated: true,
    };
  }
  return { tier: "free" };
}

export function subscriptionExpiry(plan, now, periods = 1) {
  const months = proPlans[plan].months;
  if (!months) return null;
  const expires = new Date(now);
  expires.setUTCDate(1);
  expires.setUTCMonth(expires.getUTCMonth() + months * periods);
  const lastDay = new Date(expires);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  expires.setUTCDate(Math.min(now.getUTCDate(), lastDay.getUTCDate()));
  return expires;
}

export const simulationEnabled = () =>
  process.env.BILLING_ALLOW_SIMULATION !== "false" &&
  (process.env.NODE_ENV !== "production" ||
    process.env.BILLING_ALLOW_SIMULATION === "true");

export const canExportSpreadsheets = (user) =>
  membership(user).tier === "pro" || Boolean(user.exportPurchase?.purchasedAt);
