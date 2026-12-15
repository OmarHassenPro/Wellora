import { createHash } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { addDays, today, uid, weekStart } from "../../frontend/src/lib/core.js";
import { memberState, requireUser } from "./auth.js";
import { HttpError, parse } from "../utils/http.js";
import { saveJournal } from "../services/journal.js";
import {
  allowRecipe,
  assertBudget,
  assertCompleteQuote,
  assertPlannerProfile,
  availablePrices,
  defaultWeekBudget,
  findRecipe,
  generatePlan,
  plannerInputs,
  quoteBasket,
  shoppingForPricing,
  slots,
} from "../services/planning/planning-service.js";
import { recipeCanBePriced, recipePriceBreakdown } from "../services/planning/prices.js";
import { findOwnedVariation, hasRecipeAccess, requireRecipeAccess } from "../services/recipes/recipe-access.js";
import { rankWeeklyRecipes } from "../services/planning/planner-ai.js";
import { membership } from "../services/accounts/subscriptions.js";
import { learnMealPreferences } from "../services/planning/meal-preferences.js";

export const revisionField = z.number().int().min(0);
const previewField = z
  .string()
  .regex(/^[a-f0-9]{64}$/)
  .optional();
const weekField = z.iso
  .date()
  .refine(
    (date) => date === weekStart(date),
    "Choose a Monday as the start of the week.",
  );
const draftPick = z.object({
  date: z.iso.date(),
  slot: z.enum(slots),
  recipeId: z.string().min(1).max(50),
});
const draftServing = draftPick.extend({
  servings: z.number().min(0.1).max(30).optional(),
});
const settings = z.object({
  week: weekField.default(() => addDays(weekStart(), 7)),
  days: z.number().int().min(1).max(7).default(7),
  slots: z
    .array(z.enum(slots))
    .min(1)
    .max(4)
    .default(slots.slice(0, 3))
    .transform((rows) => [...new Set(rows)]),
  people: z.number().int().min(1).max(6).default(1),
  weeklyBudget: z.number().int().min(1).max(5_000_000),
  recipeRanks: z.array(z.string().min(1).max(50)).max(48).default([]),
  picks: z.array(draftServing).max(28).default([]),
  replace: draftPick.optional(),
  avoidRecipes: z.array(z.string().min(1).max(50)).max(28).default([]),
  preference: z
    .enum([
      "balanced",
      "pantry",
      "variety",
      "economy",
      "quick",
      "international",
    ])
    .default("balanced"),
  variant: z.number().int().min(0).max(1000000).default(0),
  repeat: z.boolean().default(false),
  extra: z.number().min(0).max(6).default(0),
  revision: revisionField.optional(),
  checkoutVersion: previewField,
});
const entryChoice = z.object({
  id: z.string().max(100).optional(),
  date: z.iso.date(),
  slot: z.enum(slots),
  servings: z.number().min(0.1).max(30),
  extra: z.number().min(0).max(6).default(0),
});
const entrySettings = entryChoice.extend({
  variantId: z.string().max(100).optional(),
  recipeId: z.string().min(1).max(50),
  revision: revisionField.optional(),
  checkoutVersion: previewField,
});

export function verifyRevision(state, revision) {
  if (state.revision !== revision)
    throw new HttpError(
      409,
      "This preview is out of date. Review the latest version and try again.",
    );
}

export function rememberShopping(state, next) {
  const current = state.shopping;
  // Remove both affected weeks before archiving the outgoing basket.
  const otherWeeks = state.shoppingHistory.filter(
    (list) => list.week !== next.week && list.week !== current?.week,
  );
  return current && current.week !== next.week
    ? [current, ...otherWeeks].slice(0, 14)
    : otherWeeks;
}

function checkoutVersion(quote, entries) {
  const selection = entries.map((entry) => [
    entry.date,
    entry.slot,
    entry.recipeId,
    entry.recipeVersion,
    entry.servings,
    entry.extra,
    entry.leftoverFrom,
  ]);
  const pricing = quote.items.map((item) => [
    item.id,
    item.productId,
    item.count,
    item.store,
    item.unit,
    item.packageSize,
    item.unitPrice,
    item.subtotal,
    item.actualCost,
  ]);
  // Tie confirmation to the exact meals and prices shown in the preview.
  return createHash("sha256")
    .update(
      JSON.stringify([
        quote.week,
        quote.budget,
        quote.stores,
        quote.chosenStore,
        selection,
        pricing,
      ]),
    )
    .digest("hex");
}

function verifyCheckout(expected, latest) {
  if (expected && expected !== latest)
    throw new HttpError(
      409,
      "The checkout estimate changed. Refresh this preview before saving.",
    );
}

function safeDate(date) {
  if (date < today() || date > addDays(today(), 70))
    throw new HttpError(
      422,
      "Choose an upcoming date within the next ten weeks.",
    );
}

function planUpdate(state, entries, quote, label) {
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
    planNeedsReview:
      state.planNeedsReview &&
      entries.some(
        (entry) =>
          entry.date >= today() &&
          !state.logs.some((log) => log.planId === entry.id) &&
          (entry.goalRevisionId !== state.goalHistory[0]?.id ||
            entry.targetRevisionId !== state.targetHistory[0]?.id),
      ),
    shopping: quote,
    shoppingHistory: rememberShopping(state, quote),
  };
}

export const plannerRouter = Router();
plannerRouter.use(requireUser);
plannerRouter.get("/pantry-ideas", async (req, res) => {
  const state = await memberState(req.user);
  if (!state.profile || !state.pantry.length) return res.json({ ideas: [] });
  const { recipes, prices } = await plannerInputs();
  const ideas = recipes
    .filter(
      (recipe) =>
        hasRecipeAccess(req.user, recipe.id) &&
        allowRecipe(recipe, state.profile),
    )
    .flatMap((recipe) => {
      const quote = recipePriceBreakdown(recipe, prices, {
        stores: state.profile.stores, policy: state.profile.storePolicy,
        pantry: state.pantry, servings: 1,
      });
      const have = quote.lines.filter(({ pantryUsed }) => pantryUsed > 0).length;
      return have && quote.checkout !== null
        ? [
            {
              id: recipe.id,
              name: recipe.name,
              have,
              missing: quote.lines.filter(({ needed }) => needed > 0).map(({ name }) => name),
              coverage: quote.lines.reduce((sum, line) => sum + line.pantryUsed / line.required, 0) / quote.lines.length,
              checkout: quote.checkout,
              pantrySavings: quote.pantrySavings,
              minutes: recipe.time,
            },
          ]
        : [];
    })
    .sort(
      (a, b) =>
        Number(b.checkout === 0) - Number(a.checkout === 0) ||
        (b.pantrySavings ?? 0) - (a.pantrySavings ?? 0) ||
        b.coverage - a.coverage || a.checkout - b.checkout || a.minutes - b.minutes,
    )
    .slice(0, 4);
  res.json({ ideas });
});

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

function keepLeftovers(state, id) {
  if (id && state.plan.some((entry) => entry.leftoverFrom === id))
    throw new HttpError(
      422,
      "Remove the linked leftover meals before changing this cook.",
    );
}

function entryQuote(state, input, id, recipe, prices, previous) {
  const entry = {
    id,
    date: input.date,
    slot: input.slot,
    servings: input.servings,
    extra: input.extra,
    recipeId: recipe.id,
    recipeVersion: recipe.version,
    goalRevisionId: state.goalHistory[0]?.id,
    targetRevisionId: state.targetHistory[0]?.id,
    snapshot: recipe,
  };
  const entries = [...state.plan.filter((row) => row.id !== id), entry];
  const quote = quotePlanWeek(
    state,
    entries,
    weekStart(entry.date),
    prices,
    previous,
  );
  return { entry, entries, quote };
}

function quotePlanWeek(state, entries, week, prices, previous, explainPurchases = true) {
  return quoteBasket({
    plan: entries,
    logs: state.logs,
    pantry: state.pantry,
    prices,
    stores: state.profile.stores,
    policy: state.profile.storePolicy,
    week,
    previous,
    budget: defaultWeekBudget(state, previous),
    explainPurchases,
  });
}

plannerRouter.post("/choices", async (req, res) => {
  const input = parse(entryChoice, req.body);
  safeDate(input.date);
  const state = await memberState(req.user);
  assertPlannerProfile(state);
  const old = previousEntry(state, input);
  const id = old?.id || uid();
  const [{ recipes, prices }, previous] = await Promise.all([
    plannerInputs(),
    shoppingForPricing(state, weekStart(input.date)),
  ]);
  const { stores, storePolicy } = state.profile;
  const baseline = quotePlanWeek(
    state,
    state.plan,
    weekStart(input.date),
    prices,
    previous,
  ).totals.total;
  const alternatives = recipes
    .filter(
      (recipe) =>
        hasRecipeAccess(req.user, recipe.id) &&
        allowRecipe(recipe, state.profile) &&
        recipeCanBePriced(recipe, prices, stores, storePolicy),
    )
    .flatMap((recipe) => {
      const { quote } = entryQuote(state, input, id, recipe, prices, previous);
      return quote.totals.total === null
        ? []
        : [
            {
              id: recipe.id,
              total: quote.totals.total,
              budget: quote.budget,
              delta: baseline === null ? null : quote.totals.total - baseline,
              nutritionDistance: old?.snapshot?.nutrition
                ? Math.abs(recipe.nutrition.calories - old.snapshot.nutrition.calories) / 400
                  + Math.abs(recipe.nutrition.protein - old.snapshot.nutrition.protein) / 25
                : null,
            },
          ];
    });
  res.json({ recipeIds: alternatives.map(({ id }) => id), alternatives });
});

plannerRouter.post("/leftovers", async (req, res) => {
  const input = parse(
    entryChoice.extend({
      source: z.string().min(1).max(100),
      revision: revisionField,
    }),
    req.body,
  );
  safeDate(input.date);
  const state = await memberState(req.user);
  assertPlannerProfile(state);
  verifyRevision(state, input.revision);
  const source = state.plan.find((row) => row.id === input.source);
  if (
    !source ||
    source.skipped ||
    source.leftoverFrom ||
    !source.extra ||
    input.date <= source.date ||
    input.date > addDays(source.date, 3)
  )
    throw new HttpError(
      422,
      "Choose a date one to three days after a meal with extra portions.",
    );
  requireRecipeAccess(req.user, source.recipeId);
  if (!allowRecipe(source.snapshot, state.profile))
    throw new HttpError(422, "This dish no longer fits your profile.");
  if (
    state.plan.some(
      (entry) => entry.date === input.date && entry.slot === input.slot,
    )
  )
    throw new HttpError(422, "Choose an empty meal slot.");
  const allocated = state.plan
    .filter((row) => row.leftoverFrom === source.id)
    .reduce((sum, row) => sum + row.servings, 0);
  if (allocated + input.servings > source.extra + 1e-8)
    throw new HttpError(
      422,
      "There are not enough unassigned portions from this meal.",
    );
  const entries = [
    ...state.plan,
    {
      ...source,
      id: uid(),
      date: input.date,
      slot: input.slot,
      servings: input.servings,
      extra: 0,
      leftoverFrom: source.id,
    },
  ];
  const week = weekStart(input.date);
  const [prices, previous] = await Promise.all([
    availablePrices(),
    shoppingForPricing(state, week),
  ]);
  const quote = quotePlanWeek(state, entries, week, prices, previous);
  res.json({
    user: await saveJournal(
      req.user,
      state.revision,
      planUpdate(state, entries, quote, "Before scheduling leftovers"),
    ),
  });
});

for (const save of [false, true]) {
  plannerRouter.post(
    save ? "/repeat/apply" : "/repeat/preview",
    async (req, res) => {
      const input = parse(
        z.object({
          week: weekField,
          source: weekField,
          people: settings.shape.people,
          weeklyBudget: settings.shape.weeklyBudget,
          revision: save ? revisionField : revisionField.optional(),
          checkoutVersion: save ? previewField.unwrap() : previewField,
        }),
        req.body,
      );
      safeDate(addDays(input.week, 6));
      if (input.source >= input.week)
        throw new HttpError(422, "Choose an earlier week to copy.");
      const state = await memberState(req.user);
      assertPlannerProfile(state);
      if (save) verifyRevision(state, input.revision);
      const { recipes, prices } = await plannerInputs();
      const lookup = new Map(recipes.map((recipe) => [recipe.id, recipe]));
      const previous = await shoppingForPricing(state, input.week);
      const existing = state.plan.filter(
        (entry) => weekStart(entry.date) === input.week,
      );
      const copies = [];
      const skipped = [];
      const originals = state.plan.filter(
        (row) => weekStart(row.date) === input.source,
      );
      for (let day = 0; day < 7; day++) {
        for (const old of originals.filter(
          (row) => row.date === addDays(input.source, day),
        )) {
          const date = addDays(input.week, day);
          const recipe = lookup.get(old.recipeId);
          if (
            old.leftoverFrom ||
            date < today() ||
            existing.some(
              (row) => row.date === date && row.slot === old.slot,
            ) ||
            !hasRecipeAccess(req.user, old.recipeId) ||
            !allowRecipe(recipe, state.profile)
          ) {
            skipped.push(old.snapshot.name);
            continue;
          }
          copies.push({
            id: uid(),
            date,
            slot: old.slot,
            servings: input.people,
            extra: 0,
            recipeId: recipe.id,
            recipeVersion: recipe.version,
            snapshot: recipe,
            goalRevisionId: state.goalHistory[0]?.id,
            targetRevisionId: state.targetHistory[0]?.id,
          });
        }
      }
      if (!copies.length)
        throw new HttpError(
          422,
          "No meals could be copied to open slots this week.",
        );
      const entries = [...state.plan, ...copies];
      const quote = quoteBasket({
        plan: entries,
        logs: state.logs,
        pantry: state.pantry,
        prices,
        stores: state.profile.stores,
        policy: state.profile.storePolicy,
        week: input.week,
        previous,
        budget: input.weeklyBudget,
        budgetSource: "weekly-plan",
      });
      const version = checkoutVersion(quote, [...existing, ...copies]);
      if (save) verifyCheckout(input.checkoutVersion, version);
      assertBudget(quote);
      if (!save)
        return res.json({
          entries: copies,
          quote,
          revision: state.revision,
          checkoutVersion: version,
          skipped,
        });
      res.json({
        user: await saveJournal(
          req.user,
          state.revision,
          planUpdate(state, entries, quote, "Before repeating a week"),
        ),
      });
    },
  );
}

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
  keepLeftovers(state, id);
  safeDate(old.date);
  if (state.logs.some((log) => log.planId === id))
    throw new HttpError(422, "This meal is already in your food log.");
  const entries = state.plan.filter((entry) => entry.id !== id);
  const week = weekStart(old.date);
  const [prices, previous] = await Promise.all([
    availablePrices(),
    shoppingForPricing(state, week),
  ]);
  const quote = quotePlanWeek(state, entries, week, prices, previous);
  res.json({
    user: await saveJournal(
      req.user,
      revision,
      planUpdate(state, entries, quote, "Previous meal selection"),
    ),
  });
});

plannerRouter.post("/entry/skip", async (req, res) => {
  const { id, skipped, revision } = parse(
    z.object({ id: z.string().min(1).max(100), skipped: z.boolean(), revision: revisionField }),
    req.body,
  );
  const state = await memberState(req.user);
  assertPlannerProfile(state);
  const old = state.plan.find((entry) => entry.id === id);
  if (!old) throw new HttpError(404, "This planned meal is unavailable.");
  if (Boolean(old.skipped) === skipped) return res.json({ user: state });
  verifyRevision(state, revision);
  if (old.date > today()) throw new HttpError(422, "You can skip meals scheduled for today or earlier.");
  if (state.logs.some((log) => log.planId === id))
    throw new HttpError(422, "This meal is already in your food log.");
  if (skipped && state.plan.some((entry) => entry.leftoverFrom === id && !entry.skipped))
    throw new HttpError(422, "Skip or move the linked leftover meals first.");
  if (!skipped && state.plan.some((entry) => entry.id === old.leftoverFrom && entry.skipped))
    throw new HttpError(422, "Restore the original meal before restoring its leftovers.");

  const entries = state.plan.map((entry) => entry.id === id ? { ...entry, skipped } : entry);
  const week = weekStart(old.date);
  let changes = { plan: entries };
  if (old.date === today()) {
    const [prices, previous] = await Promise.all([
      availablePrices(),
      shoppingForPricing(state, week),
    ]);
    const quote = quotePlanWeek(state, entries, week, prices, previous);
    changes = planUpdate(state, entries, quote, skipped ? "Before skipping a meal" : "Before restoring a meal");
  }
  res.json({ user: await saveJournal(req.user, revision, changes) });
});

const repairChoice = z.object({
  id: z.string().min(1).max(100),
  reason: z.enum(["missed", "out", "quick"]),
});

function repairBasketChanges(before, after) {
  const oldItems = new Map(
    before.items
      .filter((item) => !item.purchased)
      .map((item) => [item.id, item]),
  );
  const newItems = new Map(
    after.items
      .filter((item) => !item.purchased)
      .map((item) => [item.id, item]),
  );
  return [...new Set([...oldItems.keys(), ...newItems.keys()])].flatMap(
    (id) => {
      const old = oldItems.get(id),
        next = newItems.get(id);
      const oldAmount = old?.purchaseQuantity ?? 0,
        newAmount = next?.purchaseQuantity ?? 0;
      const oldUnpriced = old?.missing ? (old.needed ?? null) : null;
      const newUnpriced = next?.missing ? (next.needed ?? null) : null;
      if (
        oldAmount === newAmount &&
        oldUnpriced === newUnpriced &&
        (!newAmount || old?.productId === next?.productId)
      )
        return [];
      const item = next ?? old;
      return [
        {
          id,
          name: item.ingredientName || item.name,
          unit: item.unit,
          before: oldAmount,
          after: newAmount,
          oldUnpriced,
          newUnpriced,
          oldProduct: oldAmount ? old?.name : null,
          newProduct: newAmount ? next?.name : null,
        },
      ];
    },
  );
}

for (const save of [false, true]) {
  plannerRouter.post(save ? "/repair" : "/repair/preview", async (req, res) => {
    const input = parse(
      save
        ? repairChoice.extend({
            revision: revisionField,
            checkoutVersion: previewField.unwrap(),
          })
        : repairChoice,
      req.body,
    );
    const state = await memberState(req.user);
    assertPlannerProfile(state);
    if (save) verifyRevision(state, input.revision);
    const old = state.plan.find(({ id }) => id === input.id);
    if (!old) throw new HttpError(404, "This planned meal is unavailable.");

    const date = today(),
      week = weekStart(old.date);
    const quick = input.reason === "quick";
    if (quick) safeDate(old.date);
    if (week < weekStart(date) || old.date > addDays(date, 70))
      throw new HttpError(
        422,
        "Choose a meal in this week or an upcoming week.",
      );
    const logged = new Set(state.logs.map((log) => log.planId));
    if (logged.has(old.id))
      throw new HttpError(422, "This meal is already in your food log.");
    const linked = state.plan.filter((entry) => entry.leftoverFrom === old.id);
    if (
      linked.some(
        (entry) =>
          weekStart(entry.date) !== week ||
          entry.date < date ||
          logged.has(entry.id),
      )
    )
      throw new HttpError(
        422,
        "This meal has leftovers in another week or in your meal history. Choose a different meal to adjust.",
      );
    const [catalogue, previous] = await Promise.all([
      quick
        ? plannerInputs()
        : availablePrices().then((prices) => ({ prices })),
      shoppingForPricing(state, week),
    ]);
    const { prices } = catalogue;
    const { stores, storePolicy } = state.profile;
    const baseline = quotePlanWeek(
      state,
      state.plan,
      week,
      prices,
      previous,
      false,
    );
    const build = (recipe) =>
      state.plan.flatMap((entry) => {
        const source = entry.id === old.id;
        if (!source && entry.leftoverFrom !== old.id) return [entry];
        if (!recipe)
          return source ? [] : [{ ...entry, leftoverFrom: undefined }];
        return [
          {
            ...entry,
            ...(source && { leftoverFrom: undefined }),
            recipeId: recipe.id,
            recipeVersion: recipe.version,
            snapshot: recipe,
            goalRevisionId: state.goalHistory[0]?.id,
            targetRevisionId: state.targetHistory[0]?.id,
          },
        ];
      });
    let replacement;
    if (quick) {
      const learn = learnMealPreferences(state.mealReviews);
      const planned = new Set(
        state.plan
          .filter((entry) => weekStart(entry.date) === week)
          .map((entry) => entry.recipeId),
      );
      const options = catalogue.recipes
        .filter(
          (recipe) =>
            recipe.id !== old.recipeId &&
            recipe.category === old.slot &&
            recipe.time <= 15 &&
            hasRecipeAccess(req.user, recipe.id) &&
            allowRecipe(recipe, state.profile) &&
            recipeCanBePriced(recipe, prices, stores, storePolicy),
        )
        .flatMap((recipe) => {
          const quote = quotePlanWeek(
            state,
            build(recipe),
            week,
            prices,
            previous,
            false,
          );
          if (quote.totals.total === null) return [];
          const nutrition = old.snapshot.nutrition;
          const similarity =
            Math.abs(recipe.nutrition.calories - nutrition.calories) / 300 +
            Math.abs(recipe.nutrition.protein - nutrition.protein) / 20;
          return [
            {
              recipe,
              quote,
              score:
                similarity + learn(recipe) + Number(planned.has(recipe.id)),
            },
          ];
        });
      options.sort(
        (a, b) =>
          a.score - b.score ||
          a.quote.totals.total - b.quote.totals.total ||
          a.recipe.id.localeCompare(b.recipe.id),
      );
      replacement = options.find(
        ({ quote }) => quote.totals.total <= quote.budget,
      )?.recipe;
      if (!replacement) {
        const cheapest = options.reduce(
          (best, option) =>
            !best || option.quote.totals.total < best.quote.totals.total
              ? option
              : best,
          null,
        );
        if (cheapest) assertBudget(cheapest.quote);
        throw new HttpError(
          422,
          "No fully priced 15-minute swap matches this meal, your profile and your stores. Try a regular swap or choose a different meal.",
        );
      }
    } else if (
      linked.some(
        (entry) =>
          !hasRecipeAccess(req.user, entry.recipeId) ||
          !allowRecipe(entry.snapshot, state.profile),
      )
    ) {
      throw new HttpError(
        422,
        "A linked leftover meal no longer fits your profile or recipe access. Adjust that meal first.",
      );
    }
    const entries = build(replacement);
    const quote = quotePlanWeek(state, entries, week, prices, previous);
    if (quick || linked.length) {
      assertCompleteQuote(quote);
      assertBudget(quote);
    }
    const basketChanges = repairBasketChanges(baseline, quote);
    const version = createHash("sha256")
      .update(
        JSON.stringify([
          input.id,
          input.reason,
          checkoutVersion(
            quote,
            entries.filter((entry) => weekStart(entry.date) === week),
          ),
          baseline.totals.total,
          basketChanges,
        ]),
      )
      .digest("hex");
    if (save) {
      verifyCheckout(input.checkoutVersion, version);
      return res.json({
        user: await saveJournal(
          req.user,
          state.revision,
          planUpdate(state, entries, quote, "Before saving the week"),
        ),
      });
    }
    res.json({
      revision: state.revision,
      checkoutVersion: version,
      basketChanges,
      before: {
        total: baseline.totals.total,
        estimated: baseline.totals.estimated,
      },
      after: { total: quote.totals.total, estimated: quote.totals.estimated },
      paid: quote.totals.actual,
      changes: [old, ...linked].map((entry) => ({
        id: entry.id,
        date: entry.date,
        slot: entry.slot,
        before: entry.snapshot.name,
        after:
          replacement?.name ??
          (entry.id === old.id ? null : entry.snapshot.name),
        fresh: !replacement && entry.id !== old.id,
      })),
    });
  });
}

for (const save of [false, true]) {
  plannerRouter.post(save ? "/apply" : "/preview", async (req, res) => {
    const input = parse(
      save
        ? settings.extend({
            revision: revisionField,
            checkoutVersion: previewField.unwrap(),
          })
        : settings,
      req.body,
    );
    safeDate(addDays(input.week, input.days - 1));
    const state = await memberState(req.user);
    assertPlannerProfile(state);
    if (save) verifyRevision(state, input.revision);
    const [{ recipes, prices }, previous] = await Promise.all([
      plannerInputs(),
      shoppingForPricing(state, input.week),
    ]);
    const allowedRecipes = recipes.filter((recipe) =>
      hasRecipeAccess(req.user, recipe.id),
    );
    const recipeRanks =
      save || input.picks.length || input.variant
        ? input.recipeRanks
        : await rankWeeklyRecipes(
            req.user,
            state,
            allowedRecipes,
            prices,
            input,
          );
    const { entries, quote, pricingPrevious } = generatePlan(
      state,
      allowedRecipes,
      prices,
      { ...input, recipeRanks },
      previous,
    );
    const weeklyEntries = entries.filter(
      (row) => weekStart(row.date) === input.week,
    );
    const existingIds = new Set(state.plan.map((entry) => entry.id));
    const picks = weeklyEntries
      .filter((entry) => !existingIds.has(entry.id))
      .map(({ date, slot, recipeId, servings }) => ({
        date,
        slot,
        recipeId,
        servings,
      }));
    const remainingIds = new Set(entries.map((row) => row.id));
    if (
      entries.some(
        (row) => row.leftoverFrom && !remainingIds.has(row.leftoverFrom),
      )
    )
      throw new HttpError(
        422,
        "Remove leftover meals linked to this week's cooks before replacing the plan.",
      );
    const version = checkoutVersion(quote, weeklyEntries);
    if (!save) {
      assertBudget(quote);
      const basket = {
        plan: entries,
        logs: state.logs,
        prices,
        stores: quote.chosenStore ? [quote.chosenStore] : quote.stores,
        policy: state.profile.storePolicy,
        week: input.week,
        previous: pricingPrevious,
        budget: input.weeklyBudget,
      };
      const coverage = Object.create(null);
      const withPantry = quoteBasket({
        ...basket,
        pantry: state.pantry,
        mealCoverage: coverage,
      });
      const withoutPantry = state.pantry.length
        ? quoteBasket({ ...basket, pantry: [] })
        : withPantry;
      const pantrySavings =
        withoutPantry.totals.total === null || withPantry.totals.total === null
          ? null
          : Math.max(0, withoutPantry.totals.total - withPantry.totals.total);
      return res.json({
        entries: weeklyEntries,
        quote,
        revision: state.revision,
        checkoutVersion: version,
        recipeRanks,
        picks,
        pantrySavings,
        pantryByMeal: Object.fromEntries(
          Object.entries(coverage).map(([id, ingredients]) => [
            id,
            [...ingredients],
          ]),
        ),
      });
    }
    verifyCheckout(input.checkoutVersion, version);
    assertBudget(quote);
    return res.json({
      user: await saveJournal(
        req.user,
        state.revision,
        planUpdate(state, entries, quote, "Previous weekly plan"),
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
    keepLeftovers(state, old?.id);
    if (old?.leftoverFrom)
      throw new HttpError(
        422,
        "Remove this leftover from the calendar to plan a fresh meal instead.",
      );
    requireRecipeAccess(req.user, input.recipeId);
    const sameVariation = input.variantId && old?.snapshot?.variantId === input.variantId &&
      old.recipeId === input.recipeId && membership(req.user).tier === "pro";
    const [recipe, prices, previous] = await Promise.all([
      sameVariation ? old.snapshot : input.variantId
        ? findOwnedVariation(req.user, state, input.recipeId, input.variantId)
        : findRecipe(input.recipeId),
      availablePrices(),
      shoppingForPricing(state, weekStart(input.date)),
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
      previous,
    );
    assertCompleteQuote(quote);
    const version = checkoutVersion(quote, [entry]);
    if (!save)
      return res.json({
        entry,
        quote,
        revision: state.revision,
        checkoutVersion: version,
      });
    verifyCheckout(input.checkoutVersion, version);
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
