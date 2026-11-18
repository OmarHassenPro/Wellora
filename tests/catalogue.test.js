import assert from "node:assert/strict";
import { test } from "node:test";
import { normalQuantity, normalUnit, priceIsUsable, productView } from "../server/catalogue.js";

test("pack bases normalize kilograms and litres without treating null as zero", () => {
  assert.equal(normalUnit("kg"), "g");
  assert.equal(normalQuantity(0.5, "kg"), 500);
  assert.equal(normalUnit("l"), "ml");
  assert.equal(normalQuantity(1.25, "l"), 1250);
  assert.equal(normalQuantity(null, null), null);
});

test("historical and unbounded promotions remain visible but stay out of checkout pricing", () => {
  const price = { kind: "dated-promotion", millimes: 2590, unit: "piece", quantity: 5, flyer: "June 2026 | page 10" };
  const product = productView({ name: "Sample pack", sourceId: "sample", store: "Monoprix", price }, "2026-11-18");
  assert.equal(product.price, 2590);
  assert.equal(product.currentEstimate, false);
  assert.equal(priceIsUsable({ ...price, validFrom: "2026-06-01", validUntil: "2026-06-30" }, "2026-06-30"), true);
  assert.equal(priceIsUsable({ ...price, validFrom: "2026-06-01", validUntil: "2026-06-30" }, "2026-07-01"), false);
  assert.equal(priceIsUsable({ kind: "site", millimes: 1900, unit: null, quantity: null }), false);
});
