import { round, today } from "../../../frontend/src/lib/core.js";
import { IngredientLink, Product } from "../../../database/models.js";
import { stockPool, useStock } from "./pantry-stock.js";

export const retailStores = ["Carrefour", "Monoprix"];

// Evaluate offers against the supplied shopping date.
export function priceIsUsable(price, date = today()) {
  return Boolean(
    price &&
    Number.isSafeInteger(price.millimes) &&
    price.millimes > 0 &&
    Number.isFinite(price.quantity) &&
    price.quantity > 0 &&
    ["g", "ml", "piece"].includes(price.unit) &&
    price.sale !== "rate-only" &&
    (price.sale !== "by-weight" ||
      (price.unit === "g" &&
        Number.isSafeInteger(price.increment) &&
        price.increment > 0)) &&
    (["site", "catalogue-reference"].includes(price.kind) ||
      (["dated-promotion", "dated-manual", "retailer-observation"].includes(
        price.kind,
      ) &&
        price.validFrom &&
        price.validUntil &&
        price.validFrom <= date &&
        date <= price.validUntil)),
  );
}

// A missing product cannot contribute a usable offer.
export function usableProductPrice(product, date) {
  if (!product) return null;
  // Use the first valid price in priority order.
  return (
    [
      product.priceOverride,
      product.observedPrice,
      product.referencePrice,
      product.observedPrice ||
      product.raw?.confidence === "low" ||
      product.raw?.sold_by_weight
        ? null
        : product.price,
    ].find((price) => priceIsUsable(price, date)) || null
  );
}

// Convert a catalogue price into a comparable offer.
function purchaseOption(product, price) {
  return {
    productId: product.sourceId,
    name: product.displayOverride?.name || product.name,
    // Keep the store attached when grouping by ingredient.
    store: product.store,
    // Weighed products count grams even when priced per kilogram.
    packageSize: price.sale === "by-weight" ? 1 : price.quantity,
    unit: price.unit,
    unitPrice: price.millimes,
    priceDetails: price,
  };
}

export async function availablePrices(date = today()) {
  // Use reviewed links to find possible grocery products.
  const links = await IngredientLink.find({
    $or: [
      { status: "reviewed_basis" },
      { "reviewedCandidates.0": { $exists: true } },
    ],
  }).lean();
  // Only reviewed matches can contribute to checkout totals.
  const candidates = links.map((link) => [
    ...new Set(
      [...link.candidates, ...(link.reviewedCandidates || [])]
        // Exclude mappings still awaiting review.
        .filter((part) => part.status === "reviewed_basis")
        .map((part) => part.productId),
    ),
  ]);
  // Fetch shared products once across all ingredient matches.
  const ids = [...new Set(candidates.flat())];
  // Fetch candidate products together instead of issuing a query per ingredient.
  const products = await Product.find({
    sourceId: { $in: ids },
    active: true,
  })
    .select(
      "sourceId name store displayOverride.name priceOverride observedPrice referencePrice price raw.confidence raw.sold_by_weight",
    )
    .lean();
  // Resolve the reviewed matches against the fetched products by ID.
  const byId = new Map(products.map((product) => [product.sourceId, product]));
  return new Map(
    links.map((link, index) => [
      link.key,
      candidates[index].flatMap((id) => {
        const product = byId.get(id);
        // Evaluate validity for the requested pricing date.
        const price = usableProductPrice(product, date);
        if (!price || (link.unit && price.unit !== link.unit)) return [];
        return [purchaseOption(product, price)];
      }),
    ]),
  );
}

// Refresh explicit product choices separately from generated rows.
export async function repriceSavedProducts(list, allergies = []) {
  const isSavedProduct = (item) =>
    item.custom && !item.purchased && item.productId;
  // Reprice only products explicitly saved to this list.
  const ids = list?.items.filter(isSavedProduct).map((item) => item.productId);
  // Leave lists with no saved products alone to avoid an empty query.
  if (!ids?.length) return list;
  // Use one pricing date throughout this refresh.
  const date = today();
  const products = allergies.length
    ? []
    : await Product.find({ sourceId: { $in: ids }, active: true })
        .select(
          "sourceId name store displayOverride.name priceOverride observedPrice referencePrice price raw.confidence raw.sold_by_weight",
        )
        .lean();
  const options = new Map(
    products.flatMap((product) => {
      // Exclude products without an applicable price.
      const price = usableProductPrice(product, date);
      return price ? [[product.sourceId, purchaseOption(product, price)]] : [];
    }),
  );
  return {
    ...list,
    items: list.items.map((item) => {
      // Leave generated rows to the normal pricing path.
      if (!isSavedProduct(item)) return item;
      const current = options.get(item.productId);
      const byWeight = current?.priceDetails.sale === "by-weight";
      // Detect a change in how the item is sold.
      const savedByWeight = item.priceDetails?.sale === "by-weight";
      const compatible =
        current &&
        current.unit === item.unit &&
        byWeight === savedByWeight &&
        (byWeight
          ? item.count >= (current.priceDetails.minQuantity || 1) &&
            item.count % current.priceDetails.increment === 0
          : current.packageSize === item.packageSize);
      // Track store changes independently of price availability.
      const saved = { ...item, storeMismatch: false, originalPrice: undefined };
      // A previously saved product may no longer match the active requirements.
      if (!compatible)
        // Clear incompatible amounts rather than reusing an old rate.
        return {
          ...saved,
          unitPrice: null,
          subtotal: null,
          missing: true,
          reason: allergies.length
            ? "Check the product label for your allergies and add it as a manual item."
            : "A current price for this sale quantity is unavailable. Review the product or replace this item.",
        };
      return {
        ...saved,
        ...current,
        // Recalculate using the saved quantity at today's rate.
        subtotal: lineSubtotal(current, item.count),
        missing: false,
        reason: undefined,
      };
    }),
  };
}

// Check pricing coverage before considering a meal affordable.
export function recipeCanBePriced(
  recipe,
  prices,
  stores = retailStores,
  policy = "multiple",
) {
  // An empty recipe cannot supply a meaningful checkout estimate.
  if (!recipe.ingredients.length) return false;
  const selections =
    policy === "single" ? stores.map((store) => [store]) : [stores];
  return selections.some((selection) =>
    recipe.ingredients.every((part) =>
      prices
        .get(part.key)
        ?.some(
          (price) =>
            price.unit === part.unit && selection.includes(price.store),
        ),
    ),
  );
}

// Weighted produce and packaged goods use different billing quantities.
export function lineSubtotal(item, count) {
  // Weight-based prices scale with the measured amount.
  return item.priceDetails?.sale === "by-weight"
    ? Math.round((count * item.unitPrice) / item.priceDetails.quantity)
    : count * item.unitPrice;
}

// Build candidate orders for the uncovered quantity.
export function purchaseOptions(row, needed, prices, stores) {
  return (prices.get(row.key) || [])
    // Compare offers only in matching units and selected stores.
    .filter((item) => stores.includes(item.store) && item.unit === row.unit)
    .map((item) => {
      const step = item.priceDetails?.increment || 1;
      // Round up to a sale increment. The small tolerance keeps floating-point noise
      // from turning an exact package count into an extra purchase.
      const count = Math.max(
        // Respect the minimum order even for a small shortage.
        item.priceDetails?.minQuantity || step,
        Math.ceil(needed / item.packageSize / step - 1e-7) * step,
      );
      return { ...item, count, subtotal: lineSubtotal(item, count) };
    })
    .sort(
      (a, b) =>
        a.subtotal - b.subtotal ||
        // For equal prices, prefer less excess food.
        a.count * a.packageSize - b.count * b.packageSize ||
        a.productId.localeCompare(b.productId),
    );
}

// Calculate the register cost separately from nutrient totals.
export function recipeCheckout(
  recipe,
  prices,
  stores = retailStores,
  policy = "multiple",
) {
  return recipePriceBreakdown(recipe, prices, { stores, policy }).checkout;
}

// Separate ingredient usage from the cost of buying packages.
export function recipePriceBreakdown(
  recipe,
  prices,
  {
    stores = retailStores,
    policy = "multiple",
    pantry = [],
    servings = recipe.servings || 1,
    date = today(),
  } = {},
) {
  // Combine repeated ingredient quantities before calculating packages.
  const groups = new Map();
  for (const part of recipe.ingredients) {
    // Combine repeated ingredients before rounding to packs.
    const group = groups.get(part.key) || { ...part, quantity: 0 };
    group.quantity += (part.quantity * servings) / (recipe.servings || 1);
    groups.set(part.key, group);
  }
  // Give the quote its own stock pool to allocate pantry quantities.
  const pool = stockPool(pantry);
  // Calculate the grocery demand after allocating pantry stock.
  const demands = [...groups.values()].map((part) => ({
    part,
    needed: useStock(pool, part, part.quantity, date),
  }));
  // Single-store plans evaluate each store as a complete basket.
  const groupsByStore =
    policy === "single" ? stores.map((store) => [store]) : [stores];
  // Evaluate each allowed combination of stores independently.
  const options = groupsByStore.map((allowed) => {
    // Evaluate the same ingredient quantities for every allowed store grouping.
    const lines = demands.map(({ part, needed }) => {
      const basePack = purchaseOptions(part, part.quantity, prices, allowed)[0];
      const pack =
        needed > 0 ? purchaseOptions(part, needed, prices, allowed)[0] : null;
      return {
        // Keep the ingredient key available for pantry matching.
        key: part.key,
        name: part.name,
        // Retain the ingredient unit for quantity comparisons.
        unit: part.unit,
        required: round(part.quantity, 4),
        needed: round(needed, 4),
        pantryUsed: round(part.quantity - needed, 4),
        checkout: needed === 0 ? 0 : (pack?.subtotal ?? null),
        // An unavailable pack has unknown cost, never zero.
        fullCheckout: basePack?.subtotal ?? null,
        ingredientValue: basePack
          ? (part.quantity * basePack.unitPrice) /
            (basePack.priceDetails?.sale === "by-weight"
              ? basePack.priceDetails.quantity
              : basePack.packageSize)
          : null,
      };
    });
    function sum(field) {
      // A missing line price makes the whole estimate incomplete.
      return lines.length && lines.every((line) => line[field] !== null)
        ? Math.round(lines.reduce((total, line) => total + line[field], 0))
        : null;
    }
    const checkout = sum("checkout");
    // Aggregate only after pricing every ingredient.
    const fullCheckout = sum("fullCheckout");
    const ingredientValue = sum("ingredientValue");
    return {
      servings,
      checkout,
      ingredientValue,
      servingCost:
        ingredientValue === null
          ? null
          : Math.round(ingredientValue / servings),
      pantrySavings:
        fullCheckout === null || checkout === null
          ? null
          : Math.max(0, fullCheckout - checkout),
      lines,
    };
  });
  options.sort(
    (a, b) =>
      (a.checkout ?? Infinity) - (b.checkout ?? Infinity) ||
      (a.ingredientValue ?? Infinity) - (b.ingredientValue ?? Infinity),
  );
  return (
    options[0] ?? {
      servings,
      checkout: null,
      ingredientValue: null,
      servingCost: null,
      pantrySavings: null,
      lines: [],
    }
  );
}
