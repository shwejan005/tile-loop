import { parseCsv } from "./csv.js";
import { parseDecimal, compare } from "./decimal.js";
import { STOCK_STALE_DAYS } from "./defaults.js";

export const STOCK_UNITS = Object.freeze(["cartons", "tiles", "m2"]);
export const STOCK_CSV_COLUMNS = Object.freeze(["product_code", "lot_code", "shade", "quantity", "unit", "low_stock_threshold", "as_of"]);

/** Flags for one stock row: low (at or under its threshold) and stale (not confirmed recently). */
export function stockStatus(entry, now = new Date(), staleDays = STOCK_STALE_DAYS) {
  const ageDays = (new Date(now) - new Date(entry.as_of)) / 86_400_000;
  const low = entry.low_stock_threshold != null && Number(entry.quantity) <= Number(entry.low_stock_threshold);
  return { low, stale: ageDays > staleDays, ageDays: Math.max(0, Math.floor(ageDays)) };
}

/**
 * Validate a stock CSV against the organisation's products. Returns { rows, errors }: every row is checked and nothing is
 * applied if any row is wrong, so a half-applied update cannot leave stock in an unknown state.
 */
export function parseStockCsv(text, productsByCode, now = new Date()) {
  let table;
  try { table = parseCsv(text); } catch (error) { return { rows: [], errors: [error.message] }; }
  const [header = [], ...body] = table;
  const columns = header.map((name) => String(name).trim().toLowerCase());
  const missing = ["product_code", "quantity", "unit"].filter((name) => !columns.includes(name));
  if (missing.length) return { rows: [], errors: [`Missing column: ${missing.join(", ")}.`] };
  const rows = [];
  const errors = [];
  body.filter((cells) => cells.some((cell) => String(cell).trim() !== "")).forEach((cells, index) => {
    const row = Object.fromEntries(columns.map((name, i) => [name, String(cells[i] ?? "").trim()]));
    const line = index + 2;
    const product = productsByCode.get(row.product_code);
    if (!product) { errors.push(`Row ${line}: product ${row.product_code || "(blank)"} is not in your catalog.`); return; }
    if (!STOCK_UNITS.includes(row.unit)) { errors.push(`Row ${line}: unit must be cartons, tiles or m2.`); return; }
    let quantity; let threshold = null;
    try {
      quantity = parseDecimal(row.quantity);
      if (compare(row.quantity, 0) < 0) throw new RangeError("negative");
      if (row.low_stock_threshold) { threshold = row.low_stock_threshold; parseDecimal(threshold); if (compare(threshold, 0) < 0) throw new RangeError("negative"); }
    } catch { errors.push(`Row ${line}: quantity and low-stock level must be numbers of zero or more.`); return; }
    void quantity;
    let asOf = now.toISOString();
    if (row.as_of) {
      const parsed = new Date(row.as_of);
      if (Number.isNaN(parsed.getTime()) || parsed > new Date(now.getTime() + 86_400_000)) { errors.push(`Row ${line}: as_of must be a real date that is not in the future.`); return; }
      asOf = parsed.toISOString();
    }
    rows.push({ productId: product.id, lotCode: row.lot_code, shade: row.shade || null, quantity: row.quantity, unit: row.unit, lowThreshold: threshold, asOf });
  });
  if (!rows.length && !errors.length) errors.push("The file has no stock rows.");
  return { rows, errors };
}
