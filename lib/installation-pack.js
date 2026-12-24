import { formatArea, formatNumber, minimumTilesByArea } from "./planner.js";
import { formatLength } from "./units.js";

// One description of the installation pack, rendered both as a phone-friendly
// HTML page and as a PDF, so the two never disagree.

export const pieceLabel = (piece) => piece.id || `P-${String(piece.number).padStart(4, "0")}`;
export const stockLabel = (stockTile) => (stockTile == null ? "Unassigned" : `STOCK-${String(stockTile).padStart(4, "0")}`);

const PATTERN_LABELS = {
  straight: "Straight lay",
  "half-offset": "Half-offset (50%)",
  "third-offset": "One-third offset",
  "two-thirds-offset": "Two-thirds offset",
  "quarter-offset": "Quarter offset",
  "diagonal-half-offset": "Diagonal half-offset",
  diagonal: "Diagonal (45°)",
  herringbone: "Herringbone 90°",
};

/**
 * @param {object} plan a calculated plan from calculatePlan
 * @param {{unit?: string, generatedAt?: Date}} options unit is used for room
 *   and tile sizes; piece and cut sizes stay in millimetres because that is
 *   what the saw is set to.
 */
export function buildInstallationPack(plan, { unit = "mm", generatedAt = new Date() } = {}) {
  if (!plan || plan.error || !Array.isArray(plan.pieces)) throw new TypeError("A calculated tile plan is required for the installation pack.");
  const stockWidth = plan.stockTileWidth ?? plan.tileWidth;
  const stockLength = plan.stockTileLength ?? plan.tileLength;
  const cutPieces = plan.pieces.filter((piece) => !piece.full);
  const smallestCut = cutPieces.reduce((min, piece) => Math.min(min, piece.w, piece.h), Infinity);

  const quantities = [
    { label: "Suggested order", value: plan.cartonsToOrder ? `${plan.cartonsToOrder} cartons (${plan.tilesToOrder} tiles)` : `${plan.orderQuantity} tiles`, primary: true },
    { label: "Tiles used by the plan", value: `${plan.stockTiles} tiles` },
    { label: "Order buffer", value: `${formatNumber(plan.reserve)}% (${plan.orderQuantity - plan.stockTiles} tiles)` },
    { label: "Area-only lower bound", value: `${minimumTilesByArea(plan)} tiles` },
    { label: "Full tiles placed", value: String(plan.pieces.length - cutPieces.length) },
    { label: "Cut pieces", value: String(cutPieces.length) },
    { label: "Smallest cut", value: Number.isFinite(smallestCut) ? `${formatNumber(smallestCut)} mm` : "No cuts" },
    { label: "Possible offcuts to check", value: `${plan.remnantCount} (${formatArea(plan.remnantArea || 0)})` },
  ];
  const setup = [
    { label: "Room", value: `${formatLength(plan.roomWidth, unit)} × ${formatLength(plan.roomLength, unit)}${plan.geometryMode ? " bounds" : ""}` },
    { label: "Tiled area", value: formatArea(plan.roomAreaMm2) },
    { label: "Tile", value: `${formatLength(plan.tileWidth, unit)} × ${formatLength(plan.tileLength, unit)}` },
    { label: "Pattern", value: PATTERN_LABELS[plan.pattern] || plan.pattern },
    { label: "Start point", value: plan.layoutStart === "top-left" ? "Top-left of room" : plan.layoutStart === "optimized" ? "Searched for fewest tiles" : "Centred" },
    { label: "Grout / saw kerf", value: `${formatNumber(plan.grout)} mm / ${formatNumber(plan.kerf)} mm` },
  ];

  const byStock = new Map();
  for (const piece of cutPieces) {
    const list = byStock.get(piece.stockTile) || [];
    list.push(piece);
    byStock.set(piece.stockTile, list);
  }
  const offcutsByStock = new Map();
  for (const remnant of plan.remnants || []) {
    if (remnant.stockTile == null) continue;
    const list = offcutsByStock.get(remnant.stockTile) || [];
    list.push(remnant);
    offcutsByStock.set(remnant.stockTile, list);
  }
  const cutSheets = [...byStock.entries()]
    .sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity))
    .map(([stockTile, pieces]) => ({
      stockId: stockLabel(stockTile),
      width: stockWidth,
      length: stockLength,
      pieces: pieces.map((piece) => ({
        id: pieceLabel(piece),
        w: piece.w,
        h: piece.h,
        x: piece.stockX ?? 0,
        y: piece.stockY ?? 0,
        rotated: Boolean(piece.stockRotated),
        shaped: piece.shape === "polygon",
        // Outline relative to the piece's own top-left corner, for drawing it on the stock tile.
        outline: piece.shape === "polygon" && piece.geometry?.length
          ? piece.geometry.flatMap((polygon) => polygon.map((ring) => ring.map(([x, y]) => [x - piece.x, y - piece.y])))
          : null,
        location: piece.location,
      })),
      offcuts: (offcutsByStock.get(stockTile) || []).map((offcut) => ({ x: offcut.x, y: offcut.y, w: offcut.w, h: offcut.h })),
    }));

  const pieces = plan.pieces.map((piece) => ({
    id: pieceLabel(piece),
    stockId: stockLabel(piece.stockTile),
    type: piece.full ? "Full" : piece.shape === "polygon" ? "Shaped cut" : "Cut",
    size: `${formatNumber(piece.w)} × ${formatNumber(piece.h)} mm${piece.shape === "polygon" ? " (max)" : ""}`,
    location: piece.location,
    note: piece.stockTransform === "rotate-180" ? "Turned 180° on stock" : piece.stockRotated || piece.stockTransform === "rotate-90" || piece.stockTransform === "rotate-270" ? "Turned 90° on stock" : "",
  }));

  return {
    title: `Installation plan · ${plan.planId}`,
    planId: plan.planId,
    generated: generatedAt.toISOString().slice(0, 10),
    quantities,
    setup,
    cutSheets,
    pieces,
    warnings: plan.layoutWarnings || [],
    notes: [
      "Estimate for planning. Measure on site and confirm every cut before cutting.",
      "Piece and cut sizes are in millimetres. Shaped cuts show their largest width and length.",
      "Possible offcuts still need the installer's check for size, edges and damage; this plan does not track offcuts from earlier jobs.",
    ],
  };
}
