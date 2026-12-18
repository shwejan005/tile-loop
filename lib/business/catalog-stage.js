import { createHash } from "node:crypto";
import { validateCatalogCsv } from "./catalog-import.js";

/**
 * Validate a CSV and shape the arguments for the `stage_catalog_import` function.
 * The database re-checks the essentials; this is the human-readable preview.
 */
export function prepareCatalogImport({ csvText, filename, rights, thresholds = {}, currency = null }) {
  const validation = validateCatalogCsv(csvText, { rights, thresholds, currency });
  const args = validation.publishable ? {
    p_source_filename: String(filename || "catalog.csv").slice(0, 200),
    p_source_sha256: createHash("sha256").update(csvText).digest("hex"),
    p_source_text: csvText,
    p_rights_confirmed_by: rights.confirmedBy,
    p_rights_confirmed_at: new Date(rights.confirmedAt).toISOString(),
    p_thresholds: validation.thresholds,
    p_summary: validation.summary,
    p_rows: validation.rows.map((row) => ({
      rowNumber: row.rowNumber,
      status: row.status,
      issues: row.issues,
      cartonOutput: row.cartonOutput,
      spec: row.spec,
      listing: row.listing,
    })),
  } : null;
  return { validation, args };
}

/** A short plain-text report for the operator console and the import preview. */
export function formatImportReport(validation) {
  const lines = [];
  const { summary } = validation;
  lines.push(`${summary.total} rows: ${summary.passed} passed, ${summary.warning} with warnings, ${summary.blocked} blocked.`);
  for (const entry of validation.importIssues) lines.push(`IMPORT ${entry.severity.toUpperCase()}: ${entry.message}`);
  for (const row of validation.rows) {
    for (const entry of row.issues) lines.push(`row ${row.rowNumber} ${entry.severity.toUpperCase()}: ${entry.message}`);
  }
  if (validation.unknownColumns?.length) lines.push(`Ignored columns: ${validation.unknownColumns.join(", ")}`);
  return lines.join("\n");
}
