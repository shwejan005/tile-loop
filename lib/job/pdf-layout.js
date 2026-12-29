import { fitText } from "../pdf/simple-pdf.js";

/** Draw one room's saved pieces into a box of the PDF page; returns the height used. Numbers follow the piece order. */
export function drawRoomLayout(page, room, x, y, maxW, maxH, { numbers = false } = {}) {
  const scale = Math.min(maxW / room.widthMm, maxH / room.lengthMm);
  const w = room.widthMm * scale;
  const h = room.lengthMm * scale;
  page.rect(x, y, w, h, { fill: "#e9eef0" });
  room.pieces.forEach((piece, index) => {
    const style = { fill: piece.narrow ? "#e0a030" : piece.full ? "#ffffff" : "#bfe3e7", stroke: "#7d8b8f", lineWidth: 0.3 };
    if (piece.outline) page.polygon(piece.outline.map((ring) => ring.map(([px, py]) => [x + px * scale, y + py * scale])), style);
    else page.rect(x + piece.x * scale, y + piece.y * scale, piece.w * scale, piece.h * scale, style);
    if (numbers && piece.w * scale > 14 && piece.h * scale > 9) page.text(x + (piece.x + piece.w / 2) * scale, y + (piece.y + piece.h / 2) * scale - 3, String(index + 1), { size: 6, align: "center" });
  });
  page.rect(x, y, w, h, { stroke: "#007c89", lineWidth: 1 });
  return { w, h };
}

export { fitText };
