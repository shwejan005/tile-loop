// Read closed room outlines from an ASCII DXF drawing (no CAD library needed).
// Supported: LWPOLYLINE, POLYLINE/VERTEX, and LINE segments joined end to end.
// Arcs, blocks and other entities are skipped with a warning.

import { createRectangularRoomGeometry, validateRoomGeometry } from "../geometry/room.js";

const UNIT_TO_MM = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
const UNIT_NAME = { 0: "unitless", 1: "inches", 2: "feet", 4: "millimetres", 5: "centimetres", 6: "metres" };
const MAX_DXF_BYTES = 20 * 1024 * 1024;

function readPairs(text) {
  const lines = text.split(/\r?\n/);
  const pairs = [];
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = Number.parseInt(lines[index].trim(), 10);
    if (!Number.isFinite(code)) throw new Error("This file is not an ASCII DXF. Save it as DXF (not binary DXF or DWG) and try again.");
    pairs.push([code, lines[index + 1].trim()]);
  }
  if (!pairs.length) throw new Error("This file is not an ASCII DXF. Save it as DXF (not binary DXF or DWG) and try again.");
  return pairs;
}

function headerUnits(pairs) {
  const index = pairs.findIndex(([code, value]) => code === 9 && value === "$INSUNITS");
  if (index < 0) return 0;
  const next = pairs[index + 1];
  return next && next[0] === 70 ? Number(next[1]) : 0;
}

/** Split the ENTITIES section into { type, pairs } records. */
function entities(pairs) {
  const start = pairs.findIndex(([code, value], index) => code === 2 && value === "ENTITIES" && pairs[index - 1]?.[1] === "SECTION");
  if (start < 0) throw new Error("The drawing has no ENTITIES section.");
  const records = [];
  let current = null;
  for (let index = start + 1; index < pairs.length; index += 1) {
    const [code, value] = pairs[index];
    if (code === 0) {
      if (value === "ENDSEC") break;
      current = { type: value, pairs: [] };
      records.push(current);
    } else if (current) current.pairs.push([code, value]);
  }
  return records;
}

const layerOf = (record) => record.pairs.find(([code]) => code === 8)?.[1] || "0";
const flagsOf = (record) => Number(record.pairs.find(([code]) => code === 70)?.[1] || 0);

function vertices(pairs) {
  const points = [];
  let bulge = false;
  for (const [code, value] of pairs) {
    if (code === 10) points.push([Number(value), null]);
    else if (code === 20 && points.length) points.at(-1)[1] = Number(value);
    else if (code === 42 && Number(value) !== 0) bulge = true;
  }
  return { points: points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y)), bulge };
}

const key = ([x, y], tolerance) => `${Math.round(x / tolerance)},${Math.round(y / tolerance)}`;

/** Join loose LINE segments into closed loops, per layer. */
function joinLines(lines, tolerance) {
  const loops = [];
  const unused = new Set(lines.keys());
  for (const first of lines.keys()) {
    if (!unused.has(first)) continue;
    unused.delete(first);
    const chain = [lines[first].a, lines[first].b];
    let extended = true;
    while (extended) {
      extended = false;
      const tail = key(chain.at(-1), tolerance);
      for (const index of unused) {
        const { a, b } = lines[index];
        if (lines[index].layer !== lines[first].layer) continue;
        if (key(a, tolerance) === tail) chain.push(b);
        else if (key(b, tolerance) === tail) chain.push(a);
        else continue;
        unused.delete(index);
        extended = true;
        break;
      }
    }
    if (chain.length > 3 && key(chain[0], tolerance) === key(chain.at(-1), tolerance)) {
      loops.push({ layer: lines[first].layer, points: chain.slice(0, -1) });
    }
  }
  return loops;
}

function signedArea(points) {
  return points.reduce((sum, [x, y], index) => {
    const [nx, ny] = points[(index + 1) % points.length];
    return sum + x * ny - nx * y;
  }, 0) / 2;
}

function dropRepeats(points, tolerance) {
  const kept = points.filter((point, index) => index === 0 || key(point, tolerance) !== key(points[index - 1], tolerance));
  if (kept.length > 1 && key(kept[0], tolerance) === key(kept.at(-1), tolerance)) kept.pop();
  return kept;
}

/**
 * Parse a DXF and list its closed outlines in millimetres, largest first.
 * `unitCode` (DXF $INSUNITS: 1 in, 2 ft, 4 mm, 5 cm, 6 m) overrides the drawing's own units.
 * Returns { units, unitsAssumed, loops: [{ id, layer, points, areaMm2 }], warnings }.
 */
export function parseDxfOutlines(text, { unitCode: forcedUnit } = {}) {
  if (typeof text !== "string" || !text.trim()) throw new Error("The DXF file is empty.");
  if (text.length > MAX_DXF_BYTES) throw new Error("DXF files must be smaller than 20 MB.");
  if (text.startsWith("AutoCAD Binary DXF")) throw new Error("Binary DXF is not supported. Save the drawing as ASCII DXF.");
  const pairs = readPairs(text);
  const unitCode = UNIT_TO_MM[forcedUnit] ? Number(forcedUnit) : headerUnits(pairs);
  const unitsAssumed = !UNIT_TO_MM[unitCode];
  const toMm = UNIT_TO_MM[unitCode] || 1;
  const warnings = [];
  if (unitsAssumed) warnings.push(`The drawing's units are ${UNIT_NAME[unitCode] || "not set"}; TileLoop assumed millimetres. Check one known wall length after import.`);

  const loops = [];
  const lines = [];
  const skipped = new Map();
  let arcs = false;
  const records = entities(pairs);
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (record.type === "LWPOLYLINE") {
      const { points, bulge } = vertices(record.pairs);
      arcs ||= bulge;
      const closed = (flagsOf(record) & 1) === 1 || (points.length > 2 && key(points[0], 1e-6) === key(points.at(-1), 1e-6));
      if (closed) loops.push({ layer: layerOf(record), points });
    } else if (record.type === "POLYLINE") {
      const closedFlag = (flagsOf(record) & 1) === 1;
      const collected = [];
      while (records[index + 1]?.type === "VERTEX") {
        index += 1;
        const { points, bulge } = vertices(records[index].pairs);
        arcs ||= bulge;
        collected.push(...points);
      }
      if (records[index + 1]?.type === "SEQEND") index += 1;
      const closed = closedFlag || (collected.length > 2 && key(collected[0], 1e-6) === key(collected.at(-1), 1e-6));
      if (closed) loops.push({ layer: layerOf(record), points: collected });
    } else if (record.type === "LINE") {
      const get = (code) => Number(record.pairs.find(([entry]) => entry === code)?.[1]);
      const a = [get(10), get(20)];
      const b = [get(11), get(21)];
      if ([...a, ...b].every(Number.isFinite)) lines.push({ layer: layerOf(record), a, b });
    } else {
      skipped.set(record.type, (skipped.get(record.type) || 0) + 1);
    }
  }
  loops.push(...joinLines(lines, 0.5 / toMm));
  if (arcs) warnings.push("Some outlines contain arcs; TileLoop straightened them between their end points.");
  const ignored = [...skipped.keys()].filter((type) => !["TEXT", "MTEXT", "DIMENSION", "HATCH", "POINT"].includes(type));
  if (ignored.length) warnings.push(`Skipped entities TileLoop cannot read as outlines: ${ignored.slice(0, 6).join(", ")}${ignored.length > 6 ? "…" : ""}. Explode blocks in your CAD tool if the room is inside one.`);

  const result = loops
    .map((loop) => ({ layer: loop.layer, points: dropRepeats(loop.points.map(([x, y]) => [x * toMm, -y * toMm]), 0.05) }))
    .filter((loop) => loop.points.length >= 3)
    .map((loop) => ({ ...loop, areaMm2: Math.abs(signedArea(loop.points)) }))
    .filter((loop) => loop.areaMm2 > 0)
    .sort((left, right) => right.areaMm2 - left.areaMm2)
    .map((loop, index) => ({ id: `outline-${index + 1}`, ...loop }));
  if (!result.length) throw new Error("No closed outlines were found. Draw the room as a closed polyline, or check that its lines meet end to end.");
  return { units: UNIT_NAME[unitCode] || "not set", unitsAssumed, loops: result, warnings };
}

function inside(point, ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [ax, ay] = ring[j];
    const [bx, by] = ring[i];
    if ((ay > point[1]) !== (by > point[1]) && point[0] < ((bx - ax) * (point[1] - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

const round01 = (value) => Math.round(value * 10) / 10;

/**
 * Build room geometry from one outline. Closed outlines fully inside it become obstacles
 * when `includeInner` is true (columns, shafts); the user can remove any that are not.
 */
export function dxfOutlinesToRoomGeometry(loops, outlineId, { includeInner = true } = {}) {
  const outer = loops.find((loop) => loop.id === outlineId);
  if (!outer) throw new Error("Choose the room outline.");
  const inner = includeInner
    ? loops.filter((loop) => loop !== outer && loop.areaMm2 < outer.areaMm2 && loop.points.every((point) => inside(point, outer.points)))
    : [];
  const minX = Math.min(...outer.points.map(([x]) => x));
  const minY = Math.min(...outer.points.map(([, y]) => y));
  const shift = (points) => points.map(([x, y]) => [round01(x - minX), round01(y - minY)]);
  const geometry = createRectangularRoomGeometry(1000, 1000);
  geometry.zones[0].boundary = shift(outer.points);
  geometry.zones[0].obstacles = inner.map((loop, index) => ({ id: `dxf-obstacle-${index + 1}`, boundary: shift(loop.points) }));
  const error = validateRoomGeometry(geometry);
  if (error) throw new Error(`This outline cannot be used as a room: ${error}`);
  return geometry;
}
