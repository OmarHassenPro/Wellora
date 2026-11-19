import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalQuantity,
  normalUnit,
  priceIsUsable,
  productView,
} from "../server/catalogue.js";
import { quoteBasket } from "../server/planning-service.js";
import { recipeCanBePriced, usableProductPrice } from "../server/prices.js";
import { today, weekStart } from "../src/lib/core.js";

test("pack bases normalize kilograms and litres without treating null as zero", () => {
  assert.equal(normalUnit("kg"), "g");
  assert.equal(normalQuantity(0.5, "kg"), 500);
  assert.equal(normalUnit("l"), "ml");
  assert.equal(normalQuantity(1.25, "l"), 1250);
  assert.equal(normalQuantity(null, null), null);
});

test("historical and unbounded promotions remain visible but stay out of checkout pricing", () => {
  const price = {
    kind: "dated-promotion",
    millimes: 2590,
    unit: "piece",
    quantity: 5,
    flyer: "June 2026 | page 10",
  };
  const product = productView(
    { name: "Sample pack", sourceId: "sample", store: "Monoprix", price },
    "2026-11-18",
  );
  assert.equal(product.price, 2590);
  assert.equal(product.currentEstimate, false);
  assert.equal(
    priceIsUsable(
      { ...price, validFrom: "2026-06-01", validUntil: "2026-06-30" },
      "2026-06-30",
    ),
    true,
  );
  assert.equal(
    priceIsUsable(
      { ...price, validFrom: "2026-06-01", validUntil: "2026-06-30" },
      "2026-07-01",
    ),
    false,
  );
  assert.equal(
    priceIsUsable({ kind: "site", millimes: 1900, unit: null, quantity: null }),
    false,
  );
});

test("a retailer observation expires and rate-only items cannot price quantities", () => {
  const observedPrice = {
    kind: "retailer-observation",
    sale: "by-weight",
    unit: "g",
    millimes: 3220,
    quantity: 1000,
    increment: 500,
    validFrom: "2026-11-19",
    validUntil: "2026-11-25",
  };
  const product = {
    observedPrice,
    price: { kind: "site", unit: "g", quantity: 1000, millimes: 2200 },
  };
  assert.equal(usableProductPrice(product, "2026-11-19"), observedPrice);
  assert.equal(usableProductPrice(product, "2026-11-26"), null);
  assert.equal(
    priceIsUsable({ ...observedPrice, sale: "rate-only" }, "2026-11-19"),
    false,
  );
  assert.equal(
    priceIsUsable({ ...observedPrice, increment: null }, "2026-11-19"),
    false,
  );
});

test("loose produce uses the retailer's order increment after deducting pantry stock", () => {
  const key = '["tomato","g","raw, edible portion"]';
  const recipe = {
    servings: 1,
    ingredients: [
      { key, foodId: "tomato", name: "tomato", unit: "g", quantity: 640 },
    ],
  };
  const price = {
    productId: "tomato",
    name: "Tomate allongée",
    store: "Carrefour",
    unit: "g",
    unitPrice: 3220,
    packageSize: 1,
    priceDetails: { sale: "by-weight", quantity: 1000, increment: 500 },
  };
  const prices = new Map([[key, [price]]]);
  const quote = (pantry) =>
    quoteBasket({
      plan: [{ date: today(), snapshot: recipe, servings: 1 }],
      logs: [],
      pantry,
      prices,
      stores: ["Carrefour"],
      policy: "single",
      week: weekStart(),
      budget: 10000,
    });
  assert.equal(quote([]).items[0].purchaseQuantity, 1000);
  assert.equal(quote([]).totals.total, 3220);
  const withStock = quote([
    { key, foodId: "tomato", unit: "g", quantity: 200 },
  ]);
  assert.equal(withStock.items[0].needed, 440);
  assert.equal(withStock.items[0].purchaseQuantity, 500);
  assert.equal(withStock.totals.total, 1610);
  assert.equal(recipeCanBePriced(recipe, prices, ["Monoprix"]), false);
  const mixed = {
    ingredients: [...recipe.ingredients, { key: "other", unit: "g" }],
  };
  prices.set("other", [{ ...price, store: "Monoprix" }]);
  const stores = ["Carrefour", "Monoprix"];
  assert.equal(recipeCanBePriced(mixed, prices, stores, "single"), false);
  assert.equal(recipeCanBePriced(mixed, prices, stores, "multiple"), true);
});
