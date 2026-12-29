import assert from "node:assert/strict";
import test from "node:test";
import { planRoom, validateLayout } from "../lib/job/room-layout.js";
import { poolGroup, auditPool } from "../lib/job/pool.js";
import { planJob, compareStrategies, recommendSpareTiles } from "../lib/job/job-plan.js";
import { prepareQuote } from "../lib/business/quote-input.js";

const tile = { widthMm: 600, heightMm: 1200 };
const products = { A: { widthMm: 600, heightMm: 1200, name: "Tile A", code: "A" }, B: { widthMm: 600, heightMm: 1200, name: "Tile B", code: "B" } };
const room = (id, w, l, productId = "A") => ({ id, name: `Room ${id}`, widthMm: w, lengthMm: l, productId });

test("every layout covers its room with no overlap, no spill and no uncovered area", () => {
  for (const [w, l] of [[3200, 4100], [2500, 3000], [1500, 1800], [4870, 3620]]) {
    for (const strategy of ["balanced", "minimum"]) {
      const r = planRoom({ widthMm: w, lengthMm: l, tile, strategy });
      assert.ok(r.ok, r.error);
      assert.ok(r.validation.ok, r.validation.reasons.join(" "));
      assert.ok(r.validation.pieceAreaMm2 <= r.validation.roomAreaMm2);
    }
  }
});

test("validateLayout detects an overlap and an uncovered gap that were introduced by hand", () => {
  const base = planRoom({ widthMm: 3200, lengthMm: 4100, tile }).plan;
  const overlapping = { ...base, pieces: [...base.pieces, { ...base.pieces[0], id: "dup" }] };
  assert.equal(validateLayout(overlapping).ok, false);
  const missing = { ...base, cells: base.cells.slice(1) };
  assert.equal(validateLayout(missing).ok, false);
});

test("minimum-tile never needs more tiles than balanced, and cuts under 100 mm are not accepted when avoidable", () => {
  for (const [w, l] of [[3200, 4100], [3500, 3800], [2500, 3000], [1500, 1800]]) {
    const b = planRoom({ widthMm: w, lengthMm: l, tile, strategy: "balanced" });
    const m = planRoom({ widthMm: w, lengthMm: l, tile, strategy: "minimum" });
    assert.ok(m.standaloneStockTiles <= b.standaloneStockTiles, `${w}x${l}`);
    assert.ok(m.standaloneStockTiles >= m.areaLowerBoundTiles, "never below the area bound");
  }
  const m = planRoom({ widthMm: 3200, lengthMm: 4100, tile, strategy: "minimum" });
  assert.equal(m.standaloneStockTiles, 19);
  assert.ok(m.smallestCutMm >= 100);
});

test("room results are cached by input, so a repeat request does not repeat the search", () => {
  const a = planRoom({ widthMm: 2900, lengthMm: 3100, tile, strategy: "minimum" });
  const b = planRoom({ widthMm: 2900, lengthMm: 3100, tile, strategy: "minimum" });
  assert.equal(a, b);
});

test("pooling cuts across rooms with the same tile uses fewer tiles than planning rooms alone, and passes its own audit", () => {
  const rooms = [room("1", 1500, 1800), room("2", 1500, 1500)];
  const job = planJob({ rooms, products, strategy: "minimum" });
  assert.ok(job.ok);
  const [g] = job.groups;
  assert.equal(job.groups.length, 1);
  assert.equal(g.independentTiles, 8);
  assert.equal(g.requiredTiles, 7);
  assert.equal(g.pool.method, "pooled");
  assert.ok(g.audit.ok, g.audit.problems.join(" "));
  assert.equal(job.rooms.reduce((s, r) => s + r.purchasedForRoom, 0), g.requiredTiles, "room totals reconcile with the group");
  // Every cut is placed exactly once.
  const cutsInRooms = job.rooms.reduce((s, r) => s + r.cutPieces, 0);
  assert.equal(g.pool.tiles.reduce((s, t) => s + t.placements.length, 0), cutsInRooms);
});

test("a different SKU never receives another product's offcuts and is totalled on its own", () => {
  const rooms = [room("1", 1500, 1800), room("2", 1500, 1500), room("3", 1500, 1800, "B")];
  const job = planJob({ rooms, products, strategy: "minimum" });
  assert.equal(job.groups.length, 2);
  const a = job.groups.find((g) => g.productId === "A");
  const b = job.groups.find((g) => g.productId === "B");
  assert.ok(!b.pool.reuses.some((r) => r.sourceRoomId !== "3" || r.targetRoomId !== "3"));
  assert.ok(!a.pool.tiles.some((t) => t.placements.some((p) => p.roomId === "3")));
  assert.equal(b.requiredTiles, planRoom({ widthMm: 1500, lengthMm: 1800, tile, strategy: "minimum" }).standaloneStockTiles);
  assert.equal(job.rooms.reduce((s, r) => s + r.purchasedForRoom, 0), a.requiredTiles + b.requiredTiles);
});

test("pooling is never worse than planning each room alone, across many room pairs", () => {
  for (const strategy of ["balanced", "minimum"]) {
    for (const [a, b, c] of [[1800, 2400, 1500], [2400, 3000, 2100], [3000, 3300, 1200], [1500, 4200, 1500]]) {
      const job = planJob({ rooms: [room("1", a, b), room("2", c, b - 300), room("3", a, c)], products, strategy });
      assert.ok(job.ok);
      const g = job.groups[0];
      assert.ok(g.requiredTiles <= g.independentTiles);
      assert.ok(g.audit.ok);
    }
  }
});

function fakePlan(cells, full, stock) {
  return { stockTiles: stock, fullCount: full, cells: cells.map((c, i) => ({ id: `c${i}`, number: i + 1, full: false, ...c })), pieces: cells.map((c, i) => ({ id: `p${i}`, sourceCellId: `c${i}` })) };
}

test("an offcut is matched on real dimensions, not area: a 350x850 cut does not fit what is left after a 400x800 cut", () => {
  const rooms = [{ roomId: "a", name: "A", plan: fakePlan([{ w: 400, h: 800 }], 0, 1) }, { roomId: "b", name: "B", plan: fakePlan([{ w: 350, h: 850 }], 0, 1) }];
  const pool = poolGroup({ rooms, tileWidth: 600, tileLength: 1200, kerf: 3 });
  assert.equal(pool.pooledStockTiles, 2, "needs two tiles");
  assert.equal(pool.reuses.length, 0);
  assert.ok(auditPool(pool, { rooms, tileWidth: 600, tileLength: 1200, kerf: 3 }).ok);
});

test("a cut that really fits the leftover is taken from it, once, and the trail names source and target", () => {
  const rooms = [{ roomId: "a", name: "A", plan: fakePlan([{ w: 400, h: 800 }], 0, 1) }, { roomId: "b", name: "B", plan: fakePlan([{ w: 150, h: 1100 }], 0, 1) }];
  const pool = poolGroup({ rooms, tileWidth: 600, tileLength: 1200, kerf: 3 });
  assert.equal(pool.pooledStockTiles, 1);
  assert.equal(pool.reuses.length, 1);
  assert.equal(pool.reuses[0].crossRoom, true);
  assert.deepEqual([pool.reuses[0].sourceRoom, pool.reuses[0].targetRoom].sort(), ["A", "B"]);
  assert.ok(auditPool(pool, { rooms, tileWidth: 600, tileLength: 1200, kerf: 3 }).ok);
  // Two cuts that would each need the same free corner cannot both take it.
  const three = [...rooms, { roomId: "c", name: "C", plan: fakePlan([{ w: 150, h: 1100 }], 0, 1) }];
  const p3 = poolGroup({ rooms: three, tileWidth: 600, tileLength: 1200, kerf: 3 });
  assert.ok(auditPool(p3, { rooms: three, tileWidth: 600, tileLength: 1200, kerf: 3 }).ok);
});

test("auditPool catches a doubly allocated offcut", () => {
  const rooms = [{ roomId: "a", name: "A", plan: fakePlan([{ w: 400, h: 800 }], 0, 1) }, { roomId: "b", name: "B", plan: fakePlan([{ w: 150, h: 1100 }], 0, 1) }];
  const pool = poolGroup({ rooms, tileWidth: 600, tileLength: 1200, kerf: 3 });
  pool.tiles[0].placements[1] = { ...pool.tiles[0].placements[1], x: pool.tiles[0].placements[0].x, y: pool.tiles[0].placements[0].y };
  assert.equal(auditPool(pool, { rooms, tileWidth: 600, tileLength: 1200, kerf: 3 }).ok, false);
});

test("compareStrategies plans the whole job under each strategy", () => {
  const rooms = [room("1", 3200, 4100), room("2", 2500, 3000)];
  const both = compareStrategies({ rooms, products });
  assert.ok(both.ok);
  assert.ok(both.minimum.groups[0].requiredTiles <= both.balanced.groups[0].requiredTiles);
  assert.equal(both.balanced.strategy, "balanced");
});

const catalog = (extra = {}) => ({
  A: { id: "A", code: "A", name: "Tile A", nominalWidthMm: "600", nominalHeightMm: "1200", actualWidthMm: null, actualHeightMm: null, tileAreaMm2: 720000, tilesPerCarton: 2, coveragePerCartonM2: "1.44", price: "100", priceUnit: "carton", floorPrice: null, sellsFullCartonsOnly: true, ...extra },
});

test("quote: allowances stay separate and the order reconciles to boxes", () => {
  const input = { rooms: [{ id: "r1", name: "Living", widthM: "3.2", lengthM: "4.1", productId: "A" }], assumptions: { reservePercent: 5 }, strategy: "minimum", adjustments: { A: { spareTiles: "3" } } };
  const out = prepareQuote({ input, products: catalog(), settings: {} });
  assert.ok(out.ok, out.errors?.join(" "));
  const q = out.quote.customer.lines[0].quantity;
  assert.equal(q.stockTiles, 19);
  assert.equal(q.breakageTiles, 1, "ceil(19 * 5%) = 1");
  assert.equal(q.spareTiles, 3);
  assert.equal(q.tilesAfterReserve, 19 + 1 + 3);
  assert.equal(q.cartons, 12);
  assert.equal(q.purchasedTiles, 24);
  assert.equal(q.cartonRoundingTiles, 1);
  assert.equal(out.quote.customer.lines[0].totalMinor, 12 * 100 * 100);
  assert.equal(out.comparison.minimum.requiredTiles, 19);
  assert.equal(out.comparison.balanced.requiredTiles, 24);
});

test("quote: changing spares never changes the optimised requirement", () => {
  const base = { rooms: [{ id: "r1", name: "Living", widthM: "3.2", lengthM: "4.1", productId: "A" }], assumptions: { reservePercent: 0 }, strategy: "minimum" };
  const a = prepareQuote({ input: { ...base, adjustments: { A: { spareTiles: "0" } } }, products: catalog(), settings: {} });
  const b = prepareQuote({ input: { ...base, adjustments: { A: { spareTiles: "9" } } }, products: catalog(), settings: {} });
  assert.equal(a.quote.customer.lines[0].quantity.stockTiles, b.quote.customer.lines[0].quantity.stockTiles);
  assert.equal(b.quote.customer.lines[0].quantity.spareTiles, 9);
});

test("quote: the selected strategy decides the price, and the snapshot records both options and the algorithm", () => {
  const input = { rooms: [{ id: "r1", name: "Living", widthM: "3.2", lengthM: "4.1", productId: "A" }], assumptions: { reservePercent: 0 }, adjustments: { A: { spareTiles: "0" } } };
  const bal = prepareQuote({ input: { ...input, strategy: "balanced" }, products: catalog(), settings: {} });
  const min = prepareQuote({ input: { ...input, strategy: "minimum" }, products: catalog(), settings: {} });
  assert.ok(min.quote.customer.totalMinor < bal.quote.customer.totalMinor);
  assert.equal(bal.quote.customer.totalMinor, bal.comparison.balanced.totalMinor);
  assert.equal(bal.quote.plan.comparison.minimum.totalMinor, min.quote.customer.totalMinor);
  assert.equal(min.quote.plan.job.algorithmVersion, "tileloop-job-1");
  assert.equal(min.quote.plan.strategy, "minimum");
});

test("quote: every piece in the cut schedule has the tile it is cut from", () => {
  const out = prepareQuote({ input: { rooms: [{ id: "r1", name: "A", widthM: "1.5", lengthM: "1.8", productId: "A" }, { id: "r2", name: "B", widthM: "1.5", lengthM: "1.5", productId: "A" }], strategy: "minimum", assumptions: { reservePercent: 0 } }, products: catalog(), settings: {} });
  const job = out.quote.plan.job;
  for (const r of job.rooms) for (const p of r.pieces) assert.ok(p.full || p.source?.tile, `${r.name} ${p.id}`);
  const tilesUsed = new Set(job.rooms.flatMap((r) => r.pieces.filter((p) => !p.full).map((p) => p.source.tile)));
  assert.equal(job.groups[0].requiredTiles, job.rooms.reduce((s, r) => s + r.fullTiles, 0) + tilesUsed.size);
});

test("recommendSpareTiles is a placeholder suggestion with a floor", () => {
  assert.equal(recommendSpareTiles(0), 0);
  assert.equal(recommendSpareTiles(10), 2);
  assert.equal(recommendSpareTiles(200), 4);
});

test("quote: a customer view carries no internal floor price", () => {
  const out = prepareQuote({ input: { rooms: [{ id: "r1", name: "A", widthM: "2", lengthM: "3", productId: "A" }] }, products: catalog({ floorPrice: "80" }), settings: {} });
  assert.ok(!JSON.stringify(out.quote.customer).includes("floorPrice"));
  assert.ok(!("offcuts" in out.quote.customer.job));
});

const lShape = () => ({
  schema: "tileloop.room-geometry.v2", unit: "mm",
  zones: [{ id: "zone-1", boundary: [[0, 0], [4000, 0], [4000, 2000], [2000, 2000], [2000, 3500], [0, 3500]],
    openings: [], obstacles: [{ id: "pillar-1", boundary: [[500, 500], [800, 500], [800, 800], [500, 800]] }], accessPoints: [] }],
});

test("an L-shaped room with a pillar is laid out, validated and priced from its true floor area", async () => {
  const { createRectangularRoomGeometry } = await import("../lib/geometry/room.js");
  const geometry = createRectangularRoomGeometry(1000, 1000);
  assert.ok(geometry.schema);
  const g = lShape();
  g.schema = geometry.schema;
  const expectedArea = 4000 * 2000 + 2000 * 1500 - 300 * 300;
  for (const strategy of ["balanced", "minimum"]) {
    const r = planRoom({ widthMm: 1, lengthMm: 1, geometry: g, tile, strategy });
    assert.ok(r.ok, r.error);
    assert.ok(r.validation.ok, r.validation.reasons.join(" "));
    assert.ok(Math.abs(r.validation.roomAreaMm2 - expectedArea) < 1, "area is the L minus the pillar");
    assert.ok(r.validation.gapMm2 < 1 && r.validation.overlapMm2 < 1);
    assert.ok(r.plan.pieces.every((piece) => piece.areaMm2 > 0));
  }
  const out = prepareQuote({ input: { rooms: [{ id: "L", name: "Open plan", geometry: g, productId: "A" }], strategy: "minimum", assumptions: { reservePercent: 0 } }, products: catalog(), settings: {} });
  assert.ok(out.ok, out.errors?.join(" "));
  const room = out.quote.plan.job.rooms[0];
  assert.ok(room.outline && room.bounds, "an irregular room saves its outline for drawing");
  assert.ok(Math.abs(room.areaM2 - expectedArea / 1e6) < 1e-6);
});

test("invalid room geometry is refused with the planner's own message", () => {
  const out = prepareQuote({ input: { rooms: [{ id: "x", name: "Bad", geometry: { schema: "nope" }, productId: "A" }] }, products: catalog(), settings: {} });
  assert.equal(out.ok, false);
  assert.match(out.errors[0], /Bad/);
});

test("release scenario: three rooms on one 60x120 tile and a fourth on another SKU", () => {
  const input = {
    rooms: [
      { id: "r1", name: "Living", widthM: "4.2", lengthM: "5.3", productId: "A" },
      { id: "r2", name: "Bedroom", widthM: "3.5", lengthM: "3.8", productId: "A" },
      { id: "r3", name: "Hallway", widthM: "1.5", lengthM: "4.3", productId: "A" },
      { id: "r4", name: "Bathroom", widthM: "2.2", lengthM: "2.7", productId: "B" },
    ],
    assumptions: { reservePercent: 5 }, strategy: "minimum",
  };
  const products = { ...catalog(), B: { ...catalog().A, id: "B", code: "B", name: "Tile B", price: "150" } };
  const out = prepareQuote({ input, products, settings: {} });
  assert.ok(out.ok, out.errors?.join(" "));
  const job = out.quote.plan.job;
  // 1 and 2: planned independently, grouped by SKU
  assert.equal(job.groups.length, 2);
  const a = job.groups.find((g) => g.productId === "A");
  const b = job.groups.find((g) => g.productId === "B");
  assert.deepEqual(job.rooms.filter((r) => r.productId === "A").map((r) => r.name), ["Living", "Bedroom", "Hallway"]);
  for (const r of job.rooms) assert.ok(r.validation.ok);
  // 3: every cut is placed exactly once
  const cuts = job.rooms.filter((r) => r.productId === "A").reduce((s, r) => s + r.cutPieces, 0);
  assert.equal(a.tiles.reduce((s, t) => s + t.placements.length, 0), cuts);
  const placed = new Set(a.tiles.flatMap((t) => t.placements.map((p) => `${p.room}:${p.piece}`)));
  assert.equal(placed.size, cuts);
  // 4: the fourth room has no other room's offcuts
  assert.ok(b.tiles.every((t) => t.placements.every((p) => p.room === "Bathroom")));
  assert.ok(b.reuses.every((r) => !r.crossRoom));
  // 5 and 6: totals reconcile with every room
  const lines = out.quote.customer.lines;
  assert.equal(lines.length, 2);
  assert.equal(lines.find((l) => l.productId === "A").quantity.stockTiles, a.requiredTiles);
  assert.equal(lines.find((l) => l.productId === "B").quantity.stockTiles, b.requiredTiles);
  assert.equal(job.rooms.filter((r) => r.productId === "A").reduce((s, r) => s + r.purchasedForRoom, 0), a.requiredTiles);
  // 7: the quote reflects the selected strategy
  assert.equal(out.quote.plan.strategy, "minimum");
  assert.equal(out.comparison.minimum.requiredTiles, a.requiredTiles + b.requiredTiles);
  const balanced = prepareQuote({ input: { ...input, strategy: "balanced" }, products, settings: {} });
  assert.ok(balanced.quote.customer.totalMinor > out.quote.customer.totalMinor);
  // 8: the saved snapshot does not follow later changes to the catalogue
  const saved = JSON.stringify(out.quote.customer);
  const repriced = prepareQuote({ input, products: { ...products, A: { ...products.A, price: "999" } }, settings: {} });
  assert.notEqual(JSON.stringify(repriced.quote.customer), saved);
  assert.equal(JSON.stringify(out.quote.customer), saved, "the earlier result object is unchanged");
});
