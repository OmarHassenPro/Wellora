import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { today, toMillimes } from "../../frontend/src/lib/core.js";
import { importPrices } from "./import-retail-prices.js";

const endpoint = "https://www.carrefour.tn/graphql";
const reviewedFiles = [
  "../data/retail-prices/carrefour-2026-11-19.json",
  "../data/retail-prices/carrefour-budget-and-premium.json",
  "../data/retail-prices/carrefour-kitchen.json",
].map((path) => new URL(path, import.meta.url));
const normalize = (value) =>
  typeof value === "string"
    ? value.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ")
    : "";

export function checkedListing(reviewed, listing, date) {
  if (!listing || listing.stock_status !== "IN_STOCK")
    return { reason: "not listed in stock" };
  if (normalize(listing.name) !== normalize(reviewed.name))
    return { reason: "product name changed" };

  const price = listing.price_range?.minimum_price;
  const value = price?.final_price?.value;
  // Keep temporary discounts out of the regular price history.
  if (
    price?.regular_price?.currency !== "TND" ||
    price?.final_price?.currency !== "TND" ||
    value !== price?.regular_price?.value ||
    !Number.isFinite(value) ||
    value <= 0
  )
    return { reason: "regular price unverified" };

  const [sale = {}] = listing.extraData || [];
  const row = { ...reviewed, millimes: toMillimes(value), observedAt: date };
  if (reviewed.sale === "by-weight") {
    // Convert the store's kilogram increments to grams.
    const increment = Math.round(sale.increment * 1000);
    const minimum = Math.round(sale.item_min_allowed * 1000);
    if (
      sale.sold_by_weight_attribute !== "1" ||
      sale.weight_unit_attribute !== "kg" ||
      !Number.isSafeInteger(increment) ||
      increment <= 0 ||
      !Number.isSafeInteger(minimum) ||
      minimum <= 0
    )
      return { reason: "weight or order increment unverified" };
    row.increment = increment;
    row.minQuantity = Math.ceil(minimum / increment) * increment;
  } else {
    const packageLabel = normalize(listing.short_description?.html);
    const expectedLabels = reviewed.ingredients.map((ingredient) =>
      normalize(
        ingredient.evidence.split("Carrefour package label: ")[1],
      ).replace(/\.$/, ""),
    );
    if (
      sale.sold_by_weight_attribute === "1" ||
      Number(sale.increment) !== 1 ||
      Number(sale.item_min_allowed) !== 1 ||
      !packageLabel ||
      !expectedLabels.includes(packageLabel.replace(/\.$/, ""))
    )
      return { reason: "package label or minimum order changed" };
  }
  return { row };
}

async function listings(ids) {
  const url = new URL(endpoint);
  const fields = [
    "sku name stock_status short_description{html}",
    "price_range{minimum_price{regular_price{currency value} final_price{currency value}}}",
    "extraData{sold_by_weight_attribute weight_unit_attribute increment item_min_allowed}",
  ].join(" ");
  url.searchParams.set(
    "query",
    `query {products(filter:{sku:{in:${JSON.stringify(ids)}}},pageSize:${ids.length}){items{${fields}}}}`,
  );
  const response = await fetch(url, {
    headers: { Store: "default" },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(`Carrefour returned HTTP ${response.status}.`);
  const result = await response.json();
  if (result.errors?.length || !Array.isArray(result.data?.products?.items))
    throw new Error("Carrefour's storefront returned an unexpected response.");
  return result.data.products.items;
}

async function refresh(output) {
  const reviewed = (
    await Promise.all(
      reviewedFiles.map(async (file) =>
        JSON.parse(await readFile(file, "utf8")),
      ),
    )
  ).flat();
  const verified = [];
  const skipped = [];
  const date = today();
  const pageSize = 10;
  for (let offset = 0; offset < reviewed.length; offset += pageSize) {
    const batch = reviewed.slice(offset, offset + pageSize);
    const results = await listings(batch.map(({ id }) => id));
    const byId = new Map(results.map((item) => [item.sku, item]));
    for (const item of batch) {
      const { row, reason } = checkedListing(item, byId.get(item.id), date);
      if (row) verified.push(row);
      else skipped.push({ name: item.name, id: item.id, reason });
    }
  }
  if (!verified.length)
    throw new Error("No reviewed Carrefour prices could be refreshed.");
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(verified, null, 2)}\n`);
  console.log(JSON.stringify({ output, verified: verified.length, skipped }));
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const output = `.wellora/retail-prices/carrefour-${today()}.json`;
    await refresh(output);
    console.log(JSON.stringify(await importPrices([output])));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
