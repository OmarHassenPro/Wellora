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

// Leave room for composite basket identifiers rather than assuming MongoDB IDs.
const idField = z.string().min(1).max(440);
const store = z.enum(["Carrefour", "Monoprix"]);
const unit = z.enum(["g", "kg", "ml", "l", "piece"]);
// Count packaged items in whole units.
const countField = z.number().int().min(1).max(100_000);
const moneyField = z.number().int().min(0).max(5_000_000);
const edit = z.object({
  id: idField,
  count: countField,
  productId: idField.optional(),
  revision: revisionField,
  // A budget overrun needs explicit approval on this request.
  approveOverBudget: z.boolean().default(false),
});
const buy = z.object({
  id: idField,
  count: countField,
  actualCost: moneyField,
  // Identify retried operations independently of grocery item IDs.
  requestId: z.uuid(),
  addPantry: z.boolean(),
  approveOverBudget: z.boolean().default(false),
  revision: revisionField,
});

// Validate the quantity using the purchase rules for this item.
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
  // Weight-based sales use a different quantity scale.
  if (!weight && count > 999)
    throw new HttpError(422, "Choose up to 999 packages.");
}

// Recalculate totals after changing a line so the summary matches the list.
function priceUpdate(list, items) {
  // Recompute checkout totals whenever the item list changes.
  return { ...list, items, totals: checkoutTotal(items) };
}

async function refreshList(
  state,
  week,
  // Default to the saved basket for the requested week.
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
    // Cheapest mode can reconsider earlier product selections.
    previous: cheapest ? cheapestProducts(saved) : saved,
    budget: shoppingIsPast(saved)
      ? saved.budget
      : defaultWeekBudget(state, saved),
  });
}

// Select the week before rebuilding an existing basket.
function workingWeek(state) {
  const list = state.shopping;
  // Fall back to this week once the previous list expires.
  return list && !shoppingIsPast(list) ? list.week : weekStart();
}

function listFor(state) {
  if (!state.shopping)
    throw new HttpError(404, "Create a shopping list first.");
  return state.shopping;
}

function approve(list, flag) {
  // Include money already spent when checking the remaining estimate.
  if (flag || list.totals.actual + list.totals.estimated <= list.budget)
    return list;
  assertBudget(list);
}

export const shoppingRouter = Router();
shoppingRouter.use(requireUser);
// Apply checklist edits together rather than item by item.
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
  // Keep offline shopping changes tied to the account that created them.
  if (input.account !== req.user.id)
    throw new HttpError(
      403,
      "Sign in to the account that saved this shopping list.",
    );
  const state = await memberState(req.user);
  const list = shoppingForWeek(state, input.week);
  // A checklist cannot update a week that has no basket.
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
    // Ignore rows removed since the checklist opened.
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
// Reprice the current basket before displaying the updated estimate.
shoppingRouter.post("/refresh", async (req, res) => {
  // Validate optional store changes before rebuilding the quote.
  const input = parse(
    z.object({
      revision: revisionField,
      stores: z.array(store).min(1).max(2).optional(),
      // An omitted policy allows the existing preference to apply.
      policy: z.enum(["single", "multiple"]).optional(),
      cheapest: z.boolean().default(false),
    }),
    req.body,
  );
  const state = await memberState(req.user);
  verifyRevision(state, input.revision);
  // Reprice the active week using current stock.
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
  // Reject unavailable rows before comparing replacement quantities.
  if (!original || original.missing || !original.count)
    throw new HttpError(404, "This shopping item cannot be changed.");
  // Resolve the proposed product from the alternatives on the saved line.
  const option = (original.options || [original]).find(
    (row) => row.productId === (input.productId ?? original.productId),
  );
  // A cheaper pack must still cover the planned amount.
  if (
    !option ||
    input.count < (option.count && !original.custom ? option.count : 1)
  ) {
    throw new HttpError(
      422,
      "Use enough packages to cover the remaining meal requirement.",
    );
  }
  // Reject a price that expired before the member picked it.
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
    // Convert the chosen package count into stock units.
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
  // Save the recalculated list against the revision just checked.
  return res.json({
    user: await saveJournal(req.user, state.revision, { shopping: next }),
  });
});

// Manual additions can exist independently of planned dishes.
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
  // Merge into the requested week's basket only.
  const previous = shoppingForWeek(state, week);
  const stores = previous?.stores ?? state.profile?.stores ?? retailStores;
  let item = {
    id: uid(),
    name: input.name,
    // Represent each manual item as a single unit per count.
    count: input.count,
    unit: "piece",
    packageSize: 1,
    unitPrice: input.unitPrice,
    custom: true,
  };
  // Resolve catalogue additions separately from free-text extras.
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
    // Use the same product representation as catalogue browsing.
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
      // Keep the source ID for later price refreshes.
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
    // Requote with the added row already present.
    previous: { ...previous, week, items: [...(previous?.items || []), item] },
  });
  const added = quote.items.find((row) => row.id === item.id);
  if (added?.missing) throw new HttpError(422, added.reason);
  // Check budget consent against the updated quote.
  const next = approve(quote, input.approveOverBudget);
  return res.json({
    user: await saveJournal(req.user, state.revision, {
      shopping: next,
      shoppingHistory: rememberShopping(state, next),
    }),
  });
});

// Keep the original purchase details available when updating pantry stock.
function purchaseReceipt(original, input, pantry) {
  const receiptId = uid();
  const batchId =
    input.addPantry && original.key ? `purchase-${receiptId}` : null;
  // Create stock only when this receipt has a pantry link.
  if (batchId)
    pantry.push({
      id: batchId,
      // Carry the food reference from the quoted item.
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
    // Keep a request identifier with the receipt so a repeated submission can be recognized.
    requestId: input.requestId,
    purchased: true,
    recordedAt: new Date().toISOString(),
    actualCost: input.actualCost,
    actualCount: input.count,
    // Translate pack count into physical quantity.
    purchaseQuantity: input.count * original.packageSize,
    addedToPantry: Boolean(batchId),
    pantryBatchId: batchId,
    options: undefined,
  };
}

// Apply the remaining purchases together to avoid one request per item.
shoppingRouter.post("/purchase-all", async (req, res) => {
  // Bulk purchases reuse the receipt request's retry identifier.
  const input = parse(
    buy.pick({
      requestId: true,
      revision: true,
      addPantry: true,
      approveOverBudget: true,
    }),
    req.body,
  );
  // Load the latest basket before changing purchase state.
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
  // Build the replacement list without mutating the original.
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
  // Check the total after accounting for newly acquired stock.
  const next = approve(
    await refreshList({ ...state, pantry }, list.week, {
      previous: priceUpdate(list, items),
    }),
    input.approveOverBudget,
  );
  res.json({
    // Check the journal version when committing the changes.
    user: await saveJournal(req.user, state.revision, {
      shopping: next,
      pantry,
    }),
  });
});

// A single purchase can affect both spending and available pantry quantities.
shoppingRouter.post("/purchase", async (req, res) => {
  const input = parse(buy, req.body);
  const state = await memberState(req.user);
  // Resolve the active list before looking up its item.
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
  // Keep a retried purchase from adding stock twice.
  if (original.purchased) return res.json({ user: state });
  if (state.profile?.allergies?.length && original.productId)
    throw new HttpError(
      422,
      "Use a manual item after checking the product label for your allergies.",
    );
  verifyRevision(state, input.revision);
  // Missing pack data prevents a reliable stock update.
  if (!original.count)
    throw new HttpError(
      422,
      "This ingredient needs a known package size before it can be marked purchased.",
    );
  // Weighted sales bypass the package-count check.
  if (original.priceDetails?.sale !== "by-weight")
    checkQuantity(original, input.count);
  // Isolate stock changes until the new quote is approved.
  const pantry = [...state.pantry];
  const receipt = purchaseReceipt(original, input, pantry);
  const temporary = priceUpdate(
    list,
    list.items.map((item) => (item.id === original.id ? receipt : item)),
  );
  const next = approve(
    // Reprice remaining needs against the newly purchased stock.
    await refreshList({ ...state, pantry }, list.week, { previous: temporary }),
    input.approveOverBudget,
  );
  return res.json({
    // Save the basket and pantry under a single revision.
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
  // Repeating a completed removal leaves the journal unchanged.
  if (!item) return res.json({ user: state });
  verifyRevision(state, input.revision);
  // Required ingredients stay linked to the meal plan.
  if (!item.purchased && !item.custom)
    throw new HttpError(
      422,
      "Change the meal plan to remove a required ingredient.",
    );
  // Find the pantry batch tied to this purchase before undoing it.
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
  // Remove the linked batch without disturbing other purchases.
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
  // Return both stock and shopping changes from the same save.
  return res.json({
    user: await saveJournal(req.user, state.revision, {
      shopping: next,
      pantry,
    }),
  });
});

// Stock edits affect what the next planning run needs to buy.
shoppingRouter.post("/pantry", async (req, res) => {
  const input = parse(
    z.object({
      // An existing ID distinguishes edits from new batches.
      id: idField.optional(),
      key: idField,
      unit,
      quantity: z.number().positive().max(100_000),
      // An empty expiry represents an undated batch.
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
  // Reject edits targeting a previously removed batch.
  if (input.id && !state.pantry.some((row) => row.id === input.id))
    throw new HttpError(404, "This pantry batch is unavailable.");
  const batch = {
    id: input.id || uid(),
    key: part.key,
    foodId: part.foodId,
    // Keep the submitted amount paired with its measurement unit.
    quantity: input.quantity,
    unit: input.unit,
    expiry: input.expiry,
  };
  const pantry = [...state.pantry.filter((row) => row.id !== batch.id), batch];
  return res.json({
    // Commit against the revision used to calculate stock.
    user: await saveJournal(req.user, state.revision, {
      pantry,
      ...(state.shopping
        ? { shopping: { ...state.shopping, needsRefresh: true } }
        : {}),
    }),
  });
});

shoppingRouter.post("/pantry/remove", async (req, res) => {
  // Require the journal revision even for a single batch removal.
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
