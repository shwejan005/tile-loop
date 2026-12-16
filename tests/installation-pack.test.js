import assert from "node:assert/strict";
import test from "node:test";
import { buildInstallationPack } from "../lib/installation-pack.js";
import { installationPackPdf } from "../lib/installation-pack-pdf.js";
import { fitText, PdfDocument, textWidth } from "../lib/pdf/simple-pdf.js";
import { calculatePlan, DEFAULT_FORM } from "../lib/planner.js";
import { createDemoForm } from "../lib/demo-sample.js";

const latin1 = (bytes) => Buffer.from(bytes).toString("latin1");

/** Check the cross-reference table points at each object, the way a PDF reader would. */
function assertValidPdfStructure(bytes) {
  const text = latin1(bytes);
  assert.ok(text.startsWith("%PDF-1.4\n"));
  assert.ok(text.endsWith("%%EOF\n"));
  const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  assert.equal(text.slice(startxref, startxref + 4), "xref");
  const [, count] = text.slice(startxref).match(/^xref\n0 (\d+)\n/).map(Number);
  const entries = text.slice(startxref).split("\n").slice(3, 2 + count);
  entries.forEach((entry, index) => {
    const offset = Number(entry.slice(0, 10));
    assert.equal(text.slice(offset, offset + `${index + 1} 0 obj`.length), `${index + 1} 0 obj`, `object ${index + 1} offset`);
  });
  for (const match of text.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = match.index + match[0].length;
    assert.equal(text.slice(start + Number(match[1]), start + Number(match[1]) + 10), "\nendstream", "stream length");
  }
  return text;
}

test("pack groups cut pieces by the stock tile they are cut from", () => {
  const plan = calculatePlan({ ...DEFAULT_FORM, roomWidth: 1600, roomLength: 1300, reserve: 0 });
  const pack = buildInstallationPack(plan, { generatedAt: new Date("2026-12-16T00:00:00Z") });
  const cutPieces = plan.pieces.filter((piece) => !piece.full);

  assert.equal(pack.generated, "2026-12-16");
  assert.equal(pack.pieces.length, plan.pieces.length);
  assert.equal(pack.cutSheets.reduce((sum, sheet) => sum + sheet.pieces.length, 0), cutPieces.length);
  for (const sheet of pack.cutSheets) {
    for (const piece of sheet.pieces) {
      const w = piece.rotated ? piece.h : piece.w;
      const h = piece.rotated ? piece.w : piece.h;
      assert.ok(piece.x + w <= sheet.width + 1e-6 && piece.y + h <= sheet.length + 1e-6, `${piece.id} fits on ${sheet.stockId}`);
    }
  }
  assert.equal(pack.quantities[0].label, "Suggested order");
});

test("pack quantities report cartons when a carton size is given", () => {
  const plan = calculatePlan({ ...DEFAULT_FORM, tilesPerCarton: 4 });
  const [order] = buildInstallationPack(plan).quantities;
  assert.match(order.value, new RegExp(`^${plan.cartonsToOrder} cartons \\(${plan.tilesToOrder} tiles\\)$`));
});

test("shaped cuts carry their outline relative to the piece", () => {
  const pack = buildInstallationPack(calculatePlan(createDemoForm()));
  const shaped = pack.cutSheets.flatMap((sheet) => sheet.pieces).filter((piece) => piece.outline);
  assert.ok(shaped.length > 0, "the demo room has a column, so some cuts are shaped");
  for (const piece of shaped) {
    for (const [x, y] of piece.outline.flat()) assert.ok(x >= -1e-6 && y >= -1e-6 && x <= piece.w + 1e-6 && y <= piece.h + 1e-6);
  }
});

test("the PDF is structurally valid, labels every piece and has a page for each section", () => {
  const plan = calculatePlan(createDemoForm());
  const text = assertValidPdfStructure(installationPackPdf(plan, { unit: "m" }));
  const pages = Number(text.match(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/)[1]);
  const cutStock = new Set(plan.pieces.filter((piece) => !piece.full).map((piece) => piece.stockTile)).size;
  assert.ok(pages >= 1 + Math.ceil(cutStock / 8) + 1);
  assert.match(text, /\(Installation plan \\267 DEMO-01\)/, "title uses WinAnsi middle dot");
  assert.match(text, /\(5\.2 m \\327 4\.2 m bounds\)/, "room size in metres with a real multiplication sign");
  for (const piece of plan.pieces) assert.ok(text.includes(`(${piece.id})`), `${piece.id} appears in the PDF`);
  assert.match(text, new RegExp(`\\(Page ${pages} of ${pages}\\)`));
});

test("a large room still produces a valid PDF", () => {
  const plan = calculatePlan({ ...DEFAULT_FORM, roomWidth: 20000, roomLength: 15000, tileWidth: 300, tileLength: 300 });
  assertValidPdfStructure(installationPackPdf(plan));
});

test("PDF text is escaped and measured", () => {
  const doc = new PdfDocument({ title: "a(b)c\\" });
  doc.addPage().text(10, 10, "Room (A) \\ 3 m²");
  const text = assertValidPdfStructure(doc.toBytes());
  assert.match(text, /\(Room \\\(A\\\) \\\\ 3 m\\262\) Tj/);
  assert.match(text, /\/Title \(a\\\(b\\\)c\\\\\)/);
  assert.equal(textWidth("WWW", 10), 28.32);
  assert.ok(textWidth("Bold", 10, true) > textWidth("Bold", 10));
  assert.equal(fitText("short", 10, 100), "short");
  assert.ok(textWidth(fitText("a long piece location label", 8, 40), 8) <= 40);
});
