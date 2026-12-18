import { createHash } from "node:crypto";
import { projectQuantity } from "./quantities.js";
import { quantityBasis, lineSubtotal, computeQuote, toCustomerQuote } from "./pricing.js";
import { parseDecimal } from "./decimal.js";

/**
 * Assemble a quote from rooms and catalog products. Pure and deterministic: the server action
 * calls this with prices read from the database, never with prices the browser sent.
 *
 * rooms:    [{ name, productId, stockTiles }]  stockTiles comes from the planner for that room
 * products: { [productId]: { code, name, tilesPerCarton, coveragePerCartonM2, tileAreaMm2,
 *                            price, priceUnit, floorPrice, sellsFullCartonsOnly } }
 * Quantities are aggregated once per product (reserve applied once, cartons rounded once),
 * then priced from purchased cartons, never from floor area.
 */
export function buildQuote({ rooms, products, reservePercent, adjustments = {}, quoteDiscount = null, delivery = null, tax = null, exponent = 2 }) {
  if (!Array.isArray(rooms) || rooms.length === 0) throw new RangeError("Add at least one room.");
  const byProduct = new Map();
  for (const room of rooms) {
    const product = products[room.productId];
    if (!product) throw new RangeError(`Room "${room.name}" uses a product that is not in the catalog.`);
    if (!byProduct.has(room.productId)) byProduct.set(room.productId, []);
    byProduct.get(room.productId).push(room);
  }

  const lines = [];
  const internalLines = [];
  for (const [productId, productRooms] of byProduct) {
    const product = products[productId];
    const adjustment = adjustments[productId] || {};
    const quantity = projectQuantity({ stockTilesBySurface: productRooms.map((room) => room.stockTiles), reservePercent, tilesPerCarton: product.tilesPerCarton || null });
    const basis = quantityBasis({ tiles: quantity.tilesAfterReserve, tilesPerCarton: product.tilesPerCarton, sellsFullCartonsOnly: product.sellsFullCartonsOnly !== false });
    let price = product.price;
    let priceUnit = product.priceUnit;
    let priceOverride = null;
    if (adjustment.priceOverride) {
      if (!String(adjustment.priceOverride.reason || "").trim()) throw new RangeError(`${product.name}: a price change needs a reason.`);
      price = adjustment.priceOverride.price;
      priceOverride = { from: product.price, to: price, reason: adjustment.priceOverride.reason };
    }
    const geometry = { coveragePerCartonM2: product.coveragePerCartonM2, tileAreaMm2: product.tileAreaMm2, tilesPerCarton: product.tilesPerCarton };
    const sub = lineSubtotal({ price, priceUnit }, basis, geometry, exponent);
    if (!sub.ok) throw new RangeError(`${product.name}: cannot be priced (${sub.reason}).`);
    const floor = product.floorPrice == null ? null : lineSubtotal({ price: product.floorPrice, priceUnit }, basis, geometry, exponent);
    lines.push({
      productId, code: product.code, name: product.name, quantity, basis, priceUnit, unitPrice: String(price),
      rooms: productRooms.map((room) => room.name), subtotalMinor: sub.minor,
      discount: adjustment.discount || null,
      floorSubtotalMinor: floor?.ok ? floor.minor : null,
    });
    internalLines.push({ productId, floorPrice: product.floorPrice ?? null, priceOverride });
  }

  const quote = computeQuote({ lines, quoteDiscount, delivery, tax });
  const customer = toCustomerQuote(quote);
  // Customer lines carry the product and quantity, never the floor price or override history.
  const plan = {
    reservePercent: String(reservePercent),
    rooms: rooms.map((room) => ({ name: room.name, productId: room.productId, stockTiles: room.stockTiles })),
    products: Object.fromEntries([...byProduct.keys()].map((id) => [id, { code: products[id].code, tilesPerCarton: products[id].tilesPerCarton ?? null }])),
  };
  return {
    customer,
    internal: { belowFloor: quote.belowFloor, lines: internalLines },
    plan,
    planHash: hashPlan(plan),
  };
}

/** Stable hash of the plan inputs: a changed room or product gives a new hash. */
export function hashPlan(plan) {
  return createHash("sha256").update(canonicalJson(plan)).digest("hex");
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** A price the seller typed, as a decimal string, for an override. Validates only. */
export function parsePriceInput(text) {
  const value = parseDecimal(String(text).trim());
  if (value.numerator < 0n) throw new RangeError("A price cannot be negative.");
  return String(text).trim();
}
