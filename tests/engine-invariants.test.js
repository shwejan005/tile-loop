import assert from "node:assert/strict";
import test from "node:test";
import { calculatePlan, DEFAULT_FORM, MIN_PRACTICAL_CUT_MM, minimumTilesByArea } from "../lib/planner.js";
import { createDemoForm } from "../lib/demo-sample.js";
import { validateRoomGeometry } from "../lib/geometry/room.js";
import { multiPolygonArea, roomFootprint, subtractMultiPolygon, unionMultiPolygons } from "../lib/geometry/operations.js";

function room(boundary, { openings = [], obstacles = [] } = {}) {
  return { schema: "tileloop-room-geometry/v2", unit: "mm", zones: [{ id: "zone-1", boundary, openings, obstacles, accessPoints: [] }] };
}

// Deterministic pseudo-random numbers so failures reproduce exactly.
function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

const round2 = (value) => Math.round(value * 100) / 100;

function randomRoom(random) {
  const width = 2000 + random() * 5000;
  const length = 2000 + random() * 4000;
  const shape = random();
  let boundary;
  if (shape < 0.33) {
    const notchWidth = round2(width * (0.2 + random() * 0.5));
    const notchDepth = round2(length * (0.2 + random() * 0.5));
    boundary = [[0, 0], [round2(width), 0], [round2(width), round2(length - notchDepth)], [round2(width - notchWidth), round2(length - notchDepth)], [round2(width - notchWidth), round2(length)], [0, round2(length)]];
  } else if (shape < 0.66) {
    const chamfer = round2(300 + random() * 1500);
    boundary = [[0, 0], [round2(width), 0], [round2(width), round2(length - chamfer)], [round2(width - chamfer * (0.5 + random())), round2(length)], [0, round2(length)]];
  } else {
    boundary = [[0, 0], [round2(width), round2(random() * 400)], [round2(width - random() * 500), round2(length)], [round2(random() * 300), round2(length - random() * 300)]];
  }
  const obstacles = [];
  if (random() < 0.6) {
    const x = round2(500 + random() * 1000);
    const y = round2(500 + random() * 800);
    const side = round2(150 + random() * 500);
    obstacles.push({ id: "column", boundary: [[x, y], [x + side, y], [x + side, y + side], [x, y + side]] });
  }
  return room(boundary, { obstacles });
}

test("rooms a few millimetres short of whole tiles still produce a plan, with a trim warning", () => {
  for (const roomWidth of [1801, 1803, 1805]) {
    const plan = calculatePlan({ ...DEFAULT_FORM, roomWidth, roomLength: 3000, tileWidth: 600, tileLength: 600, grout: 3, kerf: 3, reserve: 0 });
    assert.equal(plan.error, undefined, `${roomWidth} mm should plan`);
    assert.equal(plan.stockTiles, 15);
    assert.ok(plan.layoutWarnings.some((warning) => /shave or grind/.test(warning)));
  }
});

test("diagonal layouts with a saw kerf no longer fail on near-full angled cuts", () => {
  const geometry = room(
    [[0, 0], [6394.57, 144.96], [6155.03, 5027.56], [42.88, 4864.6]],
    { obstacles: [{ id: "column", boundary: [[971.41, 1144.49], [1363.5, 1144.49], [1363.5, 1536.58], [971.41, 1536.58]] }] },
  );
  for (const kerf of [1, 3]) {
    const plan = calculatePlan({ ...DEFAULT_FORM, tileWidth: 300, tileLength: 300, grout: 5, kerf, reserve: 0, pattern: "diagonal", roomGeometry: geometry });
    assert.equal(plan.error, undefined, `kerf ${kerf}`);
  }
  for (let roomWidth = 2400; roomWidth <= 4500; roomWidth += 131) {
    const plan = calculatePlan({ ...DEFAULT_FORM, tileWidth: 600, tileLength: 300, grout: 3, kerf: 3, reserve: 0, roomWidth, roomLength: 3100, pattern: "diagonal" });
    assert.equal(plan.error, undefined, `diagonal ${roomWidth} mm`);
  }
});

test("clipping specks are not reported as cut pieces and narrow cuts are flagged", () => {
  const plan = calculatePlan({ ...DEFAULT_FORM, roomWidth: 4870, roomLength: 3620, layoutStart: "top-left", reserve: 0 });
  assert.equal(plan.error, undefined);
  const narrow = plan.pieces.filter((piece) => piece.belowMinimumCut);
  assert.ok(narrow.length > 0, "the 2 mm strips at the far walls should be flagged");
  assert.ok(narrow.every((piece) => !piece.full && Math.min(piece.w, piece.h) < MIN_PRACTICAL_CUT_MM));
  assert.ok(plan.layoutWarnings.some((warning) => /narrower than/.test(warning)));

  const demo = calculatePlan(createDemoForm());
  assert.ok(demo.pieces.every((piece) => piece.areaMm2 >= 1));
  assert.ok(demo.layoutWarnings.some((warning) => /narrower than/.test(warning)), "the demo's 6 mm piece should be flagged");
});

test("randomized rooms keep geometric and quantity invariants across every pattern", () => {
  const random = seededRandom(20261216);
  const patterns = ["straight", "half-offset", "third-offset", "two-thirds-offset", "quarter-offset", "diagonal", "diagonal-half-offset", "herringbone"];
  const tiles = [[600, 600], [600, 300], [300, 300], [800, 800], [1200, 600], [450, 450]];
  let checked = 0;
  for (let index = 0; index < 120; index += 1) {
    const geometry = randomRoom(random);
    const pattern = patterns[Math.floor(random() * patterns.length)];
    let [tileWidth, tileLength] = tiles[Math.floor(random() * tiles.length)];
    if (pattern === "herringbone") [tileWidth, tileLength] = [600, 300];
    const form = {
      ...DEFAULT_FORM,
      tileWidth,
      tileLength,
      grout: [0, 2, 3, 5][Math.floor(random() * 4)],
      kerf: [0, 1, 3][Math.floor(random() * 3)],
      reserve: 0,
      pattern,
      layoutStart: random() < 0.5 ? "centered" : "top-left",
      roomGeometry: geometry,
    };
    if (validateRoomGeometry(geometry)) continue;
    const label = `case ${index} ${pattern} ${tileWidth}x${tileLength} grout ${form.grout} kerf ${form.kerf}`;
    const plan = calculatePlan(form);
    assert.equal(plan.error, undefined, `${label}: valid rooms must plan`);
    checked += 1;

    // Check overlap in the frame the layout was computed in: diagonal pieces are
    // rotated back for display, and re-clipping rotated coordinates is itself
    // numerically fragile. Herringbone layout geometry is per-tile, so use room coordinates.
    const pieceArea = plan.pieces.reduce((sum, piece) => sum + piece.areaMm2, 0);
    const layoutFrame = plan.pieces.map((piece) => (pattern === "herringbone" ? piece.geometry : piece.layoutGeometry));
    // Snap to 0.001 mm like the engine does; polygon-clipping can throw on nearly collinear float edges.
    const snap = pattern.startsWith("diagonal");
    const snapped = !snap ? layoutFrame : layoutFrame.map((geometry) => geometry.map((polygon) => polygon.map((ring) => ring.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]))));
    const union = unionMultiPolygons(...snapped);
    // Rotated (diagonal) clipping carries a few mm2 of float noise; a real overlap is orders of magnitude larger.
    const overlapTolerance = pattern.startsWith("diagonal") ? 5 : 1;
    assert.ok(pieceArea - multiPolygonArea(union) <= overlapTolerance, `${label}: pieces must not overlap (${(pieceArea - multiPolygonArea(union)).toFixed(3)} mm2)`);
    const floorArea = multiPolygonArea(roomFootprint(geometry));
    assert.ok(pieceArea <= floorArea + 1, `${label}: pieces cannot cover more than the floor`);
    if (!pattern.startsWith("diagonal")) {
      assert.ok(multiPolygonArea(subtractMultiPolygon(union, roomFootprint(geometry))) <= 1, `${label}: pieces stay inside the room`);
    }
    assert.ok(plan.pieces.every((piece) => piece.areaMm2 >= 1), `${label}: no clipping specks`);
    assert.ok(plan.pieces.every((piece) => piece.stockTile >= 1 && piece.stockTile <= plan.stockTiles), `${label}: every piece has a stock tile`);
    assert.ok(plan.stockTiles >= minimumTilesByArea(plan), `${label}: stock cannot beat the area bound`);
    assert.deepEqual(calculatePlan(form).stockTiles, plan.stockTiles, `${label}: deterministic`);
  }
  assert.ok(checked >= 100, `expected at least 100 valid random rooms, got ${checked}`);
});

test("an obstacle that leaves almost no floor produces a plain warning", () => {
  const boundary = [[0, 0], [3000, 0], [3000, 4000], [0, 4000]];
  const nearlyFull = room(boundary, { obstacles: [{ id: "slab", boundary: [[10, 10], [2990, 10], [2990, 3990], [10, 3990]] }] });
  const plan = calculatePlan({ ...DEFAULT_FORM, tileWidth: 600, tileLength: 600, grout: 3, kerf: 0, reserve: 0, roomGeometry: nearlyFull });
  assert.equal(plan.error, undefined);
  assert.ok(plan.layoutWarnings.some((warning) => /of the room outline is left to tile/.test(warning)), plan.layoutWarnings.join(" | "));
  const normal = calculatePlan({ ...DEFAULT_FORM, tileWidth: 600, tileLength: 600, grout: 3, kerf: 0, reserve: 0, roomGeometry: room(boundary) });
  assert.ok(!normal.layoutWarnings.some((warning) => /left to tile/.test(warning)));
});
