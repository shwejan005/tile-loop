import { notFound } from "next/navigation";
import Link from "next/link";
import { getBusinessContext } from "../../../../../lib/business/context.js";
import { getProducts } from "../../../../../lib/data/business.js";
import { getBusinessProject } from "../../../../../lib/data/business-projects.js";
import { toBuilderProducts } from "../../../../../lib/business/quote-input.js";
import { quoteReadiness } from "../../../../../lib/business/settings.js";
import QuoteBuilder from "../../../../../components/business/QuoteBuilder.jsx";

export const metadata = { title: "Project" };

export default async function ProjectPage({ params }) {
  const { id } = await params;
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  if (!context.canSell) notFound();
  const project = await getBusinessProject(id);
  if (!project) notFound();
  const products = toBuilderProducts(await getProducts({ includeFloor: true }));
  const readiness = quoteReadiness(context.settings, { pricedProducts: Object.keys(products).length });
  const { settings, active } = context;
  const saved = project.settings || {};
  const initial = {
    rooms: project.rooms.map((room) => ({ name: room.name, widthM: String(room.width_mm / 1000), lengthM: String(room.length_mm / 1000), productId: room.product_id || "", geometry: room.geometry || null })),
    strategy: saved.strategy || "balanced",
    spares: saved.spares || {},
    assumptions: saved.assumptions ? { pattern: saved.assumptions.pattern || "straight", groutMm: String(saved.assumptions.groutMm ?? 3), kerfMm: String(saved.assumptions.kerfMm ?? 3), reservePercent: String(saved.assumptions.reservePercent ?? settings.reserve_percent ?? 10) } : undefined,
  };
  if (!initial.rooms.length) delete initial.rooms;
  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero"><div><span className="eyebrow-chip">{active.name}</span><h1>{project.name}</h1>
        <p>{project.quotes.length ? `Quotes: ${project.quotes.map((q) => q.quote_number).join(", ")}. ` : ""}Changing the project never changes a quote you already sent; sending again from here makes a new quote.</p></div></section>
      {!readiness.ready ? (
        <section className="business-panel"><h2>Finish setup first.</h2>
          <ul className="business-checklist">{readiness.missing.map((item) => <li key={item.key}><span>{item.label}</span><Link href={item.key === "products" ? "/business/products" : "/business/settings"}>Open</Link></li>)}</ul></section>
      ) : <QuoteBuilder products={products} currency={active.currency} orgId={active.id} project={{ id: project.id, name: project.name, location: project.location, reference: project.reference }} initial={initial}
        settings={{ reserve_percent: settings.reserve_percent, tax_rate_percent: settings.tax_rate_percent, prices_include_tax: settings.prices_include_tax }} />}
    </main>
  );
}
