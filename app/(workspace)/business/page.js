import Link from "next/link";
import { getBusinessContext } from "../../../lib/business/context.js";
import { getBusinessOverview } from "../../../lib/data/business.js";

export const metadata = { title: "Overview" };

export default async function BusinessOverviewPage() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  const overview = await getBusinessOverview();
  const { ready, missing } = overview.readiness;

  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero">
        <div>
          <span className="eyebrow-chip">{context.active.name}</span>
          <h1>Room to quote.</h1>
          <p>Enter a room, pick a tile, see cartons and the total, and send the quote to the customer's phone. Quantities are planner estimates; the seller confirms stock and terms.</p>
        </div>
        <div className="workspace-count"><strong>{overview.priced}</strong><span>Priced products</span></div>
      </section>

      <section className="business-panel" aria-labelledby="setup-heading">
        <div className="business-panel-head"><div><span className="field-kicker">Setup</span><h2 id="setup-heading">{ready ? "Ready to send quotes" : "Before your first quote"}</h2></div>
          {ready && <Link className="primary-action inline-action" href="/business/quotes/new">New quote</Link>}</div>
        {ready ? <p className="business-note">Quote validity, a WhatsApp number and at least one priced product are in place.</p> : (
          <ul className="business-checklist">
            {missing.map((item) => (
              <li key={item.key}>
                <span>{item.label}</span>
                <Link href={item.key === "products" ? "/business/products" : "/business/settings"}>{item.key === "products" ? "Add products" : "Open settings"}</Link>
              </li>
            ))}
          </ul>
        )}
        {!context.isOwner && !ready && <p className="business-note">Only an organisation owner can change settings and products.</p>}
      </section>
    </main>
  );
}
