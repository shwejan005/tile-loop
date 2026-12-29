"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { prepareQuote } from "../../lib/business/quote-input.js";
import LayoutPreview from "./LayoutPreview.jsx";
import RoomGeometryEditor from "../RoomGeometryEditor.jsx";
import { roomGeometryBounds } from "../../lib/geometry/room.js";
import { saveBusinessProjectAction } from "../../app/actions/business-projects.js";
import { compareTilesForRoom } from "../../lib/business/recommend.js";
import { formatMoney } from "../../lib/business/money.js";
import { sendQuoteAction } from "../../app/actions/quotes.js";

const PATTERNS = [["straight", "Straight lay"], ["half-offset", "Half-offset"], ["third-offset", "One-third offset"], ["two-thirds-offset", "Two-thirds offset"], ["quarter-offset", "Quarter offset"], ["diagonal", "Diagonal"], ["diagonal-half-offset", "Diagonal half-offset"], ["herringbone", "Herringbone"]];
const DRAFT_KEY = "tileloop-business-quote-draft";
const newRoom = (productId = "") => ({ id: crypto.randomUUID(), name: "", widthM: "", lengthM: "", productId, geometry: null });
const isReady = (room) => room.productId && (room.geometry || (room.widthM && room.lengthM));
const PRICE_UNIT = { tile: "per tile", carton: "per carton", m2: "per m²" };

export default function QuoteBuilder({ products, settings, currency, orgId, revise = null, initial = null, project = null }) {
  const list = useMemo(() => Object.values(products), [products]);
  const [rooms, setRooms] = useState(() => initial?.rooms ? initial.rooms.map((room) => ({ ...newRoom(), ...room, productId: products[room.productId] ? room.productId : "" })) : [newRoom(list[0]?.id || "")]);
  const [search, setSearch] = useState("");
  const [assumptions, setAssumptions] = useState(initial?.assumptions || { pattern: "straight", groutMm: "3", kerfMm: "3", reservePercent: String(settings.reserve_percent ?? 10) });
  const [adjustments, setAdjustments] = useState(() => Object.fromEntries(Object.entries(initial?.spares || {}).map(([id, n]) => [id, { spareTiles: String(n) }])));
  const [strategy, setStrategy] = useState(initial?.strategy || "balanced");
  const [previewRoomId, setPreviewRoomId] = useState(null);
  const [projectMeta, setProjectMeta] = useState({ id: project?.id || null, name: project?.name || "", location: project?.location || "", reference: project?.reference || "" });
  const [saveState, setSaveState] = useState({ status: project ? "saved" : "unsaved", message: "" });
  const savingRef = useRef(false);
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
    if (revise || project) { setRestored(true); return; }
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

  const input = { rooms, assumptions, adjustments, quoteDiscount, deliveryAmount, strategy };
  const [calc, setCalc] = useState({ status: "idle", progress: null, result: { ok: false, errors: [] } });
  const workerRef = useRef(null);
  const requestRef = useRef(0);

  // The whole-job layout search runs in a worker. A change to the inputs terminates the running calculation (real
  // cancellation) and starts the next one after a short pause; progress is rooms actually planned, never an estimate.
  useEffect(() => {
    const ready = rooms.filter(isReady);
    workerRef.current?.terminate();
    workerRef.current = null;
    if (!ready.length) { setCalc({ status: "idle", progress: null, result: { ok: false, errors: [] } }); return undefined; }
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    const payload = { requestId, input: { ...input, rooms: ready }, products, settings };
    setCalc((current) => ({ ...current, status: "running", progress: null }));
    const timer = setTimeout(() => {
      const finish = (result) => setCalc({ status: "done", progress: null, result });
      const fail = (message) => setCalc({ status: "error", progress: null, result: { ok: false, errors: [message] } });
      if (typeof Worker === "undefined") {
        try { finish(prepareQuote({ input: payload.input, products, settings })); } catch (error) { fail(error.message); }
        return;
      }
      try {
        const worker = new Worker(new URL("./quote-worker.js", import.meta.url), { type: "module" });
        workerRef.current = worker;
        worker.onmessage = (event) => {
          if (event.data.requestId !== requestRef.current) return;
          if (event.data.progress) setCalc((current) => ({ ...current, progress: event.data.progress }));
          else if (event.data.failed) { fail(event.data.failed); worker.terminate(); }
          else { finish(event.data.result); worker.terminate(); }
        };
        worker.onerror = () => { fail("The layout calculation stopped unexpectedly. Change a value to try again."); worker.terminate(); };
        worker.postMessage(payload);
      } catch {
        try { finish(prepareQuote({ input: payload.input, products, settings })); } catch (error) { fail(error.message); }
      }
    }, 500);
    return () => { clearTimeout(timer); workerRef.current?.terminate(); workerRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rooms, assumptions, adjustments, quoteDiscount, deliveryAmount, strategy, products, settings]);
  const prepared = calc.result;

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? list.filter((p) => `${p.name} ${p.code}`.toLowerCase().includes(q)) : list;
  }, [list, search]);

  const quote = prepared.ok ? prepared.quote : null;

  // Project saving: rooms and settings are written in one database transaction. Rooms still missing a size are kept
  // out of the save until they have one (the database requires a size), so they are not lost from the screen.
  const projectPayload = () => ({
    projectId: projectMeta.id, name: projectMeta.name.trim() || "Untitled project", location: projectMeta.location, reference: projectMeta.reference,
    settings: { assumptions, strategy, deliveryAmount, spares: Object.fromEntries(Object.entries(adjustments).filter(([, a]) => a.spareTiles !== undefined && a.spareTiles !== "").map(([id, a]) => [id, a.spareTiles])) },
    rooms: rooms.filter((room) => room.geometry || (Number(room.widthM) >= 0.3 && Number(room.lengthM) >= 0.3)).map((room, index) => {
      const bounds = room.geometry ? roomGeometryBounds(room.geometry) : null;
      return { name: room.name.trim() || `Room ${index + 1}`, widthMm: Math.round(bounds ? bounds.widthMm : Number(room.widthM) * 1000), lengthMm: Math.round(bounds ? bounds.lengthMm : Number(room.lengthM) * 1000), productId: room.productId || null, geometry: room.geometry || null };
    }),
  });
  async function saveProject() {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaveState({ status: "saving", message: "" });
    try {
      const result = await saveBusinessProjectAction(projectPayload());
      if (!result.ok) { setSaveState({ status: "error", message: result.error }); return; }
      if (!projectMeta.id) {
        setProjectMeta((current) => ({ ...current, id: result.projectId }));
        window.history.replaceState(null, "", `/business/projects/${result.projectId}`);
      }
      setSaveState({ status: "saved", message: new Date(result.savedAt).toLocaleTimeString() });
    } catch {
      setSaveState({ status: "error", message: "Could not reach the server. Your changes are still on this screen." });
    } finally { savingRef.current = false; }
  }
  const saveRef = useRef(saveProject);
  saveRef.current = saveProject;
  useEffect(() => {
    if (!restored || !projectMeta.id || sent) return undefined;
    setSaveState((current) => (current.status === "saving" ? current : { status: "unsaved", message: "" }));
    const timer = setTimeout(() => saveRef.current(), 2000);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rooms, assumptions, strategy, deliveryAmount, adjustments, projectMeta.name, projectMeta.location, projectMeta.reference]);
  const money = (minor) => formatMoney(minor, currency);
  const updateRoom = (id, patch) => setRooms((current) => current.map((room) => (room.id === id ? { ...room, ...patch } : room)));
  const setAdjustment = (productId, patch) => setAdjustments((current) => ({ ...current, [productId]: { ...current[productId], ...patch } }));

  function send() {
    setError("");
    startTransition(async () => {
      const result = await sendQuoteAction({
        idempotencyKey, quoteId: revise?.quoteId || null, customer, projectName: "",
        projectId: projectMeta.id, rooms: rooms.filter(isReady),
        assumptions, strategy, adjustments, quoteDiscount: quoteDiscount.value ? quoteDiscount : null, deliveryAmount,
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
      {!revise && (
        <section className="business-panel">
          <div className="business-panel-head"><h2>Project</h2>
            <span className="business-note" role="status">{saveState.status === "saved" ? `Saved ${saveState.message}` : saveState.status === "saving" ? "Saving…" : saveState.status === "error" ? "" : projectMeta.id ? "Unsaved changes" : "Not saved yet"}</span></div>
          <div className="business-form business-form-grid">
            <label className="business-field">Project name<input className="text-control" value={projectMeta.name} onChange={(event) => setProjectMeta({ ...projectMeta, name: event.target.value })} placeholder="For example Villa 12" /></label>
            <label className="business-field">Location<input className="text-control" value={projectMeta.location} onChange={(event) => setProjectMeta({ ...projectMeta, location: event.target.value })} /></label>
            <label className="business-field">Reference (optional)<input className="text-control" value={projectMeta.reference} onChange={(event) => setProjectMeta({ ...projectMeta, reference: event.target.value })} /></label>
          </div>
          {saveState.status === "error" && <p className="business-error" role="alert">{saveState.message}</p>}
          <button type="button" className="header-button" disabled={saveState.status === "saving" || !projectMeta.name.trim()} onClick={saveProject}>{projectMeta.id ? "Save now" : "Save project"}</button>
          <p className="business-note">{projectMeta.id ? "Changes save automatically. Sent quotes are never changed by editing the project." : "Save the project to keep it, reopen it later, and send quotes from it."}</p>
        </section>
      )}
      <section className="business-panel">
        <div className="business-panel-head"><h2>Rooms</h2><input className="text-control quote-search" type="search" placeholder="Search tiles by name or code" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search tiles" /></div>
        <p className="business-note">Enter width and length in metres for a rectangular room. For an L-shape, columns, openings or other cut-outs, open the room outline under the room and describe it there.</p>
        <div className="quote-rooms">
          {rooms.map((room, index) => (
            <div className="quote-room" key={room.id}>
              <input className="text-control" placeholder={`Room ${index + 1}`} aria-label={`Room ${index + 1} name`} value={room.name} onChange={(event) => updateRoom(room.id, { name: event.target.value })} />
              <input className="text-control" inputMode="decimal" placeholder="Width m" aria-label={`Room ${index + 1} width in metres`} readOnly={Boolean(room.geometry)} value={room.widthM} onChange={(event) => updateRoom(room.id, { widthM: event.target.value })} />
              <input className="text-control" inputMode="decimal" placeholder="Length m" aria-label={`Room ${index + 1} length in metres`} readOnly={Boolean(room.geometry)} value={room.lengthM} onChange={(event) => updateRoom(room.id, { lengthM: event.target.value })} />
              <select className="text-control" aria-label={`Room ${index + 1} tile`} value={room.productId} onChange={(event) => updateRoom(room.id, { productId: event.target.value })}>
                <option value="">Choose a tile</option>
                {(room.productId && !visible.some((p) => p.id === room.productId) && products[room.productId] ? [products[room.productId], ...visible] : visible).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.code}</option>)}
              </select>
              <button type="button" className="text-button" disabled={rooms.length === 1} onClick={() => setRooms((current) => current.filter((r) => r.id !== room.id))}>Remove</button>
              <details className="quote-room-shape">
                <summary>{room.geometry ? "Room outline, openings and obstacles (set)" : "Room outline, openings and obstacles"}</summary>
                <RoomGeometryEditor geometry={room.geometry} widthMm={Math.round(Number(room.widthM || 3) * 1000)} lengthMm={Math.round(Number(room.lengthM || 3) * 1000)}
                  onChange={(geometry) => {
                    if (!geometry) { updateRoom(room.id, { geometry: null }); return; }
                    try { const b = roomGeometryBounds(geometry); updateRoom(room.id, { geometry, widthM: String(Math.round(b.widthMm) / 1000), lengthM: String(Math.round(b.lengthMm) / 1000) }); } catch { updateRoom(room.id, { geometry }); }
                  }} />
              </details>
            </div>
          ))}
        </div>
        <button type="button" className="text-button" onClick={() => setRooms((current) => [...current, newRoom(current.at(-1)?.productId || "")])}>Add room</button>
        <div className="quote-compare">
          {rooms.filter((room) => room.widthM && room.lengthM && !room.geometry).map((room, index) => (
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
        <summary><strong>Assumptions</strong> · {PATTERNS.find(([id]) => id === assumptions.pattern)?.[1]}, {assumptions.groutMm} mm grout, {assumptions.reservePercent}% breakage allowance</summary>
        <div className="business-form business-form-grid">
          <label className="business-field">Pattern<select className="text-control" value={assumptions.pattern} onChange={(event) => setAssumptions({ ...assumptions, pattern: event.target.value })}>{PATTERNS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label className="business-field">Grout joint (mm)<input className="text-control" inputMode="decimal" value={assumptions.groutMm} onChange={(event) => setAssumptions({ ...assumptions, groutMm: event.target.value })} /></label>
          <label className="business-field">Saw cut allowance (mm)<input className="text-control" inputMode="decimal" value={assumptions.kerfMm} onChange={(event) => setAssumptions({ ...assumptions, kerfMm: event.target.value })} /></label>
          <label className="business-field">Breakage allowance (%)<input className="text-control" inputMode="decimal" value={assumptions.reservePercent} onChange={(event) => setAssumptions({ ...assumptions, reservePercent: event.target.value })} /><small>Allowance for tiles broken while laying, applied once per tile across all rooms. Kept apart from the layout requirement and from repair spares, then everything is rounded up to whole cartons.</small></label>
        </div>
      </details>

      <section className="business-panel" aria-live="polite">
        <h2>Layout options</h2>
        <p className="business-note">Both options are planned for the whole job, cut by cut, from the room sizes above. The counts come from the drawn layouts. They are planning estimates, not measured results from a site.</p>
        {calc.status === "running" && <p className="business-note" role="status">Calculating layouts{calc.progress ? `: ${calc.progress.strategy === "balanced" ? "balanced" : "minimum-tile"}, room ${calc.progress.done} of ${calc.progress.total}` : "…"}</p>}
        {!prepared.ok && prepared.errors?.length > 0 && calc.status !== "running" && <p className="business-error" role="alert">{prepared.errors.join(" ")}</p>}
        {prepared.ok && prepared.comparison?.balanced && prepared.comparison?.minimum && (() => {
          const previewRooms = prepared.previews[strategy];
          const shown = previewRooms.find((room) => room.id === previewRoomId) || previewRooms[0];
          const rows = [
            ["Full tiles required for the layout", (c) => c.requiredTiles],
            ["Tiles to buy, with breakage allowance, repair spares and whole boxes", (c) => `${c.purchasedTiles}${c.cartons ? ` (${c.cartons} cartons)` : ""}`],
            ["Material cost (before discount, delivery and tax)", (c) => money(c.materialSubtotalMinor)],
            ["Tiles bought beyond the layout requirement", (c) => c.surplusTiles],
            ["Cut pieces", (c) => c.cutPieces],
            ["Narrowest cut", (c) => (c.smallestCutMm == null ? "none" : `${Math.round(c.smallestCutMm)} mm`)],
            ["Cuts made from offcuts of another tile", (c) => c.cutsReusedFromOffcuts],
            ["Offcuts left that could be reused", (c) => c.reusableOffcuts],
            ["Tiles saved by sharing offcuts across rooms", (c) => c.independentTiles - c.requiredTiles],
          ];
          return (
            <>
              <div className="takeoff-table-wrap"><table className="takeoff-table">
                <thead><tr><th>Whole job</th>{[["balanced", "Balanced"], ["minimum", "Minimum tiles"]].map(([id, title]) => (
                  <th key={id}><label><input type="radio" name="layout-strategy" checked={strategy === id} onChange={() => setStrategy(id)} /> {title}</label></th>))}</tr></thead>
                <tbody>{rows.map(([label, fn]) => <tr key={label}><td>{label}</td><td>{fn(prepared.comparison.balanced)}</td><td>{fn(prepared.comparison.minimum)}</td></tr>)}</tbody>
              </table></div>
              <p className="business-note">Balanced centres the cuts so opposite walls match. Minimum tiles searches starting positions for the fewest tiles and avoids cuts under 100 mm where it can, so its border pieces may not match on opposite walls. The area-only lower bound for this job is {prepared.comparison.minimum.areaLowerBoundTiles} tiles; that is a floor, not an installable plan.</p>
              {previewRooms.length > 1 && <label className="business-field">Room shown<select className="text-control" value={shown.id} onChange={(event) => setPreviewRoomId(event.target.value)}>{previewRooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}</select></label>}
              <div className="layout-compare">
                {[["balanced", "Balanced"], ["minimum", "Minimum tiles"]].map(([id, title]) => {
                  const room = prepared.previews[id].find((r) => r.id === shown.id);
                  return room && <figure key={id} className={strategy === id ? "layout-compare-selected" : ""}><LayoutPreview room={room} numbers /><figcaption>{title}: {room.fullTiles} full tiles, {room.cutPieces} cut pieces</figcaption></figure>;
                })}
              </div>
            </>
          );
        })()}
      </section>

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
                    <td>{line.basis.unit === "carton" ? `${line.basis.cartons} cartons` : `${line.basis.tiles} tiles`}<br /><small>{line.quantity.stockTiles} for the layout + {line.quantity.breakageTiles ?? line.quantity.reserveTiles} breakage allowance + {line.quantity.spareTiles ?? 0} repair spares = {line.quantity.tilesAfterReserve} tiles{line.quantity.cartons ? `; whole cartons add ${line.quantity.cartonRoundingTiles}` : ""}</small>
                      <label className="business-field"><small>Repair spares (tiles)</small><input className="text-control" inputMode="numeric" aria-label={`Repair spares for ${line.name}`} value={adjustment.spareTiles ?? String(line.quantity.spareTiles ?? 0)} onChange={(event) => setAdjustment(line.productId, { spareTiles: event.target.value })} /></label></td>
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
            <p className="business-note">Repair spares are tiles kept for future repairs from the same batch. The suggested number is a placeholder policy (2% of the layout, at least 2 tiles) that you can change; changing it never changes the layout requirement. Buy every tile for the job in one batch where you can.</p>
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
        <button type="button" className="header-button" disabled={!quote || pending || calc.status !== "done"} onClick={send}>{pending ? "Sending…" : revise ? "Send revised quote" : "Create quote and link"}</button>
      </section>
    </div>
  );
}
