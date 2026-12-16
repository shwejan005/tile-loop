import assert from "node:assert/strict";
import test from "node:test";
import { calculatePlan, DEFAULT_FORM, minimumTilesByArea, SEARCH_MIN_CUT_MM } from "../lib/planner.js";
import { createRectangularRoomGeometry } from "../lib/geometry/room.js";
import { intersectWithRectangle, multiPolygonArea } from "../lib/geometry/operations.js";
import { dilateByKerf } from "../lib/cutting/offcut-allocation.js";
import { pilotUtilizationFields } from "../lib/optimizer/utilization.js";
import polygonClipping from "polygon-clipping";

const AREA_TOLERANCE = 1; // mm²

function room(boundary, obstacles = []) {
  return { schema: "tileloop-room-geometry/v2", unit: "mm", zones: [{ id: "zone-1", boundary, openings: [], obstacles, accessPoints: [] }] };
}

function plan(overrides) {
  return calculatePlan({ ...DEFAULT_FORM, reserve: 0, ...overrides });
}

// Every cut has exactly one source, and no two cuts on one stock tile overlap
// once the saw kerf between them is reserved.
function assertPhysicallyAllocated(result) {
  const { cells, tileWidth, tileLength, kerf } = result;
  const byTile = new Map();
  for (const cell of cells) {
    assert.ok(Number.isInteger(cell.stockTile) && cell.stockTile >= 1 && cell.stockTile <= result.stockTiles, `${cell.id} has a stock tile`);
    const list = byTile.get(cell.stockTile) || [];
    list.push(cell);
    byTile.set(cell.stockTile, list);
  }
  assert.equal(byTile.size, result.stockTiles, "every planned stock tile supplies at least one piece");
  for (const [tile, list] of byTile) {
    if (list.some((cell) => cell.full)) {
      assert.equal(list.length, 1, `full tile ${tile} supplies nothing else`);
      continue;
    }
    const placed = list.map((cell) => cell.stockGeometry);
    for (const [index, geometry] of placed.entries()) {
      const area = multiPolygonArea(geometry);
      assert.ok(Math.abs(area - list[index].areaMm2) <= AREA_TOLERANCE, `${list[index].id} keeps its area on stock`);
      const inside = multiPolygonArea(intersectWithRectangle(geometry, 0, 0, tileWidth, tileLength));
      assert.ok(area - inside <= AREA_TOLERANCE, `${list[index].id} lies on its stock tile`);
      for (let other = index + 1; other < placed.length; other += 1) {
        // Slightly less than one kerf, so touching at exactly one kerf passes.
        const grown = dilateByKerf(geometry, Math.max(0, kerf - 0.01));
        const overlap = multiPolygonArea(polygonClipping.intersection(grown, placed[other]));
        assert.ok(overlap <= AREA_TOLERANCE, `${list[index].id} and ${list[other].id} keep a kerf apart on tile ${tile}`);
      }
    }
  }
}

test("shape-aware offcut matching lowers the diagonal order and every cut keeps one physical source", () => {
  const result = plan({ roomWidth: 4000, roomLength: 3000, pattern: "diagonal", roomGeometry: createRectangularRoomGeometry(4000, 3000) });
  assert.equal(result.error, undefined);
  assert.equal(result.offcutAllocation.method, "shape-aware");
  assert.ok(result.stockTiles < result.offcutAllocation.rectangleStockTiles,
    `${result.stockTiles} should be below rectangle packing's ${result.offcutAllocation.rectangleStockTiles}`);
  assert.ok(result.stockTiles >= minimumTilesByArea(result));
  assert.ok(result.offcutAllocation.cutsFromOffcuts > 0);
  assert.ok(result.cells.filter((cell) => cell.stockSource === "offcut").every((cell) => !cell.full));
  assertPhysicallyAllocated(result);
});

test("an angled wall's leftover supplies the matching angled cut", () => {
  // A 45° chamfer makes triangular wall cuts; each leftover is the same
  // triangle turned 180°, so pairs should share a tile.
  const geometry = room([[0, 0], [3000, 0], [3000, 1800], [1800, 3000], [0, 3000]]);
  const result = plan({ roomWidth: 3000, roomLength: 3000, kerf: 0, roomGeometry: geometry });
  assert.equal(result.error, undefined);
  assert.equal(result.offcutAllocation.method, "shape-aware");
  assert.ok(result.cells.some((cell) => cell.stockTransform === "rotate-180" && cell.stockSource === "offcut"));
  assertPhysicallyAllocated(result);
});

test("rectangle-only rooms keep rectangle packing and its stock count", () => {
  const before = plan({ roomWidth: 3500, roomLength: 2800, layoutStart: "top-left" });
  assert.equal(before.offcutAllocation.method, "rectangle-guillotine");
  assert.equal(before.stockTiles, before.offcutAllocation.rectangleStockTiles);
});

test("offcuts are leftovers no cut is promised to, and each fits a 150 mm square", () => {
  const result = plan({ roomWidth: 4870, roomLength: 3620, pattern: "diagonal", roomGeometry: createRectangularRoomGeometry(4870, 3620) });
  for (const offcut of result.remnants) {
    assert.deepEqual(offcut.reuseCandidates, []);
    assert.ok(offcut.w >= 150 && offcut.h >= 150);
  }
});

test("utilization splits planned stock into used, reusable offcut and unusable waste", () => {
  const cases = [
    plan({}),
    plan({ layoutStart: "top-left" }),
    plan({ roomWidth: 4000, roomLength: 3000, pattern: "diagonal", roomGeometry: createRectangularRoomGeometry(4000, 3000) }),
    plan({ roomWidth: 3000, roomLength: 3000, roomGeometry: room([[0, 0], [3000, 0], [3000, 1800], [1800, 3000], [0, 3000]]) }),
    plan({ roomWidth: 3000, roomLength: 2400, tileWidth: 600, tileLength: 300, pattern: "herringbone" }),
  ];
  for (const result of cases) {
    assert.equal(result.error, undefined);
    const u = result.utilization;
    assert.equal(u.basis, "planned-estimate-v1");
    assert.ok(Math.abs(u.usedAreaMm2 + u.reusableOffcutAreaMm2 + u.unusableWasteAreaMm2 - u.plannedStockAreaMm2) < 1,
      "the three parts add up to planned stock area");
    assert.ok(u.usedAreaMm2 > 0 && u.usedAreaMm2 <= u.plannedStockAreaMm2 + 1);
    assert.ok(u.utilizationRatio > 0 && u.utilizationRatio <= 1);
    // Installed tile area is the floor area less the grout joints.
    assert.ok(u.usedAreaMm2 <= result.roomAreaMm2 + 1);
  }
  const buffered = calculatePlan({ ...DEFAULT_FORM, reserve: 10 });
  assert.equal(buffered.utilization.bufferTiles, buffered.orderQuantity - buffered.stockTiles);
});

test("pilot fields carry planned utilization next to the existing pilot columns", () => {
  const fields = pilotUtilizationFields(plan({ layoutStart: "optimized" }));
  assert.equal(typeof fields.planned_practical_stock_tiles, "number");
  assert.ok(fields.planned_used_area_m2 > 0);
  assert.match(fields.layout_origin, /^optimized:\d+,\d+$/);
  assert.ok(Math.abs(fields.planned_used_area_m2 + fields.planned_reusable_offcut_area_m2 + fields.planned_unusable_waste_area_m2
    - fields.planned_stock_area_m2) <= 0.03);
});

test("optimized start orders fewer tiles than centered in the default room with every cut at least the minimum", () => {
  const centered = plan({});
  const optimized = plan({ layoutStart: "optimized" });
  assert.equal(optimized.error, undefined);
  assert.equal(optimized.layoutSearch.minCutMm, SEARCH_MIN_CUT_MM);
  assert.equal(optimized.layoutSearch.baseline.stockTiles, centered.stockTiles);
  assert.equal(optimized.layoutSearch.best.stockTiles, optimized.stockTiles);
  assert.ok(optimized.stockTiles < centered.stockTiles, `${optimized.stockTiles} should be below ${centered.stockTiles}`);
  assert.equal(optimized.layoutSearch.best.narrowCuts, 0);
  for (const piece of optimized.pieces.filter((entry) => !entry.full)) {
    assert.ok(Math.min(piece.w, piece.h) >= SEARCH_MIN_CUT_MM - 1e-6, `${piece.id} is at least ${SEARCH_MIN_CUT_MM} mm`);
  }
  assert.ok(optimized.layoutSearch.alternatives.length >= 1);
  for (const alternative of optimized.layoutSearch.alternatives) {
    assert.notDeepEqual(alternative.origin, optimized.layoutSearch.best.origin);
  }
});

test("optimized start is deterministic and never loses to centered or top-left on the search rules", () => {
  const rooms = [
    { roomWidth: 3500, roomLength: 2800 },
    { roomWidth: 2450, roomLength: 1730, pattern: "half-offset" },
    { roomWidth: 3000, roomLength: 3000, roomGeometry: room([[0, 0], [3000, 0], [3000, 1000], [1200, 1000], [1200, 3000], [0, 3000]], [{ id: "column", boundary: [[300, 300], [600, 300], [600, 600], [300, 600]] }]) },
    { roomWidth: 3500, roomLength: 2800, pattern: "diagonal" },
  ];
  for (const form of rooms) {
    const geometry = form.roomGeometry || createRectangularRoomGeometry(form.roomWidth, form.roomLength);
    const optimized = plan({ ...form, roomGeometry: geometry, layoutStart: "optimized" });
    const again = plan({ ...form, roomGeometry: geometry, layoutStart: "optimized" });
    assert.equal(optimized.error, undefined);
    assert.deepEqual(again.layoutSearch, optimized.layoutSearch);
    assert.equal(again.stockTiles, optimized.stockTiles);
    for (const layoutStart of ["centered", "top-left"]) {
      const reference = plan({ ...form, roomGeometry: geometry, layoutStart });
      const narrow = reference.pieces.filter((piece) => !piece.full && Math.min(piece.w, piece.h) < SEARCH_MIN_CUT_MM - 1e-7).length;
      const better = optimized.layoutSearch.best.narrowCuts < narrow
        || (optimized.layoutSearch.best.narrowCuts === narrow && optimized.stockTiles <= reference.stockTiles);
      assert.ok(better, `${JSON.stringify(form)} optimized should not lose to ${layoutStart}`);
    }
  }
});

test("herringbone keeps a centered start and says the optimizer does not cover it yet", () => {
  const result = plan({ roomWidth: 3000, roomLength: 2400, tileWidth: 600, tileLength: 300, pattern: "herringbone", layoutStart: "optimized" });
  assert.equal(result.error, undefined);
  assert.equal(result.layoutSearch, null);
  assert.ok(result.layoutWarnings.some((warning) => /not available for herringbone/.test(warning)));
});

test("an unknown layout start is still rejected", () => {
  assert.match(calculatePlan({ ...DEFAULT_FORM, layoutStart: "random" }).error, /starting point/);
});
