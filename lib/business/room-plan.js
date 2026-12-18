import { calculatePlan } from "../planner.js";
import { QUICK_PLAN_DEFAULTS } from "./defaults.js";

/** Tile size a seller quotes against: the measured size when the catalog has one, otherwise the nominal size. */
export function productTileSizeMm(product) {
  return {
    widthMm: Number(product.actualWidthMm || product.nominalWidthMm),
    heightMm: Number(product.actualHeightMm || product.nominalHeightMm),
  };
}

/**
 * Stock tiles for one rectangular room and one product, from the same planner the installer app uses.
 * The reserve is NOT applied here: the quote applies it once per product across all rooms.
 * Returns { ok: true, stockTiles, areaM2 } or { ok: false, error }.
 */
export function planRoomStockTiles({ widthM, lengthM, product, assumptions = {} }) {
  const width = Number(widthM);
  const length = Number(lengthM);
  if (!(width > 0) || !(length > 0)) return { ok: false, error: "Enter the room width and length in metres." };
  const size = productTileSizeMm(product);
  const plan = calculatePlan({
    planId: "QUOTE",
    roomWidth: Math.round(width * 1000),
    roomLength: Math.round(length * 1000),
    tileWidth: size.widthMm,
    tileLength: size.heightMm,
    grout: assumptions.groutMm ?? QUICK_PLAN_DEFAULTS.grout,
    kerf: assumptions.kerfMm ?? QUICK_PLAN_DEFAULTS.kerf,
    reserve: 0,
    pattern: assumptions.pattern || QUICK_PLAN_DEFAULTS.pattern,
    layoutStart: "centered",
    tilesPerCarton: "",
  });
  if (plan.error) return { ok: false, error: plan.error };
  return { ok: true, stockTiles: plan.stockTiles, areaM2: (Math.round(width * 1000) * Math.round(length * 1000)) / 1_000_000 };
}
