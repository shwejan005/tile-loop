import { fitText } from "../pdf/simple-pdf.js";

/** Draw one room's saved pieces into a box of the PDF page; returns the height used. Numbers follow the piece order. */
export function drawRoomLayout(page, room, x, y, maxW, maxH, { numbers = false } = {}) {
  const scale = Math.min(maxW / room.widthMm, maxH / room.lengthMm);
  const w = room.widthMm * scale;
  const h = room.lengthMm * scale;
  const ox = room.bounds?.minX ?? 0;
  const oy = room.bounds?.minY ?? 0;
  const map = ([px, py]) => [x + (px - ox) * scale, y + (py - oy) * scale];
  if (room.outline) page.polygon(room.outline.map((ring) => ring.map(map)), { fill: "#e9eef0" });
  else page.rect(x, y, w, h, { fill: "#e9eef0" });
  room.pieces.forEach((piece, index) => {
    const style = { fill: piece.narrow ? "#e0a030" : piece.full ? "#ffffff" : "#bfe3e7", stroke: "#7d8b8f", lineWidth: 0.3 };
    if (piece.outline) page.polygon(piece.outline.map((ring) => ring.map(map)), style);
    else page.rect(x + (piece.x - ox) * scale, y + (piece.y - oy) * scale, piece.w * scale, piece.h * scale, style);
    if (numbers && piece.w * scale > 14 && piece.h * scale > 9) page.text(x + (piece.x - ox + piece.w / 2) * scale, y + (piece.y - oy + piece.h / 2) * scale - 3, String(index + 1), { size: 6, align: "center" });
  });
  if (room.outline) page.polygon(room.outline.map((ring) => ring.map(map)), { stroke: "#007c89", lineWidth: 1 });
  else page.rect(x, y, w, h, { stroke: "#007c89", lineWidth: 1 });
  return { w, h };
}

export { fitText };
