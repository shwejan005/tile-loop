"use client";

import { useActionState } from "react";
import { setStockAction, importStockAction } from "../../app/actions/stock.js";

export function StockEditForm({ products, entry }) {
  const [state, formAction, pending] = useActionState(setStockAction, {});
  return (
    <form className="business-form business-form-grid" action={formAction}>
      <div className="business-field"><label htmlFor="stockProduct">Product</label>
        <select id="stockProduct" name="productId" className="text-control" required defaultValue={entry?.product_id || ""}>
          <option value="" disabled>Choose a product</option>
          {products.map((product) => <option key={product.id} value={product.id}>{product.product_code}{product.name ? ` · ${product.name}` : ""}</option>)}
        </select></div>
      <div className="business-field"><label htmlFor="stockLot">Lot (optional)</label><input id="stockLot" name="lotCode" className="text-control" maxLength={80} defaultValue={entry?.lot_code || ""} /></div>
      <div className="business-field"><label htmlFor="stockShade">Shade (optional)</label><input id="stockShade" name="shade" className="text-control" maxLength={80} defaultValue={entry?.shade || ""} /></div>
      <div className="business-field"><label htmlFor="stockQty">Quantity on hand</label><input id="stockQty" name="quantity" className="text-control" inputMode="decimal" required defaultValue={entry?.quantity ?? ""} /></div>
      <div className="business-field"><label htmlFor="stockUnit">Unit</label>
        <select id="stockUnit" name="unit" className="text-control" defaultValue={entry?.unit || "cartons"}><option value="cartons">cartons</option><option value="tiles">tiles</option><option value="m2">m²</option></select></div>
      <div className="business-field"><label htmlFor="stockLow">Low-stock level (optional)</label><input id="stockLow" name="lowThreshold" className="text-control" inputMode="decimal" defaultValue={entry?.low_stock_threshold ?? ""} /></div>
      {state.error && <p className="auth-feedback auth-error business-span" role="alert">{state.error}</p>}
      {state.saved && <p className="auth-feedback auth-success business-span" role="status">Stock saved with today's date.</p>}
      <div className="business-span"><button className="primary-action inline-action" type="submit" disabled={pending}>{pending ? "Saving…" : "Save stock"}</button></div>
    </form>
  );
}

export function StockImportForm() {
  const [state, formAction, pending] = useActionState(importStockAction, {});
  return (
    <form className="business-form" action={formAction}>
      <p className="business-note">Columns: product_code, quantity, unit (cartons, tiles or m2) are required; lot_code, shade, low_stock_threshold and as_of (a date) are optional. Every row is checked first; if any row is wrong, nothing is imported.</p>
      <div className="business-field"><label htmlFor="stockFile">CSV file</label><input id="stockFile" name="file" type="file" accept=".csv,text/csv" required /></div>
      {state.error && <p className="auth-feedback auth-error" role="alert">{state.error}</p>}
      {state.errors && <ul className="business-checklist">{state.errors.map((message) => <li key={message}><span>{message}</span></li>)}</ul>}
      {state.saved && <p className="auth-feedback auth-success" role="status">{state.saved} stock rows updated.</p>}
      <button className="primary-action inline-action" type="submit" disabled={pending}>{pending ? "Importing…" : "Import stock"}</button>
    </form>
  );
}
