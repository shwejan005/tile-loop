import { getBusinessContext } from "../../../../../../lib/business/context.js";
import { getQuote } from "../../../../../../lib/data/quotes.js";
import { getProducts } from "../../../../../../lib/data/business.js";
import { installationReportPdf } from "../../../../../../lib/job/installation-report.js";

/** Seller-only installer report for the latest version, or `?version=n`. It reads the saved calculation, never recomputes. */
export async function GET(request, { params }) {
  const { id } = await params;
  const context = await getBusinessContext();
  if (context.status !== "ready" || !context.canSell) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const quote = await getQuote(id);
  if (!quote) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const wanted = Number(new URL(request.url).searchParams.get("version"));
  const version = Number.isInteger(wanted) && wanted > 0 ? quote.versions.find((v) => v.version_number === wanted) : quote.versions[0];
  if (!version?.plan?.job) return new Response("This version has no saved layout calculation.", { status: 404, headers: { "cache-control": "no-store" } });
  const products = await getProducts({});
  const productNames = Object.fromEntries(products.map((p) => [p.id, [p.brand, p.name || p.product_code].filter(Boolean).join(" ")]));
  const bytes = installationReportPdf({ quoteNumber: quote.quote_number, versionNumber: version.version_number, sellerName: context.active.name, plan: version.plan, productNames });
  return new Response(bytes, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${quote.quote_number}-installation.pdf"`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
