import test from "node:test";
import assert from "node:assert/strict";
import { quotePdf } from "../lib/business/quote-pdf.js";

const quote = {
  quoteNumber: "Q-0001", versionNumber: 2, sellerName: "Demo Showroom", sellerWhatsapp: "+971500000001", currency: "AED", validUntil: "2026-12-25T10:00:00Z", deliveryArea: "Ras Al Khaimah", termsText: "Seller confirms stock.",
  pricing: { subtotalMinor: 249600, lineDiscountsMinor: 0, quoteDiscountMinor: 0, deliveryMinor: 0, taxMinor: 12480, pricesIncludeTax: false, totalMinor: 262080,
    lines: [{ name: "Demo Grey", code: "G-1", rooms: ["Living"], basis: { unit: "carton", cartons: 26 }, unitPrice: "96", priceUnit: "carton", totalMinor: 249600 }] },
};

test("the quote PDF is a PDF with the customer figures", () => {
  const bytes = quotePdf(quote);
  const text = Buffer.from(bytes).toString("latin1");
  assert.ok(text.startsWith("%PDF"));
  assert.ok(text.includes("Q-0001") && text.includes("2,620.80"));
  assert.ok(text.includes("not a tax invoice"));
});

test("internal fields passed by mistake are not printed", () => {
  const text = Buffer.from(quotePdf({ ...quote, internal: { floorTotal: "99999" }, floorPrice: "88888" })).toString("latin1");
  assert.ok(!text.includes("99999") && !text.includes("88888"));
});
