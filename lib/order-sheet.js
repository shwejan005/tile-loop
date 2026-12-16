// A carton list the installer can send to a dealer to ask for a quote. TileLoop places no orders.

import { csvCell } from "./cut-list-export.js";

/** Summarise one calculated plan as order lines. `product` is optional catalog or user text. */
export function buildOrderSheet(plan, { product = "", packSource = "user-entered" } = {}) {
  if (!plan || plan.error) throw new TypeError("A calculated tile plan is required for an order sheet.");
  const size = `${plan.tileWidth} × ${plan.tileLength} mm`;
  return {
    planId: plan.planId,
    product: product.trim() || "Custom size, no catalog product chosen",
    size,
    roomAreaM2: Math.round((plan.roomAreaMm2 / 1e6) * 100) / 100,
    stockTiles: plan.stockTiles,
    reservePct: plan.reserve,
    tilesAfterReserve: plan.orderQuantity,
    tilesPerCarton: plan.tilesPerCarton,
    packSource: plan.tilesPerCarton ? packSource : null,
    cartons: plan.cartonsToOrder,
    tilesToRequest: plan.tilesToOrder,
  };
}

export function orderSheetToCsv(sheet) {
  const rows = [
    ["plan_id", "product", "tile_size", "floor_area_m2", "planned_stock_tiles", "reserve_pct", "tiles_after_reserve", "tiles_per_carton", "pack_size_source", "cartons", "tiles_to_request"],
    [sheet.planId, sheet.product, sheet.size, sheet.roomAreaM2, sheet.stockTiles, sheet.reservePct, sheet.tilesAfterReserve, sheet.tilesPerCarton ?? "", sheet.packSource ?? "", sheet.cartons ?? "", sheet.tilesToRequest],
  ];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

/** Plain text for WhatsApp or email. */
export function orderSheetToText(sheet) {
  const quantity = sheet.cartons
    ? `${sheet.cartons} cartons (${sheet.tilesToRequest} tiles at ${sheet.tilesPerCarton} per carton, pack size ${sheet.packSource})`
    : `${sheet.tilesToRequest} tiles (pack size not entered, please confirm cartons)`;
  return [
    `Tile quote request (${sheet.planId})`,
    `Product: ${sheet.product}`,
    `Size: ${sheet.size}`,
    `Quantity: ${quantity}`,
    `Includes ${sheet.reservePct}% reserve over ${sheet.stockTiles} planned tiles, for ${sheet.roomAreaM2} m² of floor.`,
    "Please confirm price, stock and batch/shade before I order.",
    "Quantities are a TileLoop planning estimate.",
  ].join("\n");
}

/** A WhatsApp click-to-chat link with the text filled in. No phone number: the user picks the chat. */
export function whatsappShareUrl(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
