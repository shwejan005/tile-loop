import test from "node:test";
import assert from "node:assert/strict";
import { compareTilesForRoom } from "../lib/business/recommend.js";
import { toBuilderProducts } from "../lib/business/quote-input.js";

const mk = (id, w, h, ppc, cov, price, unit) => ({ id, product_code: id, name: id, nominal_width_mm: w, nominal_height_mm: h, pieces_per_carton: ppc, coverage_per_carton_m2: cov, carton_output_enabled: true, listing: { price, price_unit: unit, active: true } });
const products = toBuilderProducts([mk("A", 600, 600, 4, "1.44", "90", "carton"), mk("B", 300, 600, 8, "1.44", "40", "carton"), mk("C", 800, 800, 3, "1.92", "300", "carton")]);

test("compares products for one room and ranks by cost and by surplus", () => {
  const r = compareTilesForRoom({ room: { name: "Hall", widthM: 3, lengthM: 4 }, products, settings: { reserve_percent: 10 } });
  assert.equal(r.considered, 3);
  assert.ok(r.lowestCost[0].totalMinor <= r.lowestCost[1].totalMinor);
  assert.ok(r.leastSurplus[0].surplusTiles <= r.leastSurplus.at(-1).surplusTiles);
  for (const row of r.lowestCost) assert.ok(row.surplusTiles >= 0);
});

test("a room no tile can be planned for yields no rows, not an error", () => {
  const r = compareTilesForRoom({ room: { widthM: 0, lengthM: 4 }, products });
  assert.equal(r.considered, 0);
});
