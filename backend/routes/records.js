import { Router } from "express";
import { z } from "zod";
import {
  activityCalories,
  activityTypes,
  activityWeight,
  estimateTargets,
  periodKey,
  scaleNutrition,
  sumNutrition,
  today,
  uid,
} from "../../frontend/src/lib/core.js";
import { memberState, requireUser } from "./auth.js";
import { loadCatalogue } from "./catalogue.js";
import { HttpError, parse } from "../utils/http.js";
import { saveJournal } from "../services/journal.js";
import { PhotoFile, Report, Recipe } from "../../database/models.js";
import { assertPhoto, removePhotoFile } from "./photos.js";
import { revisionField, verifyRevision } from "./planner.js";
import { deductRecipe, findRecipe, slots } from "../services/planning/planning-service.js";
import { findOwnedVariation, requireRecipeAccess } from "../services/recipes/recipe-access.js";
import { profileChanges } from "./profile.js";
import { mainIngredients } from "../services/planning/meal-preferences.js";

const pastDate = z.iso
  .date()
  .refine((date) => date <= today(), "Choose today or a past date.");
const id = z.string().min(1).max(100);
const note = z.string().max(1500).optional();
const measure = z.number().min(0).max(5000);
const nutrition = z.object({
  calories: z.number().min(0).max(20000),
  protein: measure,
  carbs: measure,
  fat: measure,
});
const part = z.object({
  foodId: id,
  quantity: z.number().positive().max(5000),
});
const amount = z.number().min(0.1).max(30);
const editFood = z.object({
  id: id.optional(),
  revision: revisionField,
  date: pastDate,
  slot: z.enum(slots),
  mode: z.enum(["catalog", "manual", "recipe", "estimate"]),
  name: z.string().trim().max(200).default(""),
  recipeId: id.optional(),
  planId: id.optional(),
  variantId: id.optional(),
  servings: amount.default(1),
  foods: z.array(part).max(20).optional(),
  nutrition: nutrition.optional(),
  estimateSource: z.string().max(120).optional(),
  estimateAssumptions: z.string().max(400).optional(),
  savedMealId: id.optional(),
  photo: id.nullable().optional(),
  saveMeal: z.boolean().default(false),
  deduct: z.boolean().default(false),
});
const recordActivity = z.object({
  id,
  date: pastDate,
  type: z.enum(activityTypes.map((type) => type.id)),
  minutes: z.number().int().min(1).max(720),
  name: z.string().trim().max(80).optional(),
  notes: note,
  manualEnergy: z
    .union([z.literal(""), z.number().min(0).max(10000)])
    .optional(),
});
const steps = z.object({
  id,
  date: pastDate,
  steps: z.number().int().min(0).max(100000),
});
const activityPatch = z.object({
  revision: revisionField,
  activities: z.array(recordActivity).max(2000).optional(),
  stepLogs: z.array(steps).max(2000).optional(),
  favorites: z.array(id).max(1000).optional(),
  readNotifications: z.array(id).max(200).optional(),
});
export const recordsRouter = Router();
recordsRouter.use(requireUser);
recordsRouter.post("/displayed-badges", async (req, res) => {
  const { badges, revision } = parse(z.object({
    badges: z.array(id).min(1).max(3).nullable(),
    revision: revisionField,
  }), req.body);
  const state = await memberState(req.user);
  verifyRevision(state, revision);
  const earned = new Set(state.progression.awards.map(({ id }) => id));
  if (badges && (new Set(badges).size !== badges.length || badges.some((badge) => !earned.has(badge))))
    throw new HttpError(422, "Choose up to three different badges you have earned.");
  res.json({ user: await saveJournal(req.user, revision, { displayedBadges: badges }) });
});
recordsRouter.post("/recipe-note", async (req, res) => {
  const { recipeId, text, revision } = parse(z.object({
    recipeId: id, text: z.string().trim().max(500), revision: revisionField,
  }), req.body);
  if (req.user.demo)
    throw new HttpError(403, "Sign in to your own account to save a private note.");
  requireRecipeAccess(req.user, recipeId);
  const state = await memberState(req.user);
  verifyRevision(state, revision);
  const recipeNotes = (state.recipeNotes || []).filter((row) => row.recipeId !== recipeId);
  if (text) recipeNotes.unshift({ id: recipeId, recipeId, text });
  if (recipeNotes.length > 400) throw new HttpError(422, "Remove a recipe note to make room.");
  res.json({ user: await saveJournal(req.user, revision, { recipeNotes }) });
});
recordsRouter.post("/update", async (req, res) => {
  const input = parse(activityPatch, req.body);
  const state = await memberState(req.user);
  verifyRevision(state, input.revision);
  const changes = {};
  if (input.activities)
    changes.activities = input.activities.map((row) => {
      const old = state.activities.find((item) => item.id === row.id);
      const weight = activityWeight(
        state,
        row.date,
        old?.date === row.date ? old.weight : undefined,
      );
      if (row.type === "other" && !row.name)
        throw new HttpError(422, "Enter a name for this activity.");
      return {
        ...row,
        weight,
        calories:
          row.type === "other"
            ? row.manualEnergy === ""
              ? null
              : (row.manualEnergy ?? null)
            : weight
              ? activityCalories(row.type, weight, row.minutes)
              : null,
      };
    });
  if (input.stepLogs) {
    if (
      new Set(input.stepLogs.map((row) => row.date)).size !==
      input.stepLogs.length
    )
      throw new HttpError(422, "Keep one step total per day.");
    changes.stepLogs = input.stepLogs;
  }
  if (input.favorites) changes.favorites = [...new Set(input.favorites)];
  if (input.readNotifications)
    changes.notifications = state.notifications.map((row) => ({
      ...row,
      read: row.read || input.readNotifications.includes(row.id),
    }));
  return res.json({
    user: await saveJournal(req.user, state.revision, changes),
  });
});

// The journal is already scoped to the authenticated member.
recordsRouter.get("/food", async (req, res) => {
  const { logs, revision } = await memberState(req.user);
  res.json({ logs, revision });
});

recordsRouter.get("/food/:id", async (req, res) => {
  const { logs, revision } = await memberState(req.user);
  const log = logs.find((row) => row.id === req.params.id);
  if (!log) throw new HttpError(404, "This meal is unavailable.");
  res.json({ log, revision });
});

// Keep the existing POST forms working for clients with a cached frontend.
recordsRouter.post("/food", saveFood);
recordsRouter.put("/food/:id", saveFood);
recordsRouter.delete("/food/:id", removeFood);
recordsRouter.post("/food/remove", removeFood);

function foodPayload(req) {
  if (!req.params.id) return req.body;
  if (req.body?.id !== undefined && req.body.id !== req.params.id)
    throw new HttpError(400, "The meal IDs do not match.");
  return { ...req.body, id: req.params.id };
}

async function saveFood(req, res) {
  const input = parse(editFood, foodPayload(req));
  const state = await memberState(req.user);
  const editing = req.method === "PUT" || req.body.edit === true;
  const old = state.logs.find((row) => row.id === input.id);
  if (editing && !old) throw new HttpError(404, "This meal is unavailable.");
  if (old && !editing) return res.json({ user: state });
  verifyRevision(state, input.revision);
  const planned = input.planId
    ? state.plan.find((row) => row.id === input.planId)
    : null;
  if (
    input.planId &&
    (!planned ||
      planned.skipped ||
      planned.date !== input.date ||
      planned.slot !== input.slot ||
      planned.recipeId !== input.recipeId)
  ) {
    throw new HttpError(
      422,
      "This planned meal could not be matched to your plan.",
    );
  }
  // Allow edits to this log while blocking duplicate planned meals.
  if (
    planned &&
    state.logs.some((row) => row.planId === planned.id && row.id !== input.id)
  ) {
    throw new HttpError(409, "This planned meal is already in your food log.");
  }
  await assertPhoto(req.user._id, input.photo, "meal");
  let name = input.name;
  let values = input.nutrition;
  let emoji = "🍽️";
  let snapshot = old?.snapshot;
  let ingredients = old?.foods;
  let source = old?.source || "Manual log";
  let estimateSource = input.estimateSource || old?.estimateSource;
  let assumptions = input.estimateAssumptions || old?.assumptions;
  let servings = input.servings;
  if (input.mode === "recipe") {
    // Prefer the saved recipe so catalogue changes leave past meals intact.
    const savedSnapshot =
      planned?.snapshot ||
      (old?.recipeId === input.recipeId ? old?.snapshot : null);
    if (!savedSnapshot) requireRecipeAccess(req.user, input.recipeId);
    const recipe = savedSnapshot || (input.variantId
      ? findOwnedVariation(req.user, state, input.recipeId, input.variantId)
      : await findRecipe(input.recipeId));
    if (!recipe) throw new HttpError(404, "This recipe is unavailable.");
    if (state.profile?.allergies?.length)
      throw new HttpError(
        422,
        "Confirm the ingredients yourself and use manual logging. The recipe's allergen information is unverified.",
      );
    name = recipe.name;
    emoji = recipe.emoji;
    source = recipe.variantId ? "Personal recipe estimate" : "Catalogue estimate";
    values = scaleNutrition(recipe.nutrition, input.servings);
    snapshot = recipe;
    ingredients = recipe.ingredients.map((part) => ({
      ...part,
      quantity: (part.quantity * input.servings) / recipe.servings,
    }));
  } else if (input.mode === "catalog") {
    if (state.profile?.allergies?.length)
      throw new HttpError(
        422,
        "Use manual logging with ingredients you have verified for your allergies.",
      );
    const { foods } = await loadCatalogue();
    if (!input.foods?.length)
      throw new HttpError(422, "Add at least one ingredient.");
    ingredients = input.foods.map((row) => {
      const food = foods.find((item) => item.id === row.foodId);
      if (!food || !(food.gramsPerUnit > 0))
        throw new HttpError(
          422,
          "An ingredient lacks a usable nutrition estimate.",
        );
      return {
        ...row,
        name: food.name,
        unit: food.unit,
        basis: food.basis,
        nutrition: scaleNutrition(
          food.nutrition,
          (row.quantity * food.gramsPerUnit) / 100,
        ),
      };
    });
    values = sumNutrition(ingredients.map((row) => row.nutrition));
    name ||= ingredients
      .map((row) => row.name)
      .join(" + ")
      .slice(0, 200);
    source = "Catalogue ingredient estimate";
    servings = 1;
  } else {
    if (!name || !values)
      throw new HttpError(
        422,
        "Give the meal a name and enter nutrition values.",
      );
    values = scaleNutrition(values, servings);
    if (input.savedMealId) {
      const saved = state.savedMeals.find(
        (row) => row.id === input.savedMealId,
      );
      if (!saved) throw new HttpError(404, "This saved meal is unavailable.");
      if (state.profile?.allergies?.length && saved.foods?.length)
        throw new HttpError(
          422,
          "Use a manual entry after checking ingredients for your current allergies.",
        );
      source = saved.source || "Saved meal";
      estimateSource = saved.estimateSource;
      assumptions = saved.assumptions;
      ingredients = saved.foods?.map((part) => ({
        ...part,
        quantity: part.quantity * servings,
      }));
    }
    if (input.mode === "estimate") source = "Editable AI estimate";
    if (old?.foods?.length && old.servings !== servings)
      ingredients = old.foods.map((part) => ({
        ...part,
        quantity: (part.quantity * servings) / old.servings,
      }));
  }
  const deduct = Boolean(!old && input.deduct && snapshot && !planned?.leftoverFrom);
  const stock = deduct
    ? deductRecipe(
        state.pantry,
        snapshot,
        servings + (planned?.extra || 0),
        input.date,
      )
    : null;
  const log = {
    id: input.id || uid(),
    date: input.date,
    slot: input.slot,
    name,
    emoji,
    nutrition: values,
    servings,
    source,
    photo: input.photo ?? null,
    foods: ingredients,
    snapshot,
    estimateSource,
    assumptions,
    recipeId: input.recipeId || old?.recipeId,
    planId: planned?.id || old?.planId,
    deductedPantry: deduct || old?.deductedPantry,
    uncoveredIngredients: stock?.uncovered ?? old?.uncoveredIngredients,
    recordedAt: old ? old.recordedAt : new Date().toISOString(),
  };
  const logs = old
    ? state.logs.map((row) => (row.id === log.id ? log : row))
    : [...state.logs, log];
  const savedMeals = input.saveMeal
    ? [
        ...state.savedMeals,
        {
          id: uid(),
          name,
          emoji,
          nutrition: values,
          servings: 1,
          foods: ingredients,
          source,
          estimateSource,
          assumptions,
        },
      ].slice(-100)
    : state.savedMeals;
  const user = await saveJournal(req.user, state.revision, {
    logs,
    savedMeals,
    pantry: stock?.pantry ?? state.pantry,
    ...(state.shopping && (deduct || planned)
      ? { shopping: { ...state.shopping, needsRefresh: true } }
      : {}),
  });
  if (old?.photo && old.photo !== log.photo)
    await cleanup(req.user._id, old.photo);
  res.json({ user });
}

async function cleanup(owner, id) {
  const photo = id && (await PhotoFile.findOne({ owner, id }));
  if (photo)
    await removePhotoFile(photo).catch(() =>
      console.warn("Unused Wellora upload cleanup failed."),
    );
}

async function removeFood(req, res) {
  const input = parse(z.object({ id, revision: revisionField }), foodPayload(req));
  const state = await memberState(req.user);
  verifyRevision(state, input.revision);
  const removed = state.logs.find((row) => row.id === input.id);
  if (!removed) throw new HttpError(404, "This meal is unavailable.");
  const user = await saveJournal(req.user, state.revision, {
    logs: state.logs.filter((row) => row.id !== input.id),
    mealReviews: (state.mealReviews ?? []).filter((row) => row.id !== input.id),
    ...(state.shopping && removed?.planId
      ? { shopping: { ...state.shopping, needsRefresh: true } }
      : {}),
  });
  if (!user.logs.some((row) => row.photo === removed?.photo))
    await cleanup(req.user._id, removed?.photo);
  res.json({ user });
}

recordsRouter.post("/meal-review", async (req, res) => {
  const input = parse(
    z.object({
      id,
      revision: revisionField,
      rating: z.enum(["like", "dislike", "effort"]).nullable(),
      ingredient: id.optional(),
    }),
    req.body,
  );
  const state = await memberState(req.user);
  verifyRevision(state, input.revision);
  const log = state.logs.find((row) => row.id === input.id);
  const recipe = log?.snapshot;
  if (!recipe?.id || !recipe.ingredients?.length)
    throw new HttpError(404, "Log a Wellora recipe before reviewing it.");
  if (
    input.ingredient &&
    (input.rating === "effort" ||
      !recipe.ingredients.some(({ foodId }) => foodId === input.ingredient))
  ) {
    throw new HttpError(422, "Choose an ingredient from the logged recipe.");
  }
  const reviews = (state.mealReviews ?? []).filter((row) => row.id !== log.id);
  if (input.rating) {
    reviews.unshift({
      id: log.id,
      recipeId: recipe.id,
      date: today(),
      origin: recipe.origin,
      rating: input.rating,
      ingredient: input.ingredient,
      ingredients: mainIngredients(recipe),
    });
  }
  res.json({
    user: await saveJournal(req.user, state.revision, {
      mealReviews: reviews.slice(0, 500),
    }),
  });
});

recordsRouter.post("/progress", async (req, res) => {
  const input = parse(
    z.object({
      id,
      revision: revisionField,
      date: pastDate,
      weight: z.number().min(35).max(350),
      frequency: z.enum(["weekly", "monthly"]),
      waist: z.number().min(30).max(250).nullable(),
      notes: note,
      photo: id.nullable(),
    }),
    req.body,
  );
  const state = await memberState(req.user);
  verifyRevision(state, input.revision);
  if (!state.profile)
    throw new HttpError(
      422,
      "Finish setup with your starting weight and check-in frequency.",
    );
  if (
    state.progress.some(
      (row) =>
        row.id !== input.id &&
        periodKey(row.date, input.frequency) ===
          periodKey(input.date, input.frequency),
    )
  ) {
    throw new HttpError(
      422,
      "This period already has a check-in. Edit the existing entry.",
    );
  }
  await assertPhoto(req.user._id, input.photo, "progress");
  const { revision, ...row } = input;
  const old = state.progress.find((entry) => entry.id === row.id);
  const progress = [
    ...state.progress.filter((entry) => entry.id !== row.id),
    row,
  ].sort((a, b) => a.date.localeCompare(b.date));
  const weight = progress.at(-1).weight;
  const profile = { ...state.profile, weight };
  const targets = profile.autoTargets
    ? estimateTargets(profile)
    : state.targets;
  const changes = profileChanges(state, profile, targets, "Progress check-in");
  const reached =
    (profile.goal === "loss" && weight <= profile.targetWeight) ||
    (["gain", "bulk"].includes(profile.goal) && weight >= profile.targetWeight);
  if (
    reached &&
    !state.goalHistory.some(
      (entry) =>
        entry.completedAt &&
        entry.goal === profile.goal &&
        entry.targetWeight === profile.targetWeight,
    )
  ) {
    changes.goalHistory = [
      {
        id: uid(),
        date: today(),
        completedAt: today(),
        status: "completed",
        goal: profile.goal,
        weight,
        targetWeight: profile.targetWeight,
        targetDate: profile.targetDate,
      },
      ...changes.goalHistory,
    ].slice(0, 100);
  }
  const user = await saveJournal(req.user, revision, { ...changes, progress });
  if (
    old?.photo &&
    old.photo !== input.photo &&
    !user.progress.some((row) => row.photo === old.photo)
  )
    await cleanup(req.user._id, old.photo);
  return res.json({ user });
});

recordsRouter.post("/report", async (req, res) => {
  const input = parse(
    z.object({ recipeId: id, reason: z.string().trim().min(5).max(600) }),
    req.body,
  );
  const recipe = await Recipe.findOne({ recipeId: input.recipeId }).select(
    "name",
  );
  if (!recipe) throw new HttpError(404, "This recipe no longer exists.");
  await Report.create({ ...input, subject: recipe.name, owner: req.user._id });
  return res.sendStatus(204);
});
