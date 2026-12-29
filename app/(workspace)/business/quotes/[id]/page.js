import Link from "next/link";
import { notFound } from "next/navigation";
import { getBusinessContext } from "../../../../../lib/business/context.js";
import { getQuote } from "../../../../../lib/data/quotes.js";
import { formatMoney } from "../../../../../lib/business/money.js";
import { getOrderIdForQuote } from "../../../../../lib/data/orders.js";
import { CreateOrderButton } from "../../../../../components/business/OrderActions.jsx";
import QuoteActions from "../../../../../components/business/QuoteActions.jsx";

export const metadata = { title: "Quote" };

const STATE_LABEL = { sent: "Sent", changes_requested: "Changes requested", superseded: "Superseded", accepted: "Customer wants to go ahead", declined: "Declined", expired: "Expired", withdrawn: "Withdrawn", draft: "Draft" };
const RESPONSE_LABEL = { accept: "Wants to go ahead", decline: "Declined", request_changes: "Asked for changes", request_refresh: "Asked for a refreshed quote" };
const when = (value) => new Date(value).toLocaleString("en-AE", { timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short" });

export default async function QuotePage({ params }) {
  const { id } = await params;
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  if (!context.canSell) notFound();
  const quote = await getQuote(id);
  if (!quote) notFound();
  const latest = quote.versions[0];
  const currency = context.active.currency;
  const orderId = latest.state === "accepted" ? await getOrderIdForQuote(quote.id) : null;
  const revisable = ["sent", "changes_requested", "expired"].includes(latest.state);

  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero">
        <div><span className="eyebrow-chip">{STATE_LABEL[latest.state]}</span><h1>{quote.quote_number}</h1>
          <p>{quote.customer?.name} · {quote.customer?.whatsapp_e164}</p></div>
        <div className="workspace-count"><strong>{formatMoney(latest.pricing.totalMinor, currency)}</strong><span>Version {latest.version_number}</span></div>
      </section>

      <section className="business-panel">
        <div className="business-panel-head"><h2>Latest version</h2>{latest.plan?.job && <a className="header-button" href={`/business/quotes/${quote.id}/installation-report`} target="_blank" rel="noopener noreferrer">Installation report (PDF)</a>}{revisable && <Link className="primary-action inline-action" href={`/business/quotes/${quote.id}/revise`}>Revise quote</Link>}</div>
        <p className="business-note">Valid until {when(latest.valid_until)}. Sent {when(latest.sent_at)}.</p>
        <div className="takeoff-table-wrap"><table className="takeoff-table">
          <thead><tr><th>Tile</th><th>Rooms</th><th>Quantity</th><th>Total</th></tr></thead>
          <tbody>{latest.pricing.lines.map((line) => (
            <tr key={line.productId}><td>{line.name}<br /><small>{line.code}</small></td><td>{line.rooms.join(", ")}</td>
              <td>{line.basis.unit === "carton" ? `${line.basis.cartons} cartons` : `${line.basis.tiles} tiles`}</td><td>{formatMoney(line.totalMinor, currency)}</td></tr>))}</tbody>
        </table></div>
        {latest.internal?.internal?.belowFloor && <p className="business-error">This version was priced below your floor price on at least one line. Only your team sees this.</p>}
        {latest.state !== "withdrawn" && !quote.customer?.anonymised_at && <QuoteActions quoteId={quote.id} versionId={latest.id} canWithdraw={["sent", "changes_requested"].includes(latest.state)} customerId={quote.customer?.id} canRemoveCustomer={context.isOwner} />}
      </section>

      {latest.state === "accepted" && (
        <section className="business-panel">
          <h2>Order</h2>
          {orderId ? <p className="business-note"><Link href={`/business/orders/${orderId}`}>Open the order request</Link></p>
            : <><p className="business-note">The customer accepted this version. That is intent, not an order: create an order request, then confirm quantities you can supply.</p><CreateOrderButton quoteId={quote.id} /></>}
        </section>
      )}

      <section className="business-panel">
        <h2>Customer responses</h2>
        {quote.responses.length ? <ul className="business-checklist">{quote.responses.map((response) => (
          <li key={response.id}><span><strong>{RESPONSE_LABEL[response.kind]}</strong>{response.message && <><br />{response.message}</>}</span><small>{when(response.created_at)}</small></li>))}</ul>
          : <p className="business-note">No response yet. Acceptance only tells you the customer would like to go ahead. You still confirm stock, price and terms with them.</p>}
      </section>

      <section className="business-panel">
        <h2>Versions</h2>
        <ul className="business-checklist">{quote.versions.map((version) => (
          <li key={version.id}><span>Version {version.version_number} · {formatMoney(version.pricing.totalMinor, currency)}</span><small>{STATE_LABEL[version.state]} · {when(version.sent_at)}</small></li>))}</ul>
      </section>
    </main>
  );
}
