import { DEFAULT_LAYOUT_PATTERN, getLayoutStrategy } from "./layout/registry.js";
import { buildCenteredStraightLayout } from "./layout/straight.js";
import { buildPolygonLayout } from "./layout/polygon.js";
import { buildHerringboneLayout } from "./layout/herringbone.js";
import { createRectangularRoomGeometry, roomBoundaryArea, roomGeometryBounds, validateRoomGeometry } from "./geometry/room.js";
import { nestPieces } from "./cutting/nesting.js";
import { searchLayoutOrigin } from "./optimizer/layout-search.js";
import { calculateUtilization } from "./optimizer/utilization.js";

export { MIN_REMNANT_SIDE } from "./cutting/nesting.js";
export { SEARCH_MIN_CUT_MM } from "./optimizer/layout-search.js";

export const LAYOUT_STARTS = ["centered", "top-left", "optimized"];

export const DEFAULT_FORM = {
  planId: "UAE-01",
  roomWidth: 4870,
  roomLength: 3620,
  tileWidth: 600,
  tileLength: 600,
  grout: 3,
  kerf: 3,
  orientation: "standard",
  pattern: DEFAULT_LAYOUT_PATTERN,
  layoutStart: "centered",
  allowCutRotation: false,
  tilesPerCarton: "",
  reserve: 10,
};

export const ALGORITHM_VERSION = "tileloop-plan-5";

const round2 = (value) => Math.round(value * 100) / 100;
const DIMENSION_EPSILON = 1e-7;
const nearlyEqual = (a, b) => Math.abs(a - b) < DIMENSION_EPSILON;

export function formatNumber(value) {
  const rounded = round2(value);
  if (Number.isInteger(rounded)) return `${rounded}`;
  return rounded.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function formatMm(value) {
  return `${formatNumber(value)} mm`;
}

export function formatArea(value) {
  const squareMeters = value / 1_000_000;
  return `${squareMeters < 10 ? squareMeters.toFixed(2) : squareMeters.toFixed(1)} m²`;
}

export function validateForm(form) {
  if (!form || typeof form !== "object") return "Enter room and tile dimensions to calculate a plan.";

  const rules = [
    [form.roomWidth, 300, 50000, "Room width must be between 300 and 50,000 mm."],
    [form.roomLength, 300, 50000, "Room length must be between 300 and 50,000 mm."],
    [form.tileWidth, 50, 3000, "Tile width must be between 50 and 3,000 mm."],
    [form.tileLength, 50, 3000, "Tile length must be between 50 and 3,000 mm."],
    [form.grout, 0, 30, "Grout joint must be between 0 and 30 mm."],
    [form.kerf, 0, 10, "Saw kerf must be between 0 and 10 mm."],
    [form.reserve, 0, 20, "Order buffer must be between 0% and 20%."],
  ];
  const invalid = rules.find(([value, min, max]) => !Number.isFinite(Number(value)) || Number(value) < min || Number(value) > max);
  if (invalid) return invalid[3];
  const preciseFields = [form.roomWidth, form.roomLength, form.tileWidth, form.tileLength, form.grout, form.kerf, form.reserve];
  if (preciseFields.some((value) => Math.abs(Number(value) * 100 - Math.round(Number(value) * 100)) > DIMENSION_EPSILON)) {
    return "Measurements, kerf, grout, and buffer support at most two decimal places.";
  }
  if (form.tilesPerCarton !== "" && form.tilesPerCarton != null
    && (!Number.isInteger(Number(form.tilesPerCarton)) || Number(form.tilesPerCarton) < 1 || Number(form.tilesPerCarton) > 1000)) {
    return "Tiles per carton must be a whole number from 1 to 1,000, or left blank.";
  }
  if (Number(form.tileWidth) <= Number(form.grout) || Number(form.tileLength) <= Number(form.grout)) {
    return "Tile dimensions must be larger than the grout joint.";
  }
  const planId = String(form.planId || "").trim();
  if (!planId) return "Add an anonymous plan label, such as UAE-01.";
  if (planId.length > 24) return "Room plan IDs must be 24 characters or fewer.";
  if (/[\u0000-\u001f\u007f]/.test(planId)) return "Room plan IDs cannot contain control characters.";
  const strategy = getLayoutStrategy(form.pattern || DEFAULT_LAYOUT_PATTERN);
  if (!strategy) return "Choose a known installation pattern.";
  if (strategy.availability !== "supported") return `${strategy.label} layout is not supported yet.`;
  if (!LAYOUT_STARTS.includes(form.layoutStart || "centered")) return "Choose a valid layout starting point.";
  if (form.allowCutRotation != null && typeof form.allowCutRotation !== "boolean") return "Choose whether cut pieces may rotate within stock tiles.";
  if (form.roomGeometry) {
    const geometryError = validateRoomGeometry(form.roomGeometry);
    if (geometryError) return geometryError;
    const bounds = roomGeometryBounds(form.roomGeometry);
    if (bounds.widthMm < 300 || bounds.lengthMm < 300 || bounds.widthMm > 50000 || bounds.lengthMm > 50000) {
      return "Room geometry bounds must be between 300 and 50,000 mm in each direction.";
    }
  }
  if (!["standard", "rotated"].includes(form.orientation || "standard")) return "Choose a valid tile direction.";
  return null;
}

export function calculatePlan(form) {
  const validationError = validateForm(form);
  if (validationError) return { error: validationError };

  const values = {
    planId: String(form.planId).trim(),
    pattern: form.pattern || DEFAULT_LAYOUT_PATTERN,
    layoutStart: form.layoutStart || "centered",
    allowCutRotation: form.allowCutRotation === true,
    patternStrategyVersion: getLayoutStrategy(form.pattern || DEFAULT_LAYOUT_PATTERN).version,
    roomWidth: Number(form.roomWidth),
    roomLength: Number(form.roomLength),
    tileWidth: Number(form.tileWidth),
    tileLength: Number(form.tileLength),
    grout: Number(form.grout),
    kerf: Number(form.kerf),
    reserve: Number(form.reserve),
    tilesPerCarton: form.tilesPerCarton === "" || form.tilesPerCarton == null ? null : Number(form.tilesPerCarton),
  };
  if (form.roomGeometry || values.pattern !== "straight" || values.layoutStart !== "centered") {
    const roomGeometry = form.roomGeometry || createRectangularRoomGeometry(values.roomWidth, values.roomLength);
    const bounds = roomGeometryBounds(roomGeometry);
    values.roomWidth = bounds.widthMm;
    values.roomLength = bounds.lengthMm;
    if (values.roomWidth < 300 || values.roomLength < 300 || values.roomWidth > 50000 || values.roomLength > 50000) {
      return { error: "Room geometry bounds must be between 300 and 50,000 mm in each direction." };
    }
    if (form.orientation === "rotated") [values.tileWidth, values.tileLength] = [values.tileLength, values.tileWidth];
    return calculatePolygonPlan(values, roomGeometry);
  }
  if (form.orientation === "rotated") [values.tileWidth, values.tileLength] = [values.tileLength, values.tileWidth];

  const layout = buildCenteredStraightLayout({
    roomWidth: values.roomWidth,
    roomLength: values.roomLength,
    tileWidth: values.tileWidth,
    tileLength: values.tileLength,
    grout: values.grout,
  });
  if (layout.error) return layout;
  const { columns, rows, pieces } = layout;

  const nestablePieces = pieces.map((piece) => ({ ...piece, rotatable: !piece.full }));
  const nesting = nestPieces(nestablePieces, values.tileWidth, values.tileLength, values.kerf, { allowRotation: values.allowCutRotation });
  if (nesting.error) return nesting;
  const packedByNumber = new Map(nestablePieces.map((piece) => [piece.number, piece]));
  for (const piece of pieces) Object.assign(piece, packedByNumber.get(piece.number));
  const cutPieces = pieces.filter((piece) => !piece.full);
  const cutEdges = cutPieces.reduce((sum, piece) => sum + (piece.w < values.tileWidth - DIMENSION_EPSILON && piece.h < values.tileLength - DIMENSION_EPSILON ? 2 : 1), 0);
  const orderQuantity = orderWithReserve(nesting.stockTiles, values.reserve);
  const scheduleMap = new Map();
  for (const piece of pieces) {
    const key = `${round2(piece.w)}x${round2(piece.h)}:${piece.full}`;
    const entry = scheduleMap.get(key) || { w: piece.w, h: piece.h, full: piece.full, qty: 0, locations: new Set() };
    entry.qty += 1;
    entry.locations.add(piece.location);
    scheduleMap.set(key, entry);
  }
  const schedule = [...scheduleMap.values()].sort((a, b) => a.full === b.full ? b.w * b.h - a.w * a.h : a.full ? -1 : 1);

  return withUtilization({
    ...values,
    layoutWarnings: cutFeasibilityWarnings(pieces, values.tileWidth, values.tileLength, values.kerf),
    roomAreaMm2: values.roomWidth * values.roomLength,
    columns,
    rows,
    pieces,
    cutPieces,
    fullCount: pieces.length - cutPieces.length,
    cutEdges,
    stockTiles: nesting.stockTiles,
    orderQuantity,
    cartonsToOrder: values.tilesPerCarton ? Math.ceil(orderQuantity / values.tilesPerCarton) : null,
    tilesToOrder: values.tilesPerCarton ? Math.ceil(orderQuantity / values.tilesPerCarton) * values.tilesPerCarton : orderQuantity,
    remnants: nesting.remnants,
    remnantCount: nesting.remnantCount,
    remnantArea: nesting.remnantArea,
    schedule,
  });
}

/** Below this share of the room outline left to tile, the plan warns that obstacles may be mis-entered. */
const SMALL_USABLE_FLOOR_SHARE = 0.05;

function calculatePolygonPlan(values, roomGeometry) {
  const herringbone = values.pattern === "herringbone";
  const buildLayout = herringbone ? buildHerringboneLayout : buildPolygonLayout;
  const layoutParams = {
    roomGeometry,
    tileWidth: values.tileWidth,
    tileLength: values.tileLength,
    grout: values.grout,
    kerf: values.kerf,
    pattern: values.pattern,
    layoutStart: values.layoutStart === "optimized" ? "centered" : values.layoutStart,
    allowCutRotation: values.allowCutRotation,
  };
  const searchWarnings = [];
  let layoutSearch = null;
  if (values.layoutStart === "optimized" && herringbone) {
    searchWarnings.push("Optimized starting point is not available for herringbone yet, so the pattern is centered.");
  } else if (values.layoutStart === "optimized") {
    layoutSearch = searchLayoutOrigin(layoutParams);
    if (layoutSearch.error) return layoutSearch;
    layoutParams.originOffset = layoutSearch.best.origin;
    if (layoutSearch.best.narrowCuts > 0) {
      searchWarnings.push(`No starting point avoids every cut under ${layoutSearch.minCutMm} mm in this room; the chosen layout has ${layoutSearch.best.narrowCuts}.`);
    }
  }
  const layout = buildLayout(layoutParams);
  if (layout.error) return layout;

  const stockTileWidth = layout.stockTileWidth ?? values.tileWidth;
  const stockTileLength = layout.stockTileLength ?? values.tileLength;
  const layoutWarnings = [
    ...searchWarnings,
    ...(layout.layoutWarnings || []),
    ...cutFeasibilityWarnings(layout.pieces, stockTileWidth, stockTileLength, values.kerf),
  ];

  const grossArea = roomBoundaryArea(roomGeometry);
  if (grossArea > 0 && layout.floorAreaMm2 < grossArea * SMALL_USABLE_FLOOR_SHARE) {
    layoutWarnings.push(`Only ${formatNumber(Math.round((layout.floorAreaMm2 / grossArea) * 1000) / 10)}% of the room outline is left to tile after openings and obstacles. Check that the obstacles and openings are placed and sized correctly.`);
  }

  const orderQuantity = orderWithReserve(layout.stockTiles, values.reserve);
  return withUtilization({
    ...values,
    ...layout,
    layoutSearch,
    layoutWarnings,
    roomAreaMm2: layout.floorAreaMm2,
    orderQuantity,
    cartonsToOrder: values.tilesPerCarton ? Math.ceil(orderQuantity / values.tilesPerCarton) : null,
    tilesToOrder: values.tilesPerCarton ? Math.ceil(orderQuantity / values.tilesPerCarton) * values.tilesPerCarton : orderQuantity,
    geometryMode: true,
    roomGeometry,
  });
}

function withUtilization(plan) {
  plan.utilization = calculateUtilization(plan);
  return plan;
}

// A theoretical lower bound based on floor area. Each tile covers at most its
// own face plus half of the grout joint on every side, so the bound divides by
// the tile's grout-inclusive footprint. Dividing by the bare tile face would
// overstate the minimum and reject valid installer counts for small tiles.
/**
 * Whole tiles to order: stock tiles plus the buffer, rounded up. Done in integer hundredths of a
 * percent because the form allows two decimals, and floating point turns 50 tiles at 10% into 56.
 */
export function orderWithReserve(stockTiles, reservePercent) {
  const hundredths = Math.round(Number(reservePercent) * 100);
  return Math.floor((stockTiles * (10000 + hundredths) + 9999) / 10000);
}

/** A common quick estimate: floor area over tile area, plus the same buffer. Ignores cuts and kerf. */
export function areaBufferEstimate(plan) {
  const minimum = minimumTilesByArea(plan);
  return minimum == null ? null : orderWithReserve(minimum, plan.reserve);
}

export function minimumTilesByArea(plan) {
  if (!plan || plan.error) return null;
  const grout = Number(plan.grout) || 0;
  const tileFootprint = (Number(plan.tileWidth) + grout) * (Number(plan.tileLength) + grout);
  const roomArea = Number(plan.roomAreaMm2 ?? Number(plan.roomWidth) * Number(plan.roomLength));
  if (!(tileFootprint > 0) || !(roomArea > 0)) return null;
  return Math.max(1, Math.ceil(roomArea / tileFootprint - 1e-9));
}

/** Narrowest cut TileLoop treats as practical to make from porcelain or ceramic stock. */
export const MIN_PRACTICAL_CUT_MM = 50;

// Flag cuts that the stock count includes but an installer may not be able to
// make as drawn. Pieces are marked so views and exports can highlight them.
function cutFeasibilityWarnings(pieces, stockWidth, stockLength, kerf) {
  let narrow = 0;
  let trims = 0;
  for (const piece of pieces) {
    if (piece.full) continue;
    const width = piece.w;
    const length = piece.h;
    piece.belowMinimumCut = Math.min(width, length) < MIN_PRACTICAL_CUT_MM - DIMENSION_EPSILON;
    if (piece.belowMinimumCut) narrow += 1;
    const isTrim = (size, stock) => size < stock - DIMENSION_EPSILON && size + kerf > stock + DIMENSION_EPSILON;
    const [alongWidth, alongLength] = piece.stockRotated ? [length, width] : [width, length];
    if (kerf > 0 && (isTrim(alongWidth, stockWidth) || isTrim(alongLength, stockLength))) trims += 1;
  }
  const warnings = [];
  if (narrow) {
    warnings.push(`${narrow} cut ${narrow === 1 ? "piece is" : "pieces are"} narrower than ${MIN_PRACTICAL_CUT_MM} mm and may break when cut. Try another starting point or pattern, or confirm with the installer.`);
  }
  if (trims) {
    warnings.push(`${trims} ${trims === 1 ? "cut removes" : "cuts remove"} less than the ${formatNumber(kerf)} mm saw kerf from a full tile. Plan to shave or grind ${trims === 1 ? "that edge" : "those edges"}; each still uses a whole tile.`);
  }
  return warnings;
}

export function formatLocation(locations) {
  const list = [...locations];
  if (list.length === 1 && list[0] === "Interior") return "Room interior";
  if (list.length === 1) return list[0].replaceAll("-", " ").toLowerCase().replace(/\b\w/g, (character) => character.toUpperCase());
  if (list.every((value) => ["Top-Left", "Top-Right", "Bottom-Left", "Bottom-Right"].includes(value))) return "Room corners";
  if (list.includes("Interior")) return "Interior & edges";
  return "Room edges";
}
