import { Router } from "express";
import { z } from "zod";
import {
  proPlans,
  billingCurrency,
  spreadsheetExportMillimes,
} from "../../frontend/src/data/plans.js";
import { memberState, requireUser } from "./auth.js";
import { HttpError, parse } from "../utils/http.js";
import { User } from "../../database/models.js";
import {
  membership,
  simulationEnabled,
  subscriptionExpiry,
} from "../services/accounts/subscriptions.js";

export const billingRouter = Router();
billingRouter.use(requireUser);
billingRouter.post("/export/simulate", async (req, res) => {
  if (!simulationEnabled() || req.user.demo || req.user.role !== "user")
    throw new HttpError(
      403,
      "Export checkout is unavailable for this account.",
    );
  if (membership(req.user).tier !== "pro") {
    await User.updateOne(
      {
        _id: req.user._id,
        status: "active",
        "exportPurchase.purchasedAt": { $exists: false },
      },
      {
        $set: {
          exportPurchase: {
            purchasedAt: new Date(),
            amountMillimes: spreadsheetExportMillimes,
            currency: billingCurrency,
          },
        },
      },
    );
  }
  const user = await User.findOne({ _id: req.user._id, status: "active" });
  if (!user) throw new HttpError(401, "Your session has ended. Sign in again.");
  res.json({ user: await memberState(user) });
});
billingRouter.post("/simulate", async (req, res) => {
  if (!simulationEnabled() || req.user.role !== "user")
    throw new HttpError(403, "Checkout is unavailable for this account.");
  const { plan } = parse(
    z.object({ plan: z.enum(Object.keys(proPlans)) }),
    req.body,
  );
  const now = new Date();
  const current = membership(req.user, now);
  // Treat a repeated checkout for the same active plan as a retry.
  if (current.plan === plan)
    return res.json({ user: await memberState(req.user) });
  // Guard the write against another checkout activating a plan first.
  const user = await User.findOneAndUpdate(
    {
      _id: req.user._id,
      status: "active",
      $or: [
        { "subscription.id": { $exists: false } },
        { "subscription.endedAt": { $type: "date" } },
        {
          "subscription.expiresAt": { $lte: now },
          "subscription.autoRenew": { $ne: true },
          "subscription.id": { $ne: "lifetime" },
        },
      ],
    },
    {
      $set: {
        subscription: {
          id: plan,
          amountMillimes: proPlans[plan].amountMillimes,
          currency: billingCurrency,
          startedAt: now,
          autoRenew: plan !== "lifetime",
          expiresAt: subscriptionExpiry(plan, now),
        },
      },
    },
    { returnDocument: "after" },
  );
  if (!user)
    throw new HttpError(409, "This account already has an active Pro plan.");
  res.json({ user: await memberState(user) });
});

billingRouter.post("/cancel", async (req, res) => {
  const { action, plan } = parse(
    z.object({
      action: z.enum(["stop-renewal", "end-now"]),
      plan: z.enum(Object.keys(proPlans)),
    }),
    req.body,
  );
  if (req.user.role !== "user")
    throw new HttpError(
      403,
      "Only member accounts can manage a subscription.",
    );
  const now = new Date();
  const current = membership(req.user, now);
  const stopRenewal = action === "stop-renewal";
  if (current.tier === "free")
    return res.json({ user: await memberState(req.user) });
  if (current.plan !== plan)
    throw new HttpError(
      409,
      "Your plan changed. Reopen My plan to review it.",
    );
  if (stopRenewal && plan === "lifetime")
    throw new HttpError(400, "Lifetime access has no renewal.");
  if (stopRenewal && !current.autoRenew)
    return res.json({ user: await memberState(req.user) });
  const changes = stopRenewal
    ? {
        "subscription.autoRenew": false,
        "subscription.expiresAt": current.expiresAt,
      }
    : { "subscription.autoRenew": false, "subscription.endedAt": now };
  const user = await User.findOneAndUpdate(
    {
      _id: req.user._id,
      status: "active",
      "subscription.id": plan,
      "subscription.startedAt": req.user.subscription.startedAt,
      "subscription.endedAt": null,
    },
    { $set: changes },
    { returnDocument: "after" },
  );
  if (!user)
    throw new HttpError(
      409,
      "Your plan changed. Reopen My plan to review it.",
    );
  res.json({ user: await memberState(user) });
});
