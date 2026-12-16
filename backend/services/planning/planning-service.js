import {
  addDays,
  round,
  toMillimes,
  today,
  uid,
  weekStart,
} from "../../../frontend/src/lib/core.js";
import { loadCatalogue } from "../../routes/catalogue.js";
import { stockPool, useStock } from "./pantry-stock.js";
export { deductRecipe } from "./pantry-stock.js";
export { findRecipe } from "../../routes/catalogue.js";
import { HttpError } from "../../utils/http.js";
import {
  availablePrices,
  lineSubtotal,
  priceIsUsable,
  purchaseOptions,
  repriceSavedProducts,
  recipeCanBePriced,
} from "./prices.js";
import { allowRecipe } from "../../../frontend/src/lib/planningRules.js";
import { learnMealPreferences, mainIngredients, stapleIds } from "./meal-preferences.js";
export { allowRecipe } from "../../../frontend/src/lib/planningRules.js";
export { availablePrices } from "./prices.js";

export const slots = ["Breakfast", "Lunch", "Dinner", "Snack"];

// A requested week may refer to the current list or a saved one.
export function shoppingForWeek(state, week) {
  return state.shopping?.week === week
    ? state.shopping
    : state.shoppingHistory.find((row) => row.week === week);
}

export function shoppingForPricing(state, week) {
  // Refresh saved product links before recomputing costs.
  return repriceSavedProducts(
    shoppingForWeek(state, week),
    state.profile?.allergies,
  );
}

// Resolve the starting budget before scoring alternative baskets.
export function defaultWeekBudget(state, list) {
  // A weekly override takes precedence over the profile default.
  return list?.budgetSource === "weekly-plan"
    ? list.budget
    : toMillimes(state.profile?.budget ?? 120);
}

export function cheapestProducts(list) {
  return (
    list && {
      ...list,
      items: list.items.map((item) => ({
        ...item,
        preferredProduct: undefined,
        requestedCount: undefined,
      })),
    }
  );
}
// Translate profile goal names into catalogue keys.
const goalKeys = {
  loss: "weight_loss",
  gain: "weight_gain",
  bulk: "bulking",
  maintenance: "maintenance",
};
const shares = { Breakfast: 0.25, Lunch: 0.3, Dinner: 0.32, Snack: 0.13 };
const almostZero = 1e-7;

// Checkout reflects packages purchased, which can exceed the amount used in cooking.
export function checkoutTotal(items) {
  // Only outstanding unpriced lines keep the checkout estimate incomplete.
  const missing = items.filter((item) => item.missing && !item.purchased);
  const actual = items
    .filter((item) => item.purchased)
    .reduce((n, item) => n + item.actualCost, 0);
  const estimated = items
    // Separate outstanding estimates from paid receipts.
    .filter((item) => !item.purchased && item.subtotal !== null)
    .reduce((n, item) => n + item.subtotal, 0);
  return {
    missing,
    actual,
    estimated,
    total: missing.length ? null : actual + estimated,
  };
}

export function quoteBasket({
  plan,
  logs,
  pantry,
  prices,
  stores,
  policy,
  week,
  previous,
  budget,
  budgetSource = previous?.week === week ? previous.budgetSource : undefined,
  mealCoverage,
  explainPurchases = true,
}) {
  const date = today();
  const prior = previous?.week === week ? previous.items : [];
  // Carry recorded purchases into a refreshed quote for the same week.
  const receipts = prior.filter((item) => item.purchased);
  const manual = prior.filter((item) => item.custom && !item.purchased);
  // Keep purchases outside the pantry in a separate pool to avoid double counting.
  // When timestamps are available, a meal can only use items bought by then.
  const outside = stockPool(
    receipts
      .filter((item) => !item.addedToPantry && item.key)
      .map((item) => ({
        foodId: item.foodId,
        key: item.key,
        unit: item.unit,
        // Convert receipts into the same units as pantry stock.
        quantity: item.actualCount * item.packageSize,
        recordedAt: item.recordedAt,
      })),
  );
  for (const log of logs) {
    if (!log.deductedPantry || weekStart(log.date) !== week) continue;
    const available = outside.filter(
      (item) =>
        !item.recordedAt ||
        !log.recordedAt ||
        item.recordedAt <= log.recordedAt,
    );
    for (const part of log.uncoveredIngredients ?? log.foods ?? []) {
      useStock(available, part, part.quantity, log.date);
    }
  }
  // Track remaining batches separately from the saved pantry.
  const pantryStock = stockPool(pantry);
  const logged = new Set(logs.map((log) => log.planId).filter(Boolean));
  const needed = new Map();
  // Allocate stock to earlier meals first. The original batch includes extra portions,
  // so its leftover meals need no additional ingredients.
  for (const entry of [...plan].sort((a, b) => a.date.localeCompare(b.date))) {
    if (
      weekStart(entry.date) !== week ||
      entry.skipped ||
      logged.has(entry.id) ||
      entry.leftoverFrom ||
      entry.date < date
    )
      continue;
    const recipe = entry.snapshot;
    for (const part of recipe.ingredients) {
      const row = needed.get(part.key) || {
        id: part.key,
        key: part.key,
        name: part.name,
        // Preserve the food identity across aggregated requirements.
        foodId: part.foodId,
        unit: part.unit,
        basis: part.weight_basis,
        required: 0,
        needed: 0,
        ...(explainPurchases && { uses: new Map() }),
      };
      // Scale the batch for both diners and extra portions.
      const amount =
        (part.quantity * (entry.servings + (entry.extra || 0))) /
        recipe.servings;
      row.required += amount;
      // Deduct available stock before calculating purchases.
      const afterPantry = useStock(pantryStock, part, amount, entry.date);
      if (mealCoverage && amount - afterPantry > almostZero) {
        // Count each pantry ingredient once per meal.
        const ingredients = (mealCoverage[entry.id] ??= new Set());
        ingredients.add(part.name);
      }
      const toBuy = useStock(outside, part, afterPantry, entry.date);
      row.needed += toBuy;
      if (row.uses) {
        const usage = row.uses.get(entry.id) ?? {
          id: entry.id, date: entry.date, slot: entry.slot, name: recipe.name,
          required: 0, pantry: 0, purchased: 0, toBuy: 0,
        };
        usage.required += amount;
        usage.pantry += amount - afterPantry;
        usage.purchased += afterPantry - toBuy;
        usage.toBuy += toBuy;
        row.uses.set(entry.id, usage);
      }
      needed.set(part.key, row);
    }
  }
  function build(allowed) {
    const planned = [...needed.values()].map(({ uses, ...row }) => {
      const details = {
        ...row,
        pantryUsed: round(row.required - row.needed, 4),
        required: round(row.required, 4),
        // Round after combining demand to limit accumulated error.
        needed: round(row.needed, 4),
        ...(uses && { mealUses: [...uses.values()].map((usage) => ({
          ...usage, required: round(usage.required, 4), pantry: round(usage.pantry, 4),
          purchased: round(usage.purchased, 4), toBuy: round(usage.toBuy, 4),
        })) }),
      };
      if (row.needed < almostZero) return { ...details, count: 0, subtotal: 0 };
      // Compare packs against the shortage after stock deductions.
      const alternatives = purchaseOptions(row, row.needed, prices, allowed);
      const old = prior.find((item) => item.id === row.id && !item.purchased);
      const chosen =
        alternatives.find(
          (option) => option.productId === old?.preferredProduct,
        ) || alternatives[0];
      if (!chosen)
        return {
          ...details,
          count: 0,
          subtotal: null,
          missing: true,
          reason:
            "No reviewed product with a usable price and a matching package basis at your selected stores.",
        };
      // A requested count belongs to one specific package size.
      const requested =
        chosen.productId === old?.preferredProduct
          ? old.requestedCount
          : undefined;
      // Honor fractional selling increments for weighed goods.
      const step = chosen.priceDetails?.increment || 1;
      // Round user quantities up without undercutting the required count.
      const count = Math.max(
        chosen.count,
        Math.ceil((requested || 0) / step) * step,
      );
      return {
        ...details,
        ...chosen,
        ingredientName: details.name,
        count,
        purchaseQuantity: count * chosen.packageSize,
        subtotal: lineSubtotal(chosen, count),
        // Bound the alternatives returned for each shopping row.
        options: alternatives.slice(0, 15),
        requestedCount: requested,
        preferredProduct: old?.preferredProduct,
      };
    });
    const manualEstimates = manual.map((item) => {
      if (!item.store || allowed.includes(item.store)) {
        const activeItem = item.storeMismatch
          ? { ...item, ...item.originalPrice, storeMismatch: false }
          : item;
        if (
          !activeItem.missing &&
          activeItem.productId &&
          !priceIsUsable(activeItem.priceDetails)
        ) {
          return {
            ...activeItem,
            unitPrice: null,
            subtotal: null,
            missing: true,
            reason:
              "The saved price needs a current retailer listing. Remove this item or replace it with a priced product.",
          };
        }
        return activeItem;
      }
      return {
        ...item,
        storeMismatch: true,
        // Retain the comparison price when an override exists.
        originalPrice: item.originalPrice || {
          unitPrice: item.unitPrice,
          subtotal: item.subtotal,
          reason: item.reason,
          missing: item.missing,
        },
        unitPrice: null,
        subtotal: null,
        missing: true,
        reason: "This item is outside the selected stores.",
      };
    });
    const items = [...planned, ...manualEstimates, ...receipts.map((receipt) => {
      const matching = explainPurchases && receipt.key && planned.find(({ key }) => key === receipt.key);
      // Attach meal usage only to matching purchases.
      return matching ? { ...receipt, mealUses: matching.mealUses }
        : explainPurchases ? { ...receipt, mealUses: [] } : receipt;
    })];
    return {
      items,
      totals: checkoutTotal(items),
      // Only a single-store quote can name one winning shop.
      chosenStore: policy === "single" ? allowed[0] : null,
    };
  }
  // Include stores already used for purchases.
  const boughtStores = [
    ...new Set(receipts.map((item) => item.store).filter(Boolean)),
  ];
  const oneStore =
    boughtStores.length === 1 && stores.includes(boughtStores[0])
      ? boughtStores
      : stores;
  const options =
    policy === "single"
      ? oneStore.map((store) => build([store]))
      : [build(stores)];
  options.sort(
    (a, b) =>
      a.totals.missing.length - b.totals.missing.length ||
      a.totals.estimated - b.totals.estimated,
  );
  return {
    ...options[0],
    stores,
    storePolicy: policy,
    week,
    budget,
    ...(budgetSource && { budgetSource }),
    needsRefresh: false,
    estimatedOn: date,
    createdAt: (previous?.week === week && previous.createdAt) || date,
  };
}

// Compare recipes against a slot's share of the daily targets.
function choiceList(recipes, state, options, slot) {
  const profile = state.profile;
  const targetShare =
    shares[slot] / options.slots.reduce((sum, item) => sum + shares[item], 0);
  const targetCalories = state.targets.calories * targetShare;
  const targetProtein = state.targets.protein * targetShare;
  return recipes
    .filter(
      (recipe) => recipe.category === slot && allowRecipe(recipe, profile),
    )
    .map((recipe) => {
      const suggested =
        recipe.suggestedPortions[goalKeys[profile.goal]]
          ?.servings_of_base_portion || 1;
      const fit = targetCalories / Math.max(1, recipe.nutrition.calories);
      // Clamp each portion to the suggested range before scaling for diners.
      const servings = round(
        Math.min(Math.max(fit, suggested * 0.7), suggested * 1.65) *
          options.people,
        1,
      );
      const each = servings / options.people;
      // Compare per-person energy with the target for this slot.
      const nutritionScore =
        Math.abs(recipe.nutrition.calories * each - targetCalories) /
          targetCalories +
        (Math.abs(recipe.nutrition.protein * each - targetProtein) /
          Math.max(10, targetProtein)) *
          0.35 -
        (recipe.goalTags?.includes(goalKeys[profile.goal]) ? 0.1 : 0);
      return {
        recipe,
        servings,
        nutritionScore,
        mainIngredients: new Set(
          mainIngredients(recipe),
        ),
      };
    });
}

// Recent appearances affect variety across weeks as well as within this plan.
function recentRecipes(state, week, avoidRecipes) {
  const history = new Map();
  const recentWeeks = new Map(
    [1.5, 1.2, 0.55, 0.3, 0.15].map((weight, ago) => [
      addDays(week, -7 * ago),
      weight,
    ]),
  );
  for (const entry of [
    ...state.plan,
    ...(state.planHistory ?? []).flatMap((group) => group.entries),
  ]) {
    // Use the start of the week so every slot from that week gets the same recency penalty.
    const penalty = recentWeeks.get(weekStart(entry.date));
    if (penalty)
      history.set(
        entry.recipeId,
        Math.max(history.get(entry.recipeId) ?? 0, penalty),
      );
  }
  for (const id of avoidRecipes ?? []) history.set(id, 1.65);
  return history;
}

function sharedMainIngredients(first, second) {
  const common = [...first].filter((id) => second.has(id)).length;
  // Divide the overlap by the number of distinct ingredients in either recipe.
  return common / Math.max(1, new Set([...first, ...second]).size);
}

function coveredValue(choice, stock, prices, stores, date, extra) {
  // Simulate each candidate against a copy so rejected meals consume no stock.
  const pool = stock.map((row) => ({ ...row }));
  const amounts = new Map();
  for (const part of choice.recipe.ingredients) {
    const amount =
      (part.quantity * (choice.servings + extra)) / choice.recipe.servings;
    const row = amounts.get(part.key) ?? { part, amount: 0 };
    row.amount += amount;
    amounts.set(part.key, row);
  }
  let required = 0;
  let covered = 0;
  for (const { part, amount } of amounts.values()) {
    const candidates = (prices.get(part.key) ?? []).filter(
      (option) => option.unit === part.unit && stores.includes(option.store),
    );
    // Compare cost per unit across different pack sizes.
    const cost = Math.min(
      ...candidates.map(
        (option) =>
          option.unitPrice /
          (option.priceDetails?.sale === "by-weight"
            ? option.priceDetails.quantity
            : option.packageSize),
      ),
    );
    if (!Number.isFinite(cost)) continue;
    const weight = stapleIds.has(part.foodId) ? 0.12 : 1;
    // Score only the quantity left after stock allocation.
    const uncovered = useStock(pool, part, amount, date);
    required += amount * cost * weight;
    covered += (amount - uncovered) * cost * weight;
  }
  return (
    (required ? covered / required : 0) * 0.52 +
    Math.min(covered / 5000, 1) * 0.18
  );
}

function draftPlan(state, recipes, prices, options, previous, cheaper, makeId) {
  const { week, days, slots: mealSlots, repeat, extra = 0 } = options;
  const date = today();
  const lastDay = addDays(week, days - 1);
  // Logged slots need to survive regeneration even if another dish would score higher.
  const logged = new Set(state.logs.map((row) => row.planId).filter(Boolean));
  const preserved = state.plan.filter(
    (row) =>
      row.date < week ||
      row.date > lastDay ||
      row.date < date ||
      !mealSlots.includes(row.slot) ||
      logged.has(row.id),
  );
  const preferences = state.profile;
  // Use previous meal reviews when scoring new candidates.
  const learnedScore = learnMealPreferences(state.mealReviews);
  const budget = options.weeklyBudget ?? defaultWeekBudget(state, previous);
  // Index recipes once for repeated slot lookups.
  const recipesById = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  // Build a lookup for optional AI ranking hints.
  const ranks = new Map();
  for (const id of options.recipeRanks || []) {
    const slot = recipesById.get(id)?.category;
    if (!slot) continue;
    const current = ranks.get(slot) || [];
    current.push(id);
    ranks.set(slot, current);
  }
  // Count retained dishes when checking this week's variety.
  const seen = new Set(
    preserved
      .filter((row) => weekStart(row.date) === week)
      .map((row) => row.recipeId),
  );
  // Keep historical repeats separate from repeats within the draft.
  const recent = recentRecipes(state, week, options.avoidRecipes);
  const generated = [];
  const usedCuisines = new Map();
  const previousChoices = [];
  // Simulate pantry use without changing the member's actual stock.
  const workingStock = stockPool(state.pantry);
  let purchasedSurplus = [];
  // Keep fixed picks available while generating alternatives.
  const pinned = new Map(
    (options.picks || []).map((pick) => [`${pick.date}/${pick.slot}`, pick]),
  );
  // A cheaper retry can reconsider product choices from the first attempt.
  const prior = cheaper ? cheapestProducts(previous) : previous;
  const makeQuote = (plan, explainPurchases = false) =>
    quoteBasket({
      // Include unchanged meals in the candidate basket.
      plan: [...preserved, ...plan],
      logs: state.logs,
      pantry: state.pantry,
      prices,
      stores: preferences.stores,
      policy: preferences.storePolicy,
      week,
      budget,
      budgetSource:
        options.weeklyBudget === undefined
          ? previous?.budgetSource
          : "weekly-plan",
      previous: prior,
      explainPurchases,
    });
  // Reuse the same initial candidate list for repeated slots on different days.
  const choicesBySlot = new Map(
    mealSlots.map((slot) => [slot, choiceList(recipes, state, options, slot)]),
  );
  for (let i = 0; i < days; i++) {
    const date = addDays(week, i);
    if (date < today()) continue;
    for (const slot of mealSlots) {
      // Skip slots already occupied by preserved meals.
      if (preserved.some((row) => row.date === date && row.slot === slot))
        continue;
      const fixed = pinned.get(`${date}/${slot}`);
      const replace =
        options.replace?.date === date && options.replace.slot === slot
          ? options.replace.recipeId
          : null;
      const choices = choicesBySlot
        .get(slot)
        .filter(({ recipe }) =>
          replace
            ? recipe.id !== replace
            : !fixed || recipe.id === fixed.recipeId,
        );
      if (!choices.length) {
        throw new HttpError(
          422,
          replace || fixed
            ? "No alternative for this slot matches your preferences and current store prices."
            : preferences.allergies.length
              ? "The draft catalogue cannot verify allergen or cross-contact safety for your profile. Log a meal you verified yourself."
              : `No fully priced ${slot.toLowerCase()} recipes match your diet, dislikes and kitchen equipment at your selected stores. Choose another meal type or review your profile.`,
          { slot },
        );
      }
      // Construct a plan entry only after choosing a recipe and portion.
      const makeEntry = ({ recipe, servings }, id) => ({
        id,
        date,
        slot,
        recipeId: recipe.id,
        recipeVersion: recipe.version,
        goalRevisionId: state.goalHistory[0]?.id,
        targetRevisionId: state.targetHistory?.[0]?.id,
        // Respect the portion specified by a fixed pick.
        servings: fixed?.servings ?? servings,
        extra,
        snapshot: recipe,
      });
      if (cheaper || options.preference === "economy") {
        for (const choice of choices) {
          const { totals } = makeQuote([...generated, makeEntry(choice)]);
          choice.missing = totals.missing.length;
          choice.estimated = totals.estimated;
        }
      }
      // Limit repetition checks to recent selections.
      const recentChoices = previousChoices.filter(
        (choice) => choice.date >= addDays(date, -1),
      );
      const projectedStock = [...workingStock, ...purchasedSurplus];
      const score = (item) => {
        const rank = ranks.get(slot)?.indexOf(item.recipe.id) ?? -1;
        const variation = options.variant
          ? ((Number(item.recipe.id.split("-").at(-1)) * 7919 +
              (i + 1) * options.variant * 997) %
              101) /
            90
          : 0;
        const recentSimilar = recentChoices.reduce(
          (max, choice) =>
            Math.max(
              max,
              sharedMainIngredients(
                item.mainIngredients,
                choice.mainIngredients,
              ),
            ),
          0,
        );
        const variety =
          options.preference === "variety" ||
          options.preference === "international";
        // Penalize repeated cuisines using their current draft frequency.
        const cuisineCount = usedCuisines.get(item.recipe.origin) ?? 0;
        return (
          item.nutritionScore +
          learnedScore(item.recipe, item.mainIngredients) +
          variation * 0.38 +
          (!repeat
            ? (seen.has(item.recipe.id) ? 5 : 0) +
              (recent.get(item.recipe.id) ?? 0) * (variety ? 1.55 : 1) +
              recentSimilar * (variety ? 0.85 : 0.55)
            : 0) +
          Math.min(cuisineCount, 5) *
            (options.preference === "international" ? 0.2 : 0.035) +
          (options.preference === "quick" ? item.recipe.minutes / 85 : 0) -
          coveredValue(
            item,
            projectedStock,
            prices,
            preferences.stores,
            date,
            extra,
          ) *
            (options.preference === "pantry" ? 1.75 : 1) -
          (rank >= 0 ? 0.55 / (1 + rank) : 0)
        );
      };
      for (const candidate of choices) candidate.score = score(candidate);
      choices.sort(
        (a, b) =>
          (cheaper || options.preference === "economy"
            ? a.missing - b.missing || a.estimated - b.estimated
            : 0) ||
          a.score - b.score ||
          a.recipe.id.localeCompare(b.recipe.id),
      );
      const choice = choices[0];
      // Assign an entry ID after choosing the recipe.
      const selected = makeEntry(choice, makeId());
      seen.add(choice.recipe.id);
      // Track cuisine frequency only for recipes with a known origin.
      if (choice.recipe.origin)
        usedCuisines.set(
          choice.recipe.origin,
          (usedCuisines.get(choice.recipe.origin) ?? 0) + 1,
        );
      previousChoices.push({ date, mainIngredients: choice.mainIngredients });
      for (const part of choice.recipe.ingredients) {
        useStock(
          workingStock,
          part,
          (part.quantity * (selected.servings + extra)) /
            choice.recipe.servings,
          date,
        );
      }
      generated.push(selected);
      purchasedSurplus = makeQuote(generated).items.flatMap((item) => {
        const available = (item.purchaseQuantity ?? 0) - (item.needed ?? 0);
        return !item.purchased && item.key && available > almostZero
          ? [{ ...item, available }]
          : [];
      });
    }
  }
  if (!generated.length)
    throw new HttpError(
      422,
      "Choose a week with upcoming meal slots to generate.",
    );
  return {
    // Include protected entries in the result alongside the newly generated slots.
    entries: [...preserved, ...generated],
    quote: makeQuote(generated, true),
    pricingPrevious: prior,
  };
}

export function generatePlan(
  state,
  recipes,
  prices,
  options,
  previous,
  makeId = uid,
) {
  const { stores, storePolicy } = state.profile;
  // Purchases already made constrain the store choices for this week.
  const purchasedStores = [
    ...new Set(
      (previous?.items || [])
        .filter((item) => item.purchased && stores.includes(item.store))
        .map((item) => item.store),
    ),
  ];
  const groups =
    storePolicy !== "single"
      ? [stores]
      : (purchasedStores.length === 1 ? purchasedStores : stores).map(
          (store) => [store],
        );
  // Collect alternative plans before deciding which one fits.
  const attempts = [];
  let unavailable;
  for (const group of groups) {
    const eligible = recipes.filter((recipe) =>
      recipeCanBePriced(recipe, prices, group, storePolicy),
    );
    const input = { ...state, profile: { ...state.profile, stores: group } };
    try {
      attempts.push(
        draftPlan(input, eligible, prices, options, previous, false, makeId),
      );
      // If the basket is incomplete or over budget, drop recipe rankings first.
      // Only switch to cost-first planning if that still fails.
      const normal = attempts.at(-1).quote;
      if (normal.totals.total === null || normal.totals.total > normal.budget) {
        if (options.recipeRanks?.length)
          attempts.push(
            draftPlan(
              input,
              eligible,
              prices,
              { ...options, recipeRanks: [] },
              previous,
              false,
              makeId,
            ),
          );
      }
      const ordinary = attempts.at(-1).quote;
      if (
        ordinary.totals.total === null ||
        ordinary.totals.total > ordinary.budget
      )
        attempts.push(
          draftPlan(input, eligible, prices, options, previous, true, makeId),
        );
    } catch (error) {
      if (!error.details?.slot) throw error;
      unavailable ??= error;
    }
  }
  // Report failure only when no store combination produced a usable attempt.
  if (!attempts.length) throw unavailable;
  // Compare missing prices first so an incomplete basket cannot win by looking cheaper.
  attempts.sort(
    (a, b) =>
      a.quote.totals.missing.length - b.quote.totals.missing.length ||
      Math.max(0, a.quote.totals.total - a.quote.budget) -
        Math.max(0, b.quote.totals.total - b.quote.budget) ||
      a.quote.totals.estimated - b.quote.totals.estimated,
  );
  const selected = attempts[0];
  assertCompleteQuote(selected.quote);
  return { ...selected, quote: { ...selected.quote, stores } };
}

// Narrow the catalogue before ranking candidate meals.
export function plannerShortlist(state, recipes, prices, options) {
  const { stores, storePolicy } = state.profile;
  const learnedScore = learnMealPreferences(state.mealReviews);
  const eligible = recipes.filter((recipe) =>
    recipeCanBePriced(recipe, prices, stores, storePolicy),
  );
  return options.slots.map((slot) => ({
    slot,
    choices: choiceList(eligible, state, options, slot)
      .sort((a, b) => a.nutritionScore + learnedScore(a.recipe, a.mainIngredients) -
        b.nutritionScore - learnedScore(b.recipe, b.mainIngredients))
      .slice(0, 12)
      .map(({ recipe, servings, nutritionScore }) => {
        // Quote a candidate on its own before ranking it for the shortlist.
        const { totals } = quoteBasket({
          plan: [
            {
              id: recipe.id,
              slot,
              date: options.week,
              servings,
              extra: options.extra,
              snapshot: recipe,
            },
          ],
          logs: [],
          pantry: state.pantry,
          prices,
          stores,
          policy: storePolicy,
          week: options.week,
          budget: options.weeklyBudget,
          explainPurchases: false,
        });
        // Pass compact recipe details into the ranking stage.
        return {
          id: recipe.id,
          name: recipe.name,
          servings,
          nutritionFit: round(nutritionScore, 2),
          estimatedMealCheckoutTnd:
            totals.total === null ? null : totals.total / 1000,
          ingredients: recipe.ingredients.map(({ foodId }) => foodId),
        };
      }),
  }));
}

export async function plannerInputs() {
  // Recipes and shelf prices can load independently before the planner joins them.
  const [{ recipes }, prices] = await Promise.all([
    loadCatalogue(),
    availablePrices(),
  ]);
  return { recipes, prices };
}

// Verify planning prerequisites before generating possible meals.
export function assertPlannerProfile(state) {
  if (!state.onboarded || !state.profile || !state.targets) {
    throw new HttpError(
      422,
      "Finish setup with your goal, nutrition targets, diet, budget and preferred stores.",
    );
  }
}

// Enforce the budget against the quoted basket.
export function assertBudget(quote) {
  const { total, actual, estimated } = quote.totals;
  // Money already spent counts toward the cap even when the remaining list looks affordable.
  if (actual + estimated > quote.budget) {
    throw new HttpError(
      422,
      "Even the lower-cost option exceeds your weekly budget. Revise your budget or choose fewer meals.",
      {
        budget: quote.budget,
        total,
        knownCost: actual + estimated,
        shortfall: actual + estimated - quote.budget,
      },
    );
  }
}

export function assertCompleteQuote(quote) {
  // Missing prices make a low checkout total unreliable.
  if (quote.totals.missing.length) {
    throw new HttpError(
      422,
      "A complete checkout price is unavailable at your selected stores. Change the recipe, review your existing shopping items, or select another store.",
      {
        missing: quote.totals.missing.map(
          (item) => item.ingredientName || item.name,
        ),
      },
    );
  }
}
