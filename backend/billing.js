import { Router } from "express";
import { z } from "zod";
import {
  proPlans,
  spreadsheetExportPriceCents,
} from "../frontend/src/data/plans.js";
import { memberState, requireUser } from "./auth.js";
import { HttpError, parse } from "./http.js";
import { User } from "../database/models.js";
import {
  membership,
  simulationEnabled,
  subscriptionExpiry,
} from "./subscriptions.js";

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
            amountCents: spreadsheetExportPriceCents,
            currency: "USD",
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
  if (!simulationEnabled() || req.user.demo || req.user.role === "admin")
    throw new HttpError(403, "Checkout is unavailable for this account.");
  const { plan } = parse(
    z.object({ plan: z.enum(Object.keys(proPlans)) }),
    req.body,
  );
  const now = new Date();
  const current = membership(req.user, now);
  if (current.plan === plan)
    return res.json({ user: await memberState(req.user) });
  const user = await User.findOneAndUpdate(
    {
      _id: req.user._id,
      "subscription.id": { $ne: "lifetime" },
      $or: [
        { "subscription.id": { $exists: false } },
        { "subscription.expiresAt": { $lte: now } },
      ],
    },
    {
      $set: {
        subscription: {
          id: plan,
          startedAt: now,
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
