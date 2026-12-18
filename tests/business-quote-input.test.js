import test from "node:test";
import assert from "node:assert/strict";
import { prepareQuote, toBuilderProducts } from "../lib/business/quote-input.js";

const rows = [{
  id: "p1", product_code: "A-1", brand: "Example", name: "Grey", nominal_width_mm: 600, nominal_height_mm: 600, actual_width_mm: null, actual_height_mm: null,
  pieces_per_carton: 4, coverage_per_carton_m2: "1.44", carton_output_enabled: true,
  listing: { price: "90", price_unit: "carton", active: true, floor: [{ floor_price: "80" }] },
}, { id: "p2", product_code: "NOPRICE", nominal_width_mm: 300, nominal_height_mm: 300, listing: null }];
const products = toBuilderProducts(rows);

test("unpriced products are not quotable", () => {
  assert.deepEqual(Object.keys(products), ["p1"]);
  assert.equal(products.p1.floorPrice, "80");
});

test("two rooms with one tile are aggregated and priced from cartons", () => {
  const r = prepareQuote({ input: { rooms: [{ name: "A", widthM: 3, lengthM: 3, productId: "p1" }, { name: "B", widthM: 2, lengthM: 2, productId: "p1" }] }, products, settings: { reserve_percent: 10 } });
  assert.equal(r.ok, true, r.errors?.join());
  const line = r.quote.customer.lines[0];
  assert.equal(r.quote.customer.lines.length, 1);
  assert.equal(r.quote.customer.totalMinor, line.basis.cartons * 9000);
});

test("tax comes from settings only", () => {
  const r = prepareQuote({ input: { rooms: [{ name: "A", widthM: 3, lengthM: 3, productId: "p1" }] }, products, settings: { reserve_percent: 10, tax_rate_percent: "5", prices_include_tax: false } });
  assert.ok(r.quote.customer.taxMinor > 0);
  const none = prepareQuote({ input: { rooms: [{ name: "A", widthM: 3, lengthM: 3, productId: "p1" }] }, products, settings: {} });
  assert.equal(none.quote.customer.taxMinor, 0);
});

test("client-sent prices are ignored: a product id the catalog lacks is refused", () => {
  const r = prepareQuote({ input: { rooms: [{ name: "A", widthM: 3, lengthM: 3, productId: "p2", price: "1" }] }, products });
  assert.equal(r.ok, false);
});

test("discounts need reasons and delivery must be an amount", () => {
  const base = { rooms: [{ name: "A", widthM: 3, lengthM: 3, productId: "p1" }] };
  assert.equal(prepareQuote({ input: { ...base, quoteDiscount: { kind: "percent", value: "5" } }, products }).ok, false);
  assert.equal(prepareQuote({ input: { ...base, deliveryAmount: "abc" }, products }).ok, false);
  const ok = prepareQuote({ input: { ...base, quoteDiscount: { kind: "percent", value: "5", reason: "Repeat customer" }, deliveryAmount: "150" }, products });
  assert.equal(ok.ok, true);
  assert.equal(ok.quote.customer.deliveryMinor, 15000);
});

test("below-floor pricing is flagged internally and never in the customer copy", () => {
  const r = prepareQuote({ input: { rooms: [{ name: "A", widthM: 3, lengthM: 3, productId: "p1" }], adjustments: { p1: { priceOverride: { price: "60", reason: "clearance" } } } }, products });
  assert.equal(r.quote.internal.belowFloor, true);
  assert.ok(!/floor|clearance/i.test(JSON.stringify(r.quote.customer)));
});
