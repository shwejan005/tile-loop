import assert from "node:assert/strict";
import test from "node:test";
import { outlineFromWallWalk, scaleTracedOutline } from "../lib/geometry/room-input.js";
import { dxfOutlinesToRoomGeometry, parseDxfOutlines } from "../lib/import/dxf.js";
import { buildOrderSheet, orderSheetToCsv, orderSheetToText, whatsappShareUrl } from "../lib/order-sheet.js";
import { calculatePlan, DEFAULT_FORM } from "../lib/planner.js";
import { validateRoomGeometry } from "../lib/geometry/room.js";

test("a traced outline is scaled from one known wall without stretching", () => {
  // A 2:1 rectangle traced in pixels; the top wall is 4,000 mm.
  const boundary = scaleTracedOutline([[10, 10], [210, 10], [210, 110], [10, 110]], 0, 4000);
  assert.deepEqual(boundary, [[0, 0], [4000, 0], [4000, 2000], [0, 2000]]);
  assert.throws(() => scaleTracedOutline([[0, 0], [1, 0], [1, 1]], 0, 0), /measured length/);
});

test("a laser wall walk builds an L-shaped room and rejects walks that do not close", () => {
  const { boundary, closingGapMm } = outlineFromWallWalk("4000 R 3000 R 1500 R 1000 L 2500 R 2000");
  assert.equal(closingGapMm, 0);
  assert.deepEqual(boundary, [[0, 0], [4000, 0], [4000, 3000], [2500, 3000], [2500, 2000], [0, 2000]]);
  assert.throws(() => outlineFromWallWalk("4000 R 3000 R 4000 R 2900"), /ends 100 mm from the start/);
  assert.throws(() => outlineFromWallWalk("4000 X 3000 R 4000 R 3000"), /L or R/);
  assert.equal(outlineFromWallWalk("4000 r 3000 r 4005 r 3000").closingGapMm, 5);
});

function dxf(units, entities) {
  return ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", String(units), "0", "ENDSEC",
    "0", "SECTION", "2", "ENTITIES", ...entities, "0", "ENDSEC", "0", "EOF"].join("\n");
}

const lwpolyline = (layer, points, closed = true) => ["0", "LWPOLYLINE", "8", layer, "90", String(points.length), "70", closed ? "1" : "0",
  ...points.flatMap(([x, y]) => ["10", String(x), "20", String(y)])];
const line = (layer, [x1, y1], [x2, y2]) => ["0", "LINE", "8", layer, "10", String(x1), "20", String(y1), "11", String(x2), "21", String(y2)];

test("DXF import reads closed polylines in metres and turns inner shapes into obstacles", () => {
  const text = dxf(6, [
    ...lwpolyline("ROOM", [[0, 0], [5, 0], [5, 4], [0, 4]]),
    ...lwpolyline("COLUMNS", [[1, 1], [1.4, 1], [1.4, 1.4], [1, 1.4]]),
    ...lwpolyline("FURNITURE", [[7, 7], [8, 7], [8, 8]], false),
    "0", "CIRCLE", "8", "X", "10", "0", "20", "0", "40", "1",
  ]);
  const parsed = parseDxfOutlines(text);
  assert.equal(parsed.units, "metres");
  assert.equal(parsed.loops.length, 2);
  assert.equal(parsed.loops[0].layer, "ROOM");
  assert.equal(parsed.loops[0].areaMm2, 20_000_000);
  assert.match(parsed.warnings.join(" "), /CIRCLE/);
  const geometry = dxfOutlinesToRoomGeometry(parsed.loops, parsed.loops[0].id);
  assert.equal(validateRoomGeometry(geometry), null);
  assert.deepEqual(geometry.zones[0].boundary, [[0, 4000], [5000, 4000], [5000, 0], [0, 0]]);
  assert.equal(geometry.zones[0].obstacles.length, 1);
  assert.equal(dxfOutlinesToRoomGeometry(parsed.loops, parsed.loops[0].id, { includeInner: false }).zones[0].obstacles.length, 0);
});

test("DXF import joins loose lines, assumes millimetres when units are missing, and explains failures", () => {
  const parsed = parseDxfOutlines(dxf(0, [
    ...line("WALLS", [0, 0], [3000, 0]),
    ...line("WALLS", [3000, 2000], [3000, 0]),
    ...line("WALLS", [3000, 2000], [0, 2000]),
    ...line("WALLS", [0, 2000], [0, 0]),
  ]));
  assert.equal(parsed.unitsAssumed, true);
  assert.equal(parsed.loops.length, 1);
  assert.equal(parsed.loops[0].areaMm2, 6_000_000);
  const metres = parseDxfOutlines(dxf(0, lwpolyline("R", [[0, 0], [3, 0], [3, 2], [0, 2]])), { unitCode: 6 });
  assert.equal(metres.loops[0].areaMm2, 6_000_000);
  assert.throws(() => parseDxfOutlines(dxf(4, line("A", [0, 0], [1, 1]))), /No closed outlines/);
  assert.throws(() => parseDxfOutlines("AC1015 binary junk"), /ASCII DXF/);
});

test("the order sheet matches the plan's carton rounding and marks the pack size as user-entered", () => {
  const plan = calculatePlan({ ...DEFAULT_FORM, tilesPerCarton: "4" });
  const sheet = buildOrderSheet(plan, { product: "=HYPERLINK(\"x\")" });
  assert.equal(sheet.cartons, plan.cartonsToOrder);
  assert.equal(sheet.tilesToRequest, plan.tilesToOrder);
  const csv = orderSheetToCsv(sheet);
  assert.match(csv, /"'=HYPERLINK/);
  assert.match(csv, /user-entered/);
  const text = orderSheetToText(sheet);
  assert.match(text, new RegExp(`${plan.cartonsToOrder} cartons`));
  assert.match(text, /confirm price, stock and batch/);
  assert.ok(whatsappShareUrl(text).startsWith("https://wa.me/?text=Tile%20quote"));

  const noPack = orderSheetToText(buildOrderSheet(calculatePlan({ ...DEFAULT_FORM, tilesPerCarton: "" })));
  assert.match(noPack, /pack size not entered/);
});
