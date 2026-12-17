import assert from "node:assert/strict";
import test from "node:test";
import { computeQuote, lineSubtotal, quantityBasis, toCustomerQuote } from "../lib/business/pricing.js";
import { formatMoney, percentOfMinor, toMinor } from "../lib/business/money.js";
import { QUOTE_CASES, PRICING_CASES } from "./business/reference-cases.js";

test("money parses exactly and refuses silent rounding", () => {
  assert.equal(toMinor("96.50"), 9650);
  assert.equal(toMinor("0.30"), 30);
  assert.throws(() => toMinor("1.005"), /decimal places/);
  assert.throws(() => toMinor("abc"), /plain decimal/);
  assert.equal(formatMoney(123456), "AED 1,234.56");
  assert.equal(formatMoney(5), "AED 0.05");
  assert.equal(formatMoney(-250), "-AED 2.50");
  assert.equal(percentOfMinor(92160, "5"), 4608);
  assert.equal(percentOfMinor(1, "50"), 1, "half rounds up");
});

for (const testCase of PRICING_CASES) {
  test(`pricing reference case: ${testCase.id}`, () => {
    const basis = quantityBasis({ ...testCase.basis, sellsFullCartonsOnly: true });
    assert.equal(basis.cartons, testCase.expected.cartons);
    const result = lineSubtotal(testCase.listing, basis, { ...testCase.extras, tilesPerCarton: testCase.basis.tilesPerCarton });
    assert.deepEqual(result, { ok: true, minor: testCase.expected.subtotalMinor });
  });
}

test("quantity basis uses cartons only when the seller sells full cartons and carton data exists", () => {
  assert.deepEqual(quantityBasis({ tiles: 63, tilesPerCarton: 8 }), { unit: "carton", cartons: 8, tiles: 64, requestedTiles: 63 });
  assert.deepEqual(quantityBasis({ tiles: 63, tilesPerCarton: 8, sellsFullCartonsOnly: false }), { unit: "tile", cartons: null, tiles: 63, requestedTiles: 63 });
  assert.deepEqual(quantityBasis({ tiles: 63, tilesPerCarton: null }), { unit: "tile", cartons: null, tiles: 63, requestedTiles: 63 });
  assert.equal(quantityBasis({ tiles: 63, tilesPerCarton: null, minimumIncrementTiles: 10 }).tiles, 70);
});

test("loose tiles priced per m² use the tile area, per carton need the carton size", () => {
  const basis = quantityBasis({ tiles: 10, tilesPerCarton: null });
  assert.deepEqual(lineSubtotal({ price: "50", priceUnit: "m2" }, basis, { tileAreaMm2: 360000 }), { ok: true, minor: 18000 });
  assert.deepEqual(lineSubtotal({ price: "96", priceUnit: "carton" }, basis), { ok: false, reason: "pieces-per-carton-missing" });
  assert.deepEqual(lineSubtotal({ price: "50", priceUnit: "m2" }, basis), { ok: false, reason: "tile-area-missing" });
});

test("a carton priced per m² without stated coverage cannot be priced", () => {
  const basis = quantityBasis({ tiles: 8, tilesPerCarton: 8 });
  assert.deepEqual(lineSubtotal({ price: "80", priceUnit: "m2" }, basis, { tilesPerCarton: 8 }), { ok: false, reason: "carton-coverage-missing" });
});

for (const testCase of QUOTE_CASES) {
  test(`quote reference case: ${testCase.id}`, () => {
    const quote = computeQuote({ lines: testCase.lines, delivery: testCase.delivery, tax: testCase.tax });
    for (const [key, value] of Object.entries(testCase.expected)) assert.equal(quote[key], value, key);
  });
}

test("a quote total does not change when it is recomputed", () => {
  const input = { lines: QUOTE_CASES[0].lines, delivery: QUOTE_CASES[0].delivery, tax: QUOTE_CASES[0].tax };
  assert.deepEqual(computeQuote(input), computeQuote(structuredClone(input)));
});

test("discounts need a reason, stay in range and cannot exceed what they apply to", () => {
  assert.throws(() => computeQuote({ lines: [{ subtotalMinor: 1000, discount: { kind: "percent", value: "10", reason: " " } }] }), /reason/);
  assert.throws(() => computeQuote({ lines: [{ subtotalMinor: 1000, discount: { kind: "percent", value: "101", reason: "x" } }] }), /between 0 and 100/);
  assert.throws(() => computeQuote({ lines: [{ subtotalMinor: 1000, discount: { kind: "fixed", valueMinor: 1001, reason: "x" } }] }), /cannot exceed/);
  assert.throws(() => computeQuote({ lines: [] }), /at least one line/);
});

test("a quote-level fixed discount applies after line discounts and before delivery and tax", () => {
  const quote = computeQuote({
    lines: [{ subtotalMinor: 100000 }],
    quoteDiscount: { kind: "fixed", valueMinor: 10000, reason: "Loyalty" },
    delivery: { amountMinor: 5000 },
    tax: { ratePercent: "5", pricesIncludeTax: false },
  });
  assert.equal(quote.quoteDiscountMinor, 10000);
  assert.equal(quote.taxMinor, 4750);
  assert.equal(quote.totalMinor, 99750);
});

test("a discount below the internal floor price warns the seller", () => {
  const quote = computeQuote({
    lines: [{ subtotalMinor: 100000, floorSubtotalMinor: 90000, discount: { kind: "percent", value: "15", reason: "Competitor price" } }],
  });
  assert.equal(quote.lines[0].belowFloor, true);
  assert.equal(quote.belowFloor, true);
  const fine = computeQuote({ lines: [{ subtotalMinor: 100000, floorSubtotalMinor: 90000, discount: { kind: "percent", value: "5", reason: "Showroom offer" } }] });
  assert.equal(fine.belowFloor, false);
});

test("the customer copy of a quote carries no floor figures or warnings", () => {
  const quote = computeQuote({ lines: [{ lineId: "a", subtotalMinor: 100000, floorSubtotalMinor: 90000 }] });
  const customer = toCustomerQuote(quote);
  assert.ok(!JSON.stringify(customer).toLowerCase().includes("floor"));
  assert.equal(customer.totalMinor, 100000);
});
