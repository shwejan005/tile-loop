import Link from "next/link";
import { getBusinessContext } from "../../../lib/business/context.js";
import { getBusinessOverview } from "../../../lib/data/business.js";
import { getQuotes } from "../../../lib/data/quotes.js";
import { getOrders } from "../../../lib/data/orders.js";
import { getStock } from "../../../lib/data/stock.js";
import { nextActions } from "../../../lib/business/next-actions.js";

export const metadata = { title: "Overview" };

export default async function BusinessOverviewPage() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  const overview = await getBusinessOverview();
  const { ready, missing } = overview.readiness;
  const [quotes, orders, { entries }] = await Promise.all([context.canSell ? getQuotes() : [], getOrders(), getStock()]);
  const actions = nextActions({ quotes, orders, stock: entries, canSell: context.canSell, canManageStock: context.canManageStock });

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

      <section className="business-panel" aria-labelledby="actions-heading">
        <div className="business-panel-head"><div><span className="field-kicker">Today</span><h2 id="actions-heading">Needs attention</h2></div></div>
        {actions.length ? (
          <ul className="business-checklist">{actions.map((item) => <li key={item.key}><span>{item.label}</span><Link href={item.href}>Open</Link></li>)}</ul>
        ) : <p className="business-note">Nothing needs attention. This list is worked out from your current quotes, orders and stock, so it is only as complete as what has been entered.</p>}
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
