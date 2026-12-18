import test from "node:test";
import assert from "node:assert/strict";
import { parseStockCsv, stockStatus } from "../lib/business/stock.js";

const products = new Map([["A-1", { id: "p1" }], ["B-2", { id: "p2" }]]);
const now = new Date("2026-12-18T10:00:00Z");

test("a valid stock file becomes rows", () => {
  const r = parseStockCsv("product_code,lot_code,shade,quantity,unit,low_stock_threshold,as_of\nA-1,L1,Grey,40,cartons,10,2026-12-17\nB-2,,,12.5,m2,,", products, now);
  assert.deepEqual(r.errors, []);
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].lowThreshold, "10");
  assert.equal(r.rows[1].asOf, now.toISOString());
});

test("one bad row rejects the whole file", () => {
  const r = parseStockCsv("product_code,quantity,unit\nA-1,5,cartons\nNOPE,1,cartons\nB-2,-3,cartons\nB-2,1,pallets", products, now);
  assert.equal(r.rows.length, 1);
  assert.equal(r.errors.length, 3);
});

test("missing columns, future dates and empty files are explained", () => {
  assert.match(parseStockCsv("product_code,quantity\nA-1,1", products, now).errors[0], /unit/);
  assert.equal(parseStockCsv("product_code,quantity,unit,as_of\nA-1,1,cartons,2027-06-01", products, now).errors.length, 1);
  assert.equal(parseStockCsv("product_code,quantity,unit\n", products, now).errors.length, 1);
});

test("stock is flagged low at or under its level and stale after the placeholder window", () => {
  assert.deepEqual(stockStatus({ quantity: "10", low_stock_threshold: "10", as_of: "2026-12-17T10:00:00Z" }, now), { low: true, stale: false, ageDays: 1 });
  assert.equal(stockStatus({ quantity: "50", low_stock_threshold: "10", as_of: "2026-12-01T10:00:00Z" }, now).stale, true);
  assert.equal(stockStatus({ quantity: "0", low_stock_threshold: null, as_of: "2026-12-18T09:00:00Z" }, now).low, false);
});
