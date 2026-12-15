import { Router } from "express";
import { z } from "zod";
import {
  estimateTargets,
  nutrients,
  profileSnapshot,
  today,
  uid,
  validateProfile,
  validateTargets,
  weekStart,
} from "../../frontend/src/lib/core.js";
import { memberState, requireUser } from "./auth.js";
import { HttpError, parse } from "../utils/http.js";
import { Journal } from "../../database/models.js";
import { saveJournal } from "../services/journal.js";
import { assertPhoto } from "./photos.js";
import { appliances } from "../../frontend/src/data/kitchen.js";

export const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  birthDate: z.iso.date(),
  sex: z.enum(["male", "female"]),
  height: z.number().min(100).max(250),
  weight: z.number().min(35).max(350),
  startingWeight: z.number().min(35).max(350).optional(),
  targetWeight: z.number().min(35).max(350),
  targetDate: z.iso.date(),
  goal: z.enum(["loss", "maintenance", "gain", "bulk"]),
  activity: z.enum(["sedentary", "light", "moderate", "active"]),
  diet: z.enum(["Balanced", "Vegetarian", "Vegan", "Pescatarian"]),
  kitchenTools: z
    .array(z.enum(appliances.map(({ id }) => id)))
    .max(appliances.length)
    .transform((items) => [...new Set(items)].sort())
    .optional(),
  allergies: z.array(z.string().trim().max(60)).max(25),
  dislikes: z.string().max(500),
  budget: z.number().min(10).max(5000),
  stores: z
    .array(z.enum(["Carrefour", "Monoprix"]))
    .min(1)
    .max(2),
  storePolicy: z.enum(["multiple", "single"]),
  checkinFrequency: z.enum(["weekly", "monthly"]),
  checkinDay: z.enum([
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ]),
  monthlyDay: z.number().int().min(1).max(28),
  stepGoal: z.number().int().min(100).max(100000),
  professionalGuidance: z.string().max(1500),
  autoTargets: z.boolean().default(true),
  avatar: z.string().max(150).nullable().optional(),
});
export const targetsSchema = z
  .object({
    calories: z.number(),
    protein: z.number(),
    carbs: z.number(),
    fat: z.number(),
  })
  .refine(
    validateTargets,
    "Enter consistent calorie and macronutrient targets.",
  );

export function profileChanges(state, profile, targets, reason) {
  const keyChanges = [
    "goal",
    "weight",
    "targetWeight",
    "targetDate",
    "diet",
    "allergies",
    "dislikes",
    "kitchenTools",
    "budget",
    "stores",
    "storePolicy",
  ];
  const changed = keyChanges.some(
    (key) =>
      JSON.stringify(profile[key]) !== JSON.stringify(state.profile[key]),
  );
  const changedStores =
    profile.storePolicy !== state.profile.storePolicy ||
    JSON.stringify(profile.stores) !== JSON.stringify(state.profile.stores);
  const revisedTargets = nutrients.some(
    (key) => targets[key] !== state.targets[key],
  );
  // Only unlogged meals from today onward can trigger a new plan review.
  const hasUpcoming = state.plan.some(
    (entry) =>
      entry.date >= today() &&
      !state.logs.some((log) => log.planId === entry.id),
  );
  const needsReview = hasUpcoming && (changed || revisedTargets);
  return {
    profile,
    targets,
    planNeedsReview: state.planNeedsReview || needsReview,
    ...(changed && state.shopping
      ? {
          shopping: {
            ...state.shopping,
            ...(changedStores && state.shopping.week >= weekStart()
              ? {
                  stores: profile.stores,
                  storePolicy: profile.storePolicy,
                  chosenStore: null,
                }
              : {}),
            needsRefresh: true,
          },
        }
      : {}),
    goalHistory: changed
      ? [
          { id: uid(), date: today(), ...profileSnapshot(profile), reason },
          ...state.goalHistory,
        ].slice(0, 100)
      : state.goalHistory,
    targetHistory: revisedTargets
      ? [
          {
            id: uid(),
            date: today(),
            before: state.targets,
            after: targets,
            targets,
            reason,
          },
          ...state.targetHistory,
        ].slice(0, 100)
      : state.targetHistory,
    notifications:
      revisedTargets || needsReview
        ? [
            {
              id: uid(),
              date: today(),
              read: false,
              title: revisedTargets
                ? "Your daily targets changed"
                : "Your meal plan is ready for review",
              destination: needsReview ? "planner" : "profile",
              text: needsReview
                ? "Preview and confirm a revision of your upcoming meals in the planner."
                : "See your latest daily targets in your profile.",
            },
            ...state.notifications,
          ].slice(0, 150)
        : state.notifications,
  };
}

export function assertProfile(profile, previous) {
  if (
    profile.targetDate < today() &&
    profile.targetDate !== previous?.targetDate
  ) {
    throw new HttpError(400, "Choose today or a future target date.");
  }
  const errors = validateProfile({ ...profile, targetDate: today() });
  if (
    previous &&
    profile.weight === previous.weight &&
    profile.targetWeight === previous.targetWeight &&
    profile.goal === previous.goal
  )
    delete errors.targetWeight;
  if (Object.keys(errors).length)
    throw new HttpError(400, Object.values(errors)[0], errors);
}

export const profileRouter = Router();
profileRouter.use(requireUser);
profileRouter.post("/setup-draft", async (req, res) => {
  const { step, profile, revision } = parse(z.object({
    step: z.number().int().min(1).max(4),
    profile: profileSchema.omit({ avatar: true, startingWeight: true }).partial(),
    revision: z.number().int().min(0),
  }), req.body);
  const state = await memberState(req.user);
  if (state.onboarded || req.user.demo)
    throw new HttpError(409, "This profile has already completed setup.");
  res.json({ user: await saveJournal(req.user, revision, {
    onboardingDraft: { step, profile: { ...state.onboardingDraft?.profile, ...profile } },
  }) });
});
profileRouter.post("/setup", async (req, res) => {
  const profile = parse(profileSchema, req.body.profile);
  assertProfile(profile);
  const targets =
    profile.autoTargets && req.body.targets === undefined
      ? estimateTargets(profile)
      : parse(targetsSchema, req.body.targets);
  const current = await memberState(req.user);
  if (current.onboarded)
    throw new HttpError(
      409,
      "Setup is complete. Edit your profile in Settings.",
    );
  const updated = await Journal.updateOne(
    { owner: req.user._id, revision: current.revision, onboarded: false },
    {
      $set: {
        profile: { ...profile, avatar: null, startingWeight: profile.weight },
        targets,
        onboarded: true,
      },
      $unset: { onboardingDraft: 1 },
      $push: {
        goalHistory: { id: uid(), date: today(), ...profileSnapshot(profile) },
        targetHistory: {
          id: uid(),
          date: today(),
          targets,
          reason: "Initial setup",
        },
        notifications: {
          $each: [
            {
              id: uid(),
              title: "Your profile is ready",
              destination: "planner",
              text: "You can now create a personalised meal plan.",
              date: today(),
              read: false,
            },
          ],
          $position: 0,
        },
      },
      $inc: { revision: 1 },
    },
  );
  if (!updated.modifiedCount)
    throw new HttpError(
      409,
      "Your profile changed in another session. Try again.",
    );
  res.json({ user: await memberState(req.user) });
});

profileRouter.post("/save", async (req, res) => {
  const state = await memberState(req.user);
  if (!state.onboarded || !state.profile)
    throw new HttpError(422, "Finish setup before editing your profile.");
  if (state.revision !== req.body.revision)
    throw new HttpError(409, "Your profile changed in another session.");
  const input = parse(profileSchema, req.body.profile);
  const profile = {
    ...input,
    kitchenTools: input.kitchenTools ?? state.profile.kitchenTools,
    startingWeight: input.startingWeight ?? state.profile.startingWeight,
    avatar: input.avatar ?? null,
  };
  assertProfile(profile, state.profile);
  await assertPhoto(req.user._id, profile.avatar, "avatar");
  const targets = profile.autoTargets
    ? estimateTargets(profile)
    : req.body.targets
      ? parse(targetsSchema, req.body.targets)
      : state.targets;
  return res.json({
    user: await saveJournal(
      req.user,
      state.revision,
      profileChanges(
        state,
        profile,
        targets,
        req.body.targets && !profile.autoTargets
          ? "Manual target override"
          : "Profile preferences changed",
      ),
    ),
  });
});
