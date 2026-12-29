"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { prepareQuote } from "../../lib/business/quote-input.js";
import { compareTilesForRoom } from "../../lib/business/recommend.js";
import { formatMoney } from "../../lib/business/money.js";
import { sendQuoteAction } from "../../app/actions/quotes.js";

const PATTERNS = [["straight", "Straight lay"], ["half-offset", "Half-offset"], ["third-offset", "One-third offset"], ["two-thirds-offset", "Two-thirds offset"], ["quarter-offset", "Quarter offset"], ["diagonal", "Diagonal"], ["diagonal-half-offset", "Diagonal half-offset"], ["herringbone", "Herringbone"]];
const DRAFT_KEY = "tileloop-business-quote-draft";
const newRoom = (productId = "") => ({ id: crypto.randomUUID(), name: "", widthM: "", lengthM: "", productId });
const PRICE_UNIT = { tile: "per tile", carton: "per carton", m2: "per m²" };

export default function QuoteBuilder({ products, settings, currency, orgId, revise = null, initial = null }) {
  const list = useMemo(() => Object.values(products), [products]);
  const [rooms, setRooms] = useState(() => initial ? initial.rooms.map((room) => ({ ...newRoom(), ...room, productId: products[room.productId] ? room.productId : "" })) : [newRoom(list[0]?.id || "")]);
  const [search, setSearch] = useState("");
  const [assumptions, setAssumptions] = useState(initial?.assumptions || { pattern: "straight", groutMm: "3", kerfMm: "3", reservePercent: String(settings.reserve_percent ?? 10) });
  const [adjustments, setAdjustments] = useState({});
  const [quoteDiscount, setQuoteDiscount] = useState({ kind: "percent", value: "", reason: "" });
  const [deliveryAmount, setDeliveryAmount] = useState("");
  const [customer, setCustomer] = useState({ name: "", whatsapp: "", consent: false });
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [sent, setSent] = useState(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [restored, setRestored] = useState(false);
  const [compare, setCompare] = useState(null);

  // Recover an unsent draft after a dropped connection or an accidental refresh. Prices are never stored: only what was typed.
  useEffect(() => {
    if (revise) { setRestored(true); return; }
    try {
      const saved = JSON.parse(localStorage.getItem(`${DRAFT_KEY}:${orgId}`) || "null");
      if (saved?.rooms?.length) {
        setRooms(saved.rooms.map((room) => ({ ...room, productId: products[room.productId] ? room.productId : "" })));
        setAssumptions((current) => ({ ...current, ...saved.assumptions }));
        setDeliveryAmount(saved.deliveryAmount || "");
        setCustomer((current) => ({ ...current, name: saved.customerName || "", whatsapp: saved.customerWhatsapp || "" }));
      }
    } catch { /* a corrupt draft is ignored */ }
    setRestored(true);
  }, [orgId, products, revise]);
  useEffect(() => {
    if (!restored || sent) return;
    try { localStorage.setItem(`${DRAFT_KEY}:${orgId}`, JSON.stringify({ rooms, assumptions, deliveryAmount, customerName: customer.name, customerWhatsapp: customer.whatsapp })); } catch { /* storage full or blocked */ }
  }, [rooms, assumptions, deliveryAmount, customer.name, customer.whatsapp, restored, sent, orgId]);

  const input = { rooms, assumptions, adjustments, quoteDiscount, deliveryAmount };
  const prepared = useMemo(() => {
    const ready = rooms.filter((room) => room.productId && room.widthM && room.lengthM);
    if (!ready.length) return { ok: false, errors: [] };
    return prepareQuote({ input: { ...input, rooms: ready }, products, settings });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rooms, assumptions, adjustments, quoteDiscount, deliveryAmount, products, settings]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? list.filter((p) => `${p.name} ${p.code}`.toLowerCase().includes(q)) : list;
  }, [list, search]);

  const quote = prepared.ok ? prepared.quote : null;
  const money = (minor) => formatMoney(minor, currency);
  const updateRoom = (id, patch) => setRooms((current) => current.map((room) => (room.id === id ? { ...room, ...patch } : room)));
  const setAdjustment = (productId, patch) => setAdjustments((current) => ({ ...current, [productId]: { ...current[productId], ...patch } }));

  function send() {
    setError("");
    startTransition(async () => {
      const result = await sendQuoteAction({
        idempotencyKey, quoteId: revise?.quoteId || null, customer, projectName: "",
        rooms: rooms.filter((room) => room.productId && room.widthM && room.lengthM).map(({ id: _id, ...room }) => room),
        assumptions, adjustments, quoteDiscount: quoteDiscount.value ? quoteDiscount : null, deliveryAmount,
      });
      if (!result.ok) { setError(result.error); return; }
      try { localStorage.removeItem(`${DRAFT_KEY}:${orgId}`); } catch { /* ignore */ }
      setSent(result);
    });
  }

  if (sent) {
    return (
      <section className="business-panel" aria-live="polite">
        <span className="eyebrow-chip">Quote {sent.quoteNumber} sent</span>
        <h2>Share the link with your customer.</h2>
        <p className="business-note">This link is shown once. If you lose it, open the quote and create a new link.</p>
        <div className="quote-share">
          <input className="text-control" readOnly value={sent.url} aria-label="Customer quote link" onFocus={(event) => event.target.select()} />
          <button type="button" className="header-button" onClick={() => navigator.clipboard?.writeText(sent.url)}>Copy link</button>
          {sent.whatsapp && <a className="header-button" href={sent.whatsapp} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>}
        </div>
        <p className="business-note"><a href={`/business/quotes/${sent.quoteId}`}>Open the quote</a> · <a href="/business/quotes/new">Start another</a></p>
      </section>
    );
  }

  return (
    <div className="quote-builder">
      <section className="business-panel">
        <div className="business-panel-head"><h2>Rooms</h2><input className="text-control quote-search" type="search" placeholder="Search tiles by name or code" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search tiles" /></div>
        <p className="business-note">Rectangular rooms, in metres. For L-shaped rooms, columns and openings, use the installer planner.</p>
        <div className="quote-rooms">
          {rooms.map((room, index) => (
            <div className="quote-room" key={room.id}>
              <input className="text-control" placeholder={`Room ${index + 1}`} aria-label={`Room ${index + 1} name`} value={room.name} onChange={(event) => updateRoom(room.id, { name: event.target.value })} />
              <input className="text-control" inputMode="decimal" placeholder="Width m" aria-label={`Room ${index + 1} width in metres`} value={room.widthM} onChange={(event) => updateRoom(room.id, { widthM: event.target.value })} />
              <input className="text-control" inputMode="decimal" placeholder="Length m" aria-label={`Room ${index + 1} length in metres`} value={room.lengthM} onChange={(event) => updateRoom(room.id, { lengthM: event.target.value })} />
              <select className="text-control" aria-label={`Room ${index + 1} tile`} value={room.productId} onChange={(event) => updateRoom(room.id, { productId: event.target.value })}>
                <option value="">Choose a tile</option>
                {(room.productId && !visible.some((p) => p.id === room.productId) && products[room.productId] ? [products[room.productId], ...visible] : visible).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.code}</option>)}
              </select>
              <button type="button" className="text-button" disabled={rooms.length === 1} onClick={() => setRooms((current) => current.filter((r) => r.id !== room.id))}>Remove</button>
            </div>
          ))}
        </div>
        <button type="button" className="text-button" onClick={() => setRooms((current) => [...current, newRoom(current.at(-1)?.productId || "")])}>Add room</button>
        <div className="quote-compare">
          {rooms.filter((room) => room.widthM && room.lengthM).map((room, index) => (
            <button type="button" key={room.id} className="text-button" onClick={() => setCompare({ roomId: room.id, label: room.name || `Room ${index + 1}`, ...compareTilesForRoom({ room, products, settings, assumptions: { ...assumptions, reservePercent: Number(assumptions.reservePercent) } }) })}>Compare tiles for {room.name || `room ${index + 1}`}</button>
          ))}
          {compare && (
            <div className="business-note" role="region" aria-label="Tile comparison">
              <strong>Your team only: {compare.label}, {compare.considered} tiles compared.</strong> Customers never see this table. It ranks cost and leftover tiles only; it does not rank look or suitability.
              {[["Lowest cost", compare.lowestCost], ["Least surplus", compare.leastSurplus]].map(([title, list]) => (
                <div key={title}><h3>{title}</h3>
                  <ul className="business-checklist">{list.map((row) => (
                    <li key={row.productId}><span>{row.name} · {row.cartons ? `${row.cartons} cartons` : `${row.purchasedTiles} tiles`} · {money(row.totalMinor)} · {row.surplusTiles} spare tiles</span>
                      <button type="button" className="text-button" onClick={() => { updateRoom(compare.roomId, { productId: row.productId }); setCompare(null); }}>Use</button></li>))}</ul></div>))}
            </div>
          )}
        </div>
      </section>

      <details className="business-panel">
        <summary><strong>Assumptions</strong> · {PATTERNS.find(([id]) => id === assumptions.pattern)?.[1]}, {assumptions.groutMm} mm grout, {assumptions.reservePercent}% reserve</summary>
        <div className="business-form business-form-grid">
          <label className="business-field">Pattern<select className="text-control" value={assumptions.pattern} onChange={(event) => setAssumptions({ ...assumptions, pattern: event.target.value })}>{PATTERNS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label className="business-field">Grout joint (mm)<input className="text-control" inputMode="decimal" value={assumptions.groutMm} onChange={(event) => setAssumptions({ ...assumptions, groutMm: event.target.value })} /></label>
          <label className="business-field">Saw cut allowance (mm)<input className="text-control" inputMode="decimal" value={assumptions.kerfMm} onChange={(event) => setAssumptions({ ...assumptions, kerfMm: event.target.value })} /></label>
          <label className="business-field">Reserve (%)<input className="text-control" inputMode="decimal" value={assumptions.reservePercent} onChange={(event) => setAssumptions({ ...assumptions, reservePercent: event.target.value })} /><small>Applied once per tile across all rooms, then rounded up to whole cartons.</small></label>
        </div>
      </details>

      <section className="business-panel" aria-live="polite">
        <h2>Quote</h2>
        {!quote && prepared.errors?.length > 0 && <p className="business-error" role="alert">{prepared.errors.join(" ")}</p>}
        {!quote && !prepared.errors?.length && <p className="business-note">Enter a room size and choose a tile to see quantities and the price.</p>}
        {quote && (
          <>
            <div className="takeoff-table-wrap"><table className="takeoff-table">
              <thead><tr><th>Tile</th><th>Rooms</th><th>Quantity</th><th>Price</th><th>Line total</th></tr></thead>
              <tbody>{quote.customer.lines.map((line) => {
                const adjustment = adjustments[line.productId] || {};
                return (
                  <tr key={line.productId}>
                    <td><strong>{line.name}</strong><br /><small>{line.code}</small></td>
                    <td>{line.rooms.join(", ")}</td>
                    <td>{line.basis.unit === "carton" ? `${line.basis.cartons} cartons` : `${line.basis.tiles} tiles`}<br /><small>{line.quantity.stockTiles} planned + reserve = {line.quantity.tilesAfterReserve} tiles</small></td>
                    <td>{line.unitPrice} {PRICE_UNIT[line.priceUnit]}
                      <details><summary>Change price</summary>
                        <input className="text-control" inputMode="decimal" aria-label={`New price for ${line.name}`} placeholder="New price" value={adjustment.priceOverride?.price || ""} onChange={(event) => setAdjustment(line.productId, { priceOverride: { ...adjustment.priceOverride, price: event.target.value } })} />
                        <input className="text-control" aria-label={`Reason for the price change on ${line.name}`} placeholder="Reason (required)" value={adjustment.priceOverride?.reason || ""} onChange={(event) => setAdjustment(line.productId, { priceOverride: { ...adjustment.priceOverride, reason: event.target.value } })} />
                      </details>
                    </td>
                    <td>{money(line.totalMinor)}{line.belowFloor && <><br /><strong className="business-error">Below your floor price</strong></>}</td>
                  </tr>
                );
              })}</tbody>
            </table></div>
            <div className="business-form business-form-grid">
              <label className="business-field">Discount<div className="quote-inline"><select className="text-control" value={quoteDiscount.kind} onChange={(event) => setQuoteDiscount({ ...quoteDiscount, kind: event.target.value })}><option value="percent">%</option><option value="fixed">{currency}</option></select><input className="text-control" inputMode="decimal" value={quoteDiscount.value} onChange={(event) => setQuoteDiscount({ ...quoteDiscount, value: event.target.value })} /></div></label>
              <label className="business-field">Discount reason<input className="text-control" value={quoteDiscount.reason} onChange={(event) => setQuoteDiscount({ ...quoteDiscount, reason: event.target.value })} placeholder="Required with a discount" /></label>
              <label className="business-field">Delivery ({currency})<input className="text-control" inputMode="decimal" value={deliveryAmount} onChange={(event) => setDeliveryAmount(event.target.value)} /></label>
            </div>
            <dl className="quote-totals">
              <div><dt>Subtotal</dt><dd>{money(quote.customer.subtotalMinor)}</dd></div>
              {quote.customer.lineDiscountsMinor + quote.customer.quoteDiscountMinor > 0 && <div><dt>Discounts</dt><dd>−{money(quote.customer.lineDiscountsMinor + quote.customer.quoteDiscountMinor)}</dd></div>}
              {quote.customer.deliveryMinor > 0 && <div><dt>Delivery</dt><dd>{money(quote.customer.deliveryMinor)}</dd></div>}
              {settings.tax_rate_percent != null && <div><dt>Tax {settings.tax_rate_percent}% {quote.customer.pricesIncludeTax ? "(included)" : ""}</dt><dd>{money(quote.customer.taxMinor)}</dd></div>}
              <div className="quote-total"><dt>Total</dt><dd>{money(quote.customer.totalMinor)}</dd></div>
            </dl>
            <p className="business-note">This is a quote, not a tax invoice. Quantities are a planning estimate; you confirm stock and the final price with the customer.</p>
          </>
        )}
      </section>

      <section className="business-panel">
        <h2>Send</h2>
        {!revise && (
          <div className="business-form business-form-grid">
            <label className="business-field">Customer name<input className="text-control" autoComplete="off" value={customer.name} onChange={(event) => setCustomer({ ...customer, name: event.target.value })} /></label>
            <label className="business-field">Customer WhatsApp<input className="text-control" inputMode="tel" autoComplete="off" placeholder="050 123 4567" value={customer.whatsapp} onChange={(event) => setCustomer({ ...customer, whatsapp: event.target.value })} /></label>
            <label className="business-check business-span"><input type="checkbox" checked={customer.consent} onChange={(event) => setCustomer({ ...customer, consent: event.target.checked })} /><span>The customer has agreed to receive this quote on WhatsApp.</span></label>
          </div>
        )}
        {revise && <p className="business-note">This sends a new version of quote {revise.quoteNumber}. The earlier version stays on record and its link shows that a newer version exists.</p>}
        {error && <p className="business-error" role="alert">{error}</p>}
        <button type="button" className="header-button" disabled={!quote || pending} onClick={send}>{pending ? "Sending…" : revise ? "Send revised quote" : "Create quote and link"}</button>
      </section>
    </div>
  );
}
