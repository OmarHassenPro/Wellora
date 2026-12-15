import { Router } from "express";
import { z } from "zod";
import { uid, weekStart } from "../../frontend/src/lib/core.js";
import {
  shoppingEstimateStale,
  shoppingIsPast,
} from "../../frontend/src/lib/shoppingPrices.js";
import { memberState, requireUser } from "./auth.js";
import { loadCatalogue, normalUnit, productView } from "./catalogue.js";
import { Product } from "../../database/models.js";
import { HttpError, parse } from "../utils/http.js";
import { saveJournal } from "../services/journal.js";
import {
  lineSubtotal,
  priceIsUsable,
  repriceSavedProducts,
  retailStores,
} from "../services/planning/prices.js";
import { rememberShopping, revisionField, verifyRevision } from "./planner.js";
import {
  assertBudget,
  availablePrices,
  cheapestProducts,
  checkoutTotal,
  defaultWeekBudget,
  quoteBasket,
  shoppingForWeek,
} from "../services/planning/planning-service.js";

const idField = z.string().min(1).max(440);
const store = z.enum(["Carrefour", "Monoprix"]);
const unit = z.enum(["g", "kg", "ml", "l", "piece"]);
const countField = z.number().int().min(1).max(100_000);
const moneyField = z.number().int().min(0).max(5_000_000);
const edit = z.object({
  id: idField,
  count: countField,
  productId: idField.optional(),
  revision: revisionField,
  approveOverBudget: z.boolean().default(false),
});
const buy = z.object({
  id: idField,
  count: countField,
  actualCost: moneyField,
  requestId: z.uuid(),
  addPantry: z.boolean(),
  approveOverBudget: z.boolean().default(false),
  revision: revisionField,
});

function checkQuantity(item, count) {
  // Weighed items use gram increments instead of package counts.
  const weight = item.priceDetails?.sale === "by-weight";
  if (
    weight &&
    (count < (item.priceDetails.minQuantity || 1) ||
      count % item.priceDetails.increment !== 0)
  )
    throw new HttpError(
      422,
      `Choose at least ${item.priceDetails.minQuantity || item.priceDetails.increment} g in ${item.priceDetails.increment} g increments.`,
    );
  if (!weight && count > 999)
    throw new HttpError(422, "Choose up to 999 packages.");
}

function priceUpdate(list, items) {
  return { ...list, items, totals: checkoutTotal(items) };
}

async function refreshList(
  state,
  week,
  { stores, policy, cheapest, previous = shoppingForWeek(state, week) } = {},
) {
  const profile = state.profile;
  // With allergies, skip general offers and recheck saved products.
  const [prices, saved] = await Promise.all([
    profile?.allergies?.length ? new Map() : availablePrices(),
    repriceSavedProducts(previous, profile?.allergies),
  ]);
  return quoteBasket({
    plan: state.plan,
    logs: state.logs,
    pantry: state.pantry,
    prices,
    stores: [
      ...new Set(stores ?? saved?.stores ?? profile?.stores ?? retailStores),
    ],
    policy: policy ?? saved?.storePolicy ?? profile?.storePolicy ?? "multiple",
    week,
    previous: cheapest ? cheapestProducts(saved) : saved,
    budget: shoppingIsPast(saved)
      ? saved.budget
      : defaultWeekBudget(state, saved),
  });
}

function workingWeek(state) {
  const list = state.shopping;
  return list && !shoppingIsPast(list) ? list.week : weekStart();
}

function listFor(state) {
  if (!state.shopping)
    throw new HttpError(404, "Create a shopping list first.");
  return state.shopping;
}

function approve(list, flag) {
  if (flag || list.totals.actual + list.totals.estimated <= list.budget)
    return list;
  assertBudget(list);
}

export const shoppingRouter = Router();
shoppingRouter.use(requireUser);
shoppingRouter.post("/checklist", async (req, res) => {
  const input = parse(
    z.object({
      account: z.string().length(24),
      week: z.iso.date(),
      changes: z
        .array(z.object({ id: idField, checked: z.boolean() }))
        .max(500),
    }),
    req.body,
  );
  if (input.account !== req.user.id)
    throw new HttpError(
      403,
      "Sign in to the account that saved this shopping list.",
    );
  const state = await memberState(req.user);
  const list = shoppingForWeek(state, input.week);
  if (!list)
    throw new HttpError(
      404,
      "This saved shopping week is no longer available.",
    );
  const saved = state.shoppingChecks || [];
  const items = new Set(list.items.map((item) => item.id));
  const checked = new Set(
    saved
      .find((row) => row.week === input.week)
      ?.checked?.filter((id) => items.has(id)),
  );
  for (const change of input.changes) {
    if (!items.has(change.id)) continue;
    if (change.checked) checked.add(change.id);
    else checked.delete(change.id);
  }
  await saveJournal(req.user, state.revision, {
    shoppingChecks: [
      { id: input.week, week: input.week, checked: [...checked] },
      ...saved.filter((row) => row.week !== input.week),
    ].slice(0, 16),
  });
  res.json({ checked: [...checked] });
});
shoppingRouter.post("/refresh", async (req, res) => {
  const input = parse(
    z.object({
      revision: revisionField,
      stores: z.array(store).min(1).max(2).optional(),
      policy: z.enum(["single", "multiple"]).optional(),
      cheapest: z.boolean().default(false),
    }),
    req.body,
  );
  const state = await memberState(req.user);
  verifyRevision(state, input.revision);
  const next = await refreshList(state, workingWeek(state), input);
  // A refresh is an estimate of the existing plan. It does not approve spending.
  return res.json({
    user: await saveJournal(req.user, state.revision, {
      shopping: next,
      shoppingHistory: rememberShopping(state, next),
    }),
  });
});

shoppingRouter.post("/item", async (req, res) => {
  const input = parse(edit, req.body);
  const state = await memberState(req.user);
  verifyRevision(state, input.revision);
  const list = listFor(state);
  if (shoppingIsPast(list) || shoppingEstimateStale(list))
    throw new HttpError(
      422,
      "Refresh your shopping estimate before editing quantities.",
    );
  const original = list.items.find(
    (item) => item.id === input.id && !item.purchased,
  );
  if (!original || original.missing || !original.count)
    throw new HttpError(404, "This shopping item cannot be changed.");
  const option = (original.options || [original]).find(
    (row) => row.productId === (input.productId ?? original.productId),
  );
  if (
    !option ||
    input.count < (option.count && !original.custom ? option.count : 1)
  ) {
    throw new HttpError(
      422,
      "Use enough packages to cover the remaining meal requirement.",
    );
  }
  if (option.productId && !priceIsUsable(option.priceDetails))
    throw new HttpError(
      422,
      "Refresh your list for a currently verified price.",
    );
  checkQuantity(option, input.count);
  const selected = {
    ...original,
    ...option,
    count: input.count,
    purchaseQuantity: input.count * option.packageSize,
    subtotal: lineSubtotal(option, input.count),
    preferredProduct: option.productId,
    requestedCount: input.count,
  };
  const revised = priceUpdate(
    list,
    list.items.map((item) => (item.id === original.id ? selected : item)),
  );
  const next = approve(
    revised,
    input.approveOverBudget || selected.subtotal < original.subtotal,
  );
  return res.json({
    user: await saveJournal(req.user, state.revision, { shopping: next }),
  });
});

shoppingRouter.post("/custom", async (req, res) => {
  const input = parse(
    z.object({
      name: z.string().trim().min(1).max(180),
      count: countField,
      productId: idField.optional(),
      unitPrice: moneyField.nullable(),
      revision: revisionField,
      approveOverBudget: z.boolean().default(false),
    }),
    req.body,
  );
  const state = await memberState(req.user);
  verifyRevision(state, input.revision);
  if (!input.productId && input.unitPrice === null)
    throw new HttpError(422, "Enter the known price before adding this item.");
  const week = workingWeek(state);
  const previous = shoppingForWeek(state, week);
  const stores = previous?.stores ?? state.profile?.stores ?? retailStores;
  let item = {
    id: uid(),
    name: input.name,
    count: input.count,
    unit: "piece",
    packageSize: 1,
    unitPrice: input.unitPrice,
    custom: true,
  };
  if (input.productId) {
    if (state.profile?.allergies?.length)
      throw new HttpError(
        422,
        "Product labels are unverified for your allergies. Add a manual item after checking its actual label.",
      );
    const record = await Product.findOne({
      sourceId: input.productId,
      active: true,
    }).lean();
    if (!record) throw new HttpError(404, "This product is unavailable.");
    const product = productView(record);
    if (!stores.includes(product.store)) {
      throw new HttpError(
        422,
        "Choose a product in the shopping list's selected store(s).",
      );
    }
    if (!product.currentEstimate)
      throw new HttpError(
        422,
        "This product has no usable current price and sale quantity.",
      );
    const price = product.price;
    item = {
      ...item,
      name: product.name,
      productId: product.id,
      store: product.store,
      unit: product.unit,
      packageSize:
        product.priceDetails.sale === "by-weight" ? 1 : product.packageSize,
      unitPrice: price,
      priceDetails: product.priceDetails,
    };
  }
  checkQuantity(item, input.count);
  item.subtotal = lineSubtotal(item, input.count);
  item.purchaseQuantity = input.count * item.packageSize;
  const quote = await refreshList(state, week, {
    previous: { ...previous, week, items: [...(previous?.items || []), item] },
  });
  const added = quote.items.find((row) => row.id === item.id);
  if (added?.missing) throw new HttpError(422, added.reason);
  const next = approve(quote, input.approveOverBudget);
  return res.json({
    user: await saveJournal(req.user, state.revision, {
      shopping: next,
      shoppingHistory: rememberShopping(state, next),
    }),
  });
});

function purchaseReceipt(original, input, pantry) {
  const receiptId = uid();
  const batchId =
    input.addPantry && original.key ? `purchase-${receiptId}` : null;
  if (batchId)
    pantry.push({
      id: batchId,
      foodId: original.foodId,
      unit: original.unit,
      quantity: input.count * original.packageSize,
      key: original.key,
      expiry: "",
    });
  return {
    ...original,
    id: receiptId,
    originalId: original.id,
    requestId: input.requestId,
    purchased: true,
    recordedAt: new Date().toISOString(),
    actualCost: input.actualCost,
    actualCount: input.count,
    purchaseQuantity: input.count * original.packageSize,
    addedToPantry: Boolean(batchId),
    pantryBatchId: batchId,
    options: undefined,
  };
}

shoppingRouter.post("/purchase-all", async (req, res) => {
  const input = parse(
    buy.pick({
      requestId: true,
      revision: true,
      addPantry: true,
      approveOverBudget: true,
    }),
    req.body,
  );
  const state = await memberState(req.user);
  const list = listFor(state);
  if (
    [list, ...state.shoppingHistory].some((basket) =>
      basket.items.some(
        (row) => row.purchased && row.requestId === input.requestId,
      ),
    )
  )
    return res.json({ user: state });
  verifyRevision(state, input.revision);
  if (shoppingIsPast(list) || shoppingEstimateStale(list))
    throw new HttpError(
      422,
      "Refresh your current shopping list before confirming these prices.",
    );
  const pantry = [...state.pantry];
  const items = list.items.map((row) => {
    if (row.purchased || (!row.missing && row.count === 0)) return row;
    if (
      row.missing ||
      !Number.isInteger(row.subtotal) ||
      row.subtotal < 0 ||
      !row.count
    )
      throw new HttpError(
        422,
        "Record missing quantities or prices individually before using All bought.",
      );
    if (state.profile?.allergies?.length && row.productId)
      throw new HttpError(
        422,
        "Check the package labels and record these purchases individually.",
      );
    const count =
      row.priceDetails?.sale === "by-weight" ? row.purchaseQuantity : row.count;
    if (!Number.isFinite(count) || count <= 0)
      throw new HttpError(422, "Review the purchase quantities first.");
    return purchaseReceipt(
      row,
      { ...input, count, actualCost: row.subtotal },
      pantry,
    );
  });
  const next = approve(
    await refreshList({ ...state, pantry }, list.week, {
      previous: priceUpdate(list, items),
    }),
    input.approveOverBudget,
  );
  res.json({
    user: await saveJournal(req.user, state.revision, {
      shopping: next,
      pantry,
    }),
  });
});

shoppingRouter.post("/purchase", async (req, res) => {
  const input = parse(buy, req.body);
  const state = await memberState(req.user);
  const list = listFor(state);
  if (
    [list, ...state.shoppingHistory].some((basket) =>
      basket.items.some(
        (item) => item.purchased && item.requestId === input.requestId,
      ),
    )
  )
    return res.json({ user: state });
  if (shoppingIsPast(list))
    throw new HttpError(
      422,
      "Start this week's list before recording a new purchase.",
    );
  const original = list.items.find((item) => item.id === input.id);
  if (!original) throw new HttpError(404, "This shopping item is unavailable.");
  if (original.purchased) return res.json({ user: state });
  if (state.profile?.allergies?.length && original.productId)
    throw new HttpError(
      422,
      "Use a manual item after checking the product label for your allergies.",
    );
  verifyRevision(state, input.revision);
  if (!original.count)
    throw new HttpError(
      422,
      "This ingredient needs a known package size before it can be marked purchased.",
    );
  if (original.priceDetails?.sale !== "by-weight")
    checkQuantity(original, input.count);
  const pantry = [...state.pantry];
  const receipt = purchaseReceipt(original, input, pantry);
  const temporary = priceUpdate(
    list,
    list.items.map((item) => (item.id === original.id ? receipt : item)),
  );
  const next = approve(
    await refreshList({ ...state, pantry }, list.week, { previous: temporary }),
    input.approveOverBudget,
  );
  return res.json({
    user: await saveJournal(req.user, state.revision, {
      shopping: next,
      pantry,
    }),
  });
});

shoppingRouter.post("/remove", async (req, res) => {
  const input = parse(
    z.object({ id: idField, revision: revisionField }),
    req.body,
  );
  const state = await memberState(req.user);
  const list = listFor(state);
  const item = list.items.find((row) => row.id === input.id);
  if (!item) return res.json({ user: state });
  verifyRevision(state, input.revision);
  if (!item.purchased && !item.custom)
    throw new HttpError(
      422,
      "Change the meal plan to remove a required ingredient.",
    );
  const linkedBatch = state.pantry.find(
    (batch) => batch.id === item.pantryBatchId,
  );
  if (
    item.pantryBatchId &&
    linkedBatch?.quantity !== item.actualCount * item.packageSize
  ) {
    throw new HttpError(
      422,
      "This receipt's pantry stock has changed. Keep the receipt and adjust stock in My kitchen.",
    );
  }
  const pantry = state.pantry.filter(
    (batch) => batch.id !== item.pantryBatchId,
  );
  const items = list.items.filter((row) => row.id !== input.id);
  if (item.purchased && item.custom)
    items.push({
      ...item,
      id: item.originalId,
      purchased: false,
      recordedAt: undefined,
      actualCost: null,
      actualCount: null,
    });
  const shopping = priceUpdate(list, items);
  const next = item.purchased
    ? await refreshList({ ...state, pantry }, list.week, { previous: shopping })
    : shopping;
  return res.json({
    user: await saveJournal(req.user, state.revision, {
      shopping: next,
      pantry,
    }),
  });
});

shoppingRouter.post("/pantry", async (req, res) => {
  const input = parse(
    z.object({
      id: idField.optional(),
      key: idField,
      unit,
      quantity: z.number().positive().max(100_000),
      expiry: z.union([z.iso.date(), z.literal("")]),
      revision: revisionField,
    }),
    req.body,
  );
  const state = await memberState(req.user);
  verifyRevision(state, input.revision);
  const [{ recipes }, prices] = await Promise.all([
    loadCatalogue(),
    availablePrices(),
  ]);
  const partFromRecipe = recipes
    .flatMap((recipe) => recipe.ingredients)
    .find((ingredient) => ingredient.key === input.key);
  const option = prices.get(input.key)?.[0];
  const part =
    partFromRecipe ||
    (option
      ? { key: input.key, foodId: JSON.parse(input.key)[0], unit: option.unit }
      : null);
  if (!part || normalUnit(input.unit) !== part.unit)
    throw new HttpError(
      422,
      "Choose a compatible ingredient preparation and unit.",
    );
  if (input.id && !state.pantry.some((row) => row.id === input.id))
    throw new HttpError(404, "This pantry batch is unavailable.");
  const batch = {
    id: input.id || uid(),
    key: part.key,
    foodId: part.foodId,
    quantity: input.quantity,
    unit: input.unit,
    expiry: input.expiry,
  };
  const pantry = [...state.pantry.filter((row) => row.id !== batch.id), batch];
  return res.json({
    user: await saveJournal(req.user, state.revision, {
      pantry,
      ...(state.shopping
        ? { shopping: { ...state.shopping, needsRefresh: true } }
        : {}),
    }),
  });
});

shoppingRouter.post("/pantry/remove", async (req, res) => {
  const input = parse(
    z.object({ id: idField, revision: revisionField }),
    req.body,
  );
  const state = await memberState(req.user);
  verifyRevision(state, input.revision);
  const pantry = state.pantry.filter((row) => row.id !== input.id);
  return res.json({
    user: await saveJournal(req.user, state.revision, {
      pantry,
      ...(state.shopping
        ? { shopping: { ...state.shopping, needsRefresh: true } }
        : {}),
    }),
  });
});
