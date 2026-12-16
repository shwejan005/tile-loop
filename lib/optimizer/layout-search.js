import { buildPolygonLayout } from "../layout/polygon.js";

/**
 * Narrowest cut the offset search accepts. Cuts below this are a hard rule
 * violation: a candidate with fewer violations always wins, whatever its tile
 * count. 100 mm follows the production-readiness audit's search prototype.
 */
export const SEARCH_MIN_CUT_MM = 100;

const EPSILON = 1e-7;
const COARSE_STEPS = 8;
const REFINE_RADIUS = 2;
const FINALISTS = 3;

function compareScores(left, right) {
  for (let index = 0; index < left.length; index += 1) {
    if (Math.abs(left[index] - right[index]) > EPSILON) return left[index] - right[index];
  }
  return 0;
}

/** Cut-size facts for one evaluated layout. Full tiles and near-full trims are not narrow cuts. */
export function summarizeCuts(pieces, minCutMm = SEARCH_MIN_CUT_MM) {
  let smallestCutMm = Infinity;
  let narrowCuts = 0;
  let cutCount = 0;
  for (const piece of pieces) {
    if (piece.full) continue;
    cutCount += 1;
    const narrowSide = Math.min(piece.w, piece.h);
    smallestCutMm = Math.min(smallestCutMm, narrowSide);
    if (narrowSide < minCutMm - EPSILON) narrowCuts += 1;
  }
  return { cutCount, narrowCuts, smallestCutMm: Number.isFinite(smallestCutMm) ? smallestCutMm : null };
}

function candidate(layout, minCutMm) {
  const cuts = summarizeCuts(layout.pieces, minCutMm);
  return {
    origin: { x: layout.origin?.x ?? layout.layoutOrigin?.x, y: layout.origin?.y ?? layout.layoutOrigin?.y },
    stockTiles: layout.stockTiles,
    ...cuts,
    // Hard rule first, then material, then fewer and larger cuts.
    score: [cuts.narrowCuts, layout.stockTiles, cuts.cutCount, -(cuts.smallestCutMm ?? 0)],
  };
}

const originKey = (origin) => `${Math.round(origin.x * 100)}:${Math.round(origin.y * 100)}`;

/**
 * Search grid origins for a pattern and keep the layouts that order the fewest
 * stock tiles without cuts narrower than `minCutMm`.
 *
 * A coarse grid covers one tile pitch in each direction; the best few origins
 * are then refined on a finer grid. Every finalist is rebuilt in full, with
 * shape-aware offcut allocation, before the winner is chosen, so the reported
 * tile count is the one the plan will show. The centered and top-left layouts
 * are always included, so the result is never worse than either on the same
 * score. The search is deterministic.
 */
export function searchLayoutOrigin(params, { minCutMm = SEARCH_MIN_CUT_MM, coarseSteps = COARSE_STEPS } = {}) {
  const { tileWidth, tileLength, grout } = params;
  const pitchX = tileWidth + grout;
  const pitchY = tileLength + grout;
  const evaluated = new Map();
  let evaluations = 0;

  const evaluate = (originOffset, layoutStart) => {
    const layout = buildPolygonLayout({ ...params, layoutStart: layoutStart || "centered", originOffset, evaluateOnly: true });
    evaluations += 1;
    if (layout.error) return null;
    const result = candidate(layout, minCutMm);
    if (layoutStart) result.reference = layoutStart;
    const key = originKey(result.origin);
    const previous = evaluated.get(key);
    if (!previous || (result.reference && !previous.reference)) evaluated.set(key, { ...result, reference: result.reference || previous?.reference });
    return result;
  };

  const centered = evaluate(null, "centered");
  evaluate(null, "top-left");
  if (!centered) return { error: "No valid layout could be built for this room." };

  const stepX = pitchX / coarseSteps;
  const stepY = pitchY / coarseSteps;
  for (let i = 0; i < coarseSteps; i += 1) {
    for (let j = 0; j < coarseSteps; j += 1) evaluate({ x: i * stepX, y: j * stepY });
  }

  const ranked = () => [...evaluated.values()].sort((a, b) => compareScores(a.score, b.score)
    || a.origin.x - b.origin.x || a.origin.y - b.origin.y);
  const seeds = ranked().slice(0, FINALISTS);
  const fineX = stepX / (REFINE_RADIUS * 2);
  const fineY = stepY / (REFINE_RADIUS * 2);
  for (const seed of seeds) {
    for (let i = -REFINE_RADIUS; i <= REFINE_RADIUS; i += 1) {
      for (let j = -REFINE_RADIUS; j <= REFINE_RADIUS; j += 1) {
        if (!i && !j) continue;
        evaluate({ x: seed.origin.x + i * fineX, y: seed.origin.y + j * fineY });
      }
    }
  }

  // Rebuild finalists in full: shape-aware allocation can lower their count.
  const finalists = ranked().slice(0, FINALISTS + 2).map((entry) => {
    const full = buildPolygonLayout({ ...params, layoutStart: "centered", originOffset: entry.origin });
    if (full.error) return null;
    return { ...candidate(full, minCutMm), reference: entry.reference };
  }).filter(Boolean)
    .sort((a, b) => compareScores(a.score, b.score) || a.origin.x - b.origin.x || a.origin.y - b.origin.y);

  const centeredFull = buildPolygonLayout({ ...params, layoutStart: "centered" });
  const baseline = centeredFull.error ? null : { ...candidate(centeredFull, minCutMm), reference: "centered" };
  const best = baseline && (!finalists.length || compareScores(baseline.score, finalists[0].score) <= 0) ? baseline : finalists[0];
  if (!best) return { error: "No valid layout could be built for this room." };
  const strip = ({ score, ...rest }) => rest;
  return {
    minCutMm,
    evaluations: evaluations + finalists.length + 1,
    best: strip(best),
    baseline: baseline ? strip(baseline) : null,
    alternatives: finalists.filter((entry) => originKey(entry.origin) !== originKey(best.origin)).slice(0, FINALISTS - 1).map(strip),
  };
}
