import { Router } from "express";
import { z } from "zod";
import { addDays, toMillimes, today, uid, weekStart } from "../src/lib/core.js";
import { memberState, requireUser } from "./auth.js";
import { HttpError, parse } from "./http.js";
import { saveJournal } from "./journal.js";
import {
  allowRecipe,
  assertBudget,
  assertCompleteQuote,
  assertPlannerProfile,
  availablePrices,
  findRecipe,
  generatePlan,
  plannerInputs,
  quoteBasket,
  slots,
} from "./planning-service.js";
import { recipeCanBePriced } from "./prices.js";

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
  revision: revisionField.optional(),
});
const entryChoice = z.object({
  id: z.string().max(100).optional(),
  date: z.iso.date(),
  slot: z.enum(slots),
  servings: z.number().min(0.1).max(30),
  extra: z.number().min(0).max(6).default(0),
});
const entrySettings = entryChoice.extend({
  recipeId: z.string().min(1).max(50),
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

function previousEntry(state, input) {
  const old = state.plan.find((row) =>
    input.id
      ? row.id === input.id
      : row.date === input.date && row.slot === input.slot,
  );
  if (
    (input.id && !old) ||
    (old &&
      (old.date !== input.date ||
        old.slot !== input.slot ||
        state.logs.some((log) => log.planId === old.id)))
  ) {
    throw new HttpError(
      422,
      "This entry changed or was already logged. Reopen the meal before editing it.",
    );
  }
  return old;
}

function entryQuote(state, input, id, recipe, prices) {
  const entry = {
    id,
    date: input.date,
    slot: input.slot,
    servings: input.servings,
    extra: input.extra,
    recipeId: recipe.id,
    recipeVersion: recipe.version,
    goalRevisionId: state.goalHistory[0]?.id,
    snapshot: recipe,
  };
  const entries = [...state.plan.filter((row) => row.id !== id), entry];
  const quote = quotePlanWeek(state, entries, weekStart(entry.date), prices);
  return { entry, entries, quote };
}

function quotePlanWeek(state, entries, week, prices) {
  return quoteBasket({
    plan: entries,
    logs: state.logs,
    pantry: state.pantry,
    prices,
    stores: state.profile.stores,
    policy: state.profile.storePolicy,
    week,
    previous: shoppingForWeek(state, week),
    budget: toMillimes(state.profile.budget),
  });
}

plannerRouter.post("/choices", async (req, res) => {
  const input = parse(entryChoice, req.body);
  safeDate(input.date);
  const state = await memberState(req.user);
  assertPlannerProfile(state);
  const id = previousEntry(state, input)?.id || uid();
  const { recipes, prices } = await plannerInputs();
  const { stores, storePolicy } = state.profile;
  const recipeIds = recipes
    .filter(
      (recipe) =>
        allowRecipe(recipe, state.profile) &&
        recipeCanBePriced(recipe, prices, stores, storePolicy) &&
        entryQuote(state, input, id, recipe, prices).quote.totals.total !==
          null,
    )
    .map((recipe) => recipe.id);
  res.json({ recipeIds });
});

plannerRouter.post("/entry/remove", async (req, res) => {
  const { id, revision } = parse(
    z.object({ id: z.string().min(1).max(100), revision: revisionField }),
    req.body,
  );
  const state = await memberState(req.user);
  assertPlannerProfile(state);
  verifyRevision(state, revision);
  const old = state.plan.find((entry) => entry.id === id);
  if (!old) throw new HttpError(404, "This planned meal is unavailable.");
  safeDate(old.date);
  if (state.logs.some((log) => log.planId === id))
    throw new HttpError(422, "This meal is already in your food log.");
  const entries = state.plan.filter((entry) => entry.id !== id);
  const quote = quotePlanWeek(
    state,
    entries,
    weekStart(old.date),
    await availablePrices(),
  );
  res.json({
    user: await saveJournal(
      req.user,
      revision,
      planUpdate(state, entries, quote, "Previous meal selection"),
    ),
  });
});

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
    assertBudget(quote);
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
    const old = previousEntry(state, input);
    const [recipe, prices] = await Promise.all([
      findRecipe(input.recipeId),
      availablePrices(),
    ]);
    if (!allowRecipe(recipe, state.profile))
      throw new HttpError(
        422,
        state.profile.allergies.length
          ? "Allergen and cross-contact information is unverified for the saved recipes."
          : "This recipe does not match your profile or is unavailable.",
      );
    const { storePolicy, stores } = state.profile;
    if (!recipeCanBePriced(recipe, prices, stores, storePolicy)) {
      const missing = recipe.ingredients
        .filter(
          (part) =>
            !prices
              .get(part.key)
              ?.some(
                (price) =>
                  price.unit === part.unit && stores.includes(price.store),
              ),
        )
        .map((part) => part.name);
      throw new HttpError(
        422,
        "This recipe has no complete price at your selected stores. Choose a fully priced recipe or change your store preferences.",
        { missing },
      );
    }
    const { entry, entries, quote } = entryQuote(
      state,
      input,
      old?.id || uid(),
      recipe,
      prices,
    );
    assertCompleteQuote(quote);
    if (!save) return res.json({ entry, quote, revision: state.revision });
    assertBudget(quote);
    return res.json({
      user: await saveJournal(
        req.user,
        state.revision,
        planUpdate(state, entries, quote, "Previous meal selection"),
      ),
    });
  });
}
