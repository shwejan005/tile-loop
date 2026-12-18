import { getBusinessContext } from "../../../../lib/business/context.js";
import { getStock } from "../../../../lib/data/stock.js";
import { stockStatus } from "../../../../lib/business/stock.js";
import { STOCK_STALE_DAYS } from "../../../../lib/business/defaults.js";
import { StockEditForm, StockImportForm } from "../../../../components/business/StockForms.jsx";

export const metadata = { title: "Stock" };

const UNIT = { cartons: "cartons", tiles: "tiles", m2: "m²" };

export default async function StockPage() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  const { entries, products } = await getStock();
  const now = new Date();
  const rows = entries.map((entry) => ({ entry, status: stockStatus(entry, now) }));
  const flagged = rows.filter(({ status }) => status.low || status.stale).length;

  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero">
        <div>
          <span className="eyebrow-chip">{context.active.name}</span>
          <h1>Stock.</h1>
          <p>What you say is on hand, with the date it was last confirmed. TileLoop does not count stock for you: these numbers are only as current as the last update, and a row older than {STOCK_STALE_DAYS} days is marked stale.</p>
        </div>
        <div className="workspace-count"><strong>{flagged}</strong><span>Low or stale</span></div>
      </section>

      {rows.length ? (
        <div className="takeoff-table-wrap">
          <table className="takeoff-table">
            <thead><tr><th>Product</th><th>Lot</th><th>On hand</th><th>Last confirmed</th><th>Flags</th></tr></thead>
            <tbody>
              {rows.map(({ entry, status }) => (
                <tr key={entry.id}>
                  <td><strong>{[entry.product.brand, entry.product.name].filter(Boolean).join(" · ") || entry.product.product_code}</strong><br /><small>{entry.product.product_code}</small></td>
                  <td>{entry.lot_code || "–"}{entry.shade && <><br /><small>shade {entry.shade}</small></>}</td>
                  <td>{Number(entry.quantity)} {UNIT[entry.unit]}</td>
                  <td>{new Date(entry.as_of).toLocaleDateString("en-AE", { timeZone: "Asia/Dubai", day: "numeric", month: "short", year: "numeric" })}<br /><small>{status.ageDays} days ago</small></td>
                  <td>{status.low && <span className="business-flag">Low</span>} {status.stale && <span className="business-flag">Stale</span>}{!status.low && !status.stale && "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <section className="business-panel"><h2>No stock recorded yet.</h2><p className="business-note">{context.canManageStock ? "Add a row below or import a CSV." : "An owner or warehouse member can add stock."}</p></section>}

      {context.canManageStock ? (
        <>
          <section className="business-panel"><div className="business-panel-head"><div><span className="field-kicker">Update one row</span><h2>Set stock</h2></div></div>
            <p className="business-note">Saving replaces the quantity for that product and lot and records who changed it and when. Past values stay in the history.</p>
            <StockEditForm products={products} /></section>
          <section className="business-panel"><div className="business-panel-head"><div><span className="field-kicker">Many rows</span><h2>Import stock CSV</h2></div></div><StockImportForm /></section>
        </>
      ) : <p className="business-note">You can view stock. Owners and warehouse members can change it.</p>}
    </main>
  );
}
