import { prepareQuote } from "./quote-input.js";

/**
 * Staff-only comparison of catalog tiles for ONE room. It answers "which of my products fits this room best":
 *   - lowest cost: the quote total for this room with that tile
 *   - least surplus: purchased tiles minus the tiles the layout needs (carton rounding plus reserve)
 * It does not rank by look, use-area or slip rating: those facts are not in the catalog yet, and nothing is guessed.
 * The customer never sees this table; only the tile the seller picks goes into the quote.
 */
export function compareTilesForRoom({ room, products, settings = {}, assumptions = {}, limit = 40 }) {
  const rows = [];
  for (const product of Object.values(products).slice(0, limit)) {
    const result = prepareQuote({
      input: { rooms: [{ name: room.name || "Room", widthM: room.widthM, lengthM: room.lengthM, productId: product.id }], assumptions },
      products, settings,
    });
    if (!result.ok) continue;
    const line = result.quote.customer.lines[0];
    rows.push({
      productId: product.id, name: product.name, code: product.code,
      totalMinor: result.quote.customer.totalMinor,
      purchasedTiles: line.basis.tiles,
      cartons: line.basis.cartons,
      surplusTiles: line.basis.tiles - line.quantity.stockTiles,
      surplusShare: line.basis.tiles ? (line.basis.tiles - line.quantity.stockTiles) / line.basis.tiles : null,
    });
  }
  const by = (key) => [...rows].sort((a, b) => a[key] - b[key] || a.totalMinor - b.totalMinor);
  return { lowestCost: by("totalMinor").slice(0, 5), leastSurplus: by("surplusTiles").slice(0, 5), considered: rows.length };
}
