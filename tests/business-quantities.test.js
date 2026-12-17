import assert from "node:assert/strict";
import test from "node:test";
import { accountSurplus, productCapabilities, projectQuantity } from "../lib/business/quantities.js";
import { calculatePlan, DEFAULT_FORM } from "../lib/planner.js";
import { summarizeProjectMaterials } from "../lib/material-takeoff.js";
import { ENGINE_CASES, QUANTITY_CASES } from "./business/reference-cases.js";

for (const testCase of QUANTITY_CASES.filter((entry) => entry.expected && !Array.isArray(entry.expected))) {
  test(`quantity reference case: ${testCase.id}`, () => {
    const result = projectQuantity(testCase);
    for (const [key, value] of Object.entries(testCase.expected)) assert.equal(result[key], value, key);
  });
}

test("two products of the same format and layout can need different cartons", () => {
  const testCase = QUANTITY_CASES.find((entry) => entry.id === "two-products-same-format");
  testCase.products.forEach((product, index) => {
    const result = projectQuantity({ ...testCase, tilesPerCarton: product.tilesPerCarton });
    assert.equal(result.tilesAfterReserve, 22);
    assert.equal(result.cartons, testCase.expected[index].cartons);
    assert.equal(result.purchasedTiles, testCase.expected[index].purchasedTiles);
  });
});

test("reserve is applied once and cartons are rounded once, whatever order the rooms are summed in", () => {
  const rooms = [7, 12, 3, 20];
  const forward = projectQuantity({ stockTilesBySurface: rooms, reservePercent: "10", tilesPerCarton: 8 });
  const backward = projectQuantity({ stockTilesBySurface: [...rooms].reverse(), reservePercent: "10", tilesPerCarton: 8 });
  assert.deepEqual(forward, backward);
  const perRoomCartons = rooms.reduce((sum, tiles) => sum + Math.ceil(Math.ceil(tiles * 1.1) / 8), 0);
  assert.ok(forward.cartons <= perRoomCartons, "project-level rounding never needs more cartons than per-room rounding");
});

test("cartons never decrease as the reserve increases", () => {
  let previous = 0;
  for (let reserve = 0; reserve <= 20; reserve += 1) {
    const { cartons } = projectQuantity({ stockTilesBySurface: [37, 64], reservePercent: String(reserve), tilesPerCarton: 6 });
    assert.ok(cartons >= previous);
    previous = cartons;
  }
});

test("a one-room project matches the current takeoff, except where its floating point reserve overshoots", () => {
  const disagreements = [];
  for (let tiles = 1; tiles <= 400; tiles += 1) {
    for (const reserve of [0, 5, 10, 12, 15, 20]) {
      const next = projectQuantity({ stockTilesBySurface: [tiles], reservePercent: String(reserve), tilesPerCarton: 8 });
      const orderQuantity = Math.ceil(tiles * (1 + reserve / 100));
      const [today] = summarizeProjectMaterials([{
        label: "Room", catalog_item_id: "sku", catalog_item: { id: "sku", brand: "B", product_name: "P", tiles_per_carton: 8 },
        tile_width_mm: 600, tile_length_mm: 600, latestSnapshot: { result_summary: { stockTiles: tiles, orderQuantity }, inputs: {} },
      }]);
      if (today.cartons !== next.cartons) disagreements.push({ tiles, reserve, today: orderQuantity, exact: next.tilesAfterReserve });
    }
  }
  // Every disagreement is a case where the float result is one tile above the exact one.
  assert.ok(disagreements.every((entry) => entry.today === entry.exact + 1), JSON.stringify(disagreements.slice(0, 3)));
  assert.ok(projectQuantity({ stockTilesBySurface: [50], reservePercent: "10" }).tilesAfterReserve === 55);
  assert.equal(Math.ceil(50 * (1 + 10 / 100)), 56, "documents the existing floating point overshoot the exact code avoids");
});

test("invalid input is rejected", () => {
  assert.throws(() => projectQuantity({ stockTilesBySurface: [], reservePercent: "10" }), /surface/);
  assert.throws(() => projectQuantity({ stockTilesBySurface: [1.5], reservePercent: "10" }), /whole/);
  assert.throws(() => projectQuantity({ stockTilesBySurface: [5], reservePercent: "-1" }), /negative/);
});

test("the surplus accounting identity balances, with every tile counted in one category", () => {
  const plan = calculatePlan({ ...DEFAULT_FORM, tilesPerCarton: 8, reserve: 10 });
  const quantity = projectQuantity({ stockTilesBySurface: [plan.stockTiles], reservePercent: "10", tilesPerCarton: 8 });
  const accounting = accountSurplus({ quantity, tileAreaMm2: plan.utilization.tileAreaMm2, utilization: plan.utilization });
  assert.equal(accounting.balanced, true, `balance error ${accounting.balanceErrorMm2}`);
  assert.equal(accounting.kerfReportedSeparately, false);
  const shareSum = Object.values(accounting.shares).reduce((sum, value) => sum + (value ?? 0), 0);
  assert.ok(Math.abs(shareSum - 1) < 1e-9);
  assert.ok(accounting.surplusAreaMm2 >= 0);
});

test("the identity balances across a spread of rooms and tiles", () => {
  for (const [roomWidth, roomLength, tileWidth, tileLength] of [[3000, 2500, 600, 600], [4870, 3620, 300, 600], [2750, 3100, 450, 450], [5200, 4100, 1200, 600]]) {
    const plan = calculatePlan({ ...DEFAULT_FORM, roomWidth, roomLength, tileWidth, tileLength });
    const quantity = projectQuantity({ stockTilesBySurface: [plan.stockTiles], reservePercent: "10", tilesPerCarton: 5 });
    const accounting = accountSurplus({ quantity, tileAreaMm2: plan.utilization.tileAreaMm2, utilization: plan.utilization });
    assert.equal(accounting.balanced, true, `${roomWidth}x${roomLength} with ${tileWidth}x${tileLength}`);
  }
});

for (const testCase of ENGINE_CASES) {
  test(`engine reference case: ${testCase.id}`, () => {
    const plan = calculatePlan({ ...DEFAULT_FORM, ...testCase.form });
    assert.equal(plan.error, undefined);
    assert.equal(plan.stockTiles, testCase.expected.stockTiles);
    assert.equal(plan.cutPieces.length, testCase.expected.cutPieces);
  });
}

test("results are identical for identical inputs", () => {
  const a = calculatePlan({ ...DEFAULT_FORM });
  const b = calculatePlan({ ...DEFAULT_FORM });
  assert.equal(a.stockTiles, b.stockTiles);
  assert.deepEqual(a.utilization, b.utilization);
});

test("incomplete product data reduces what is shown and is never guessed", () => {
  const full = productCapabilities({ nominalWidthMm: 600, nominalHeightMm: 600, actualWidthMm: 597, actualHeightMm: 597, tilesPerCarton: 4 }, { price: "10", priceUnit: "tile" });
  assert.deepEqual([full.canPlan, full.showCartons, full.inCostRanking, full.usesNominalSize], [true, true, true, false]);
  const noCarton = productCapabilities({ nominalWidthMm: 600, nominalHeightMm: 600 }, { price: "10", priceUnit: "tile" });
  assert.deepEqual([noCarton.canPlan, noCarton.showCartons, noCarton.inCostRanking, noCarton.usesNominalSize], [true, false, false, true]);
  const noPrice = productCapabilities({ nominalWidthMm: 600, nominalHeightMm: 600, tilesPerCarton: 4 }, null);
  assert.equal(noPrice.inCostRanking, false);
  assert.equal(productCapabilities({ nominalWidthMm: 0, nominalHeightMm: 600 }).canPlan, false);
  assert.equal(productCapabilities({ nominalWidthMm: 600, nominalHeightMm: 600, mixedFormatCarton: true }).canPlan, false);
});
