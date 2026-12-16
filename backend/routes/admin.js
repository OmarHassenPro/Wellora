import { randomUUID } from "node:crypto";
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import {
  clearSessionCookie,
  publicAccount,
  requireAdmin,
  requireUser,
} from "./auth.js";
import { exportAccount } from "../services/accounts/account-export.js";
import { normalQuantity, normalUnit, productView } from "./catalogue.js";
import { HttpError, parse } from "../utils/http.js";
import {
  AiUsage,
  CoachThread,
  Journal,
  PhotoFile,
  Product,
  Recipe,
  Report,
  Session,
  User,
} from "../../database/models.js";
import { addDays, today } from "../../frontend/src/lib/core.js";

// External catalogue identifiers are strings, unlike the database IDs used for accounts.
const sourceId = z.string().min(1).max(100);
// Reject empty audit reasons after trimming.
const reason = z.string().trim().min(5).max(600);
const date = z.iso.date();
const nullableDate = date.nullable().default(null);

// Both self-service and admin deletion share these account restrictions.
export async function deleteAccount(user) {
  // Protect privileged and shared accounts from this action.
  if (user.role === "admin" || user.demo)
    throw new HttpError(
      422,
      "Classroom demo and administrator accounts cannot be deleted here.",
    );
  // Roll back the deletion if any account records fail to clear.
  await mongoose.connection.transaction(async (session) => {
    const owner = { owner: user._id };
    // Delete the account within the cleanup transaction.
    await User.deleteOne({ _id: user._id }, { session });
    for (const Model of [
      Session,
      PhotoFile,
      Journal,
      Report,
      AiUsage,
      CoachThread,
    ])
      await Model.deleteMany(owner, { session });
  });
}

export const accountRouter = Router();
// Authenticate before streaming a private export.
accountRouter.get("/export", requireUser, exportAccount);
accountRouter.delete("/", requireUser, async (req, res) => {
  // Use the authenticated identity for self-deletion.
  await deleteAccount(req.user);
  clearSessionCookie(res).sendStatus(204);
});

export const adminRouter = Router();
// All routes below require both a valid session and an administrator role.
adminRouter.use(requireUser, requireAdmin);
adminRouter.get("/", async (_req, res) => {
  const currentDate = today();
  // Including today makes this a fourteen-day window.
  const firstDate = addDays(currentDate, -13);
  // Load independent dashboard sections together.
  const [users, stores, recipes, reports, summaries, accounts, signups] =
    await Promise.all([
      User.find({ role: "user" }).sort({ createdAt: -1 }).limit(500),
      Product.aggregate([
        { $match: { active: true } },
        { $group: { _id: "$store", total: { $sum: 1 } } },
        { $sort: { total: -1, _id: 1 } },
      ]),
      Recipe.countDocuments({ active: true }),
      Report.find().sort({ createdAt: -1 }).limit(200).lean(),
      Journal.aggregate([
        {
          $group: {
            _id: null,
            meals: { $sum: { $size: { $ifNull: ["$logs", []] } } },
            checkins: { $sum: { $size: { $ifNull: ["$progress", []] } } },
            activities: { $sum: { $size: { $ifNull: ["$activities", []] } } },
          },
        },
      ]),
      User.aggregate([
        { $match: { role: "user" } },
        { $group: { _id: "$status", total: { $sum: 1 } } },
      ]),
      // Pad the UTC range before grouping signups by Tunis date.
      User.aggregate([
        {
          $match: {
            role: "user",
            createdAt: {
              $gte: new Date(`${addDays(firstDate, -1)}T00:00:00Z`),
              $lt: new Date(`${addDays(currentDate, 2)}T00:00:00Z`),
            },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                date: "$createdAt",
                format: "%Y-%m-%d",
                timezone: "Africa/Tunis",
              },
            },
            total: { $sum: 1 },
          },
        },
      ]),
    ]);
  // An empty aggregation has no row to supply counts.
  const { meals = 0, checkins = 0, activities = 0 } = summaries[0] || {};
  res.json({
    // Strip private fields before listing accounts.
    users: users.map(publicAccount),
    reports: reports.map(
      ({ _id, subject, recipeId, reason, status, notes, createdAt }) => ({
        id: _id,
        subject,
        recipeId,
        reason,
        status,
        notes,
        date: createdAt?.toISOString().slice(0, 10),
      }),
    ),
    counts: {
      products: stores.reduce((sum, store) => sum + store.total, 0),
      recipes,
      meals,
      checkins,
      activities,
      // Combine grouped counts for the headline figure.
      members: accounts.reduce((sum, row) => sum + row.total, 0),
      activeMembers: accounts.find((row) => row._id === "active")?.total || 0,
    },
    statistics: {
      stores: stores.map(({ _id, total }) => ({ label: _id, total })),
      // Fill quiet days with zero so the chart has no gaps.
      signups: Array.from({ length: 14 }, (_, offset) => {
        const date = addDays(firstDate, offset);
        return {
          date,
          // Keep quiet dates on the signup chart.
          total: signups.find((row) => row._id === date)?.total || 0,
        };
      }),
    },
  });
});

adminRouter.post("/account", async (req, res) => {
  // Validate both the target and the requested account action.
  const input = parse(
    z.object({
      // Validate the hexadecimal ID before passing it to the account query.
      id: z.string().regex(/^[a-f0-9]{24}$/),
      // Restrict moderation to supported transitions.
      action: z.enum(["active", "suspended", "delete"]),
    }),
    req.body,
  );
  // Limit account actions to member records.
  const user = await User.findOne({ _id: input.id, role: "user" });
  if (!user) throw new HttpError(404, "This account is unavailable.");
  if (input.action === "delete") await deleteAccount(user);
  else {
    if (user.status === "deleted")
      throw new HttpError(
        422,
        "Complete the pending deletion for this account.",
      );
    await User.updateOne(
      { _id: user._id },
      { $set: { status: input.action }, $inc: { credentialVersion: 1 } },
    );
    // Preserve sessions issued under a newer credential version.
    await Session.deleteMany({
      owner: user._id,
      credentialVersion: { $lte: user.credentialVersion },
    });
  }
  // A completed moderation action needs no response body.
  return res.sendStatus(204);
});

adminRouter.post("/product", async (req, res) => {
  const input = parse(
    z.object({
      // An omitted source key allows product creation.
      id: sourceId.optional(),
      name: z.string().trim().min(1).max(180),
      store: z.enum(["Carrefour", "Monoprix"]),
      category: z.string().trim().min(1).max(70),
      millimes: z.number().int().positive().max(5_000_000),
      // Positive pack sizes prevent division by zero.
      quantity: z.number().positive().max(100_000),
      unit: z.enum(["g", "kg", "ml", "l", "piece"]),
      validFrom: nullableDate,
      // An offer can have an explicit end date or no recorded expiry.
      validUntil: nullableDate,
      reason,
    }),
    req.body,
  );
  // Look up existing records only for submitted IDs.
  const old = input.id && (await Product.findOne({ sourceId: input.id }));
  if (input.id && !old)
    throw new HttpError(404, "This product is unavailable.");
  // A store change requires a separate product record.
  if (old && input.store !== old.store)
    throw new HttpError(
      422,
      "The original store must be retained for imported products.",
    );
  // Monoprix prices always require both validity dates.
  if (
    (input.validFrom || input.validUntil || input.store === "Monoprix") &&
    (!input.validFrom ||
      !input.validUntil ||
      // Reject price windows that end before they start.
      input.validFrom > input.validUntil)
  ) {
    throw new HttpError(
      422,
      "Enter the confirmed start and end dates for this price.",
    );
  }
  const price = {
    millimes: input.millimes,
    // Convert the pack size and unit together for price comparisons.
    quantity: normalQuantity(input.quantity, input.unit),
    unit: normalUnit(input.unit),
    kind: input.validFrom ? "dated-manual" : "site",
    // Carry the validity window into the override.
    validFrom: input.validFrom,
    validUntil: input.validUntil,
    source: "Manual price verification",
    note: input.reason,
    checkedOn: today(),
    // Attribute the verification to the signed-in reviewer.
    reviewer: req.user._id,
  };
  const fields = {
    name: input.name,
    store: input.store,
    // Keep the submitted grouping with the display name.
    category: input.category,
    priceOverride: price,
  };
  if (!old) {
    // New products receive their own catalogue record.
    const record = await Product.create({
      sourceId: randomUUID(),
      source: { kind: "manual" },
      ...fields,
    });
    return res.status(201).json({ product: productView(record) });
  }
  // Reject edits if another reviewer changed the product first.
  const update = await Product.findOneAndUpdate(
    // Match the original timestamp to avoid overwriting a concurrent edit.
    { _id: old._id, updatedAt: old.updatedAt ?? { $exists: false } },
    {
      $set: {
        displayOverride: { name: input.name, category: input.category },
        priceOverride: price,
      },
      // Archive the effective price before replacing it.
      $push: {
        priceHistory: {
          // A previous override takes precedence over the imported price.
          prior: old.priceOverride || old.price,
          archivedAt: new Date(),
          reason: input.reason,
        },
      },
    },
    { returnDocument: "after" },
  );
  // A failed conditional match signals a competing edit.
  if (!update)
    throw new HttpError(
      409,
      "This product changed in another session. Reload and try again.",
    );
  // Return the same product representation used by the catalogue.
  return res.json({ product: productView(update) });
});

// Hide products separately from editing their prices.
adminRouter.post("/product/hide", async (req, res) => {
  const input = parse(z.object({ id: sourceId }), req.body);
  // Retire the listing without breaking historical product references.
  await Product.updateOne({ sourceId: input.id }, { active: false });
  return res.sendStatus(204);
});

adminRouter.post("/recipe", async (req, res) => {
  const input = parse(
    z.object({
      id: sourceId,
      reviewStatus: z.enum(["draft", "approved", "rejected"]),
      reason,
    }),
    req.body,
  );
  const result = await Recipe.updateOne(
    { recipeId: input.id },
    {
      $set: { reviewStatus: input.reviewStatus },
      $push: {
        reviewHistory: {
          // Record the review decision with the change.
          status: input.reviewStatus,
          reason: input.reason,
          reviewer: req.user._id,
          date: new Date(),
        },
      },
    },
  );
  // Distinguish a missing recipe from an unchanged update.
  if (!result.matchedCount)
    throw new HttpError(404, "This recipe is unavailable.");
  return res.sendStatus(204);
});

adminRouter.post("/report", async (req, res) => {
  const input = parse(
    z.object({
      // Reject malformed report IDs before MongoDB casts them.
      id: z.string().regex(/^[a-f0-9]{24}$/),
      status: z.enum(["open", "resolved", "dismissed"]),
      // Bound free-text moderation notes.
      notes: z.string().trim().max(1000),
    }),
    req.body,
  );
  await Report.updateOne(
    { _id: input.id },
    { status: input.status, notes: input.notes },
  );
  return res.sendStatus(204);
});
