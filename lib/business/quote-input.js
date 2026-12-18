import { buildQuote } from "./quote-builder.js";
import { planRoomStockTiles } from "./room-plan.js";
import { toMinor } from "./money.js";
import { QUICK_PLAN_DEFAULTS } from "./defaults.js";

/** Catalog rows (as the data layer returns them) to the shape the quote builder prices from. */
export function toBuilderProducts(rows) {
  const products = {};
  for (const row of rows) {
    const listing = row.listing;
    if (!listing || listing.active === false || listing.price == null) continue;
    const floor = Array.isArray(listing.floor) ? listing.floor[0] : listing.floor;
    products[row.id] = {
      id: row.id,
      code: row.product_code,
      name: [row.brand, row.name || row.product_code].filter(Boolean).join(" "),
      nominalWidthMm: String(row.nominal_width_mm),
      nominalHeightMm: String(row.nominal_height_mm),
      actualWidthMm: row.actual_width_mm == null ? null : String(row.actual_width_mm),
      actualHeightMm: row.actual_height_mm == null ? null : String(row.actual_height_mm),
      tileAreaMm2: Number(row.actual_width_mm || row.nominal_width_mm) * Number(row.actual_height_mm || row.nominal_height_mm),
      tilesPerCarton: row.carton_output_enabled && row.pieces_per_carton ? Number(row.pieces_per_carton) : null,
      coveragePerCartonM2: row.carton_output_enabled && row.coverage_per_carton_m2 != null ? String(row.coverage_per_carton_m2) : null,
      price: String(listing.price),
      priceUnit: listing.price_unit,
      floorPrice: floor?.floor_price == null ? null : String(floor.floor_price),
      sellsFullCartonsOnly: true,
    };
  }
  return products;
}

function parseMoneyInput(text, label, errors) {
  if (text == null || String(text).trim() === "") return 0;
  try {
    const minor = toMinor(String(text).trim());
    if (minor < 0) throw new RangeError("negative");
    return minor;
  } catch {
    errors.push(`${label} must be an amount like 150 or 150.50.`);
    return 0;
  }
}

/**
 * One path from what the seller typed to a priced quote, used by the browser preview and again by the server
 * before anything is saved. Prices always come from `products`, never from the input.
 * input: { rooms:[{name,widthM,lengthM,productId}], assumptions:{pattern,groutMm,kerfMm,reservePercent},
 *          adjustments:{[productId]:{priceOverride:{price,reason},discount:{kind,value,reason}}},
 *          quoteDiscount:{kind,value,reason}, deliveryAmount }
 */
export function prepareQuote({ input, products, settings = {} }) {
  const errors = [];
  const rooms = [];
  const assumptions = input.assumptions || {};
  const reservePercent = String(assumptions.reservePercent ?? settings.reserve_percent ?? QUICK_PLAN_DEFAULTS.reserve);
  if (!Array.isArray(input.rooms) || input.rooms.length === 0) return { ok: false, errors: ["Add at least one room."] };

  input.rooms.forEach((room, index) => {
    const name = String(room.name || "").trim() || `Room ${index + 1}`;
    const product = products[room.productId];
    if (!product) { errors.push(`${name}: choose a tile.`); return; }
    const planned = planRoomStockTiles({ widthM: room.widthM, lengthM: room.lengthM, product, assumptions });
    if (!planned.ok) { errors.push(`${name}: ${planned.error}`); return; }
    rooms.push({ name, productId: room.productId, stockTiles: planned.stockTiles, areaM2: planned.areaM2 });
  });

  const adjustments = {};
  for (const [productId, adjustment] of Object.entries(input.adjustments || {})) {
    const entry = {};
    if (adjustment.priceOverride?.price !== undefined && String(adjustment.priceOverride.price).trim() !== "") entry.priceOverride = { price: String(adjustment.priceOverride.price).trim(), reason: adjustment.priceOverride.reason || "" };
    const discount = normaliseDiscount(adjustment.discount, `${products[productId]?.name || "Line"} discount`, errors);
    if (discount) entry.discount = discount;
    if (entry.priceOverride || entry.discount) adjustments[productId] = entry;
  }
  const quoteDiscount = normaliseDiscount(input.quoteDiscount, "Quote discount", errors);
  const deliveryMinor = parseMoneyInput(input.deliveryAmount, "Delivery", errors);
  if (errors.length) return { ok: false, errors };

  const tax = settings.tax_rate_percent == null ? null : { ratePercent: String(settings.tax_rate_percent), pricesIncludeTax: Boolean(settings.prices_include_tax) };
  try {
    const quote = buildQuote({
      rooms, products, reservePercent, adjustments, quoteDiscount,
      delivery: deliveryMinor ? { amountMinor: deliveryMinor } : null, tax,
    });
    quote.plan.assumptions = { pattern: assumptions.pattern || QUICK_PLAN_DEFAULTS.pattern, groutMm: Number(assumptions.groutMm ?? QUICK_PLAN_DEFAULTS.grout), kerfMm: Number(assumptions.kerfMm ?? QUICK_PLAN_DEFAULTS.kerf) };
    quote.plan.rooms = quote.plan.rooms.map((room, i) => ({ ...room, widthM: String(input.rooms[i].widthM), lengthM: String(input.rooms[i].lengthM) }));
    return { ok: true, quote, rooms };
  } catch (error) {
    return { ok: false, errors: [error.message] };
  }
}

function normaliseDiscount(discount, label, errors) {
  if (!discount || discount.value === undefined || String(discount.value).trim() === "") return null;
  const reason = String(discount.reason || "").trim();
  if (!reason) { errors.push(`${label} needs a reason.`); return null; }
  if (discount.kind === "fixed") {
    const valueMinor = parseMoneyInput(discount.value, label, errors);
    return { kind: "fixed", valueMinor, reason };
  }
  return { kind: "percent", value: String(discount.value).trim(), reason };
}
