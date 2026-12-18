"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmOrderAction, createOrderAction, setOrderStatusAction } from "../../app/actions/orders.js";

export function CreateOrderButton({ quoteId }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <div>
      <button type="button" className="primary-action inline-action" disabled={pending} onClick={() => startTransition(async () => {
        const result = await createOrderAction(quoteId);
        if (result.ok) router.push(`/business/orders/${result.orderId}`); else setMessage(result.error);
      })}>Create order request</button>
      {message && <p className="auth-feedback auth-error" role="alert">{message}</p>}
    </div>
  );
}

const NEXT = { confirmed: [["ready", "Mark ready"]], ready: [["delivered", "Mark delivered"]] };

export default function OrderActions({ order }) {
  const router = useRouter();
  const [quantities, setQuantities] = useState(() => Object.fromEntries(order.lines.map((line) => [line.id, String(line.requested_quantity)])));
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const run = (action) => startTransition(async () => {
    const result = await action();
    if (result.ok) { setMessage(""); setNote(""); router.refresh(); } else setMessage(result.error);
  });
  const canCancel = ["requested", "confirmed", "ready"].includes(order.status);

  return (
    <section className="business-panel">
      {order.status === "requested" && (
        <form className="business-form" onSubmit={(event) => {
          event.preventDefault();
          const parsed = {};
          for (const line of order.lines) {
            if (!/^\d{1,7}$/.test(quantities[line.id] || "")) { setMessage("Enter a whole number for every line."); return; }
            parsed[line.id] = Number(quantities[line.id]);
          }
          run(() => confirmOrderAction(order.id, parsed, note));
        }}>
          <h2>Confirm quantities</h2>
          <p className="business-note">Confirm only what you can supply. If you change a quantity, say why: the customer has to agree to the new quantity and price, which TileLoop does not recalculate here.</p>
          {order.lines.map((line) => (
            <div className="business-field" key={line.id}><label htmlFor={`q-${line.id}`}>{line.product_name} ({line.quantity_unit}, quoted {line.requested_quantity})</label>
              <input id={`q-${line.id}`} className="text-control" inputMode="numeric" value={quantities[line.id]} onChange={(event) => setQuantities({ ...quantities, [line.id]: event.target.value })} /></div>
          ))}
        </form>
      )}
      <div className="business-form">
        <div className="business-field"><label htmlFor="orderNote">Note {order.status === "requested" ? "(needed if quantities change)" : "(needed to cancel)"}</label>
          <input id="orderNote" className="text-control" maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} /></div>
        <div className="quote-actions">
          {order.status === "requested" && <button type="button" className="primary-action inline-action" disabled={pending} onClick={() => document.querySelector("form.business-form")?.requestSubmit()}>Confirm order</button>}
          {(NEXT[order.status] || []).map(([to, label]) => <button key={to} type="button" className="primary-action inline-action" disabled={pending} onClick={() => run(() => setOrderStatusAction(order.id, to, note))}>{label}</button>)}
          {canCancel && <button type="button" className="text-button" disabled={pending} onClick={() => { if (confirm("Cancel this order?")) run(() => setOrderStatusAction(order.id, "cancelled", note)); }}>Cancel order</button>}
        </div>
        {message && <p className="auth-feedback auth-error" role="alert">{message}</p>}
      </div>
    </section>
  );
}
