import { notFound } from "next/navigation";
import Link from "next/link";
import { getBusinessContext } from "../../../../lib/business/context.js";
import { getQuotes } from "../../../../lib/data/quotes.js";
import { formatMoney, } from "../../../../lib/business/money.js";

export const metadata = { title: "Quotes" };

const STATE_LABEL = { sent: "Sent", changes_requested: "Changes requested", superseded: "Superseded", accepted: "Customer wants to go ahead", declined: "Declined", expired: "Expired", withdrawn: "Withdrawn", draft: "Draft" };

export default async function QuotesPage() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  if (!context.canSell) notFound();
  const quotes = await getQuotes();
  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero">
        <div><span className="eyebrow-chip">{context.active.name}</span><h1>Quotes.</h1>
          <p>Every quote keeps its versions. A revised quote never overwrites the one the customer received.</p></div>
        <div className="workspace-count"><strong>{quotes.length}</strong><span>Quotes</span></div>
      </section>
      {quotes.length ? (
        <div className="takeoff-table-wrap"><table className="takeoff-table">
          <thead><tr><th>Quote</th><th>Customer</th><th>Total</th><th>Status</th><th>Valid until</th></tr></thead>
          <tbody>{quotes.map((quote) => (
            <tr key={quote.id}>
              <td><Link href={`/business/quotes/${quote.id}`}>{quote.quote_number}</Link><br /><small>Version {quote.latest?.version_number}</small></td>
              <td>{quote.customer?.name}</td>
              <td>{quote.latest ? formatMoney(quote.latest.pricing.totalMinor, context.active.currency) : ""}</td>
              <td>{STATE_LABEL[quote.latest?.state] || quote.latest?.state}</td>
              <td>{quote.latest ? new Date(quote.latest.valid_until).toLocaleDateString("en-AE", { timeZone: "Asia/Dubai", dateStyle: "medium" }) : ""}</td>
            </tr>))}</tbody>
        </table></div>
      ) : (
        <section className="business-panel"><h2>No quotes yet.</h2><p className="business-note">Create the first one from a room size and a tile.</p><Link className="primary-action inline-action" href="/business/quotes/new">New quote</Link></section>
      )}
    </main>
  );
}
