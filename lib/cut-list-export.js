import { buildInstallationPack, pieceLabel } from "./installation-pack.js";

function stockDirection(piece) {
  if (piece.stockTransform === "rotate-180") return "turned 180° on stock";
  if (piece.stockRotated || piece.stockTransform === "rotate-90" || piece.stockTransform === "rotate-270") return "rotated 90° on stock";
  return "entered direction";
}

const COLUMNS = [
  "room_plan_id",
  "room_width_mm",
  "room_length_mm",
  "pattern",
  "tile_width_mm",
  "tile_length_mm",
  "grout_mm",
  "kerf_mm",
  "order_buffer_percent",
  "planned_stock_tiles",
  "order_quantity_tiles",
  "cartons_to_order",
  "piece_id",
  "source_stock_tile_id",
  "piece_width_mm",
  "piece_length_mm",
  "quantity",
  "position_x_mm",
  "position_y_mm",
  "location",
  "orientation",
  "stock_piece_orientation",
  "piece_type",
  "reuse_status",
];

export function csvCell(value) {
  let text = String(value ?? "");
  if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

/** Export one row per positioned piece so identical cuts retain their locations. */
export function cutListToCsv(plan) {
  if (!plan || plan.error || !Array.isArray(plan.pieces)) throw new TypeError("A calculated tile plan is required for cut-list export.");
  const rows = plan.pieces.map((piece) => [
    plan.planId,
    plan.roomWidth,
    plan.roomLength,
    plan.pattern,
    plan.tileWidth,
    plan.tileLength,
    plan.grout,
    plan.kerf,
    plan.reserve,
    plan.stockTiles,
    plan.orderQuantity,
    plan.cartonsToOrder ?? "",
    piece.id || `P-${String(piece.number).padStart(4, "0")}`,
    piece.stockTile == null ? "" : `STOCK-${String(piece.stockTile).padStart(4, "0")}`,
    piece.w,
    piece.h,
    1,
    piece.x,
    piece.y,
    piece.location,
    plan.orientation,
    stockDirection(piece),
    piece.full ? "full" : "cut",
    "prior-job offcut reuse not modeled",
  ]);
  return [COLUMNS, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function ringsPath(rings, mapX, mapY) {
  return rings.map((ring) => ring.map(([x, y], index) => `${index ? "L" : "M"}${mapX(x)},${mapY(y)}`).join(" ") + " Z").join(" ");
}

// Labels shrink to fit their piece instead of disappearing, so every piece in
// the drawing can be read when zoomed in on a phone.
function svgLabel(text, cx, cy, w, h, max) {
  const size = Math.min(max, (w * 0.9) / (String(text).length * 0.56), h * 0.55);
  return size < 8 ? "" : `<text x="${cx}" y="${cy}" font-size="${Math.round(size)}">${escapeHtml(text)}</text>`;
}

function planSvg(plan) {
  const bounds = plan.bounds || { minX: 0, minY: 0 };
  const mapX = (x) => x - bounds.minX;
  const mapY = (y) => y - bounds.minY;
  const pieces = plan.pieces.map((piece) => {
    const fill = piece.full ? "#e6eef0" : "#9fe7ef";
    const shape = piece.geometry?.length
      ? `<path d="${ringsPath(piece.geometry.flat(), mapX, mapY)}" fill="${fill}" fill-rule="evenodd"/>`
      : `<rect x="${mapX(piece.x)}" y="${mapY(piece.y)}" width="${piece.w}" height="${piece.h}" fill="${fill}"/>`;
    return `<g>${shape}${svgLabel(pieceLabel(piece), mapX(piece.x + piece.w / 2), mapY(piece.y + piece.h / 2), piece.w, piece.h, 110)}</g>`;
  }).join("");
  const footprint = plan.footprint?.length
    ? `<path d="${ringsPath(plan.footprint.flat(), mapX, mapY)}" class="outline" fill-rule="evenodd"/>`
    : `<rect width="${plan.roomWidth}" height="${plan.roomLength}" class="outline"/>`;
  return `<svg class="plan" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${plan.roomWidth} ${plan.roomLength}" role="img" aria-label="Numbered tile layout">${pieces}${footprint}</svg>`;
}

function cutSheetSvg(sheet) {
  const offcuts = sheet.offcuts.map((offcut) => `<rect class="offcut" x="${offcut.x}" y="${offcut.y}" width="${offcut.w}" height="${offcut.h}"/>`).join("");
  const pieces = sheet.pieces.map((piece) => {
    const w = piece.rotated ? piece.h : piece.w;
    const h = piece.rotated ? piece.w : piece.h;
    const shape = piece.outline && !piece.rotated
      ? `<path class="cut" d="${ringsPath(piece.outline, (x) => piece.x + x, (y) => piece.y + y)}" fill-rule="evenodd"/>`
      : `<rect class="cut" x="${piece.x}" y="${piece.y}" width="${w}" height="${h}"/>`;
    return `${shape}${svgLabel(piece.id, piece.x + w / 2, piece.y + h / 2, w, h, 70)}`;
  }).join("");
  return `<svg viewBox="-4 -4 ${sheet.width + 8} ${sheet.length + 8}" role="img" aria-label="Cuts from ${escapeHtml(sheet.stockId)}"><rect class="stock" width="${sheet.width}" height="${sheet.length}"/>${offcuts}${pieces}</svg>`;
}

const PRINT_CSS = `
*{box-sizing:border-box}body{font:15px/1.4 system-ui,-apple-system,Segoe UI,Arial,sans-serif;color:#172226;margin:0 auto;max-width:1100px;padding:16px}
header{display:flex;gap:12px;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #007c89;padding-bottom:10px}
h1{font-size:22px;margin:0}h2{font-size:17px;margin:24px 0 8px}p{margin:4px 0;color:#4e5d61}
button{font:inherit;font-weight:600;padding:10px 16px;border-radius:8px;border:0;background:#007c89;color:#fff;min-height:44px}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px}
.cards div{border:1px solid #d4dcde;border-radius:8px;padding:8px 10px}.cards b{display:block;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#5b6a6e}
.cards .primary{border-color:#007c89;background:#eef9fa}.cards .primary span{font-size:20px;font-weight:700;color:#007c89}
.warn{background:#fff4e5;border-left:4px solid #b35c00;padding:8px 10px;margin:8px 0}
.plan{width:100%;height:auto;max-height:80vh;border:1px solid #d4dcde;background:#fff}
.plan rect,.plan path{stroke:#7d8b8f;stroke-width:4}.plan .outline{fill:none;stroke:#007c89;stroke-width:14}
svg text{text-anchor:middle;dominant-baseline:central;fill:#172226;font-family:Arial,sans-serif}
.sheets{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}
.sheet{border:1px solid #d4dcde;border-radius:8px;padding:8px;break-inside:avoid}.sheet h3{font-size:14px;margin:0 0 4px}
.sheet svg{width:100%;height:auto}.sheet ul{margin:6px 0 0;padding-left:18px;font-size:13px}
.stock{fill:#fff;stroke:#172226;stroke-width:3}.cut{fill:#9fe7ef;stroke:#007c89;stroke-width:3}.offcut{fill:#f3efe2}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{border-bottom:1px solid #d4dcde;padding:6px;text-align:left;vertical-align:top}
th{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#5b6a6e}
@media (max-width:640px){body{padding:12px}header{flex-direction:column}
  thead{display:none}table,tbody,tr,td{display:block}tr{border:1px solid #d4dcde;border-radius:8px;margin-bottom:8px;padding:4px 8px}
  td{border:0;padding:2px 0;display:flex;justify-content:space-between;gap:12px}td::before{content:attr(data-label);color:#5b6a6e;font-size:12px}td:empty{display:none}}
@media print{@page{size:A4;margin:12mm}body{max-width:none;padding:0;font-size:10pt}button{display:none}.plan{max-height:none}
  .sheets{grid-template-columns:repeat(3,1fr)}h2{break-after:avoid}.cut-sheets,.pieces{break-before:page}}
`;

/** A self-contained installation plan page that reads well on a phone and prints cleanly. */
export function buildPrintableCutListHtml(plan, options = {}) {
  if (!plan || plan.error || !Array.isArray(plan.pieces)) throw new TypeError("A calculated tile plan is required for printable cut-list export.");
  const pack = buildInstallationPack(plan, options);
  const cards = (items) => items.map((item) => `<div${item.primary ? ' class="primary"' : ""}><b>${escapeHtml(item.label)}</b><span>${escapeHtml(item.value)}</span></div>`).join("");
  const sheets = pack.cutSheets.map((sheet) => `<article class="sheet"><h3>${escapeHtml(sheet.stockId)}</h3>${cutSheetSvg(sheet)}<ul>${sheet.pieces.map((piece) => `<li><b>${escapeHtml(piece.id)}</b> ${escapeHtml(piece.w)} × ${escapeHtml(piece.h)} mm${piece.shaped ? " max" : ""}${piece.rotated ? " · turned 90°" : ""} · ${escapeHtml(piece.location)}</li>`).join("")}</ul></article>`).join("");
  const rows = pack.pieces.map((piece) => `<tr>
    <td data-label="Piece"><b>${escapeHtml(piece.id)}</b></td>
    <td data-label="Source tile">${escapeHtml(piece.stockId)}</td>
    <td data-label="Type">${escapeHtml(piece.type)}</td>
    <td data-label="Size">${escapeHtml(piece.size)}</td>
    <td data-label="Location">${escapeHtml(piece.location)}</td>
    <td data-label="Note">${escapeHtml(piece.note)}</td>
  </tr>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(pack.title)}</title>
<style>${PRINT_CSS}</style></head><body>
<header><div><h1>${escapeHtml(pack.title)}</h1><p>Generated by TileLoop on ${escapeHtml(pack.generated)}. Planning estimate: confirm on site.</p></div><button type="button" onclick="window.print()">Print or save as PDF</button></header>
<h2>Quantities</h2><section class="cards">${cards(pack.quantities)}</section>
<h2>Setup</h2><section class="cards">${cards(pack.setup)}</section>
${pack.warnings.map((warning) => `<p class="warn">${escapeHtml(warning)}</p>`).join("")}
<h2>Key plan</h2><p>Piece IDs match the cut sheets and the piece list. Pinch to zoom on small pieces.</p>
<figure style="margin:0">${planSvg(plan)}</figure>
<section class="cut-sheets"><h2>Cut sheets</h2><p>${pack.cutSheets.length} stock tiles to cut. Shaded areas are possible offcuts to check.</p><div class="sheets">${sheets || "<p>No cuts needed.</p>"}</div></section>
<section class="pieces"><h2>Piece list</h2><table><thead><tr><th>Piece</th><th>Source tile</th><th>Type</th><th>Size</th><th>Location</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table></section>
<section>${pack.notes.map((note) => `<p>${escapeHtml(note)}</p>`).join("")}</section>
</body></html>`;
}
