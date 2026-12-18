import assert from "node:assert/strict";
import test from "node:test";
import { parseCsv } from "../lib/business/csv.js";
import { publishableRows, validateCatalogCsv } from "../lib/business/catalog-import.js";

const RIGHTS = { confirmed: true, confirmedBy: "Test Seller Owner", confirmedAt: "2026-12-01T09:00:00Z" };
const HEADER = "product_code,brand,collection,name,colour,nominal_width_mm,nominal_height_mm,actual_width_mm,actual_height_mm,pieces_per_carton,coverage_per_carton_m2,surface_finish,intended_use,mixed_format,price,price_unit,currency,list_price,floor_price,stock_quantity,stock_unit,stock_as_of";
const GOOD = "T-001,Example Brand,Stone,Grey Stone,Grey,600,600,597,597,4,1.43,Matt,Floor,no,96,carton,AED,110,80,100,cartons,2026-12-01";
const csv = (...rows) => [HEADER, ...rows].join("\r\n");

test("the CSV reader handles quotes, embedded commas, newlines, doubled quotes and a BOM", () => {
  const rows = parseCsv('\ufeffa,b\r\n"x, y","line1\nline2"\r\n"say ""hi""",z\r\n\r\n');
  assert.deepEqual(rows, [["a", "b"], ["x, y", "line1\nline2"], ['say "hi"', "z"]]);
  assert.throws(() => parseCsv('a,"unclosed'), /unclosed/);
});

test("a complete row passes", () => {
  const result = validateCatalogCsv(csv(GOOD), { rights: RIGHTS });
  assert.equal(result.rows[0].status, "passed", JSON.stringify(result.rows[0].issues));
  assert.equal(result.rows[0].cartonOutput, true);
  assert.equal(result.publishable, true);
  assert.deepEqual(result.summary, { total: 1, passed: 1, warning: 0, blocked: 0, importBlocked: false });
});

test("an import without the rights confirmation is blocked entirely", () => {
  for (const rights of [undefined, { confirmed: false }, { confirmed: true, confirmedBy: "", confirmedAt: "2026-12-01" }]) {
    const result = validateCatalogCsv(csv(GOOD), { rights });
    assert.equal(result.publishable, false);
    assert.deepEqual(publishableRows(result), []);
    assert.ok(result.importIssues.some((entry) => entry.code === "rights-not-confirmed"));
  }
});

test("blocked rows: missing or bad dimensions, code, duplicates, price without currency, negative stock", () => {
  const rows = [
    GOOD.replace("T-001", ""),
    GOOD.replace("T-001", "T-002").replace(",600,600,597,597,", ",0,600,597,597,"),
    GOOD.replace("T-001", "T-003"),
    GOOD.replace("T-001", "T-003"),
    GOOD.replace("T-001", "T-004").replace(",AED,", ",,"),
    GOOD.replace("T-001", "T-005").replace(",100,cartons,", ",-5,cartons,"),
    GOOD.replace("T-001", "T-006").replace(",100,cartons,2026-12-01", ",100,cartons,"),
    GOOD.replace("T-001", "T-007").replace(",carton,AED", ",bucket,AED"),
  ];
  const result = validateCatalogCsv(csv(...rows), { rights: RIGHTS });
  const byNumber = (n) => result.rows.find((row) => row.rowNumber === n);
  assert.ok(byNumber(2).issues.some((entry) => entry.code === "code-missing"));
  assert.ok(byNumber(3).issues.some((entry) => entry.code === "nominal_width_mm-not-positive"));
  assert.equal(byNumber(4).status, "passed");
  assert.ok(byNumber(5).issues.some((entry) => entry.code === "code-duplicate"));
  assert.ok(byNumber(6).issues.some((entry) => entry.code === "currency-missing"));
  assert.ok(byNumber(7).issues.some((entry) => entry.code === "stock_quantity-negative"));
  assert.ok(byNumber(8).issues.some((entry) => entry.code === "stock-date-missing"));
  assert.ok(byNumber(9).issues.some((entry) => entry.code === "price-unit-invalid"));
  assert.equal(result.summary.blocked, 7);
  assert.equal(publishableRows(result).length, 1, "blocked rows can never be published");
});

test("coverage that disagrees with pieces × tile area blocks carton output but not the row", () => {
  const result = validateCatalogCsv(csv(GOOD.replace(",1.43,", ",2.50,")), { rights: RIGHTS });
  const [row] = result.rows;
  assert.equal(row.status, "warning");
  assert.equal(row.cartonOutput, false);
  assert.ok(row.issues.some((entry) => entry.code === "carton-output-blocked"));
  assert.equal(publishableRows(result).length, 1);
});

test("missing pieces per carton leaves tiles only, and a per-carton price then blocks the row", () => {
  const noCarton = GOOD.replace(",4,1.43,", ",,,");
  const tilePriced = validateCatalogCsv(csv(noCarton.replace(",carton,", ",tile,")), { rights: RIGHTS }).rows[0];
  assert.equal(tilePriced.cartonOutput, false);
  assert.equal(tilePriced.status, "warning");
  const cartonPriced = validateCatalogCsv(csv(noCarton), { rights: RIGHTS }).rows[0];
  assert.equal(cartonPriced.status, "blocked");
  assert.ok(cartonPriced.issues.some((entry) => entry.code === "price-unit-needs-carton-data"));
});

test("warnings: size outside the planner range, mixed format, missing finish, price outliers", () => {
  const big = GOOD.replace("T-001", "T-010").replace(",600,600,597,597,", ",3200,3200,3197,3197,");
  const mixed = GOOD.replace("T-001", "T-011").replace(",no,", ",yes,");
  const noFinish = GOOD.replace("T-001", "T-012").replace(",Matt,Floor,", ",,,");
  const result = validateCatalogCsv(csv(big, mixed, noFinish), { rights: RIGHTS });
  assert.ok(result.rows[0].issues.some((entry) => entry.code === "size-outside-planner-range"));
  assert.ok(result.rows[1].issues.some((entry) => entry.code === "mixed-format"));
  assert.ok(result.rows[2].issues.some((entry) => entry.code === "finish-or-use-missing"));
  const cheap = [1, 2, 3, 4].map((n) => GOOD.replace("T-001", `P-${n}`));
  const outlier = GOOD.replace("T-001", "P-9").replace(",96,carton,", ",960,carton,");
  const priced = validateCatalogCsv(csv(...cheap, outlier), { rights: RIGHTS });
  assert.ok(priced.rows.at(-1).issues.some((entry) => entry.code === "price-outlier"));
  assert.equal(priced.rows[0].status, "passed");
});

test("thresholds are overridable per organisation", () => {
  const withTolerance = validateCatalogCsv(csv(GOOD.replace(",1.43,", ",1.50,")), { rights: RIGHTS, thresholds: { coverageTolerancePercent: 10 } });
  assert.equal(withTolerance.rows[0].cartonOutput, true);
  const strict = validateCatalogCsv(csv(GOOD.replace(",1.43,", ",1.50,")), { rights: RIGHTS, thresholds: { coverageTolerancePercent: 1 } });
  assert.equal(strict.rows[0].cartonOutput, false);
});

test("column aliases map, missing required columns block the import", () => {
  const aliased = "SKU,Tiles per carton,nominal_width_mm,nominal_height_mm\nA-1,4,600,600";
  const ok = validateCatalogCsv(aliased, { rights: RIGHTS });
  assert.equal(ok.rows[0].spec.productCode, "A-1");
  assert.equal(ok.rows[0].spec.piecesPerCarton, 4);
  const missing = validateCatalogCsv("brand,name\nB,N", { rights: RIGHTS });
  assert.equal(missing.publishable, false);
  assert.ok(missing.importIssues.some((entry) => entry.code === "column-missing"));
  assert.equal(validateCatalogCsv("", { rights: RIGHTS }).publishable, false);
});

test("floor price is carried into the listing record only for staff, and an inverted floor warns", () => {
  const result = validateCatalogCsv(csv(GOOD.replace(",80,", ",120,")), { rights: RIGHTS });
  assert.equal(result.rows[0].listing.floorPrice, "120");
  assert.ok(result.rows[0].issues.some((entry) => entry.code === "floor-above-price"));
});

import { formatImportReport, prepareCatalogImport } from "../lib/business/catalog-stage.js";
import { readFileSync } from "node:fs";

test("the template CSV validates cleanly once the example row is real", () => {
  const template = readFileSync(new URL("../docs/business/examples/catalog-template.csv", import.meta.url), "utf8");
  const { validation, args } = prepareCatalogImport({ csvText: template, filename: "catalog-template.csv", rights: RIGHTS });
  assert.equal(validation.rows[0].status, "passed", formatImportReport(validation));
  assert.match(args.p_source_sha256, /^[a-f0-9]{64}$/);
  assert.equal(args.p_rows[0].listing.floorPrice, "80");
});

test("staging arguments are withheld when the import is blocked", () => {
  const { args, validation } = prepareCatalogImport({ csvText: csv(GOOD), filename: "x.csv", rights: { confirmed: false } });
  assert.equal(args, null);
  assert.match(formatImportReport(validation), /IMPORT BLOCKED/);
});
