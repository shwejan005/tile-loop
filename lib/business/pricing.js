import { add, ceilDiv, compare, divide, multiply, parseDecimal, roundHalfUp } from "./decimal.js";
import { percentOfMinor } from "./money.js";

export const PRICE_UNITS = Object.freeze(["tile", "carton", "m2"]);

const MM2_PER_M2 = 1_000_000n;

function requirePriceUnit(unit) {
  if (!PRICE_UNITS.includes(unit)) throw new RangeError(`Price unit must be one of ${PRICE_UNITS.join(", ")}.`);
}

/**
 * The quantity a customer pays for. It is purchased quantity, never installed floor area:
 * whole cartons when carton data exists and the seller sells full cartons only, otherwise tiles.
 */
export function quantityBasis({ tiles, tilesPerCarton, sellsFullCartonsOnly = true, minimumIncrementTiles = null }) {
  const needed = BigInt(tiles);
  if (needed < 0n) throw new RangeError("Tiles cannot be negative.");
  const perCarton = tilesPerCarton ? BigInt(tilesPerCarton) : null;
  if (perCarton && sellsFullCartonsOnly) {
    const cartons = ceilDiv(needed, perCarton);
    return { unit: "carton", cartons: Number(cartons), tiles: Number(cartons * perCarton), requestedTiles: Number(needed) };
  }
  let sold = needed;
  if (minimumIncrementTiles) {
    const step = BigInt(minimumIncrementTiles);
    sold = ceilDiv(needed, step) * step;
  }
  return { unit: "tile", cartons: null, tiles: Number(sold), requestedTiles: Number(needed) };
}

/**
 * Line subtotal in minor units, rounded half up exactly once. Unit prices are never rounded.
 *   per carton: cartons × price          per tile: tiles × price
 *   per m²: cartons × coverage × price (stated coverage), or tiles × tile area × price for loose tiles
 * Returns { ok: false, reason } when a quantity cannot be priced from the data available.
 */
export function lineSubtotal({ price, priceUnit }, basis, { coveragePerCartonM2 = null, tileAreaMm2 = null, tilesPerCarton = null } = {}, exponent = 2) {
  requirePriceUnit(priceUnit);
  const unitPrice = parseDecimal(price);
  if (unitPrice.numerator < 0n) throw new RangeError("A price cannot be negative.");
  const scale = { numerator: 10n ** BigInt(exponent), denominator: 1n };
  let amount;

  if (basis.unit === "carton") {
    if (priceUnit === "carton") amount = multiply(BigInt(basis.cartons), unitPrice);
    else if (priceUnit === "tile") {
      if (!tilesPerCarton) return { ok: false, reason: "pieces-per-carton-missing" };
      amount = multiply(BigInt(basis.cartons), BigInt(tilesPerCarton), unitPrice);
    } else {
      if (!coveragePerCartonM2) return { ok: false, reason: "carton-coverage-missing" };
      amount = multiply(BigInt(basis.cartons), parseDecimal(coveragePerCartonM2), unitPrice);
    }
  } else if (priceUnit === "tile") {
    amount = multiply(BigInt(basis.tiles), unitPrice);
  } else if (priceUnit === "carton") {
    if (!tilesPerCarton) return { ok: false, reason: "pieces-per-carton-missing" };
    amount = multiply(divide(BigInt(basis.tiles), BigInt(tilesPerCarton)), unitPrice);
  } else {
    if (!tileAreaMm2) return { ok: false, reason: "tile-area-missing" };
    amount = multiply(BigInt(basis.tiles), divide(parseDecimal(tileAreaMm2), MM2_PER_M2), unitPrice);
  }
  return { ok: true, minor: Number(roundHalfUp(multiply(amount, scale))) };
}

function checkDiscount(discount, base, label) {
  if (!discount) return 0;
  if (!["percent", "fixed"].includes(discount.kind)) throw new RangeError(`${label}: a discount is a percent or a fixed amount.`);
  if (!String(discount.reason || "").trim()) throw new RangeError(`${label}: a discount needs a reason.`);
  if (discount.kind === "percent") {
    if (compare(discount.value, 0) < 0 || compare(discount.value, 100) > 0) throw new RangeError(`${label}: a percent discount is between 0 and 100.`);
    return percentOfMinor(base, discount.value);
  }
  if (!Number.isSafeInteger(discount.valueMinor) || discount.valueMinor < 0) throw new RangeError(`${label}: a fixed discount is a non-negative amount in minor units.`);
  if (discount.valueMinor > base) throw new RangeError(`${label}: a discount cannot exceed what it applies to.`);
  return discount.valueMinor;
}

/**
 * Charges are applied in a fixed order: line subtotals, then discounts, then delivery, then tax.
 * TileLoop does not work out tax rules for any jurisdiction: the seller enters a rate and whether prices include it.
 * A Phase 1 quote is not a tax invoice.
 */
export function computeQuote({ lines, quoteDiscount = null, delivery = null, tax = null }) {
  if (!Array.isArray(lines) || lines.length === 0) throw new RangeError("A quote needs at least one line.");
  const computed = lines.map((line, index) => {
    const label = `Line ${index + 1}`;
    if (!Number.isSafeInteger(line.subtotalMinor) || line.subtotalMinor < 0) throw new RangeError(`${label}: subtotal must be a non-negative amount in minor units.`);
    const discountMinor = checkDiscount(line.discount, line.subtotalMinor, label);
    const totalMinor = line.subtotalMinor - discountMinor;
    const belowFloor = Number.isSafeInteger(line.floorSubtotalMinor) && totalMinor < line.floorSubtotalMinor;
    return { ...line, discountMinor, totalMinor, belowFloor };
  });

  const subtotalMinor = computed.reduce((sum, line) => sum + line.subtotalMinor, 0);
  const lineDiscountsMinor = computed.reduce((sum, line) => sum + line.discountMinor, 0);
  const afterLineDiscounts = subtotalMinor - lineDiscountsMinor;
  const quoteDiscountMinor = checkDiscount(quoteDiscount, afterLineDiscounts, "Quote discount");
  const deliveryMinor = delivery?.amountMinor ?? 0;
  if (!Number.isSafeInteger(deliveryMinor) || deliveryMinor < 0) throw new RangeError("Delivery is a non-negative amount in minor units.");
  const beforeTax = afterLineDiscounts - quoteDiscountMinor + deliveryMinor;

  let taxMinor = 0;
  let totalMinor = beforeTax;
  const pricesIncludeTax = Boolean(tax?.pricesIncludeTax);
  if (tax && tax.ratePercent != null) {
    if (compare(tax.ratePercent, 0) < 0 || compare(tax.ratePercent, 100) > 0) throw new RangeError("Tax rate is a percent between 0 and 100.");
    if (pricesIncludeTax) {
      taxMinor = Number(roundHalfUp(multiply(BigInt(beforeTax), divide(parseDecimal(tax.ratePercent), add(100n, parseDecimal(tax.ratePercent))))));
    } else {
      taxMinor = percentOfMinor(beforeTax, tax.ratePercent);
      totalMinor = beforeTax + taxMinor;
    }
  }

  const floorTotals = computed.every((line) => Number.isSafeInteger(line.floorSubtotalMinor))
    ? computed.reduce((sum, line) => sum + line.floorSubtotalMinor, 0)
    : null;
  const quoteBelowFloor = floorTotals != null && afterLineDiscounts - quoteDiscountMinor < floorTotals;

  return {
    lines: computed,
    subtotalMinor,
    lineDiscountsMinor,
    quoteDiscountMinor,
    deliveryMinor,
    taxMinor,
    pricesIncludeTax,
    totalMinor,
    belowFloor: computed.some((line) => line.belowFloor) || quoteBelowFloor,
  };
}

/** Customer-safe copy of a computed quote: internal floor figures and warnings are removed. */
export function toCustomerQuote(quote) {
  const { lines, belowFloor: _belowFloor, ...totals } = quote;
  return {
    ...totals,
    lines: lines.map((line) => {
      const { floorSubtotalMinor: _floor, belowFloor: _lineBelow, ...customerLine } = line;
      return customerLine;
    }),
  };
}
