import { notFound } from "next/navigation";
import Link from "next/link";
import { getBusinessContext } from "../../../../../lib/business/context.js";
import { getProducts } from "../../../../../lib/data/business.js";
import { toBuilderProducts } from "../../../../../lib/business/quote-input.js";
import { quoteReadiness } from "../../../../../lib/business/settings.js";
import QuoteBuilder from "../../../../../components/business/QuoteBuilder.jsx";

export const metadata = { title: "New quote" };

export default async function NewQuotePage() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  if (!context.canSell) notFound();
  const rows = await getProducts({ includeFloor: true });
  const products = toBuilderProducts(rows);
  const readiness = quoteReadiness(context.settings, { pricedProducts: Object.keys(products).length });
  const { settings, active } = context;

  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero">
        <div>
          <span className="eyebrow-chip">{active.name}</span>
          <h1>New quote.</h1>
          <p>Enter the rooms, choose the tile, and the quote prices itself. Customer details are asked only when you send.</p>
        </div>
      </section>
      {!readiness.ready ? (
        <section className="business-panel">
          <h2>Finish setup first.</h2>
          <ul className="business-checklist">{readiness.missing.map((item) => <li key={item.key}><span>{item.label}</span><Link href={item.key === "products" ? "/business/products" : "/business/settings"}>Open</Link></li>)}</ul>
        </section>
      ) : (
        <QuoteBuilder products={products} currency={active.currency} orgId={active.id}
          settings={{ reserve_percent: settings.reserve_percent, tax_rate_percent: settings.tax_rate_percent, prices_include_tax: settings.prices_include_tax }} />
      )}
    </main>
  );
}
