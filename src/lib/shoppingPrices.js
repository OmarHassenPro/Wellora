import { niceDate } from "./core";

export function priceBasis(quantity, unit) {
  if (quantity === 1000 && unit === "g") return "1 kg";
  if (quantity === 1000 && unit === "ml") return "1 L";
  return `${quantity} ${unit}`;
}

export function priceSourceLabel(price) {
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
