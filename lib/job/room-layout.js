import polygonClipping from "polygon-clipping";
import { calculatePlan, minimumTilesByArea } from "../planner.js";
import { createRectangularRoomGeometry, roomGeometryBounds, validateRoomGeometry } from "../geometry/room.js";
import { multiPolygonArea, rectanglePolygon } from "../geometry/operations.js";

/**
 * Layout strategies a showroom compares for the same room.
 *
 * Objective hierarchy (applied lexicographically by lib/optimizer/layout-search.js, not as one blended score):
 *   1. cuts narrower than SEARCH_MIN_CUT_MM (100 mm) are a hard rule: fewer always wins
 *   2. fewest stock tiles
 *   3. fewer cuts
 *   4. larger smallest cut
 * "balanced" is the centred layout: matching border pieces on opposite walls, no search.
 * "minimum" searches grid starting positions under the objective above. On that ordering it is never worse than
 * balanced, but its border pieces need not match on opposite walls.
 */
export const STRATEGIES = Object.freeze({
  balanced: Object.freeze({ id: "balanced", label: "Balanced layout", layoutStart: "centered", summary: "Border cuts are centred so opposite walls get matching pieces." }),
  minimum: Object.freeze({ id: "minimum", label: "Minimum-tile layout", layoutStart: "optimized", summary: "Searches grid starting positions for the fewest tiles, avoiding cuts under 100 mm where a start allows it." }),
});

export const ALGORITHM_VERSION = "tileloop-job-1";

const CACHE_LIMIT = 200;
const cache = new Map();

/**
 * Check a layout against the room it claims to cover, measured from the pieces and not from the tile count:
 *   overlapMm2   area claimed by more than one piece
 *   outsideMm2   piece area lying outside the room
 *   gapMm2       room area no tile position covers (each grid cell grown by half a grout joint tiles the plane); not measured for diagonal patterns
 *   groutMm2     room area minus piece area, never negative
 */
export function validateLayout(plan, toleranceMm2 = 1) {
  if (!plan || plan.error) return { ok: false, reasons: ["No layout."] };
  const pieces = plan.pieces || [];
  const roomArea = multiPolygonArea(plan.footprint);
  const pieceArea = pieces.reduce((sum, piece) => sum + piece.areaMm2, 0);
  const reasons = [];
  let overlap = 0;
  let outside = 0;
  let gap = null;
  try {
    const union = pieces.length ? polygonClipping.union(...pieces.map((piece) => piece.geometry)) : [];
    overlap = Math.max(0, pieceArea - multiPolygonArea(union));
    outside = multiPolygonArea(polygonClipping.difference(union, plan.footprint));
    const diagonal = plan.pattern === "diagonal" || plan.pattern === "diagonal-half-offset";
    if (!diagonal) {
      const half = (Number(plan.grout) || 0) / 2;
      const cover = (plan.cells || []).map((cell) => [rectanglePolygon(cell.tileX - half, cell.tileY - half, plan.tileWidth + 2 * half, plan.tileLength + 2 * half)]);
      gap = multiPolygonArea(cover.length ? polygonClipping.difference(plan.footprint, polygonClipping.union(...cover)) : plan.footprint);
    }
  } catch (error) {
    reasons.push(`Geometry check failed: ${error.message}`);
  }
  if (overlap > toleranceMm2) reasons.push(`Pieces overlap by ${Math.round(overlap)} mm².`);
  if (outside > toleranceMm2) reasons.push(`Pieces extend ${Math.round(outside)} mm² outside the room.`);
  if (gap != null && gap > toleranceMm2) reasons.push(`${Math.round(gap)} mm² of the room is not covered by any tile position.`);
  if (pieceArea > roomArea + toleranceMm2) reasons.push("Pieces cover more area than the room has.");
  return {
    ok: reasons.length === 0,
    reasons,
    roomAreaMm2: roomArea,
    pieceAreaMm2: pieceArea,
    groutMm2: Math.max(0, roomArea - pieceArea),
    overlapMm2: overlap,
    outsideMm2: outside,
    gapMm2: gap,
    pieceCount: pieces.length,
  };
}

/**
 * One rectangular room, one strategy, with the full engine result for rendering and cut schedules.
 * `tile` is the stock tile in its own frame; orientation "rotated" turns the layout 90 degrees.
 * Results are cached by input so a repeat request never repeats the search.
 */
export function planRoom({ widthMm, lengthMm, geometry = null, tile, grout = 3, kerf = 3, pattern = "straight", orientation = "standard", strategy = "balanced" }) {
  const definition = STRATEGIES[strategy];
  if (!definition) return { ok: false, error: `Unknown layout strategy "${strategy}".` };
  if (geometry) {
    const problem = validateRoomGeometry(geometry);
    if (problem) return { ok: false, error: problem };
    const bounds = roomGeometryBounds(geometry);
    widthMm = bounds.widthMm;
    lengthMm = bounds.lengthMm;
  }
  const key = JSON.stringify([widthMm, lengthMm, geometry, tile.widthMm, tile.heightMm, grout, kerf, pattern, orientation, strategy, ALGORITHM_VERSION]);
  if (cache.has(key)) { const hit = cache.get(key); cache.delete(key); cache.set(key, hit); return hit; }
  let result;
  try {
    const plan = calculatePlan({
      planId: "JOB", roomWidth: widthMm, roomLength: lengthMm, roomGeometry: geometry || createRectangularRoomGeometry(widthMm, lengthMm),
      tileWidth: tile.widthMm, tileLength: tile.heightMm, grout, kerf, reserve: 0, pattern, orientation,
      layoutStart: definition.layoutStart, tilesPerCarton: "",
    });
    if (plan.error) result = { ok: false, error: plan.error };
    else {
      const cuts = plan.cutPieces || [];
      const narrowest = cuts.reduce((min, piece) => Math.min(min, piece.w, piece.h), Infinity);
      result = {
        ok: true,
        strategy,
        plan,
        validation: validateLayout(plan),
        standaloneStockTiles: plan.stockTiles,
        fullTiles: plan.fullCount,
        cutPieces: cuts.length,
        smallestCutMm: Number.isFinite(narrowest) ? narrowest : null,
        areaLowerBoundTiles: minimumTilesByArea(plan),
        origin: plan.layoutOrigin || null,
        searchEvaluations: plan.layoutSearch?.evaluations ?? null,
      };
    }
  } catch (error) {
    result = { ok: false, error: error.message };
  }
  cache.set(key, result);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  return result;
}

export function clearRoomLayoutCache() { cache.clear(); }
