// A small RFC 4180 reader: quoted fields, doubled quotes, embedded commas and newlines, CRLF, BOM.

export const MAX_CSV_BYTES = 5 * 1024 * 1024;
export const MAX_CSV_ROWS = 10_000;

export function parseCsv(text) {
  if (typeof text !== "string") throw new TypeError("CSV text is required.");
  if (text.length > MAX_CSV_BYTES) throw new RangeError("The CSV file is larger than 5 MB.");
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let touched = false;

  const endField = () => { row.push(field); field = ""; touched = true; };
  const endRow = () => {
    if (touched || field !== "") { endField(); }
    if (row.length > 1 || (row.length === 1 && row[0].trim() !== "")) rows.push(row);
    row = []; touched = false;
  };

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') { field += '"'; i += 1; } else inQuotes = false;
      } else field += char;
    } else if (char === '"' && field === "") { inQuotes = true; touched = true; }
    else if (char === ",") endField();
    else if (char === "\n") endRow();
    else if (char === "\r") { if (source[i + 1] === "\n") i += 1; endRow(); }
    else field += char;
  }
  if (inQuotes) throw new SyntaxError("The CSV file has an unclosed quoted field.");
  if (touched || field !== "") endRow();
  if (rows.length - 1 > MAX_CSV_ROWS) throw new RangeError(`The CSV file has more than ${MAX_CSV_ROWS} rows.`);
  return rows;
}
