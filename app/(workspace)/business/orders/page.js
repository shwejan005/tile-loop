import Link from "next/link";
import { notFound } from "next/navigation";
import { getBusinessContext } from "../../../../lib/business/context.js";
import { getOrders } from "../../../../lib/data/orders.js";
import { formatMoney } from "../../../../lib/business/money.js";

export const metadata = { title: "Orders" };

const ORDER_STATUS_LABEL = { requested: "Needs your confirmation", confirmed: "Confirmed", ready: "Ready", delivered: "Delivered", cancelled: "Cancelled" };

export default async function OrdersPage() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  if (!context.canSell) notFound();
  const orders = await getOrders();
  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero">
        <div>
          <span className="eyebrow-chip">{context.active.name}</span>
          <h1>Orders.</h1>
          <p>Order requests start from a quote the customer accepted, and become orders only when you confirm quantities. TileLoop does not take payment, reserve stock or arrange delivery. This is an early record-keeping tool.</p>
        </div>
        <div className="workspace-count"><strong>{orders.filter((order) => order.status === "requested").length}</strong><span>Need confirming</span></div>
      </section>
      {orders.length ? (
        <div className="takeoff-table-wrap"><table className="takeoff-table">
          <thead><tr><th>Order</th><th>Customer</th><th>Quote total</th><th>Status</th></tr></thead>
          <tbody>{orders.map((order) => (
            <tr key={order.id}><td><Link href={`/business/orders/${order.id}`}>{order.order_number}</Link><br /><small>from {order.quote?.quote_number}</small></td>
              <td>{order.customer?.name}</td><td>{formatMoney(order.quote_total_minor, order.currency)}</td>
              <td>{ORDER_STATUS_LABEL[order.status]}{order.differs_from_quote && <><br /><small>differs from quote</small></>}</td></tr>))}</tbody>
        </table></div>
      ) : <section className="business-panel"><h2>No orders yet.</h2><p className="business-note">Open an accepted quote and choose “Create order request”.</p></section>}
    </main>
  );
}
