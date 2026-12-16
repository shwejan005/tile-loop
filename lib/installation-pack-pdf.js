import { buildInstallationPack, pieceLabel } from "./installation-pack.js";
import { fitText, PdfDocument, textWidth } from "./pdf/simple-pdf.js";

const MARGIN = 36;
const INK = "#172226";
const MUTED = "#5b6a6e";
const LINE = "#b8c4c7";
const FULL = "#e6eef0";
const CUT = "#9fe7ef";
const ACCENT = "#007c89";
const OFFCUT = "#f3efe2";

function ringsOf(geometry) {
  return (geometry || []).flatMap((polygon) => polygon);
}

/** Centre a label inside a box, shrinking it to fit; skip it if it would be unreadable even zoomed in. */
function label(page, text, cx, cy, boxW, boxH, maxSize = 7) {
  const size = Math.min(maxSize, (boxW * 0.9) / Math.max(textWidth(text, 1), 0.01), boxH * 0.55);
  if (size < 1.5) return;
  page.text(cx, cy - size * 0.45, text, { size, align: "center" });
}

function drawKeyPlan(page, plan, x, y, maxW, maxH) {
  const bounds = plan.bounds || { minX: 0, minY: 0 };
  const scale = Math.min(maxW / plan.roomWidth, maxH / plan.roomLength);
  const ox = x + (maxW - plan.roomWidth * scale) / 2;
  const map = ([px, py]) => [ox + (px - bounds.minX) * scale, y + (py - bounds.minY) * scale];
  for (const piece of plan.pieces) {
    const style = { fill: piece.full ? FULL : CUT, stroke: "#7d8b8f", lineWidth: 0.25 };
    if (piece.geometry?.length) page.polygon(ringsOf(piece.geometry).map((ring) => ring.map(map)), style);
    else {
      const [px, py] = map([piece.x, piece.y]);
      page.rect(px, py, piece.w * scale, piece.h * scale, style);
    }
    const [cx, cy] = map([piece.x + piece.w / 2, piece.y + piece.h / 2]);
    label(page, pieceLabel(piece), cx, cy, piece.w * scale, piece.h * scale);
  }
  if (plan.footprint?.length) page.polygon(ringsOf(plan.footprint).map((ring) => ring.map(map)), { stroke: ACCENT, lineWidth: 1.5 });
  else page.rect(ox, y, plan.roomWidth * scale, plan.roomLength * scale, { stroke: ACCENT, lineWidth: 1.5 });
  return plan.roomLength * scale;
}

function heading(page, text, y, sub = "") {
  page.text(MARGIN, y, text, { size: 13, bold: true });
  if (sub) page.text(page.width - MARGIN, y + 3, sub, { size: 8, fill: MUTED, align: "right" });
  page.line(MARGIN, y + 18, page.width - MARGIN, y + 18, { stroke: ACCENT, lineWidth: 1 });
  return y + 26;
}

function keyValueGrid(page, items, y, columns = 2) {
  const width = (page.width - MARGIN * 2) / columns;
  items.forEach((item, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = MARGIN + col * width;
    const top = y + row * 30;
    page.text(x, top, item.label.toUpperCase(), { size: 6.5, fill: MUTED, bold: true });
    page.text(x, top + 9, fitText(item.value, item.primary ? 12 : 10, width - 8, item.primary), { size: item.primary ? 12 : 10, bold: Boolean(item.primary), fill: item.primary ? ACCENT : INK });
  });
  return y + Math.ceil(items.length / columns) * 30;
}

function drawCutSheet(page, sheet, x, y, w, h) {
  page.rect(x, y, w, h, { stroke: LINE, lineWidth: 0.5 });
  page.text(x + 6, y + 5, sheet.stockId, { size: 8.5, bold: true });
  page.text(x + w - 6, y + 6, `${sheet.width} × ${sheet.length} mm stock`, { size: 6.5, fill: MUTED, align: "right" });
  const listHeight = Math.min(sheet.pieces.length, 4) * 9 + (sheet.pieces.length > 4 ? 9 : 0);
  const drawTop = y + 18;
  const drawH = h - 26 - listHeight;
  const scale = Math.min((w - 12) / sheet.width, drawH / sheet.length);
  const sx = x + (w - sheet.width * scale) / 2;
  page.rect(sx, drawTop, sheet.width * scale, sheet.length * scale, { fill: "#ffffff", stroke: INK, lineWidth: 0.75 });
  for (const offcut of sheet.offcuts) page.rect(sx + offcut.x * scale, drawTop + offcut.y * scale, offcut.w * scale, offcut.h * scale, { fill: OFFCUT });
  for (const piece of sheet.pieces) {
    const pw = (piece.rotated ? piece.h : piece.w) * scale;
    const ph = (piece.rotated ? piece.w : piece.h) * scale;
    const px = sx + piece.x * scale;
    const py = drawTop + piece.y * scale;
    if (piece.outline && !piece.rotated) {
      page.rect(px, py, pw, ph, { stroke: LINE, lineWidth: 0.25 });
      page.polygon(piece.outline.map((ring) => ring.map(([ox, oy]) => [px + ox * scale, py + oy * scale])), { fill: CUT, stroke: ACCENT, lineWidth: 0.5 });
    } else page.rect(px, py, pw, ph, { fill: CUT, stroke: ACCENT, lineWidth: 0.5 });
    label(page, piece.id, px + pw / 2, py + ph / 2, pw, ph, 8);
  }
  let listY = drawTop + sheet.length * scale + 5;
  for (const piece of sheet.pieces.slice(0, 4)) {
    const text = `${piece.id}  ${piece.w} × ${piece.h} mm${piece.shaped ? " max" : ""}${piece.rotated ? " · turned 90°" : ""} · ${piece.location}`;
    page.text(x + 6, listY, fitText(text, 6.5, w - 12), { size: 6.5 });
    listY += 9;
  }
  if (sheet.pieces.length > 4) page.text(x + 6, listY, `+${sheet.pieces.length - 4} more in the piece list`, { size: 6.5, fill: MUTED });
}

const TABLE_COLUMNS = [
  ["Piece", 0.12, "id"],
  ["Stock tile", 0.14, "stockId"],
  ["Type", 0.12, "type"],
  ["Size", 0.22, "size"],
  ["Location", 0.2, "location"],
  ["Note", 0.2, "note"],
];

/**
 * @returns {Uint8Array} PDF bytes: summary and key plan, one cut sheet per
 * stock tile that is cut, and the full piece list.
 */
export function installationPackPdf(plan, options = {}) {
  const pack = buildInstallationPack(plan, options);
  const doc = new PdfDocument({ title: pack.title });
  const contentWidth = doc.width - MARGIN * 2;
  const bottom = doc.height - MARGIN - 14;

  // Page 1: quantities, setup, key plan.
  let page = doc.addPage();
  page.text(MARGIN, MARGIN, "TILELOOP", { size: 8, bold: true, fill: ACCENT });
  page.text(MARGIN, MARGIN + 12, pack.title, { size: 18, bold: true });
  page.text(doc.width - MARGIN, MARGIN + 2, `Generated ${pack.generated}`, { size: 8, fill: MUTED, align: "right" });
  let y = heading(page, "Quantities", MARGIN + 44);
  y = keyValueGrid(page, pack.quantities, y, 2) + 6;
  y = heading(page, "Setup", y);
  y = keyValueGrid(page, pack.setup, y, 3) + 2;
  for (const warning of pack.warnings) {
    page.text(MARGIN, y, fitText(`Check: ${warning}`, 8, contentWidth), { size: 8, bold: true, fill: "#9a4b00" });
    y += 12;
  }
  y = heading(page, "Key plan", y + 4, "Piece IDs match the cut sheets and piece list. Zoom in to read small pieces.");
  const notesHeight = pack.notes.length * 10 + 4;
  drawKeyPlan(page, plan, MARGIN, y, contentWidth, bottom - y - notesHeight - 6);
  let noteY = bottom - notesHeight + 4;
  for (const note of pack.notes) {
    page.text(MARGIN, noteY, fitText(note, 7, contentWidth), { size: 7, fill: MUTED });
    noteY += 10;
  }

  // Cut sheets: 2 × 4 per page.
  const columns = 2;
  const rows = 4;
  const gap = 10;
  const cellW = (contentWidth - gap) / columns;
  pack.cutSheets.forEach((sheet, index) => {
    const slot = index % (columns * rows);
    if (slot === 0) {
      page = doc.addPage();
      y = heading(page, "Cut sheets", MARGIN, `One box per stock tile. Shaded: possible offcut. ${pack.cutSheets.length} tiles to cut.`);
    }
    const cellH = (bottom - y - gap * (rows - 1)) / rows;
    drawCutSheet(page, sheet, MARGIN + (slot % columns) * (cellW + gap), y + Math.floor(slot / columns) * (cellH + gap), cellW, cellH);
  });

  // Piece list, header repeated on each page.
  const rowHeight = 13;
  let rowY = Infinity;
  const tableHeader = () => {
    page = doc.addPage();
    rowY = heading(page, "Piece list", MARGIN, `${pack.pieces.length} pieces`);
    let x = MARGIN;
    for (const [title, share] of TABLE_COLUMNS) {
      page.text(x + 2, rowY, title.toUpperCase(), { size: 6.5, bold: true, fill: MUTED });
      x += share * contentWidth;
    }
    rowY += 12;
  };
  pack.pieces.forEach((piece, index) => {
    if (rowY + rowHeight > bottom) tableHeader();
    if (index % 2 === 0) page.rect(MARGIN, rowY - 2, contentWidth, rowHeight, { fill: "#f3f6f7" });
    let x = MARGIN;
    for (const [, share, key] of TABLE_COLUMNS) {
      page.text(x + 2, rowY + 1, fitText(piece[key], 8, share * contentWidth - 4), { size: 8, bold: key === "id" });
      x += share * contentWidth;
    }
    rowY += rowHeight;
  });

  doc.pages.forEach((each, index) => {
    each.text(MARGIN, doc.height - MARGIN, `TileLoop · ${pack.planId} · planning estimate, confirm on site`, { size: 7, fill: MUTED });
    each.text(doc.width - MARGIN, doc.height - MARGIN, `Page ${index + 1} of ${doc.pages.length}`, { size: 7, fill: MUTED, align: "right" });
  });
  return doc.toBytes();
}
