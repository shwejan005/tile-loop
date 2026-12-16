import polygonClipping from "polygon-clipping";
import {
  multiPolygonArea,
  multiPolygonBounds,
  rectangleFitsInside,
  rectanglePolygon,
  transformMultiPolygon,
  translateMultiPolygon,
} from "../geometry/operations.js";
import { MIN_REMNANT_SIDE } from "./nesting.js";

const EPSILON = 1e-7;
// Containment tolerance: clipping on millimetre coordinates can lose a
// fraction of a square millimetre along long edges.
const AREA_TOLERANCE_MM2 = 0.5;
// Hard ceiling on fit tests so a large room cannot stall the browser.
const MAX_FIT_CHECKS = 20_000;
// Snap coordinates to 0.001 mm. polygon-clipping can fail on nearly
// collinear float edges such as 299.99999999999955 against 300.
const snap = (value) => Math.round(value * 1000) / 1000;
const snapGeometry = (geometry) => transformMultiPolygon(geometry, ([x, y]) => [snap(x), snap(y)]);

function cross(o, a, b) {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function convexHull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const lower = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper = [];
  for (const point of sorted.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * Grow a shape by the saw kerf in every axis direction (Minkowski sum with a
 * 2k × 2k square). The union of the shape and each edge swept by the square
 * is exact for any simple polygon, including holes.
 */
export function dilateByKerf(multiPolygon, kerf) {
  if (!(kerf > 0) || !multiPolygon.length) return multiPolygon;
  const corners = [[-kerf, -kerf], [kerf, -kerf], [kerf, kerf], [-kerf, kerf]];
  const parts = [multiPolygon];
  for (const polygon of multiPolygon) {
    for (const ring of polygon) {
      for (let index = 0; index < ring.length; index += 1) {
        const a = ring[index];
        const b = ring[(index + 1) % ring.length];
        if (Math.abs(a[0] - b[0]) < EPSILON && Math.abs(a[1] - b[1]) < EPSILON) continue;
        const points = corners.flatMap(([dx, dy]) => [[a[0] + dx, a[1] + dy], [b[0] + dx, b[1] + dy]]);
        parts.push([[convexHull(points)]]);
      }
    }
  }
  return polygonClipping.union(...parts);
}

function fitsInside(shape, shapeArea, region) {
  if (!region.length) return false;
  const overlap = polygonClipping.intersection(shape, region);
  return shapeArea - multiPolygonArea(overlap) <= Math.max(AREA_TOLERANCE_MM2, shapeArea * 1e-9);
}

/**
 * Orientations a cut may take on stock. The identity and the 180° turn map
 * tile edges onto tile edges, so a piece keeps every factory edge it had.
 * Quarter turns change the tile direction and need explicit permission.
 */
function stockTransforms(tileWidth, tileLength, allowRotation) {
  const transforms = [
    { name: "identity", apply: (geometry) => geometry },
    { name: "rotate-180", apply: (geometry) => transformMultiPolygon(geometry, ([x, y]) => [tileWidth - x, tileLength - y]) },
  ];
  if (allowRotation && Math.abs(tileWidth - tileLength) < EPSILON) {
    transforms.push(
      { name: "rotate-90", apply: (geometry) => transformMultiPolygon(geometry, ([x, y]) => [tileWidth - y, x]) },
      { name: "rotate-270", apply: (geometry) => transformMultiPolygon(geometry, ([x, y]) => [y, tileLength - x]) },
    );
  }
  return transforms;
}

/**
 * Describe leftover stock. Reusable means a MIN_REMNANT_SIDE square fits in
 * the offcut; everything else is counted as unusable leftover.
 */
export function describeOffcuts(free, stockTile) {
  const offcuts = [];
  for (const [polygonIndex, polygon] of free.entries()) {
    const geometry = [polygon];
    const bounds = multiPolygonBounds(geometry);
    const areaMm2 = multiPolygonArea(geometry);
    if (!bounds || areaMm2 <= EPSILON) continue;
    if (bounds.widthMm + EPSILON < MIN_REMNANT_SIDE || bounds.lengthMm + EPSILON < MIN_REMNANT_SIDE) continue;
    if (!rectangleFitsInside(geometry, MIN_REMNANT_SIDE, MIN_REMNANT_SIDE)) continue;
    offcuts.push({
      id: `offcut-${stockTile}-${polygonIndex + 1}`,
      stockTile,
      x: bounds.minX,
      y: bounds.minY,
      w: bounds.widthMm,
      h: bounds.lengthMm,
      areaMm2,
      qty: 1,
      geometry,
      shape: polygon.length > 1 || polygon[0]?.length > 5 ? "polygon" : "rectangle",
      reuseCandidates: [],
      reuseBasis: `not assigned to any cut; a ${MIN_REMNANT_SIDE} × ${MIN_REMNANT_SIDE} mm square fits inside`,
    });
  }
  return offcuts;
}

function allocateInOrder(cuts, tileWidth, tileLength, kerf, transforms, fullCount, stopAt) {
  const sources = [];
  let fitChecks = 0;
  for (const cut of cuts) {
    let best = null;
    for (const source of sources) {
      // Cheap rejections before any clipping.
      if (source.freeArea + AREA_TOLERANCE_MM2 < cut.areaMm2 || !source.bounds) continue;
      for (const transform of transforms) {
        if (fitChecks >= MAX_FIT_CHECKS) break;
        const placed = snapGeometry(transform.apply(cut.localGeometry));
        const placedBounds = multiPolygonBounds(placed);
        if (placedBounds.minX < source.bounds.minX - EPSILON || placedBounds.minY < source.bounds.minY - EPSILON
          || placedBounds.maxX > source.bounds.maxX + EPSILON || placedBounds.maxY > source.bounds.maxY + EPSILON) continue;
        fitChecks += 1;
        if (!fitsInside(placed, cut.areaMm2, source.free)) continue;
        // Best fit: the source with the least free stock left, so large
        // offcuts stay whole for larger cuts.
        if (!best || source.freeArea < best.source.freeArea) best = { source, transform, placed };
        break;
      }
    }
    if (!best) {
      // Opening this tile would tie or lose against the plan to beat.
      if (fullCount + sources.length + 1 >= stopAt) return null;
      const source = {
        free: [rectanglePolygon(0, 0, tileWidth, tileLength)],
        freeArea: tileWidth * tileLength,
        bounds: { minX: 0, minY: 0, maxX: tileWidth, maxY: tileLength },
        placements: [],
      };
      sources.push(source);
      best = { source, transform: transforms[0], placed: cut.localGeometry };
    }
    best.source.placements.push({ cut, transform: best.transform.name, geometry: best.placed });
    best.source.free = snapGeometry(polygonClipping.difference(best.source.free, dilateByKerf(best.placed, kerf)));
    best.source.freeArea = multiPolygonArea(best.source.free);
    best.source.bounds = multiPolygonBounds(best.source.free);
  }
  return { sources, stockTiles: fullCount + sources.length, fitChecks, exhausted: fitChecks >= MAX_FIT_CHECKS };
}

/**
 * Shape-aware cut allocation. Each cut is assigned to exactly one source: a
 * new stock tile, or the offcut left on a tile that an earlier cut opened.
 * Cuts keep their true outline (not a bounding box), so the leftover from an
 * angled wall cut can supply the matching angled piece elsewhere in the room.
 *
 * `cells` are layout cells with `geometry` in layout coordinates and the
 * stock tile's origin at (`tileX`, `tileY`).
 */
export function allocateCutsToStock(cells, { tileWidth, tileLength, kerf = 0, allowRotation = false, mustBeat = Infinity } = {}) {
  const fullCount = cells.filter((cell) => cell.full).length;
  const cuts = cells.filter((cell) => !cell.full).map((cell) => ({
    cell,
    localGeometry: snapGeometry(translateMultiPolygon(cell.geometry, -cell.tileX, -cell.tileY)),
    areaMm2: cell.areaMm2 ?? multiPolygonArea(cell.geometry),
    longSide: Math.max(cell.w, cell.h),
  }));
  const transforms = stockTransforms(tileWidth, tileLength, allowRotation);
  const orders = [
    (a, b) => b.areaMm2 - a.areaMm2 || a.cell.number - b.cell.number,
    (a, b) => b.longSide - a.longSide || b.areaMm2 - a.areaMm2 || a.cell.number - b.cell.number,
  ];
  let best = null;
  for (const order of orders) {
    let result;
    try {
      result = allocateInOrder([...cuts].sort(order), tileWidth, tileLength, kerf, transforms, fullCount, best ? best.stockTiles + 1 : mustBeat);
      if (!result) continue;
      result.offcuts = result.sources.flatMap((source, index) => describeOffcuts(source.free, fullCount + index + 1));
    } catch {
      // A clipping failure must not break the plan: skip this order and let
      // the caller keep rectangle packing if no order succeeds.
      continue;
    }
    result.reusableOffcutArea = result.offcuts.reduce((sum, offcut) => sum + offcut.areaMm2, 0);
    if (!best || result.stockTiles < best.stockTiles
      || (result.stockTiles === best.stockTiles && result.reusableOffcutArea > best.reusableOffcutArea + EPSILON)) {
      best = result;
    }
  }
  if (!best) return null;
  const assignments = new Map();
  let fromOffcut = 0;
  for (const [index, source] of best.sources.entries()) {
    for (const [order, placement] of source.placements.entries()) {
      if (order > 0) fromOffcut += 1;
      const bounds = multiPolygonBounds(placement.geometry);
      assignments.set(placement.cut.cell.number, {
        stockTile: fullCount + index + 1,
        stockTransform: placement.transform,
        stockX: bounds.minX,
        stockY: bounds.minY,
        stockGeometry: placement.geometry,
        sourceKind: order > 0 ? "offcut" : "new-tile",
      });
    }
  }
  return {
    stockTiles: best.stockTiles,
    fullTiles: fullCount,
    cutSourceTiles: best.sources.length,
    cutsFromOffcuts: fromOffcut,
    assignments,
    offcuts: best.offcuts.sort((a, b) => b.areaMm2 - a.areaMm2),
    complete: !best.exhausted,
  };
}
