import { proPlans } from "../frontend/src/data/plans.js";

export function membership(user, now = new Date()) {
  if (user.demo) return { tier: "free" };
  const plan = user.subscription;
  if (
    plan &&
    Object.hasOwn(proPlans, plan.id) &&
    (plan.id === "lifetime" || plan.expiresAt > now)
  ) {
    return {
      tier: "pro",
      plan: plan.id,
      expiresAt: plan.expiresAt,
      simulated: true,
    };
  }
  return { tier: "free" };
}

export function subscriptionExpiry(plan, now) {
  const months = proPlans[plan].months;
  if (!months) return null;
  const expires = new Date(now);
  expires.setUTCDate(1);
  expires.setUTCMonth(expires.getUTCMonth() + months);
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
