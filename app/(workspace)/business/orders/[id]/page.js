import Link from "next/link";
import { notFound } from "next/navigation";
import { getBusinessContext } from "../../../../../lib/business/context.js";
import { getOrder } from "../../../../../lib/data/orders.js";
import { formatMoney } from "../../../../../lib/business/money.js";
import OrderActions from "../../../../../components/business/OrderActions.jsx";

export const metadata = { title: "Order" };

const LABEL = { requested: "Needs your confirmation", confirmed: "Confirmed", ready: "Ready", delivered: "Delivered", cancelled: "Cancelled" };
const when = (value) => new Date(value).toLocaleString("en-AE", { timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short" });

export default async function OrderPage({ params }) {
  const { id } = await params;
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  if (!context.canSell) notFound();
  const order = await getOrder(id);
  if (!order) notFound();
  const open = ["requested", "confirmed", "ready"].includes(order.status);

  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero">
        <div><span className="eyebrow-chip">{LABEL[order.status]}</span><h1>{order.order_number}</h1>
          <p>{order.customer?.name}{order.customer?.whatsapp_e164 ? ` · ${order.customer.whatsapp_e164}` : ""} · from <Link href={`/business/quotes/${order.quote?.id}`}>{order.quote?.quote_number}</Link></p></div>
        <div className="workspace-count"><strong>{formatMoney(order.quote_total_minor, order.currency)}</strong><span>Quote total</span></div>
      </section>
      {order.differs_from_quote && <p className="business-error">Confirmed quantities differ from the accepted quote. The customer has to agree to the change; the total above is still the quote’s.</p>}
      <section className="business-panel">
        <h2>Lines</h2>
        <div className="takeoff-table-wrap"><table className="takeoff-table">
          <thead><tr><th>Tile</th><th>Quoted</th><th>Confirmed</th></tr></thead>
          <tbody>{order.lines.map((line) => (
            <tr key={line.id}><td>{line.product_name}<br /><small>{line.product_code}</small></td><td>{line.requested_quantity} {line.quantity_unit}</td>
              <td>{line.confirmed_quantity == null ? "–" : `${line.confirmed_quantity} ${line.quantity_unit}`}</td></tr>))}</tbody>
        </table></div>
        {order.seller_note && <p className="business-note">Note: {order.seller_note}</p>}
      </section>
      {open && <OrderActions order={order} />}
      <section className="business-panel">
        <h2>History</h2>
        <ul className="business-checklist">{order.events.map((event) => (
          <li key={event.id}><span><strong>{LABEL[event.to_status]}</strong>{event.note && <><br />{event.note}</>}</span><small>{when(event.created_at)}</small></li>))}</ul>
      </section>
    </main>
  );
}
