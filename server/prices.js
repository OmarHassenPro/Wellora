import { today } from "../src/lib/core.js";
import { IngredientLink, Product } from "./models.js";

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
    (price.kind === "site" ||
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
      product.observedPrice ||
      product.raw?.confidence === "low" ||
      product.raw?.sold_by_weight
        ? null
        : product.price,
    ].find((price) => priceIsUsable(price, date)) || null
  );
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
        return [
          {
            productId: product.sourceId,
            name: product.displayOverride?.name || product.name,
            store: product.store,
            packageSize: price.sale === "by-weight" ? 1 : price.quantity,
            unit: price.unit,
            unitPrice: price.millimes,
            priceDetails: price,
          },
        ];
      }),
    ]),
  );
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
