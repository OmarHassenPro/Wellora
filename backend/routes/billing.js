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
// Protect every billing action with the session check.
billingRouter.use(requireUser);
// A spreadsheet unlock grants a narrower benefit than a Pro subscription.
billingRouter.post("/export/simulate", async (req, res) => {
  // Apply export eligibility on the server as well as the UI.
  if (!simulationEnabled() || req.user.demo || req.user.role !== "user")
    throw new HttpError(
      403,
      "Export checkout is unavailable for this account.",
    );
  if (membership(req.user).tier !== "pro") {
    // Save a separate export entitlement for nonmembers.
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
  // Reload the active account before returning the new state.
  const user = await User.findOne({ _id: req.user._id, status: "active" });
  if (!user) throw new HttpError(401, "Your session has ended. Sign in again.");
  res.json({ user: await memberState(user) });
});
billingRouter.post("/simulate", async (req, res) => {
  // Restrict simulated plan purchases to member accounts.
  if (!simulationEnabled() || req.user.role !== "user")
    throw new HttpError(403, "Checkout is unavailable for this account.");
  const { plan } = parse(
    z.object({ plan: z.enum(Object.keys(proPlans)) }),
    req.body,
  );
  // Use a single instant for activation and expiry calculations.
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
      // Allow a first purchase, an ended plan or a lapsed nonrenewing plan.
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
          // Resolve the price from the server's plan table.
          amountMillimes: proPlans[plan].amountMillimes,
          currency: billingCurrency,
          startedAt: now,
          autoRenew: plan !== "lifetime",
          expiresAt: subscriptionExpiry(plan, now),
        },
      },
    },
    // Return the updated account rather than the pre-checkout snapshot.
    { returnDocument: "after" },
  );
  if (!user)
    throw new HttpError(409, "This account already has an active Pro plan.");
  res.json({ user: await memberState(user) });
});

// Handle both renewal changes and immediate termination here.
billingRouter.post("/cancel", async (req, res) => {
  const { action, plan } = parse(
    z.object({
      // Keep the two cancellation outcomes explicit in the payload.
      action: z.enum(["stop-renewal", "end-now"]),
      // Accept only plan keys supported by the server.
      plan: z.enum(Object.keys(proPlans)),
    }),
    req.body,
  );
  if (req.user.role !== "user")
    throw new HttpError(
      403,
      "Only member accounts can manage a subscription.",
    );
  // Evaluate cancellation against the current billing period.
  const now = new Date();
  // Evaluate membership at cancellation time since checkout may have happened on another device.
  const current = membership(req.user, now);
  const stopRenewal = action === "stop-renewal";
  // A free account has no subscription to cancel.
  if (current.tier === "free")
    return res.json({ user: await memberState(req.user) });
  // Reject actions from a dialog opened for a different plan.
  if (current.plan !== plan)
    throw new HttpError(
      409,
      "Your plan changed. Reopen My plan to review it.",
    );
  // Lifetime access has no renewal date.
  if (stopRenewal && plan === "lifetime")
    throw new HttpError(400, "Lifetime access has no renewal.");
  // Guard against a second request to stop renewal.
  if (stopRenewal && !current.autoRenew)
    return res.json({ user: await memberState(req.user) });
  // Stopping renewal keeps the current period's end date.
  const changes = stopRenewal
    ? {
        "subscription.autoRenew": false,
        "subscription.expiresAt": current.expiresAt,
      }
    : { "subscription.autoRenew": false, "subscription.endedAt": now };
  // Match the start date to protect a newer subscription to the same plan.
  const user = await User.findOneAndUpdate(
    {
      _id: req.user._id,
      status: "active",
      "subscription.id": plan,
      "subscription.startedAt": req.user.subscription.startedAt,
      // A completed cancellation must not be applied twice.
      "subscription.endedAt": null,
    },
    { $set: changes },
    { returnDocument: "after" },
  );
  // Report a conflict if the subscription changed during cancellation.
  if (!user)
    throw new HttpError(
      409,
      "Your plan changed. Reopen My plan to review it.",
    );
  res.json({ user: await memberState(user) });
});
