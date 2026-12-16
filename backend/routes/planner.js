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
// Extend a meal pick with its quoted portion data.
const draftServing = draftPick.extend({
  servings: z.number().min(0.1).max(30).optional(),
});
const settings = z.object({
  week: weekField.default(() => addDays(weekStart(), 7)),
  // Bound planning requests to one week.
  days: z.number().int().min(1).max(7).default(7),
  slots: z
    .array(z.enum(slots))
    .min(1)
    .max(4)
    .default(slots.slice(0, 3))
    .transform((rows) => [...new Set(rows)]),
  // Household size scales groceries independently of meal portions.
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
  // Accept only slots shared with the planner UI.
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

// Reject a save based on an older journal version.
export function verifyRevision(state, revision) {
  if (state.revision !== revision)
    throw new HttpError(
      409,
      "This preview is out of date. Review the latest version and try again.",
    );
}

// Retain the previous basket when planning moves to another week.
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

// Fingerprint both meal choices and prices to detect stale previews.
function checkoutVersion(quote, entries) {
  const selection = entries.map((entry) => [
    entry.date,
    entry.slot,
    entry.recipeId,
    entry.recipeVersion,
    entry.servings,
    // Include extra portions because they change shopping quantities.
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

// Compare the submitted quote fingerprint against the recalculated one.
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

// Produce the schedule and grocery changes together for one journal write.
function planUpdate(state, entries, quote, label) {
  const previous = state.plan.filter(
    (row) => weekStart(row.date) === quote.week,
  );
  // Archive only the week affected by this quote.
  const oldPlan = previous.length
    ? [
        { id: uid(), date: today(), label, entries: previous },
        ...state.planHistory,
      ].slice(0, 12)
    : state.planHistory;
  // Keep the retained plan separate from archived versions.
  return {
    plan: entries
      // Limit active plan history to the last ninety days and future entries.
      .filter((row) => row.date >= addDays(today(), -90))
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          slots.indexOf(a.slot) - slots.indexOf(b.slot),
      ),
    // Retain the preceding schedule alongside the new entries for later comparison.
    planHistory: oldPlan,
    // Other upcoming meals may still use outdated targets.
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
// Use current pantry quantities when suggesting dishes outside the weekly generator.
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
      // Price each idea against stock before comparing coverage.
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
              // Expose the cost still needed after using pantry stock.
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

// Resolve the original slot before applying the replacement request.
function previousEntry(state, input) {
  // Fall back to the occupied slot when no entry ID is supplied.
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

// Protect meals that supply portions to other planned entries.
function keepLeftovers(state, id) {
  if (id && state.plan.some((entry) => entry.leftoverFrom === id))
    throw new HttpError(
      422,
      "Remove the linked leftover meals before changing this cook.",
    );
}

// Quote the candidate in the context of the other scheduled meals.
function entryQuote(state, input, id, recipe, prices, previous) {
  const entry = {
    id,
    date: input.date,
    slot: input.slot,
    servings: input.servings,
    // Account for portions reserved for another meal.
    extra: input.extra,
    recipeId: recipe.id,
    recipeVersion: recipe.version,
    goalRevisionId: state.goalHistory[0]?.id,
    targetRevisionId: state.targetHistory[0]?.id,
    snapshot: recipe,
  };
  // Replace the old entry before calculating the new basket.
  const entries = [...state.plan.filter((row) => row.id !== id), entry];
  const quote = quotePlanWeek(
    state,
    entries,
    weekStart(entry.date),
    prices,
    previous,
  );
  // Return the edited entry alongside its whole-basket impact.
  return { entry, entries, quote };
}

function quotePlanWeek(state, entries, week, prices, previous, explainPurchases = true) {
  // Recalculate the basket with the proposed entry in place.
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

// A list of replacement choices leaves the saved plan untouched.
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
  // Quote the existing week as the reference for swap price differences.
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
      // Reprice this candidate as a replacement so shared packages count only once.
      const { quote } = entryQuote(state, input, id, recipe, prices, previous);
      return quote.totals.total === null
        ? []
        : [
            {
              id: recipe.id,
              // Compare alternatives by their effect on weekly checkout.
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

// Allocate cooked portions rather than purchasing their ingredients again.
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
  // Resolve leftover availability from the original planned meal.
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
  // Check existing leftovers against the latest dietary restrictions.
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
  // Allow tiny rounding differences in fractional servings.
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
      // Keep leftovers linked to the batch that produced them.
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
          // Only confirmation needs a previous checkout fingerprint.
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
      // Report skipped entries separately from successful copies.
      const skipped = [];
      const originals = state.plan.filter(
        (row) => weekStart(row.date) === input.source,
      );
      for (let day = 0; day < 7; day++) {
        for (const old of originals.filter(
          (row) => row.date === addDays(input.source, day),
        )) {
          const date = addDays(input.week, day);
          // Revisit the current catalogue when repeating an older plan.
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
            // A leftover needs its own slot identity even when it shares the original recipe.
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
      // Include existing meals when pricing the copied week.
      const entries = [...state.plan, ...copies];
      const quote = quoteBasket({
        plan: entries,
        logs: state.logs,
        pantry: state.pantry,
        prices,
        stores: state.profile.stores,
        policy: state.profile.storePolicy,
        // Anchor repeated meals to the destination week.
        week: input.week,
        previous,
        budget: input.weeklyBudget,
        budgetSource: "weekly-plan",
      });
      // Include existing meals and copied meals when checking a repeat quote.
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

// Removing a scheduled entry affects the weekly requirements as well.
plannerRouter.post("/entry/remove", async (req, res) => {
  const { id, revision } = parse(
    z.object({ id: z.string().min(1).max(100), revision: revisionField }),
    req.body,
  );
  const state = await memberState(req.user);
  assertPlannerProfile(state);
  verifyRevision(state, revision);
  // Resolve the requested meal from the member's current plan.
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

// Track skipped slots separately from consumed meals.
plannerRouter.post("/entry/skip", async (req, res) => {
  const { id, skipped, revision } = parse(
    z.object({ id: z.string().min(1).max(100), skipped: z.boolean(), revision: revisionField }),
    req.body,
  );
  // Resolve the slot from the member's own journal.
  const state = await memberState(req.user);
  assertPlannerProfile(state);
  const old = state.plan.find((entry) => entry.id === id);
  // Reject an action if its planned entry has disappeared.
  if (!old) throw new HttpError(404, "This planned meal is unavailable.");
  // Repeated skip requests leave the journal revision unchanged.
  if (Boolean(old.skipped) === skipped) return res.json({ user: state });
  verifyRevision(state, revision);
  if (old.date > today()) throw new HttpError(422, "You can skip meals scheduled for today or earlier.");
  if (state.logs.some((log) => log.planId === id))
    throw new HttpError(422, "This meal is already in your food log.");
  // Skipping a source meal would strand its active leftovers.
  if (skipped && state.plan.some((entry) => entry.leftoverFrom === id && !entry.skipped))
    throw new HttpError(422, "Skip or move the linked leftover meals first.");
  // Require an active source meal before restoring a leftover.
  if (!skipped && state.plan.some((entry) => entry.id === old.leftoverFrom && entry.skipped))
    throw new HttpError(422, "Restore the original meal before restoring its leftovers.");

  const entries = state.plan.map((entry) => entry.id === id ? { ...entry, skipped } : entry);
  const week = weekStart(old.date);
  let changes = { plan: entries };
  // Historical skips leave the original shopping list intact.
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

// Compare basket lines to explain the consequences of a proposed repair.
function repairBasketChanges(before, after) {
  // Compare only items the member still needs to buy.
  const oldItems = new Map(
    before.items
      .filter((item) => !item.purchased)
      .map((item) => [item.id, item]),
  );
  // Index the proposed lines to compare them with the original basket.
  const newItems = new Map(
    after.items
      .filter((item) => !item.purchased)
      .map((item) => [item.id, item]),
  );
  // Include products that appear on just one side of the repair.
  return [...new Set([...oldItems.keys(), ...newItems.keys()])].flatMap(
    (id) => {
      const old = oldItems.get(id),
        next = newItems.get(id);
      const oldAmount = old?.purchaseQuantity ?? 0,
        newAmount = next?.purchaseQuantity ?? 0;
      // Track missing quantities even if neither basket has a priced pack.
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
  // Run the same repair logic for a quote and its confirmation.
  plannerRouter.post(save ? "/repair" : "/repair/preview", async (req, res) => {
    const input = parse(
      save
        ? repairChoice.extend({
            revision: revisionField,
            // Require the price version when confirming a repair.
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
    // Fast replacements use a distinct repair reason.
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
        // Treat the original meal and linked leftovers as a group.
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
            // Capture the goal version used for this plan.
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
      // Search candidate recipes before choosing a substitute.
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
      // Distinguish an unaffordable swap from a missing candidate.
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
    // Reprice the complete week after an individual repair.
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
        // Mark a different entry fresh only outside replacement mode.
        fresh: !replacement && entry.id !== old.id,
      })),
    });
  });
}

for (const save of [false, true]) {
  // Preview and confirmation share validation and planning logic.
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
    // Reuse the preview ranking during confirmation so saving does not call AI again.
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
    // Both preview and confirmation run the planner with server-side inputs.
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
    // Fingerprint the weekly meals and the basket shown in the preview.
    const version = checkoutVersion(quote, weeklyEntries);
    if (!save) {
      assertBudget(quote);
      const basket = {
        plan: entries,
        // Account for logged meals before allocating remaining groceries.
        logs: state.logs,
        prices,
        // A single-store quote narrows the list to the store selected by the planner.
        stores: quote.chosenStore ? [quote.chosenStore] : quote.stores,
        policy: state.profile.storePolicy,
        // Carry the requested week into the generated result.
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
      // Commit only after checking the generated plan against the reviewed checkout.
      user: await saveJournal(
        req.user,
        state.revision,
        planUpdate(state, entries, quote, "Previous weekly plan"),
      ),
    });
  });
  plannerRouter.post(save ? "/entry" : "/entry/preview", async (req, res) => {
    // Use the same entry constraints for the preview and save paths.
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
    // Recheck recipe eligibility against the current profile.
    if (!allowRecipe(recipe, state.profile))
      throw new HttpError(
        422,
        state.profile.allergies.length
          ? "Allergen and cross-contact information is unverified for the saved recipes."
          : "This recipe does not match your profile or is unavailable.",
      );
    const { storePolicy, stores } = state.profile;
    // Identify missing offers separately from dietary restrictions.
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
