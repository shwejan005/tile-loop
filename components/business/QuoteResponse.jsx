"use client";

import { useState, useTransition } from "react";
import { respondToQuoteAction } from "../../app/actions/customer-quote.js";

const DONE = { accept: "Thanks. The seller knows you would like to go ahead and will confirm stock, price and delivery with you.", decline: "Thanks. The seller has been told you are not going ahead.", request_changes: "Thanks. The seller has your message and will send a revised quote.", request_refresh: "Thanks. The seller has been asked for a refreshed quote." };

export default function QuoteResponse({ token, mode, whatsappHref }) {
  const [open, setOpen] = useState(null);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(kind) {
    setError("");
    startTransition(async () => {
      const response = await respondToQuoteAction(token, kind, message);
      if (response.ok) setResult(DONE[kind]); else setError(response.error);
    });
  }

  if (result) return <p className="cq-done" role="status">{result}</p>;

  return (
    <div className="cq-respond">
      {mode === "current" && (
        <>
          {open === "accept" && (
            <div className="cq-confirm" role="group" aria-label="Confirm">
              <p>This tells {" "}the seller you would like to go ahead. It is not a payment and not a confirmed order: the seller checks stock and confirms price and delivery with you.</p>
              <div className="cq-row"><button type="button" className="cq-primary" disabled={pending} onClick={() => submit("accept")}>Yes, tell the seller</button><button type="button" className="cq-secondary" onClick={() => setOpen(null)}>Back</button></div>
            </div>
          )}
          {(open === "request_changes" || open === "decline") && (
            <div className="cq-confirm">
              <label htmlFor="cq-message">{open === "decline" ? "Anything you would like the seller to know (optional)" : "What would you like changed?"}</label>
              <textarea id="cq-message" maxLength={1000} rows={3} value={message} onChange={(event) => setMessage(event.target.value)} />
              <div className="cq-row"><button type="button" className="cq-primary" disabled={pending} onClick={() => submit(open)}>Send</button><button type="button" className="cq-secondary" onClick={() => setOpen(null)}>Back</button></div>
            </div>
          )}
          {!open && (
            <div className="cq-bar">
              <button type="button" className="cq-primary" onClick={() => setOpen("accept")}>I would like to go ahead</button>
              {whatsappHref && <a className="cq-secondary" href={whatsappHref} target="_blank" rel="noopener noreferrer">Message on WhatsApp</a>}
              <button type="button" className="cq-link" onClick={() => setOpen("request_changes")}>Ask for changes</button>
              <button type="button" className="cq-link" onClick={() => setOpen("decline")}>Not for me</button>
            </div>
          )}
        </>
      )}
      {mode === "expired" && (
        <div className="cq-bar">
          <button type="button" className="cq-primary" disabled={pending} onClick={() => submit("request_refresh")}>Ask for a refreshed quote</button>
          {whatsappHref && <a className="cq-secondary" href={whatsappHref} target="_blank" rel="noopener noreferrer">Message on WhatsApp</a>}
        </div>
      )}
      {!["current", "expired"].includes(mode) && whatsappHref && <div className="cq-bar"><a className="cq-secondary" href={whatsappHref} target="_blank" rel="noopener noreferrer">Message on WhatsApp</a></div>}
      {error && <p className="cq-error" role="alert">{error}</p>}
    </div>
  );
}
