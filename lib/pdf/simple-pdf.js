// A small vector PDF writer: pages, text in the two built-in Helvetica faces,
// rectangles, polygons and lines. It has no dependencies, so the PDF can be
// made on a phone with no network. Coordinates are in points from the top
// left of the page (the PDF's own origin is bottom left; we flip on write).

export const A4 = { width: 595.28, height: 841.89 };

// Advance widths (1/1000 em) for character codes 32..126, from the Adobe AFM files.
const HELVETICA = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HELVETICA_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

// Characters outside ASCII that WinAnsiEncoding can show, with their code and width.
const WIN_ANSI = { "×": [0xd7, 584], "°": [0xb0, 400], "²": [0xb2, 333], "·": [0xb7, 278], "–": [0x96, 556], "—": [0x97, 1000], "…": [0x85, 1000], "’": [0x92, 222], "‘": [0x91, 222], "“": [0x93, 333], "”": [0x94, 333], "é": [0xe9, 556] };

function charInfo(char, bold) {
  const code = char.charCodeAt(0);
  if (code >= 32 && code <= 126) return [code, (bold ? HELVETICA_BOLD : HELVETICA)[code - 32]];
  return WIN_ANSI[char] || [63, 556]; // "?"
}

export function textWidth(text, size, bold = false) {
  let units = 0;
  for (const char of String(text)) units += charInfo(char, bold)[1];
  return (units * size) / 1000;
}

/** Shorten text with an ellipsis so it fits within maxWidth points. */
export function fitText(text, size, maxWidth, bold = false) {
  const value = String(text ?? "");
  if (textWidth(value, size, bold) <= maxWidth) return value;
  let end = value.length;
  while (end > 0 && textWidth(`${value.slice(0, end)}…`, size, bold) > maxWidth) end -= 1;
  return `${value.slice(0, end)}…`;
}

function pdfString(text, bold) {
  let out = "(";
  for (const char of String(text)) {
    const [code] = charInfo(char, bold);
    if (code === 40 || code === 41 || code === 92) out += `\\${String.fromCharCode(code)}`;
    else if (code > 126) out += `\\${code.toString(8).padStart(3, "0")}`;
    else out += String.fromCharCode(code);
  }
  return `${out})`;
}

const num = (value) => (Math.round(value * 100) / 100).toString();

function color(hex) {
  const value = Number.parseInt(String(hex).replace("#", ""), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((part) => num(part / 255)).join(" ");
}

class Page {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.ops = [];
  }

  #paint({ fill, stroke, lineWidth = 0.5 }) {
    const ops = [];
    if (fill) ops.push(`${color(fill)} rg`);
    if (stroke) ops.push(`${color(stroke)} RG ${num(lineWidth)} w`);
    return { ops, paint: fill && stroke ? "B" : fill ? "f" : "S" };
  }

  text(x, y, value, { size = 10, bold = false, fill = "#172226", align = "left" } = {}) {
    const offset = align === "center" ? textWidth(value, size, bold) / 2 : align === "right" ? textWidth(value, size, bold) : 0;
    this.ops.push(`BT ${color(fill)} rg /${bold ? "F2" : "F1"} ${num(size)} Tf ${num(x - offset)} ${num(this.height - y - size * 0.8)} Td ${pdfString(value, bold)} Tj ET`);
    return this;
  }

  rect(x, y, w, h, style = {}) {
    const { ops, paint } = this.#paint(style);
    this.ops.push(`q ${ops.join(" ")} ${num(x)} ${num(this.height - y - h)} ${num(w)} ${num(h)} re ${paint} Q`);
    return this;
  }

  /** rings: arrays of [x, y] points; even-odd fill so holes stay open. */
  polygon(rings, style = {}) {
    const { ops, paint } = this.#paint(style);
    const path = rings.filter((ring) => ring.length > 2).map((ring) => ring.map(([x, y], index) => `${num(x)} ${num(this.height - y)} ${index ? "l" : "m"}`).join(" ") + " h").join(" ");
    if (path) this.ops.push(`q ${ops.join(" ")} ${path} ${paint === "S" ? "S" : paint === "f" ? "f*" : "B*"} Q`);
    return this;
  }

  line(x1, y1, x2, y2, { stroke = "#172226", lineWidth = 0.5 } = {}) {
    this.ops.push(`q ${color(stroke)} RG ${num(lineWidth)} w ${num(x1)} ${num(this.height - y1)} m ${num(x2)} ${num(this.height - y2)} l S Q`);
    return this;
  }
}

export class PdfDocument {
  constructor({ title = "", width = A4.width, height = A4.height } = {}) {
    this.title = title;
    this.width = width;
    this.height = height;
    this.pages = [];
  }

  addPage() {
    const page = new Page(this.width, this.height);
    this.pages.push(page);
    return page;
  }

  /** @returns {Uint8Array} the PDF file bytes */
  toBytes() {
    const objects = [];
    const add = (body) => objects.push(body) && objects.length;
    const catalogId = add(null);
    const pagesId = add(null);
    const regular = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const bold = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const infoId = add(`<< /Title ${pdfString(this.title, false)} /Producer (TileLoop) >>`);
    const pageIds = this.pages.map((page) => {
      const content = page.ops.join("\n");
      const contentId = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      return add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(page.width)} ${num(page.height)}] /Resources << /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R >> >> /Contents ${contentId} 0 R >>`);
    });
    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

    // Every byte written is ASCII (pdfString escapes the rest), so string
    // length equals byte length and the xref offsets are exact.
    let output = "%PDF-1.4\n";
    const offsets = objects.map((body, index) => {
      const offset = output.length;
      output += `${index + 1} 0 obj\n${body}\nendobj\n`;
      return offset;
    });
    const xref = output.length;
    output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
    output += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return new TextEncoder().encode(output);
  }
}
