import { notFound } from "next/navigation";
import { getBusinessContext } from "../../../../../../lib/business/context.js";
import { getProducts } from "../../../../../../lib/data/business.js";
import { getQuote } from "../../../../../../lib/data/quotes.js";
import { toBuilderProducts } from "../../../../../../lib/business/quote-input.js";
import QuoteBuilder from "../../../../../../components/business/QuoteBuilder.jsx";

export const metadata = { title: "Revise quote" };

export default async function ReviseQuotePage({ params }) {
  const { id } = await params;
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  if (!context.canSell) notFound();
  const quote = await getQuote(id);
  if (!quote) notFound();
  const products = toBuilderProducts(await getProducts({ includeFloor: true }));
  const plan = quote.versions[0].plan;
  const initial = {
    rooms: plan.rooms.map((room) => ({ name: room.name, widthM: room.widthM, lengthM: room.lengthM, productId: room.productId })),
    strategy: plan.strategy || "balanced",
    spares: plan.spares || {},
    assumptions: { pattern: plan.assumptions?.pattern || "straight", groutMm: String(plan.assumptions?.groutMm ?? 3), kerfMm: String(plan.assumptions?.kerfMm ?? 3), reservePercent: String(plan.reservePercent) },
  };
  const { settings, active } = context;
  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero"><div><span className="eyebrow-chip">{active.name}</span><h1>Revise {quote.quote_number}.</h1>
        <p>Prices and quantities are recalculated from your current catalog. The version the customer has stays on record.</p></div></section>
      <QuoteBuilder products={products} currency={active.currency} orgId={active.id} initial={initial}
        revise={{ quoteId: quote.id, quoteNumber: quote.quote_number }}
        settings={{ reserve_percent: settings.reserve_percent, tax_rate_percent: settings.tax_rate_percent, prices_include_tax: settings.prices_include_tax }} />
    </main>
  );
}
