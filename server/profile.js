import { Router } from "express";
import { z } from "zod";
import { estimateTargets, profileSnapshot, today, uid, validateProfile, validateTargets } from "../src/lib/core.js";
import { memberState, requireUser } from "./auth.js";
import { HttpError, parse } from "./http.js";
import { Journal } from "./models.js";

export const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80),
  birthDate: z.iso.date(), sex: z.enum(["male", "female"]), height: z.number().min(100).max(250),
  weight: z.number().min(35).max(350), startingWeight: z.number().min(35).max(350).optional(),
  targetWeight: z.number().min(35).max(350), targetDate: z.iso.date(),
  goal: z.enum(["loss", "maintenance", "gain", "bulk"]),
  activity: z.enum(["sedentary", "light", "moderate", "active"]),
  diet: z.enum(["Balanced", "Vegetarian", "Vegan", "Pescatarian"]),
  allergies: z.array(z.string().trim().max(60)).max(25), dislikes: z.string().max(500),
  budget: z.number().min(10).max(5000), stores: z.array(z.enum(["Carrefour", "Monoprix"])).min(1).max(2),
  storePolicy: z.enum(["multiple", "single"]), checkinFrequency: z.enum(["weekly", "monthly"]),
  checkinDay: z.enum(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]),
  monthlyDay: z.number().int().min(1).max(28), stepGoal: z.number().int().min(100).max(100000),
  professionalGuidance: z.string().max(1500), autoTargets: z.boolean().default(true),
  avatar: z.string().max(150).nullable().optional(),
});
export const targetsSchema = z.object({
  calories: z.number(), protein: z.number(), carbs: z.number(), fat: z.number(),
}).refine(validateTargets, "Enter consistent calorie and macronutrient targets.");

export function assertProfile(profile, previous) {
  if (profile.targetDate < today() && profile.targetDate !== previous?.targetDate) {
    throw new HttpError(400, "Choose today or a future target date.");
  }
  const errors = validateProfile({ ...profile, targetDate: today() });
  if (previous && profile.weight === previous.weight && profile.targetWeight === previous.targetWeight && profile.goal === previous.goal) delete errors.targetWeight;
  if (Object.keys(errors).length) throw new HttpError(400, Object.values(errors)[0], errors);
}

export const profileRouter = Router();
profileRouter.use(requireUser);
profileRouter.post("/setup", async (req, res) => {
  const profile = parse(profileSchema, req.body.profile);
  assertProfile(profile);
  const targets = profile.autoTargets ? estimateTargets(profile) : parse(targetsSchema, req.body.targets);
  const current = await memberState(req.user);
  if (current.onboarded) throw new HttpError(409, "Setup is complete. Edit your profile in Settings.");
  const updated = await Journal.updateOne({ owner: req.user._id, revision: current.revision, onboarded: false }, {
    $set: { profile: { ...profile, avatar: null, startingWeight: profile.weight }, targets, onboarded: true },
    $push: {
      goalHistory: { id: uid(), date: today(), ...profileSnapshot(profile) },
      targetHistory: { id: uid(), date: today(), targets, reason: "Initial setup" },
      notifications: { $each: [{ id: uid(), title: "Your profile is ready", text: "You can now create a personalised meal plan.", date: today(), read: false }], $position: 0 },
    },
    $inc: { revision: 1 },
  });
  if (!updated.modifiedCount) throw new HttpError(409, "Your profile changed in another session. Try again.");
  res.json({ user: await memberState(req.user) });
});
