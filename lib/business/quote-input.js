import { buildQuote } from "./quote-builder.js";
import { productTileSizeMm } from "./room-plan.js";
import { planJob, recommendSpareTiles } from "../job/job-plan.js";
import { validateRoomGeometry, roomGeometryBounds } from "../geometry/room.js";
import { snapshotJob, customerJobView } from "../job/snapshot.js";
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
export function prepareQuote({ input, products, settings = {}, strategy = null, compare = true, isCancelled = () => false, onProgress = () => {} }) {
  const errors = [];
  const assumptions = input.assumptions || {};
  const reservePercent = String(assumptions.reservePercent ?? settings.reserve_percent ?? QUICK_PLAN_DEFAULTS.reserve);
  if (!Array.isArray(input.rooms) || input.rooms.length === 0) return { ok: false, errors: ["Add at least one room."] };
  const chosen = strategy || input.strategy || "balanced";

  const jobRooms = [];
  input.rooms.forEach((room, index) => {
    const name = String(room.name || "").trim() || `Room ${index + 1}`;
    const product = products[room.productId];
    if (!product) { errors.push(`${name}: choose a tile.`); return; }
    if (room.geometry) {
      const problem = validateRoomGeometry(room.geometry);
      if (problem) { errors.push(`${name}: ${problem}`); return; }
      const bounds = roomGeometryBounds(room.geometry);
      jobRooms.push({ id: String(room.id || `room-${index + 1}`), name, widthMm: Math.round(bounds.widthMm), lengthMm: Math.round(bounds.lengthMm), geometry: room.geometry, productId: room.productId });
      return;
    }
    const width = Number(room.widthM);
    const length = Number(room.lengthM);
    if (!(width > 0) || !(length > 0)) { errors.push(`${name}: Enter the room width and length in metres.`); return; }
    jobRooms.push({ id: String(room.id || `room-${index + 1}`), name, widthMm: Math.round(width * 1000), lengthMm: Math.round(length * 1000), productId: room.productId });
  });
  const adjustments = {};
  const spareInput = {};
  for (const [productId, adjustment] of Object.entries(input.adjustments || {})) {
    const entry = {};
    if (adjustment.priceOverride?.price !== undefined && String(adjustment.priceOverride.price).trim() !== "") entry.priceOverride = { price: String(adjustment.priceOverride.price).trim(), reason: adjustment.priceOverride.reason || "" };
    const discount = normaliseDiscount(adjustment.discount, `${products[productId]?.name || "Line"} discount`, errors);
    if (discount) entry.discount = discount;
    if (entry.priceOverride || entry.discount) adjustments[productId] = entry;
    if (adjustment.spareTiles !== undefined && String(adjustment.spareTiles).trim() !== "") {
      const n = Number(adjustment.spareTiles);
      if (!Number.isInteger(n) || n < 0 || n > 10000) errors.push(`${products[productId]?.name || "Tile"}: repair spares must be a whole number of tiles, 0 or more.`);
      else spareInput[productId] = n;
    }
  }
  const quoteDiscount = normaliseDiscount(input.quoteDiscount, "Quote discount", errors);
  const deliveryMinor = parseMoneyInput(input.deliveryAmount, "Delivery", errors);
  if (errors.length) return { ok: false, errors };

  const tax = settings.tax_rate_percent == null ? null : { ratePercent: String(settings.tax_rate_percent), pricesIncludeTax: Boolean(settings.prices_include_tax) };
  const jobProducts = Object.fromEntries(Object.entries(products).map(([id, product]) => { const size = productTileSizeMm(product); return [id, { widthMm: size.widthMm, heightMm: size.heightMm, name: product.name, code: product.code }]; }));
  const jobAssumptions = { pattern: assumptions.pattern || QUICK_PLAN_DEFAULTS.pattern, groutMm: Number(assumptions.groutMm ?? QUICK_PLAN_DEFAULTS.grout), kerfMm: Number(assumptions.kerfMm ?? QUICK_PLAN_DEFAULTS.kerf), orientation: assumptions.orientation || "standard" };

  // One whole-job calculation and one pricing per strategy. The chosen one becomes the quote.
  const priceStrategy = (id) => {
    const job = planJob({ rooms: jobRooms, products: jobProducts, assumptions: jobAssumptions, strategy: id, isCancelled, onRoomPlanned: (done, total) => onProgress({ strategy: id, done, total }) });
    if (!job.ok) return { ok: false, errors: job.errors, cancelled: job.cancelled };
    const spares = {};
    for (const group of job.groups) spares[group.productId] = spareInput[group.productId] ?? recommendSpareTiles(group.requiredTiles);
    try {
      const quote = buildQuote({
        rooms: job.rooms.map((room) => ({ name: room.name, productId: room.productId, stockTiles: room.purchasedForRoom })),
        products, reservePercent, spares, adjustments, quoteDiscount, delivery: deliveryMinor ? { amountMinor: deliveryMinor } : null, tax,
      });
      return { ok: true, job, quote, spares };
    } catch (error) {
      return { ok: false, errors: [error.message] };
    }
  };
  const selected = priceStrategy(chosen);
  if (!selected.ok) return { ok: false, errors: selected.errors, cancelled: selected.cancelled };
  const comparison = {};
  const previews = {};
  for (const id of compare ? ["balanced", "minimum"] : [chosen]) {
    const result = id === chosen ? selected : priceStrategy(id);
    if (!result.ok) return { ok: false, errors: result.errors, cancelled: result.cancelled };
    comparison[id] = {
      strategy: id,
      requiredTiles: result.job.groups.reduce((sum, g) => sum + g.requiredTiles, 0),
      independentTiles: result.job.groups.reduce((sum, g) => sum + g.independentTiles, 0),
      areaLowerBoundTiles: result.job.groups.reduce((sum, g) => sum + g.areaLowerBoundTiles, 0),
      cutPieces: result.job.rooms.reduce((sum, r) => sum + r.cutPieces, 0),
      smallestCutMm: result.job.rooms.reduce((min, r) => (r.smallestCutMm == null ? min : Math.min(min, r.smallestCutMm)), Infinity),
      reusableOffcuts: result.job.groups.reduce((sum, g) => sum + g.pool.offcuts.filter((o) => o.status === "remaining").length, 0),
      cutsReusedFromOffcuts: result.job.groups.reduce((sum, g) => sum + g.pool.reuses.length, 0),
      purchasedTiles: result.quote.customer.lines.reduce((sum, l) => sum + l.basis.tiles, 0),
      cartons: result.quote.customer.lines.reduce((sum, l) => sum + (l.basis.cartons || 0), 0),
      materialSubtotalMinor: result.quote.customer.subtotalMinor,
      totalMinor: result.quote.customer.totalMinor,
      surplusTiles: result.quote.customer.lines.reduce((sum, l) => sum + (l.basis.tiles - l.quantity.stockTiles), 0),
    };
    if (!Number.isFinite(comparison[id].smallestCutMm)) comparison[id].smallestCutMm = null;
    previews[id] = customerJobView(snapshotJob(result.job), {}).rooms;
  }

  const { quote, job, spares } = selected;
  const snapshot = snapshotJob(job);
  quote.plan.assumptions = jobAssumptions;
  quote.plan.rooms = quote.plan.rooms.map((room, i) => ({ ...room, widthM: String(job.rooms[i].widthMm / 1000), lengthM: String(job.rooms[i].lengthMm / 1000), ...(input.rooms[i].geometry ? { geometry: input.rooms[i].geometry } : {}) }));
  quote.plan.spares = spares;
  quote.plan.strategy = chosen;
  quote.plan.comparison = comparison;
  quote.plan.job = snapshot;
  // Customers see the drawn layout, the quantities and both options' headline numbers, nothing about the seller's cost side.
  quote.customer.job = customerJobView(snapshot, { comparison });
  return { ok: true, quote, rooms: job.rooms.map(({ name, areaM2, productId }) => ({ name, areaM2, productId })), job, comparison, previews };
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
