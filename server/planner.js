import { Router } from "express";
import { z } from "zod";
import { addDays, toMillimes, today, uid, weekStart } from "../src/lib/core.js";
import { memberState, requireUser } from "./auth.js";
import { HttpError, parse } from "./http.js";
import { saveJournal } from "./journal.js";
import {
  allowRecipe,
  assertBudget,
  assertPlannerProfile,
  availablePrices,
  findRecipe,
  generatePlan,
  plannerInputs,
  quoteBasket,
  slots,
} from "./planning-service.js";

export const revisionField = z.number().int().min(0);
const weekField = z.iso
  .date()
  .refine(
    (date) => date === weekStart(date),
    "Choose a Monday as the start of the week.",
  );
const settings = z.object({
  week: weekField,
  days: z.number().int().min(1).max(7).default(7),
  slots: z
    .array(z.enum(slots))
    .min(1)
    .max(4)
    .default(slots)
    .transform((rows) => [...new Set(rows)]),
  people: z.number().int().min(1).max(6).default(1),
  repeat: z.boolean().default(false),
  extra: z.number().min(0).max(6).default(0),
  acceptPartial: z.boolean().default(false),
  revision: revisionField.optional(),
});
const entrySettings = z.object({
  id: z.string().max(100).optional(),
  date: z.iso.date(),
  slot: z.enum(slots),
  recipeId: z.string().min(1).max(50),
  servings: z.number().min(0.1).max(30),
  extra: z.number().min(0).max(6).default(0),
  acceptPartial: z.boolean().default(false),
  revision: revisionField.optional(),
});

export function verifyRevision(state, revision) {
  if (state.revision !== revision)
    throw new HttpError(
      409,
      "This preview is out of date. Review the latest version and try again.",
    );
}

export function rememberShopping(state, next) {
  return state.shopping && state.shopping.week !== next.week
    ? [state.shopping, ...state.shoppingHistory].slice(0, 14)
    : state.shoppingHistory;
}

export function shoppingForWeek(state, week) {
  return state.shopping?.week === week
    ? state.shopping
    : state.shoppingHistory.find((row) => row.week === week);
}

function safeDate(date) {
  if (date < today() || date > addDays(today(), 70))
    throw new HttpError(
      422,
      "Choose an upcoming date within the next ten weeks.",
    );
}

function planUpdate(state, entries, quote, label, reviewed = false) {
  const previous = state.plan.filter(
    (row) => weekStart(row.date) === quote.week,
  );
  const oldPlan = previous.length
    ? [
        { id: uid(), date: today(), label, entries: previous },
        ...state.planHistory,
      ].slice(0, 12)
    : state.planHistory;
  return {
    plan: entries
      .filter((row) => row.date >= addDays(today(), -90))
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          slots.indexOf(a.slot) - slots.indexOf(b.slot),
      ),
    planHistory: oldPlan,
    planNeedsReview: !reviewed && state.planNeedsReview,
    shopping: quote,
    shoppingHistory: rememberShopping(state, quote),
  };
}

export const plannerRouter = Router();
plannerRouter.use(requireUser);
for (const save of [false, true]) {
  plannerRouter.post(save ? "/apply" : "/preview", async (req, res) => {
    const input = parse(settings, req.body);
    safeDate(addDays(input.week, input.days - 1));
    const state = await memberState(req.user);
    assertPlannerProfile(state);
    if (save) verifyRevision(state, input.revision);
    const { recipes, prices } = await plannerInputs();
    const { entries, quote } = generatePlan(state, recipes, prices, input);
    if (!save)
      return res.json({
        entries: entries.filter((row) => weekStart(row.date) === input.week),
        quote,
        revision: state.revision,
      });
    assertBudget(quote, input.acceptPartial);
    return res.json({
      user: await saveJournal(
        req.user,
        state.revision,
        planUpdate(state, entries, quote, "Previous weekly plan", true),
      ),
    });
  });
  plannerRouter.post(save ? "/entry" : "/entry/preview", async (req, res) => {
    const input = parse(entrySettings, req.body);
    safeDate(input.date);
    const state = await memberState(req.user);
    assertPlannerProfile(state);
    if (save) verifyRevision(state, input.revision);
    const old = state.plan.find((row) =>
      input.id
        ? row.id === input.id
        : row.date === input.date && row.slot === input.slot,
    );
    if (
      old &&
      (old.date !== input.date ||
        old.slot !== input.slot ||
        state.logs.some((log) => log.planId === old.id))
    ) {
      throw new HttpError(
        422,
        "A logged or past entry stays with its original plan.",
      );
    }
    const recipe = await findRecipe(input.recipeId);
    if (!allowRecipe(recipe, state.profile))
      throw new HttpError(
        422,
        state.profile.allergies.length
          ? "Allergen and cross-contact information is unverified for the saved recipes."
          : "This recipe does not match your profile or is unavailable.",
      );
    const entry = {
      id: old?.id || uid(),
      date: input.date,
      slot: input.slot,
      servings: input.servings,
      extra: input.extra,
      recipeId: recipe.id,
      recipeVersion: recipe.version,
      goalRevisionId: state.goalHistory[0]?.id,
      snapshot: recipe,
    };
    const entries = [...state.plan.filter((row) => row.id !== entry.id), entry];
    const week = weekStart(entry.date);
    const quote = quoteBasket({
      plan: entries,
      logs: state.logs,
      pantry: state.pantry,
      prices: await availablePrices(),
      stores: state.profile.stores,
      policy: state.profile.storePolicy,
      week,
      previous: shoppingForWeek(state, week),
      budget: toMillimes(state.profile.budget),
    });
    if (!save) return res.json({ entry, quote, revision: state.revision });
    assertBudget(quote, input.acceptPartial);
    return res.json({
      user: await saveJournal(
        req.user,
        state.revision,
        planUpdate(state, entries, quote, "Previous meal selection"),
      ),
    });
  });
}
