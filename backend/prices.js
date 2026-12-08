import { today } from "../frontend/src/lib/core.js";
import { IngredientLink, Product } from "../database/models.js";

export const retailStores = ["Carrefour", "Monoprix"];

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

export function usableProductPrice(product, date) {
  if (!product) return null;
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

function purchaseOption(product, price) {
  return {
    productId: product.sourceId,
    name: product.displayOverride?.name || product.name,
    store: product.store,
    packageSize: price.sale === "by-weight" ? 1 : price.quantity,
    unit: price.unit,
    unitPrice: price.millimes,
    priceDetails: price,
  };
}

export async function availablePrices(date = today()) {
  const links = await IngredientLink.find({
    $or: [
      { status: "reviewed_basis" },
      { "reviewedCandidates.0": { $exists: true } },
    ],
  }).lean();
  const candidates = links.map((link) => [
    ...new Set(
      [...link.candidates, ...(link.reviewedCandidates || [])]
        .filter((part) => part.status === "reviewed_basis")
        .map((part) => part.productId),
    ),
  ]);
  const ids = [...new Set(candidates.flat())];
  const products = await Product.find({
    sourceId: { $in: ids },
    active: true,
  }).lean();
  const byId = new Map(products.map((product) => [product.sourceId, product]));
  return new Map(
    links.map((link, index) => [
      link.key,
      candidates[index].flatMap((id) => {
        const product = byId.get(id);
        const price = usableProductPrice(product, date);
        if (!price || (link.unit && price.unit !== link.unit)) return [];
        return [purchaseOption(product, price)];
      }),
    ]),
  );
}

export async function repriceSavedProducts(list, allergies = []) {
  const isSavedProduct = (item) =>
    item.custom && !item.purchased && item.productId;
  const ids = list?.items.filter(isSavedProduct).map((item) => item.productId);
  if (!ids?.length) return list;
  const date = today();
  const products = allergies.length
    ? []
    : await Product.find({ sourceId: { $in: ids }, active: true }).lean();
  const options = new Map(
    products.flatMap((product) => {
      const price = usableProductPrice(product, date);
      return price ? [[product.sourceId, purchaseOption(product, price)]] : [];
    }),
  );
  return {
    ...list,
    items: list.items.map((item) => {
      if (!isSavedProduct(item)) return item;
      const current = options.get(item.productId);
      const byWeight = current?.priceDetails.sale === "by-weight";
      const savedByWeight = item.priceDetails?.sale === "by-weight";
      const compatible =
        current &&
        current.unit === item.unit &&
        byWeight === savedByWeight &&
        (byWeight
          ? item.count >= (current.priceDetails.minQuantity || 1) &&
            item.count % current.priceDetails.increment === 0
          : current.packageSize === item.packageSize);
      const saved = { ...item, storeMismatch: false, originalPrice: undefined };
      if (!compatible)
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
        subtotal: lineSubtotal(current, item.count),
        missing: false,
        reason: undefined,
      };
    }),
  };
}

export function recipeCanBePriced(
  recipe,
  prices,
  stores = retailStores,
  policy = "multiple",
) {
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

export function lineSubtotal(item, count) {
  return item.priceDetails?.sale === "by-weight"
    ? Math.round((count * item.unitPrice) / item.priceDetails.quantity)
    : count * item.unitPrice;
}

export function purchaseOptions(row, needed, prices, stores) {
  return (prices.get(row.key) || [])
    .filter((item) => stores.includes(item.store) && item.unit === row.unit)
    .map((item) => {
      const step = item.priceDetails?.increment || 1;
      const count = Math.max(
        item.priceDetails?.minQuantity || step,
        Math.ceil(needed / item.packageSize / step - 1e-7) * step,
      );
      return { ...item, count, subtotal: lineSubtotal(item, count) };
    })
    .sort(
      (a, b) =>
        a.subtotal - b.subtotal ||
        a.count * a.packageSize - b.count * b.packageSize ||
        a.productId.localeCompare(b.productId),
    );
}

export function recipeCheckout(
  recipe,
  prices,
  stores = retailStores,
  policy = "multiple",
) {
  const groups = new Map();
  for (const part of recipe.ingredients) {
    const amount = (groups.get(part.key)?.quantity || 0) + part.quantity;
    groups.set(part.key, { key: part.key, unit: part.unit, quantity: amount });
  }
  if (!groups.size) return null;
  const totals = (
    policy === "single" ? stores.map((store) => [store]) : [stores]
  ).map((allowed) => {
    const lines = [...groups.values()].map(
      (part) => purchaseOptions(part, part.quantity, prices, allowed)[0],
    );
    return lines.every(Boolean)
      ? lines.reduce((total, item) => total + item.subtotal, 0)
      : Infinity;
  });
  const total = Math.min(...totals);
  return Number.isFinite(total) ? total : null;
}
