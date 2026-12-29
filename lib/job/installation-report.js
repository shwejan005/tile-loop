import { fitText, PdfDocument } from "../pdf/simple-pdf.js";
import { drawRoomLayout } from "./pdf-layout.js";

const MARGIN = 40;
const MUTED = "#5b6a6e";
const ACCENT = "#007c89";
const mm = (v) => `${Math.round(v * 10) / 10}`;

/**
 * Installer report for one saved quote version, built only from the version's saved job calculation
 * (plan.job), so it describes the numbers the customer was quoted and cannot drift from them.
 */
export function installationReportPdf({ quoteNumber, versionNumber, sellerName, plan, productNames = {} }) {
  const job = plan.job;
  if (!job) throw new RangeError("This quote version has no saved layout calculation.");
  const doc = new PdfDocument({ title: `Installation report ${quoteNumber}` });
  let page = doc.addPage();
  const right = doc.width - MARGIN;
  let y = MARGIN;
  const ensure = (height) => { if (y + height > doc.height - MARGIN) { page = doc.addPage(); y = MARGIN; } };
  const line = (text, opts = {}) => { ensure(14); page.text(MARGIN, y, fitText(text, opts.size || 9, right - MARGIN, opts.bold), { size: 9, fill: opts.fill, ...opts }); y += opts.gap ?? 12; };

  line(String(sellerName).toUpperCase(), { size: 9, bold: true, fill: ACCENT });
  line(`Installation report: quote ${quoteNumber}, version ${versionNumber}`, { size: 16, bold: true, gap: 22 });
  line(`Pattern: ${job.settings.pattern}. Grout ${job.settings.grout} mm. Saw cut allowance ${job.settings.kerf} mm. Orientation: ${job.settings.orientation}.`);
  line(`Layout option: ${job.strategy === "minimum" ? "minimum tiles" : "balanced border cuts"}. Calculation version: ${job.algorithmVersion}.`);
  line("Quantities are a plan from the drawn layout. Confirm measurements and any factory-edge or direction requirements on site before cutting.", { fill: MUTED, gap: 18 });

  for (const group of job.groups) {
    line(`Material group: ${productNames[group.productId] || group.productId} (${mm(group.tile.widthMm)} x ${mm(group.tile.heightMm)} mm)`, { bold: true, size: 11, gap: 16 });
    line(`Tiles for the layout: ${group.requiredTiles}. Planning each room alone would need ${group.independentTiles}. Area-only lower bound: ${group.areaLowerBoundTiles} (a floor, not a plan).`);
    if (group.note) line(group.note, { fill: MUTED });
    y += 4;
  }

  for (const room of job.rooms) {
    page = doc.addPage(); y = MARGIN;
    line(`${room.name}: ${(room.widthMm / 1000).toFixed(2)} x ${(room.lengthMm / 1000).toFixed(2)} m (${room.areaM2.toFixed(2)} m2)`, { bold: true, size: 12, gap: 18 });
    line(room.origin ? `Starting position: grid offset ${mm(room.origin.x)} mm across, ${mm(room.origin.y)} mm down from the top-left corner (0 means a tile edge on the wall).` : "Starting position: centred.");
    line(`${room.fullTiles} full tiles, ${room.cutPieces} cut pieces. Narrowest cut ${room.smallestCutMm == null ? "none" : `${mm(room.smallestCutMm)} mm`}. Layout check: ${room.validation.ok ? "no overlaps, no gaps, inside the room" : "FAILED"}.`);
    if (room.cutsFromOtherRooms) line(`${room.cutsFromOtherRooms} cuts here come from tiles opened for other rooms.`);
    if (room.cutsSuppliedToOtherRooms) line(`${room.cutsSuppliedToOtherRooms} cuts in other rooms come from tiles opened here.`);
    for (const warning of room.warnings) line(`Warning: ${warning}`, { fill: "#a05a00" });
    y += 6;
    const size = Math.min(right - MARGIN, 330);
    const { h } = drawRoomLayout(page, room, MARGIN, y, right - MARGIN, size, { numbers: true });
    y += h + 14;
    line("Cut schedule (numbers match the drawing; sizes in mm; position is where the piece is cut on its stock tile)", { bold: true, gap: 14 });
    const cuts = room.pieces.map((piece, index) => ({ piece, number: index + 1 })).filter(({ piece }) => !piece.full);
    for (const { piece, number } of cuts) {
      const src = piece.source;
      line(`#${number}  ${piece.id}  ${mm(piece.cutW)} x ${mm(piece.cutH)}  from tile ${src?.tile ?? "?"} at (${mm(src?.x ?? 0)}, ${mm(src?.y ?? 0)})${src?.fromRoom ? `  [offcut of a tile opened for ${src.fromRoom}]` : ""}${piece.narrow ? "  NARROW" : ""}`, { size: 8, gap: 10 });
    }
    if (!cuts.length) line("No cut pieces.", { fill: MUTED });
  }

  page = doc.addPage(); y = MARGIN;
  line("Offcut trail", { bold: true, size: 12, gap: 18 });
  for (const group of job.groups) {
    line(`${productNames[group.productId] || group.productId}`, { bold: true, gap: 14 });
    const cross = group.reuses.filter((r) => r.crossRoom);
    line(`${group.reuses.length} cuts are taken from offcuts of tiles already opened; ${cross.length} of them cross from one room to another.`);
    for (const r of group.reuses) line(`${r.pieceId} (${mm(r.cutW)} x ${mm(r.cutH)}, ${r.targetRoom}) cut from tile ${r.tileId}, opened for ${r.sourceRoom}${r.crossRoom ? " (other room)" : ""}`, { size: 8, gap: 10 });
    const remaining = group.offcuts.filter((o) => o.status === "remaining");
    const discarded = group.offcuts.filter((o) => o.status === "discarded");
    line(`Left over and reusable (${remaining.length}):`, { gap: 12 });
    for (const o of remaining) line(`${o.id}  ${mm(o.w)} x ${mm(o.h)} at (${mm(o.x)}, ${mm(o.y)}) on tile ${o.tile}`, { size: 8, gap: 10 });
    line(`Discarded, too small to cut from (${discarded.length}).`, { gap: 14 });
  }
  return doc.toBytes();
}
