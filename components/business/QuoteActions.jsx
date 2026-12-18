"use client";

import { useState, useTransition } from "react";
import { anonymiseCustomerAction, issueLinkAction, withdrawQuoteAction } from "../../app/actions/quotes.js";

export default function QuoteActions({ quoteId, versionId, canWithdraw, customerId = null, canRemoveCustomer = false }) {
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <div className="quote-actions">
      <button type="button" className="text-button" disabled={pending} onClick={() => startTransition(async () => {
        const result = await issueLinkAction(versionId);
        if (result.ok) { setLink(result.url); setMessage(""); } else setMessage(result.error);
      })}>Create a new link</button>
      {canWithdraw && <button type="button" className="text-button" disabled={pending} onClick={() => {
        if (!confirm("Withdraw this quote? Its links stop working for the customer.")) return;
        startTransition(async () => { const result = await withdrawQuoteAction(quoteId); setMessage(result.ok ? "Withdrawn." : result.error); });
      }}>Withdraw quote</button>}
      {canRemoveCustomer && customerId && <button type="button" className="text-button" disabled={pending} onClick={() => {
        if (!confirm("Remove this customer's name and number? The quote stays on record without them, and their links stop working. This cannot be undone.")) return;
        startTransition(async () => { const result = await anonymiseCustomerAction(customerId); setMessage(result.ok ? "Customer removed." : result.error); });
      }}>Remove customer details</button>}
      {link && <input className="text-control" readOnly value={link} aria-label="New customer link" onFocus={(event) => event.target.select()} />}
      {message && <p className="business-note" role="status">{message}</p>}
    </div>
  );
}
