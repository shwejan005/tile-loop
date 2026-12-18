import { fitText, PdfDocument } from "../pdf/simple-pdf.js";
import { formatMoney } from "./money.js";

const MARGIN = 40;
const MUTED = "#5b6a6e";
const ACCENT = "#007c89";

/** One-page PDF of the customer-safe quote. It is built only from the customer view, so it cannot contain internal fields. */
export function quotePdf(quote) {
  const { pricing, currency } = quote;
  const money = (minor) => formatMoney(minor, currency);
  const doc = new PdfDocument({ title: `Quote ${quote.quoteNumber}` });
  const page = doc.addPage();
  const right = doc.width - MARGIN;
  page.text(MARGIN, MARGIN, String(quote.sellerName).toUpperCase(), { size: 9, bold: true, fill: ACCENT });
  page.text(MARGIN, MARGIN + 14, `Quote ${quote.quoteNumber} · version ${quote.versionNumber}`, { size: 18, bold: true });
  page.text(right, MARGIN + 2, `Valid until ${new Date(quote.validUntil).toLocaleDateString("en-GB", { timeZone: "Asia/Dubai", dateStyle: "medium" })}`, { size: 9, fill: MUTED, align: "right" });
  let y = MARGIN + 52;
  page.text(MARGIN, y, "Tile", { size: 8, bold: true, fill: MUTED });
  page.text(MARGIN + 230, y, "Quantity", { size: 8, bold: true, fill: MUTED });
  page.text(right, y, "Total", { size: 8, bold: true, fill: MUTED, align: "right" });
  y += 6; page.line(MARGIN, y, right, y);
  for (const line of pricing.lines) {
    y += 16;
    page.text(MARGIN, y, fitText(`${line.name} (${line.code})`, 10, 220), { size: 10 });
    page.text(MARGIN + 230, y, line.basis.unit === "carton" ? `${line.basis.cartons} cartons` : `${line.basis.tiles} tiles`, { size: 10 });
    page.text(right, y, money(line.totalMinor), { size: 10, align: "right" });
    y += 11;
    page.text(MARGIN, y, fitText(`Rooms: ${line.rooms.join(", ")} · ${line.unitPrice} ${currency} ${{ tile: "per tile", carton: "per carton", m2: "per m2" }[line.priceUnit]}`, 8, 380), { size: 8, fill: MUTED });
  }
  y += 10; page.line(MARGIN, y, right, y);
  const row = (label, value, bold = false) => { y += 16; page.text(MARGIN + 300, y, label, { size: 10, bold }); page.text(right, y, value, { size: 10, bold, align: "right" }); };
  row("Subtotal", money(pricing.subtotalMinor));
  const discounts = pricing.lineDiscountsMinor + pricing.quoteDiscountMinor;
  if (discounts > 0) row("Discounts", `-${money(discounts)}`);
  if (pricing.deliveryMinor > 0) row("Delivery", money(pricing.deliveryMinor));
  if (pricing.taxMinor > 0) row(pricing.pricesIncludeTax ? "Tax (included)" : "Tax", money(pricing.taxMinor));
  row("Total", money(pricing.totalMinor), true);
  y += 30;
  const notes = [
    "This is a quote, not a tax invoice. Quantities are a planning estimate.",
    "The seller confirms stock, final price and delivery with you before any order.",
    quote.deliveryArea ? `Delivery area: ${quote.deliveryArea}` : null,
    `Questions: ${quote.supportContact || quote.sellerWhatsapp}`,
  ].filter(Boolean);
  for (const note of notes) { page.text(MARGIN, y, fitText(note, 8, right - MARGIN), { size: 8, fill: MUTED }); y += 11; }
  if (quote.termsText) {
    y += 6;
    page.text(MARGIN, y, "Terms", { size: 8, bold: true, fill: MUTED }); y += 11;
    for (const paragraph of String(quote.termsText).split(/\r?\n/).slice(0, 18)) { page.text(MARGIN, y, fitText(paragraph, 8, right - MARGIN), { size: 8, fill: MUTED }); y += 10; }
  }
  return doc.toBytes();
}
