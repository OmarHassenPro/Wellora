import {
  addDays,
  round,
  toMillimes,
  today,
  uid,
  weekStart,
} from "../src/lib/core.js";
import { IngredientLink, Product, Recipe } from "./models.js";
import {
  loadCatalogue,
  normalQuantity,
  normalUnit,
  priceIsUsable,
  recipeView,
} from "./catalogue.js";
import { HttpError } from "./http.js";
import { allowRecipe } from "../src/lib/planningRules.js";
export { allowRecipe } from "../src/lib/planningRules.js";

export const slots = ["Breakfast", "Lunch", "Dinner", "Snack"];
const goalKeys = {
  loss: "weight_loss",
  gain: "weight_gain",
  bulk: "bulking",
  maintenance: "maintenance",
};
const shares = { Breakfast: 0.25, Lunch: 0.3, Dinner: 0.32, Snack: 0.13 };
const almostZero = 1e-7;

const stockMatches = (stock, ingredient) =>
  stock.foodId === ingredient.foodId &&
  normalUnit(stock.unit) === ingredient.unit &&
  stock.key === ingredient.key;

function stockPool(pantry) {
  return pantry
    .map((stock) => ({
      ...stock,
      available: normalQuantity(stock.quantity, stock.unit),
    }))
    .sort((a, b) => (a.expiry || "9999").localeCompare(b.expiry || "9999"));
}

function useStock(pool, ingredient, amount, date) {
  let remaining = amount;
  for (const batch of pool) {
    if (
      !stockMatches(batch, ingredient) ||
      (batch.expiry && batch.expiry < date)
    )
      continue;
    const used = Math.min(remaining, batch.available);
    remaining -= used;
    batch.available -= used;
    if (remaining < almostZero) return 0;
  }
  return remaining;
}

export function deductRecipe(pantry, recipe, servings, date) {
  const pool = stockPool(pantry);
  for (const part of recipe.ingredients)
    useStock(pool, part, (part.quantity * servings) / recipe.servings, date);
  const stock = new Map(pool.map((entry) => [entry.id, entry.available]));
  return pantry
    .map((entry) => ({
      ...entry,
      quantity: round(
        stock.get(entry.id) / (["kg", "l"].includes(entry.unit) ? 1000 : 1),
        4,
      ),
    }))
    .filter((entry) => entry.quantity > 0);
}

export async function availablePrices(date = today()) {
  const links = await IngredientLink.find({ status: "reviewed_basis" }).lean();
  const ids = [
    ...new Set(
      links.flatMap((link) =>
        link.candidates
          .filter((part) => part.status === "reviewed_basis")
          .map((part) => part.productId),
      ),
    ),
  ];
  const products = await Product.find({
    sourceId: { $in: ids },
    active: true,
  }).lean();
  const byId = new Map(products.map((p) => [p.sourceId, p]));
  return new Map(
    links.map((link) => [
      link.key,
      link.candidates.flatMap((candidate) => {
        const product = byId.get(candidate.productId);
        const price = product?.priceOverride || product?.price;
        if (
          candidate.status !== "reviewed_basis" ||
          !priceIsUsable(price, date)
        )
          return [];
        return [
          {
            productId: product.sourceId,
            name: product.name,
            store: product.store,
            packageSize: price.quantity,
            unit: price.unit,
            unitPrice: price.millimes,
            priceDetails: price,
          },
        ];
      }),
    ]),
  );
}

export function checkoutTotal(items) {
  const missing = items.filter((item) => item.missing && !item.purchased);
  const actual = items
    .filter((item) => item.purchased)
    .reduce((n, item) => n + item.actualCost, 0);
  const estimated = items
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
}) {
  const prior = previous?.week === week ? previous.items : [];
  const receipts = prior.filter((item) => item.purchased);
  const manual = prior.filter((item) => item.custom && !item.purchased);
  const outside = receipts
    .filter(
      (item) =>
        !item.addedToPantry &&
        item.key &&
        !logs.some((log) => log.date >= week && log.deductedPantry),
    )
    .map((item) => ({
      foodId: item.foodId,
      key: item.key,
      unit: item.unit,
      quantity: item.actualCount * item.packageSize,
    }));
  const stock = stockPool([...pantry, ...outside]);
  const logged = new Set(logs.map((log) => log.planId).filter(Boolean));
  const needed = new Map();
  for (const entry of [...plan].sort((a, b) => a.date.localeCompare(b.date))) {
    if (
      weekStart(entry.date) !== week ||
      logged.has(entry.id) ||
      entry.date < today()
    )
      continue;
    const recipe = entry.snapshot;
    for (const part of recipe.ingredients) {
      const row = needed.get(part.key) || {
        id: part.key,
        key: part.key,
        name: part.name,
        foodId: part.foodId,
        unit: part.unit,
        basis: part.weight_basis,
        required: 0,
        needed: 0,
      };
      const amount =
        (part.quantity * (entry.servings + (entry.extra || 0))) /
        recipe.servings;
      row.required += amount;
      row.needed += useStock(stock, part, amount, entry.date);
      needed.set(part.key, row);
    }
  }
  function build(allowed) {
    const planned = [...needed.values()].map((row) => {
      const details = {
        ...row,
        pantryUsed: round(row.required - row.needed, 4),
        required: round(row.required, 4),
        needed: round(row.needed, 4),
      };
      if (row.needed < almostZero) return { ...details, count: 0, subtotal: 0 };
      const alternatives = (prices.get(row.key) || [])
        .filter(
          (item) => allowed.includes(item.store) && item.unit === row.unit,
        )
        .map((item) => {
          const count = Math.ceil(row.needed / item.packageSize - almostZero);
          return { ...item, count, subtotal: count * item.unitPrice };
        })
        .sort(
          (a, b) =>
            a.subtotal - b.subtotal ||
            a.count - b.count ||
            a.productId.localeCompare(b.productId),
        );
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
      const count = Math.max(chosen.count, old?.requestedCount || 0);
      return {
        ...details,
        ...chosen,
        ingredientName: details.name,
        count,
        subtotal: count * chosen.unitPrice,
        options: alternatives.slice(0, 15),
        requestedCount: old?.requestedCount,
        preferredProduct: old?.preferredProduct,
      };
    });
    const manualEstimates = manual.map((item) => {
      if (!item.store || allowed.includes(item.store)) {
        return item.storeMismatch
          ? { ...item, ...item.originalPrice, storeMismatch: false }
          : item;
      }
      return {
        ...item,
        storeMismatch: true,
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
    const items = [...planned, ...manualEstimates, ...receipts];
    return {
      items,
      totals: checkoutTotal(items),
      chosenStore: policy === "single" ? allowed[0] : null,
    };
  }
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
    needsRefresh: false,
    createdAt: previous?.week === week ? previous.createdAt : today(),
  };
}

function choiceList(recipes, state, options, slot, date, prices, pantry) {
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
      const servings = round(
        Math.min(Math.max(fit, suggested * 0.7), suggested * 1.65) *
          options.people,
        1,
      );
      const each = servings / options.people;
      const nutritionScore =
        Math.abs(recipe.nutrition.calories * each - targetCalories) /
          targetCalories +
        (Math.abs(recipe.nutrition.protein * each - targetProtein) /
          Math.max(10, targetProtein)) *
          0.35;
      const preview = quoteBasket({
        plan: [{ date, snapshot: recipe, servings, extra: options.extra }],
        logs: [],
        pantry,
        prices,
        stores: profile.stores,
        policy: profile.storePolicy,
        week: weekStart(date),
        budget: 0,
      });
      return {
        recipe,
        servings,
        nutritionScore,
        estimated: preview.totals.estimated,
        missing: preview.totals.missing.length,
      };
    });
}

export function generatePlan(state, recipes, prices, options, makeId = uid) {
  const { week, days, slots: mealSlots, repeat, extra } = options;
  const logged = new Set(state.logs.map((row) => row.planId).filter(Boolean));
  const preserved = state.plan.filter(
    (row) =>
      weekStart(row.date) !== week || row.date < today() || logged.has(row.id),
  );
  const preferences = state.profile;
  const budget = toMillimes(preferences.budget);
  const seen = new Set();
  const pool = stockPool(state.pantry);
  const nutritionFirst = [];
  const priceFirst = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(week, i);
    if (date < today()) continue;
    for (const slot of mealSlots) {
      if (preserved.some((row) => row.date === date && row.slot === slot))
        continue;
      const pantry = pool.map((row) => ({
        ...row,
        quantity: row.available,
        unit: normalUnit(row.unit),
      }));
      const choices = choiceList(
        recipes,
        state,
        options,
        slot,
        date,
        prices,
        pantry,
      );
      if (!choices.length)
        throw new HttpError(
          422,
          preferences.allergies.length
            ? "The draft catalogue cannot verify allergen or cross-contact safety for your profile. Log a meal you verified yourself."
            : `No saved ${slot.toLowerCase()} recipes match your diet and dislikes.`,
        );
      const score = (item) =>
        item.nutritionScore + (!repeat && seen.has(item.recipe.id) ? 2 : 0);
      choices.sort(
        (a, b) => score(a) - score(b) || a.recipe.id.localeCompare(b.recipe.id),
      );
      const normal = choices[0];
      seen.add(normal.recipe.id);
      const acceptable = choices.filter(
        (item) => item.nutritionScore <= normal.nutritionScore + 0.35,
      );
      acceptable.sort(
        (a, b) =>
          a.missing - b.missing ||
          a.estimated - b.estimated ||
          score(a) - score(b),
      );
      const convert = ({ recipe, servings }) => ({
        id: makeId(),
        date,
        slot,
        recipeId: recipe.id,
        recipeVersion: recipe.version,
        goalRevisionId: state.goalHistory[0]?.id,
        servings,
        extra,
        snapshot: recipe,
      });
      nutritionFirst.push(convert(normal));
      priceFirst.push(convert(acceptable[0]));
      for (const ingredient of normal.recipe.ingredients)
        useStock(
          pool,
          ingredient,
          (ingredient.quantity * (normal.servings + extra)) /
            normal.recipe.servings,
          date,
        );
    }
  }
  if (!nutritionFirst.length)
    throw new HttpError(
      422,
      "Choose a week with upcoming meal slots to generate.",
    );
  const basket = (entries) =>
    quoteBasket({
      plan: entries,
      logs: state.logs,
      pantry: state.pantry,
      prices,
      stores: preferences.stores,
      policy: preferences.storePolicy,
      week,
      budget,
      previous:
        state.shopping?.week === week
          ? state.shopping
          : state.shoppingHistory.find((item) => item.week === week),
    });
  const attempts = [
    {
      entries: [...preserved, ...nutritionFirst],
      quote: basket(nutritionFirst),
    },
    { entries: [...preserved, ...priceFirst], quote: basket(priceFirst) },
  ];
  attempts.sort(
    (a, b) =>
      a.quote.totals.missing.length - b.quote.totals.missing.length ||
      (a.quote.totals.total > budget ? a.quote.totals.total - budget : 0) -
        (b.quote.totals.total > budget ? b.quote.totals.total - budget : 0),
  );
  return attempts[0];
}

export async function plannerInputs() {
  const [{ recipes }, prices] = await Promise.all([
    loadCatalogue(),
    availablePrices(),
  ]);
  return { recipes, prices };
}

export async function findRecipe(recipeId) {
  const doc = await Recipe.findOne({ recipeId, active: true }).lean();
  return doc ? recipeView(doc) : null;
}

export function assertPlannerProfile(state) {
  if (!state.onboarded || !state.profile || !state.targets) {
    throw new HttpError(
      422,
      "Finish setup with your goal, nutrition targets, diet, budget and preferred stores.",
    );
  }
}

export function assertBudget(quote, acceptPartial = false) {
  const { total, actual, estimated, missing } = quote.totals;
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
  if (missing.length && !acceptPartial) {
    throw new HttpError(
      422,
      "Some ingredients could not be priced. Review the missing items before saving a plan with a partial estimate.",
      {
        missing: missing.map((item) => item.ingredientName || item.name),
      },
    );
  }
}
