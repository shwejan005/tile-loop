/**
 * Planned material utilization for one plan. Every figure is a planning
 * estimate from the layout and cut allocation, not a measured site result.
 *
 * The stock tiles the plan needs (before any order buffer) split into:
 *   used area              tile area that ends up installed on the floor
 *   reusable offcut area   leftover pieces a MIN_REMNANT_SIDE square fits in,
 *                          not assigned to any cut in this plan
 *   unusable waste area    everything else: saw kerf, narrow strips, slivers
 *
 * used + reusable + unusable = planned stock area, by construction. The
 * order buffer is reported separately because those tiles are not cut.
 */
export function calculateUtilization(plan) {
  if (!plan || plan.error) return null;
  const tileWidth = Number(plan.stockTileWidth ?? plan.tileWidth);
  const tileLength = Number(plan.stockTileLength ?? plan.tileLength);
  const tileAreaMm2 = tileWidth * tileLength;
  const stockTiles = Number(plan.stockTiles);
  if (!(tileAreaMm2 > 0) || !Number.isFinite(stockTiles)) return null;

  const plannedStockAreaMm2 = stockTiles * tileAreaMm2;
  const usedAreaMm2 = (plan.pieces || []).reduce((sum, piece) => sum + Number(piece.areaMm2 ?? piece.w * piece.h), 0);
  const reusableOffcutAreaMm2 = (plan.remnants || []).reduce((sum, remnant) => sum
    + Number(remnant.areaMm2 ?? remnant.area ?? remnant.w * remnant.h * (remnant.qty || 1)), 0);
  const unusableWasteAreaMm2 = Math.max(0, plannedStockAreaMm2 - usedAreaMm2 - reusableOffcutAreaMm2);
  const orderQuantity = Number(plan.orderQuantity ?? stockTiles);
  const share = (value) => plannedStockAreaMm2 > 0 ? value / plannedStockAreaMm2 : null;

  return {
    basis: "planned-estimate-v1",
    tileAreaMm2,
    stockTiles,
    plannedStockAreaMm2,
    usedAreaMm2,
    reusableOffcutAreaMm2,
    unusableWasteAreaMm2,
    bufferTiles: Math.max(0, orderQuantity - stockTiles),
    bufferAreaMm2: Math.max(0, orderQuantity - stockTiles) * tileAreaMm2,
    utilizationRatio: share(usedAreaMm2),
    reusableOffcutRatio: share(reusableOffcutAreaMm2),
    unusableWasteRatio: share(unusableWasteAreaMm2),
    cutsFromOffcuts: plan.offcutAllocation?.cutsFromOffcuts ?? null,
    allocationMethod: plan.offcutAllocation?.method ?? "rectangle-guillotine",
  };
}

/**
 * Flat fields for one pilot room, so TileLoop's planned figures can sit next
 * to the installer's estimate and the measured outcome in the pilot sheet.
 */
export function pilotUtilizationFields(plan) {
  const utilization = plan?.utilization || calculateUtilization(plan);
  if (!utilization) return null;
  const m2 = (value) => Math.round(value / 10_000) / 100;
  const ratio = (value) => value == null ? "" : Math.round(value * 10_000) / 10_000;
  return {
    planned_practical_stock_tiles: utilization.stockTiles,
    buffered_order_tiles: plan.orderQuantity ?? utilization.stockTiles,
    planned_stock_area_m2: m2(utilization.plannedStockAreaMm2),
    planned_used_area_m2: m2(utilization.usedAreaMm2),
    planned_reusable_offcut_area_m2: m2(utilization.reusableOffcutAreaMm2),
    planned_unusable_waste_area_m2: m2(utilization.unusableWasteAreaMm2),
    planned_utilization_ratio: ratio(utilization.utilizationRatio),
    planned_cuts_from_offcuts: utilization.cutsFromOffcuts ?? "",
    allocation_method: utilization.allocationMethod,
    layout_origin: plan.layoutSearch ? `optimized:${Math.round(plan.layoutSearch.best.origin.x)},${Math.round(plan.layoutSearch.best.origin.y)}` : plan.layoutStart,
  };
}
