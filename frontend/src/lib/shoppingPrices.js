import { niceDate, today, weekStart } from "./core.js";

export function shoppingIsPast(list, date = today()) {
  return Boolean(list && list.week < weekStart(date));
}

// Price freshness matters for outstanding purchases even within the same week.
export function shoppingEstimateStale(list, date = today()) {
  if (!list) return false;
  // Only unpurchased items can make the remaining estimate stale.
  return (
    list.needsRefresh ||
    list.items.some(
      (item) =>
        // A purchase already made keeps its historical cost when the offer expires.
        !item.purchased &&
        ((!item.missing &&
          item.priceDetails?.validUntil &&
          item.priceDetails.validUntil < date) ||
          (item.required != null &&
            list.week === weekStart(date) &&
            list.estimatedOn &&
            list.estimatedOn < date)),
    )
  );
}

// Convert exact kilo and litre equivalents for display without changing the stored unit.
export function priceBasis(quantity, unit) {
  if (quantity === 1000 && unit === "g") return "1 kg";
  if (quantity === 1000 && unit === "ml") return "1 L";
  return `${quantity} ${unit}`;
}

// Separate the origin of a price from the amount shown on the shopping line.
export function priceSourceLabel(price) {
  // A reference value and a dated promotion require different source labels.
  if (price?.kind === "catalogue-reference") return "Catalogue price";
  if (price?.kind === "dated-promotion") {
    const interval =
      price.validFrom && price.validUntil
        ? `${niceDate(price.validFrom)} – ${niceDate(price.validUntil, { year: "numeric" })}`
        : price.flyer || "Flyer date unavailable";
    return `Dated promotion · ${interval}`;
  }
  if (price?.kind === "dated-manual")
    return `Verified price · ${price.validFrom} to ${price.validUntil}`;
  if (price?.kind === "retailer-observation") {
    const date = price.observedAt?.slice(0, 10);
    return [
      "Observed retail price",
      date && niceDate(date, { year: "numeric" }),
      price.location,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  return price?.kind === "site" ? "Site price snapshot" : "";
}
