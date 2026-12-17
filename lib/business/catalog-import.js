import { parseCsv } from "./csv.js";
import { IMPORT_THRESHOLD_PLACEHOLDERS, PLANNER_TILE_SIDE_LIMITS_MM } from "./defaults.js";
import { compare, divide, multiply, parseDecimal, toNumber } from "./decimal.js";
import { PRICE_UNITS } from "./pricing.js";

export const CATALOG_CSV_COLUMNS = Object.freeze([
  "product_code", "brand", "collection", "name", "colour",
  "nominal_width_mm", "nominal_height_mm", "actual_width_mm", "actual_height_mm", "thickness_mm",
  "pieces_per_carton", "coverage_per_carton_m2", "surface_finish", "intended_use", "slip_rating", "mixed_format",
  "price", "price_unit", "currency", "list_price", "floor_price",
  "stock_quantity", "stock_unit", "stock_as_of", "lot_code", "shade", "lead_time_days", "minimum_order_quantity",
]);

const ALIASES = {
  code: "product_code", sku: "product_code", "product code": "product_code", "item code": "product_code",
  color: "colour", "collection name": "collection", "product name": "name", "size width mm": "nominal_width_mm",
  width_mm: "nominal_width_mm", height_mm: "nominal_height_mm", length_mm: "nominal_height_mm",
  "tiles per carton": "pieces_per_carton", "pcs per box": "pieces_per_carton", "pieces per box": "pieces_per_carton",
  "m2 per carton": "coverage_per_carton_m2", "coverage m2": "coverage_per_carton_m2",
  finish: "surface_finish", use: "intended_use", "unit price": "price", "price unit": "price_unit",
  stock: "stock_quantity", "stock date": "stock_as_of", lot: "lot_code", batch: "lot_code",
};

const normalizeHeader = (header) => {
  const key = String(header).trim().toLowerCase().replace(/[\s-]+/g, "_");
  const spaced = key.replace(/_/g, " ");
  return CATALOG_CSV_COLUMNS.includes(key) ? key : ALIASES[spaced] || ALIASES[key] || key;
};

const issue = (severity, code, field, message) => ({ severity, code, field, message });
const blank = (value) => value == null || String(value).trim() === "";
const text = (value, max = 240) => blank(value) ? null : String(value).trim().slice(0, max);

function decimalField(raw, field, issues, { positive = false, nonNegative = false } = {}) {
  if (blank(raw)) return null;
  try {
    const value = parseDecimal(String(raw).trim().replace(/,/g, ""));
    if (positive && compare(value, 0) <= 0) { issues.push(issue("blocked", `${field}-not-positive`, field, `${field} must be greater than zero.`)); return undefined; }
    if (nonNegative && compare(value, 0) < 0) { issues.push(issue("blocked", `${field}-negative`, field, `${field} cannot be negative.`)); return undefined; }
    return String(raw).trim().replace(/,/g, "");
  } catch {
    issues.push(issue("blocked", `${field}-invalid`, field, `${field} "${raw}" is not a number.`));
    return undefined;
  }
}

function integerField(raw, field, issues, { min = 1, max = 100000 } = {}) {
  if (blank(raw)) return null;
  const value = Number(String(raw).trim());
  if (!Number.isInteger(value) || value < min || value > max) {
    issues.push(issue("blocked", `${field}-invalid`, field, `${field} must be a whole number from ${min} to ${max}.`));
    return undefined;
  }
  return value;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Validate a seller's catalog CSV before anything is published (audit, "Import: Phase 1 scope").
 * Every row is reported as passed, warning or blocked, and blocked rows can never be published.
 * Thresholds are organisation settings; the defaults are placeholders, not agreed figures.
 */
export function validateCatalogCsv(csvText, { rights, thresholds = {}, currency = null } = {}) {
  const limits = { ...IMPORT_THRESHOLD_PLACEHOLDERS, ...thresholds };
  const importIssues = [];
  if (!rights?.confirmed || !String(rights.confirmedBy || "").trim() || !rights.confirmedAt) {
    importIssues.push(issue("blocked", "rights-not-confirmed", null, "The tenant must confirm it has the right to upload this data, with who confirmed and when."));
  }

  let table;
  try { table = parseCsv(csvText); } catch (error) {
    return { importIssues: [...importIssues, issue("blocked", "csv-unreadable", null, error.message)], rows: [], summary: summarize([], importIssues), publishable: false };
  }
  if (table.length < 2) {
    return { importIssues: [...importIssues, issue("blocked", "csv-empty", null, "The file needs a header row and at least one product row.")], rows: [], summary: summarize([], importIssues), publishable: false };
  }

  const headers = table[0].map(normalizeHeader);
  const unknownColumns = headers.filter((header) => !CATALOG_CSV_COLUMNS.includes(header));
  for (const header of ["product_code", "nominal_width_mm", "nominal_height_mm"]) {
    if (!headers.includes(header)) importIssues.push(issue("blocked", "column-missing", header, `The file has no ${header} column.`));
  }

  const seen = new Map();
  const rows = table.slice(1).map((cells, index) => {
    const raw = Object.fromEntries(headers.map((header, column) => [header, cells[column] ?? ""]));
    const rowNumber = index + 2;
    const issues = [];
    const code = text(raw.product_code, 100);
    if (!code) issues.push(issue("blocked", "code-missing", "product_code", "Product code is required."));
    else {
      const key = code.toUpperCase();
      if (seen.has(key)) issues.push(issue("blocked", "code-duplicate", "product_code", `Product code "${code}" also appears on row ${seen.get(key)}.`));
      else seen.set(key, rowNumber);
    }

    const nominalWidth = decimalField(raw.nominal_width_mm, "nominal_width_mm", issues, { positive: true });
    const nominalHeight = decimalField(raw.nominal_height_mm, "nominal_height_mm", issues, { positive: true });
    if (nominalWidth === null) issues.push(issue("blocked", "nominal_width_mm-missing", "nominal_width_mm", "Nominal width is required."));
    if (nominalHeight === null) issues.push(issue("blocked", "nominal_height_mm-missing", "nominal_height_mm", "Nominal height is required."));
    const actualWidth = decimalField(raw.actual_width_mm, "actual_width_mm", issues, { positive: true });
    const actualHeight = decimalField(raw.actual_height_mm, "actual_height_mm", issues, { positive: true });
    const thickness = decimalField(raw.thickness_mm, "thickness_mm", issues, { positive: true });
    if ((actualWidth == null) !== (actualHeight == null)) issues.push(issue("warning", "actual-size-partial", "actual_width_mm", "Give both actual width and height or neither; nominal size will be used."));

    const piecesPerCarton = integerField(raw.pieces_per_carton, "pieces_per_carton", issues, { min: 1, max: 1000 });
    const coverage = decimalField(raw.coverage_per_carton_m2, "coverage_per_carton_m2", issues, { positive: true });

    const price = decimalField(raw.price, "price", issues, { nonNegative: true });
    const listPrice = decimalField(raw.list_price, "list_price", issues, { nonNegative: true });
    const floorPrice = decimalField(raw.floor_price, "floor_price", issues, { nonNegative: true });
    const priceUnit = text(raw.price_unit, 10)?.toLowerCase().replace("m²", "m2").replace("sqm", "m2") ?? null;
    const rowCurrency = text(raw.currency, 3)?.toUpperCase() ?? null;
    if (price != null && price !== undefined) {
      if (!rowCurrency && !currency) issues.push(issue("blocked", "currency-missing", "currency", "A price needs a currency."));
      if (!PRICE_UNITS.includes(priceUnit)) issues.push(issue("blocked", "price-unit-invalid", "price_unit", `Price unit must be one of ${PRICE_UNITS.join(", ")}.`));
      if (rowCurrency && !/^[A-Z]{3}$/.test(rowCurrency)) issues.push(issue("blocked", "currency-invalid", "currency", "Currency must be a three-letter code."));
    }
    if (floorPrice != null && price != null && compare(floorPrice, price) > 0) issues.push(issue("warning", "floor-above-price", "floor_price", "The floor price is higher than the selling price."));
    if (listPrice != null && price != null && compare(listPrice, price) < 0) issues.push(issue("warning", "list-below-price", "list_price", "The list price is lower than the selling price."));

    const stockQuantity = decimalField(raw.stock_quantity, "stock_quantity", issues, { nonNegative: true });
    const stockUnit = text(raw.stock_unit, 10)?.toLowerCase() ?? null;
    const stockAsOf = text(raw.stock_as_of, 40);
    if (stockQuantity != null) {
      if (!stockAsOf || !Number.isFinite(Date.parse(stockAsOf))) issues.push(issue("blocked", "stock-date-missing", "stock_as_of", "Stock needs an \"as of\" date."));
      if (!["tiles", "cartons", "m2"].includes(stockUnit)) issues.push(issue("blocked", "stock-unit-invalid", "stock_unit", "Stock unit must be tiles, cartons or m2."));
    }
    const leadTime = integerField(raw.lead_time_days, "lead_time_days", issues, { min: 0, max: 365 });
    const minimumOrder = decimalField(raw.minimum_order_quantity, "minimum_order_quantity", issues, { positive: true });

    const mixedFormat = /^(yes|y|true|1)$/i.test(String(raw.mixed_format || "").trim());
    if (mixedFormat) issues.push(issue("warning", "mixed-format", "mixed_format", "Mixed-format cartons are not supported in Phase 1; this product is flagged and cannot be planned."));

    // Size range and carton cross-check use actual size when present.
    const widthForChecks = actualWidth ?? nominalWidth;
    const heightForChecks = actualHeight ?? nominalHeight;
    let cartonOutput = false;
    if (widthForChecks && heightForChecks) {
      const { min, max } = PLANNER_TILE_SIDE_LIMITS_MM;
      const sides = [Number(widthForChecks), Number(heightForChecks)];
      if (sides.some((side) => side < min || side > max)) {
        issues.push(issue("warning", "size-outside-planner-range", "nominal_width_mm", `The planner accepts tile sides from ${min} to ${max} mm, so this product cannot be planned.`));
      }
      if (piecesPerCarton == null) {
        if (!mixedFormat) issues.push(issue("warning", "carton-output-blocked", "pieces_per_carton", "Pieces per carton is missing: tiles only, no cartons, excluded from cost ranking."));
      } else if (coverage == null) {
        issues.push(issue("warning", "carton-output-blocked", "coverage_per_carton_m2", "Coverage per carton is missing, so it cannot be cross-checked: carton output is blocked."));
      } else {
        const expected = multiply(BigInt(piecesPerCarton), parseDecimal(widthForChecks), parseDecimal(heightForChecks), { numerator: 1n, denominator: 1_000_000n });
        const differencePercent = Math.abs(toNumber(divide(parseDecimal(coverage), expected)) - 1) * 100;
        if (differencePercent > limits.coverageTolerancePercent) {
          issues.push(issue("warning", "carton-output-blocked", "coverage_per_carton_m2", `Stated coverage differs from pieces × tile area by ${differencePercent.toFixed(1)}%, above the ${limits.coverageTolerancePercent}% tolerance: carton output is blocked until corrected.`));
        } else cartonOutput = !mixedFormat;
      }
    }
    if (price != null && (priceUnit === "carton") && !cartonOutput && piecesPerCarton == null) {
      issues.push(issue("blocked", "price-unit-needs-carton-data", "pieces_per_carton", "A per-carton price needs pieces per carton."));
    }
    if (price != null && priceUnit === "m2" && !cartonOutput && coverage == null && !(widthForChecks && heightForChecks)) {
      issues.push(issue("blocked", "price-unit-needs-area", "price_unit", "A per-m² price needs tile dimensions or carton coverage."));
    }
    if (blank(raw.surface_finish) || blank(raw.intended_use)) issues.push(issue("warning", "finish-or-use-missing", "surface_finish", "Finish or intended use is not stated; filters on it will not apply to this product."));
    if (actualWidth == null && actualHeight == null && nominalWidth && nominalHeight) issues.push(issue("warning", "nominal-size-only", "actual_width_mm", "Only nominal size is known; the planner will say it is using nominal size."));

    const status = issues.some((entry) => entry.severity === "blocked") ? "blocked" : issues.length ? "warning" : "passed";
    return {
      rowNumber,
      status,
      issues,
      cartonOutput,
      spec: {
        productCode: code, brand: text(raw.brand, 120), collection: text(raw.collection, 120), name: text(raw.name), colour: text(raw.colour, 80),
        nominalWidthMm: nominalWidth ?? null, nominalHeightMm: nominalHeight ?? null, actualWidthMm: actualWidth ?? null, actualHeightMm: actualHeight ?? null,
        thicknessMm: thickness ?? null, piecesPerCarton: piecesPerCarton ?? null, coveragePerCartonM2: coverage ?? null,
        surfaceFinish: text(raw.surface_finish, 80), intendedUse: text(raw.intended_use, 120), slipRating: text(raw.slip_rating, 40), mixedFormatCarton: mixedFormat,
      },
      listing: {
        price: price ?? null, priceUnit: price != null ? priceUnit : null, currency: price != null ? (rowCurrency || currency) : null,
        listPrice: listPrice ?? null, floorPrice: floorPrice ?? null,
        stockQuantity: stockQuantity ?? null, stockUnit: stockQuantity != null ? stockUnit : null, stockAsOf: stockQuantity != null ? stockAsOf : null,
        lotCode: text(raw.lot_code, 80), shade: text(raw.shade, 80), leadTimeDays: leadTime ?? null, minimumOrderQuantity: minimumOrder ?? null,
      },
    };
  });

  // Price far from others in the same collection (placeholder ratio, needs three or more comparable rows).
  const byCollection = new Map();
  for (const row of rows) {
    if (row.listing.price == null || !row.spec.collection || row.status === "blocked") continue;
    const key = `${row.spec.brand}|${row.spec.collection}|${row.listing.priceUnit}`;
    byCollection.set(key, [...(byCollection.get(key) || []), row]);
  }
  for (const group of byCollection.values()) {
    if (group.length < 3) continue;
    const mid = median(group.map((row) => Number(row.listing.price)));
    for (const row of group) {
      const price = Number(row.listing.price);
      if (mid > 0 && (price > mid * limits.priceOutlierRatio || price < mid / limits.priceOutlierRatio)) {
        row.issues.push(issue("warning", "price-outlier", "price", `Price is far from the collection's typical price (more than ${limits.priceOutlierRatio}× either way). Check for a typing error.`));
        if (row.status === "passed") row.status = "warning";
      }
    }
  }

  const publishable = importIssues.every((entry) => entry.severity !== "blocked") && rows.length > 0;
  return { columns: headers, unknownColumns, importIssues, rows, summary: summarize(rows, importIssues), publishable, thresholds: limits };
}

function summarize(rows, importIssues) {
  const count = (status) => rows.filter((row) => row.status === status).length;
  return { total: rows.length, passed: count("passed"), warning: count("warning"), blocked: count("blocked"), importBlocked: importIssues.some((entry) => entry.severity === "blocked") };
}

/** Rows that may be published: never a blocked row, and never anything when the import itself is blocked. */
export function publishableRows(result) {
  if (!result.publishable) return [];
  return result.rows.filter((row) => row.status !== "blocked");
}
