import { getCustomerQuote } from "../../../../lib/data/customer-quote.js";
import { quotePdf } from "../../../../lib/business/quote-pdf.js";

export async function GET(_request, { params }) {
  const { token } = await params;
  const quote = await getCustomerQuote(token);
  if (!quote) return new Response("This link is no longer available.", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(quotePdf(quote), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${quote.quoteNumber}.pdf"`, "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}
