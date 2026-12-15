import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalQuantity,
  normalUnit,
  priceIsUsable,
  productView,
} from "../backend/routes/catalogue.js";
import { quoteBasket } from "../backend/services/planning/planning-service.js";
import { recipeCanBePriced, recipePriceBreakdown, usableProductPrice } from "../backend/services/planning/prices.js";
import { today, weekStart } from "../frontend/src/lib/core.js";
import {
  shoppingEstimateStale,
  shoppingIsPast,
} from "../frontend/src/lib/shoppingPrices.js";
import { checkedListing } from "../database/scripts/refresh-carrefour-prices.js";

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

test("a static reference pack remains usable after a dated promotion ends", () => {
  const referencePrice = {
    kind: "catalogue-reference", sale: "pack", unit: "g", quantity: 500, millimes: 3190,
  };
  const observedPrice = {
    ...referencePrice, kind: "dated-promotion", millimes: 2590,
    validFrom: "2026-12-08", validUntil: "2026-12-14",
  };
  const product = { referencePrice, observedPrice };
  assert.equal(usableProductPrice(product, "2026-12-10"), observedPrice);
  assert.equal(usableProductPrice(product, "2027-02-01"), referencePrice);
});

test("per-serving ingredient value and pantry-adjusted checkout differ", () => {
  const oats = { key: "oats", foodId: "oats", name: "Oats", unit: "g", quantity: 600 };
  const recipe = { servings: 2, ingredients: [oats] };
  const prices = new Map([[oats.key, [{
    productId: "oats-500", store: "Carrefour", unit: "g", packageSize: 500, unitPrice: 5000,
  }]]]);
  const pantry = [{ ...oats, quantity: 0.2, unit: "kg" }];
  const base = recipePriceBreakdown(recipe, prices, { pantry });
  assert.equal(base.ingredientValue, 6000);
  assert.equal(base.servingCost, 3000);
  assert.equal(base.checkout, 5000);
  assert.equal(base.pantrySavings, 5000);
  assert.equal(base.lines[0].needed, 400);
  assert.equal(recipePriceBreakdown(recipe, prices, { pantry, servings: 0.5 }).checkout, 0);
  assert.equal(pantry[0].quantity, 0.2);
});

test("refreshing Carrefour prices verifies the regular price and the reviewed sale basis", () => {
  const reviewed = {
    name: "Tomate allongée",
    sale: "by-weight",
    unit: "g",
    quantity: 1000,
  };
  const regular = { currency: "TND", value: 2.875 };
  const listing = {
    name: "Tomate allongée ",
    stock_status: "IN_STOCK",
    price_range: {
      minimum_price: { regular_price: regular, final_price: regular },
    },
    extraData: [
      {
        sold_by_weight_attribute: "1",
        weight_unit_attribute: "kg",
        increment: "0.5",
        item_min_allowed: "0.001",
      },
    ],
  };
  const day = "2026-11-26";
  assert.deepEqual(checkedListing(reviewed, listing, day).row, {
    ...reviewed,
    millimes: 2875,
    increment: 500,
    minQuantity: 500,
    observedAt: day,
  });
  assert.equal(
    checkedListing(reviewed, { ...listing, stock_status: "OUT_OF_STOCK" }, day)
      .row,
    undefined,
  );
  const promo = {
    ...listing,
    price_range: {
      minimum_price: {
        regular_price: regular,
        final_price: { ...regular, value: 2.5 },
      },
    },
  };
  assert.equal(checkedListing(reviewed, promo, day).row, undefined);
  const pack = {
    ...reviewed,
    sale: "pack",
    quantity: 500,
    ingredients: [{ evidence: "Carrefour package label: Le sachet de 500g." }],
  };
  const fixed = {
    ...listing,
    short_description: { html: "Le sachet de 500g" },
    extraData: [{ increment: "1", item_min_allowed: "1" }],
  };
  assert.equal(checkedListing(pack, fixed, day).row.quantity, 500);
  assert.equal(
    checkedListing(
      pack,
      { ...fixed, short_description: { html: "Le sachet de 300g" } },
      day,
    ).row,
    undefined,
  );
});

test("pending estimates expire while paid receipt prices remain historical facts", () => {
  const basket = {
    week: "2026-11-23",
    estimatedOn: "2026-11-25",
    items: [{ priceDetails: { validUntil: "2026-11-25" } }],
  };
  assert.equal(shoppingEstimateStale(basket, "2026-11-25"), false);
  assert.equal(shoppingEstimateStale(basket, "2026-11-26"), true);
  assert.equal(
    shoppingEstimateStale(
      { ...basket, items: [{ purchased: true, ...basket.items[0] }] },
      "2026-11-26",
    ),
    false,
  );
  assert.equal(shoppingIsPast(basket, "2026-11-30"), true);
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

test("a receipt outside the pantry still covers upcoming meals after an unrelated log", () => {
  const date = today();
  const week = weekStart(date);
  const tomato = {
    key: "tomato",
    foodId: "tomato",
    name: "tomato",
    unit: "g",
    quantity: 500,
  };
  const receipt = {
    ...tomato,
    purchased: true,
    actualCost: 2500,
    actualCount: 500,
    packageSize: 1,
    recordedAt: `${date}T10:00:00Z`,
  };
  const logged = {
    date,
    deductedPantry: true,
    recordedAt: `${date}T11:00:00Z`,
  };
  const quote = (log) =>
    quoteBasket({
      plan: [
        { date, servings: 1, snapshot: { servings: 1, ingredients: [tomato] } },
      ],
      logs: [log],
      pantry: [],
      prices: new Map(),
      week,
      budget: 10000,
      stores: ["Carrefour"],
      policy: "single",
      previous: { week, items: [receipt] },
    });
  const unrelated = quote({
    ...logged,
    uncoveredIngredients: [{ ...tomato, foodId: "onion", key: "onion" }],
  });
  assert.equal(unrelated.items[0].needed, 0);
  assert.equal(unrelated.totals.total, 2500);
  const sameIngredient = {
    ...logged,
    uncoveredIngredients: [{ ...tomato, quantity: 200 }],
  };
  assert.equal(quote(sameIngredient).items[0].needed, 200);
  assert.equal(
    quote({ ...sameIngredient, recordedAt: `${date}T09:00:00Z` }).items[0]
      .needed,
    0,
  );
});
