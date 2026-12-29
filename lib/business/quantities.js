import { ceilDiv, parseDecimal, multiply } from "./decimal.js";

/**
 * Project-level purchase quantity for one product (audit, "Recommendation mathematics").
 *   1. the engine gives T_s stock tiles per surface, after offcut reuse
 *   2. T = sum of T_s
 *   3. the reserve fraction is applied once to T
 *   4. N = ceil(T × (1 + reserve)) whole tiles
 *   5. C = ceil(N / p) cartons, rounded once
 * Integer arithmetic throughout, so the result does not depend on the order of the surfaces
 * and never picks up floating point error.
 *
 * This deliberately differs from lib/material-takeoff.js, which applies the reserve and rounds
 * per surface before summing. A single-surface plan matches that code, except where its floating
 * point multiplication overshoots (see tests/business-quantities.test.js).
 */
export function projectQuantity({ stockTilesBySurface, reservePercent, spareTiles = 0, tilesPerCarton = null }) {
  if (!Number.isInteger(spareTiles) || spareTiles < 0) throw new RangeError("Repair spares must be a whole, non-negative number of tiles.");
  if (!Array.isArray(stockTilesBySurface) || stockTilesBySurface.length === 0) throw new RangeError("At least one surface is required.");
  for (const value of stockTilesBySurface) {
    if (!Number.isInteger(value) || value < 0) throw new RangeError("Stock tiles per surface must be whole, non-negative numbers.");
  }
  const reserve = parseDecimal(reservePercent);
  if (reserve.numerator < 0n) throw new RangeError("Reserve cannot be negative.");
  const T = stockTilesBySurface.reduce((sum, value) => sum + BigInt(value), 0n);
  const breakageTotal = ceilDiv(multiply(T, add100(reserve)), 100n);
  const N = breakageTotal + BigInt(spareTiles);
  // reserveTiles is the breakage allowance (kept under its old name for stored quotes). It never includes repair spares.
  const result = { stockTiles: Number(T), reserveTiles: Number(breakageTotal - T), breakageTiles: Number(breakageTotal - T), spareTiles, tilesAfterReserve: Number(N), tilesPerCarton: null, cartons: null, purchasedTiles: Number(N), cartonRoundingTiles: 0 };
  if (tilesPerCarton) {
    const p = BigInt(tilesPerCarton);
    const C = ceilDiv(N, p);
    result.tilesPerCarton = Number(p);
    result.cartons = Number(C);
    result.purchasedTiles = Number(C * p);
    result.cartonRoundingTiles = Number(C * p - N);
  }
  return result;
}

function add100(reserve) {
  return { numerator: 100n * reserve.denominator + reserve.numerator, denominator: reserve.denominator };
}

/**
 * Where every purchased tile goes. Each piece of purchased material falls into exactly one
 * category, so nothing is counted as both cutting waste and carton surplus.
 *
 *   A_use      area of all installed pieces, full and cut (pieces reused from a remnant sit here once)
 *   A_kerf     material lost to saw cuts, when the engine reports it separately (otherwise null and
 *              it stays inside A_waste)
 *   A_reusable remnants big enough to keep, by the engine's minimum size
 *   A_waste    other remnants (including kerf when it is not reported separately)
 *   reserve    (N - T) × a, planned reserve tiles
 *   rounding   (P - N) × a, carton rounding tiles
 *
 * A_use + A_kerf + A_reusable + A_waste = T × a, the tile area the engine takes from stock.
 * Surplus = A_P - A_use, where A_P = P × a. It is not "surplus over floor area": grout joints are not tile.
 */
export function accountSurplus({ quantity, tileAreaMm2, utilization }) {
  const a = Number(tileAreaMm2);
  if (!(a > 0)) throw new RangeError("Tile area must be positive.");
  const stockArea = quantity.stockTiles * a;
  const used = Number(utilization.usedAreaMm2);
  const reusable = Number(utilization.reusableOffcutAreaMm2);
  const kerf = utilization.kerfAreaMm2 == null ? null : Number(utilization.kerfAreaMm2);
  const waste = Number(utilization.unusableWasteAreaMm2);
  const purchasedArea = quantity.purchasedTiles * a;
  const reserveArea = quantity.reserveTiles * a;
  const roundingArea = quantity.cartonRoundingTiles * a;
  const spareArea = (quantity.spareTiles || 0) * a;
  const terms = { used, kerf, reusable, waste, reserve: reserveArea, spares: spareArea, cartonRounding: roundingArea };
  const sum = used + (kerf ?? 0) + reusable + waste + reserveArea + spareArea + roundingArea;
  const surplus = purchasedArea - used;
  return {
    purchasedAreaMm2: purchasedArea,
    stockAreaMm2: stockArea,
    terms,
    surplusAreaMm2: surplus,
    shares: Object.fromEntries(Object.entries(terms).map(([key, value]) => [key, value == null || purchasedArea === 0 ? null : value / purchasedArea])),
    kerfReportedSeparately: kerf != null,
    balanceErrorMm2: sum - purchasedArea,
    balanced: Math.abs(sum - purchasedArea) <= Math.max(1, purchasedArea * 1e-9),
  };
}

/**
 * What a product can be used for, given the facts known about it (audit, "Incomplete or unusual product data").
 * Missing facts reduce what is shown; they are never guessed.
 */
export function productCapabilities(spec, listing = null) {
  const notes = [];
  const w = Number(spec.actualWidthMm ?? spec.nominalWidthMm);
  const h = Number(spec.actualHeightMm ?? spec.nominalHeightMm);
  const canPlan = w > 0 && h > 0 && !spec.mixedFormatCarton;
  if (!(w > 0 && h > 0)) notes.push("Missing or invalid dimensions: the product cannot be planned.");
  if (spec.mixedFormatCarton) notes.push("Mixed-format cartons are not supported in Phase 1.");
  if (spec.actualWidthMm == null || spec.actualHeightMm == null) notes.push("Using nominal size; actual (calibrated) size not stated.");
  const showCartons = canPlan && Number.isInteger(spec.tilesPerCarton) && spec.tilesPerCarton > 0;
  if (canPlan && !showCartons) notes.push("Pieces per carton missing: tiles only, no cartons, excluded from cost ranking.");
  const hasPrice = Boolean(listing && listing.price != null && listing.priceUnit);
  if (canPlan && !hasPrice) notes.push("No price: quantity only, excluded from the lowest-cost pick.");
  return {
    canPlan,
    usesNominalSize: spec.actualWidthMm == null || spec.actualHeightMm == null,
    showCartons,
    inCostRanking: canPlan && showCartons && hasPrice,
    notes,
  };
}
