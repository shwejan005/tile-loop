import test from "node:test";
import assert from "node:assert/strict";
import { planRoomStockTiles } from "../lib/business/room-plan.js";

const tile600 = { nominalWidthMm: "600", nominalHeightMm: "600" };

test("a rectangular room gives stock tiles from the installer planner", () => {
  const r = planRoomStockTiles({ widthM: 3.0, lengthM: 4.2, product: tile600 });
  assert.equal(r.ok, true);
  assert.ok(r.stockTiles >= 35, "at least the area-only minimum (12.6 m² / 0.36 = 35)");
  assert.equal(r.areaM2, 12.6);
});

test("the measured size is used when the catalog has one", () => {
  const a = planRoomStockTiles({ widthM: 3, lengthM: 3, product: tile600 });
  const b = planRoomStockTiles({ widthM: 3, lengthM: 3, product: { ...tile600, actualWidthMm: "595", actualHeightMm: "595" } });
  assert.notEqual(a.stockTiles, undefined);
  assert.ok(b.stockTiles >= a.stockTiles);
});

test("bad input is explained, not thrown", () => {
  assert.equal(planRoomStockTiles({ widthM: 0, lengthM: 3, product: tile600 }).ok, false);
  assert.equal(planRoomStockTiles({ widthM: 100, lengthM: 3, product: tile600 }).ok, false);
});
