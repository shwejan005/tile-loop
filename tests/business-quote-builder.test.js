import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildQuote } from "../lib/business/quote-builder.js";
import { hashPlan } from "../lib/business/plan-hash.js";
import { QUOTE_TRANSITIONS } from "../lib/business/quote-state.js";

const products = {
  p1: { code: "A-1", name: "Grey 600", tilesPerCarton: 4, coveragePerCartonM2: "1.44", tileAreaMm2: 360000, price: "90", priceUnit: "carton", floorPrice: "80" },
  p2: { code: "B-2", name: "White 300", tilesPerCarton: null, tileAreaMm2: 90000, price: "5", priceUnit: "tile", floorPrice: null, sellsFullCartonsOnly: false },
};

test("rooms using the same product are aggregated once: reserve once, cartons rounded once", () => {
  const q = buildQuote({ rooms: [{ name: "Hall", productId: "p1", stockTiles: 10 }, { name: "Kitchen", productId: "p1", stockTiles: 11 }], products, reservePercent: "10" });
  assert.equal(q.customer.lines.length, 1);
  assert.equal(q.customer.lines[0].quantity.stockTiles, 21);
  assert.equal(q.customer.lines[0].quantity.tilesAfterReserve, 24); // ceil(23.1)
  assert.equal(q.customer.lines[0].basis.cartons, 6);
  assert.equal(q.customer.totalMinor, 6 * 9000);
});

test("customer output never carries floor prices or override history", () => {
  const q = buildQuote({ rooms: [{ name: "Hall", productId: "p1", stockTiles: 10 }], products, reservePercent: "10", adjustments: { p1: { priceOverride: { price: "85", reason: "repeat customer" } } } });
  const text = JSON.stringify(q.customer);
  assert.ok(!/floor/i.test(text));
  assert.ok(!text.includes("repeat customer"));
  assert.equal(q.internal.lines[0].priceOverride.reason, "repeat customer");
  assert.equal(q.internal.lines[0].floorPrice, "80");
});

test("a price below the floor is flagged internally only", () => {
  const q = buildQuote({ rooms: [{ name: "Hall", productId: "p1", stockTiles: 10 }], products, reservePercent: "10", adjustments: { p1: { priceOverride: { price: "70", reason: "clearance" } } } });
  assert.equal(q.internal.belowFloor, true);
  assert.ok(!("belowFloor" in q.customer));
});

test("an override without a reason is refused", () => {
  assert.throws(() => buildQuote({ rooms: [{ name: "A", productId: "p1", stockTiles: 4 }], products, reservePercent: "0", adjustments: { p1: { priceOverride: { price: "50", reason: " " } } } }), /reason/);
});

test("unknown products and empty quotes are refused", () => {
  assert.throws(() => buildQuote({ rooms: [{ name: "A", productId: "nope", stockTiles: 4 }], products, reservePercent: "0" }), /catalog/);
  assert.throws(() => buildQuote({ rooms: [], products, reservePercent: "0" }), /room/);
});

test("loose tiles are priced per tile", () => {
  const q = buildQuote({ rooms: [{ name: "Bath", productId: "p2", stockTiles: 20 }], products, reservePercent: "10" });
  assert.equal(q.customer.lines[0].basis.unit, "tile");
  assert.equal(q.customer.totalMinor, 22 * 500);
});

test("the plan hash changes when a room or product changes, not when key order does", () => {
  const a = buildQuote({ rooms: [{ name: "Hall", productId: "p1", stockTiles: 10 }], products, reservePercent: "10" });
  const b = buildQuote({ rooms: [{ name: "Hall", productId: "p1", stockTiles: 11 }], products, reservePercent: "10" });
  assert.notEqual(hashPlan(a.plan), hashPlan(b.plan));
  assert.equal(hashPlan({ x: 1, y: 2 }), hashPlan({ y: 2, x: 1 }));
});

test("the JavaScript transition table matches the database seed", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261204000000_business_quotes.sql", import.meta.url), "utf8");
  const block = sql.slice(sql.indexOf("insert into public.quote_transitions"));
  const seeded = [...block.matchAll(/\('(\w+)', '(\w+)', '(\w+)', '(\w+)'\)/g)].map((m) => `${m[1]}|${m[2]}|${m[3]}|${m[4]}`).sort();
  const js = QUOTE_TRANSITIONS.map((t) => `${t.from}|${t.event}|${t.actor}|${t.to}`).sort();
  assert.deepEqual(js, seeded);
});
