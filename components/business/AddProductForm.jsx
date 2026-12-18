"use client";

import { useActionState } from "react";
import { addProductAction } from "../../app/actions/business.js";

export default function AddProductForm({ currency }) {
  const [state, formAction, pending] = useActionState(addProductAction, {});
  return (
    <section className="business-panel" aria-labelledby="add-product-heading">
      <div className="business-panel-head"><div><span className="field-kicker">Add one product</span><h2 id="add-product-heading">Manual entry</h2></div></div>
      <p className="business-note">Checked with the same rules as a CSV import. Carton output needs pieces per carton and coverage that agree with the tile size. Prices are in {currency}.</p>
      <form className="business-form business-form-grid" action={formAction}>
        <div className="business-field"><label htmlFor="productCode">Product code</label><input id="productCode" name="productCode" className="text-control" required maxLength={100} /></div>
        <div className="business-field"><label htmlFor="brand">Brand</label><input id="brand" name="brand" className="text-control" maxLength={120} /></div>
        <div className="business-field"><label htmlFor="name">Name</label><input id="name" name="name" className="text-control" maxLength={240} /></div>
        <div className="business-field"><label htmlFor="nominalWidthMm">Width (mm)</label><input id="nominalWidthMm" name="nominalWidthMm" className="text-control" inputMode="decimal" required /></div>
        <div className="business-field"><label htmlFor="nominalHeightMm">Length (mm)</label><input id="nominalHeightMm" name="nominalHeightMm" className="text-control" inputMode="decimal" required /></div>
        <div className="business-field"><label htmlFor="piecesPerCarton">Pieces per carton</label><input id="piecesPerCarton" name="piecesPerCarton" className="text-control" inputMode="numeric" /></div>
        <div className="business-field"><label htmlFor="coveragePerCartonM2">Coverage per carton (m²)</label><input id="coveragePerCartonM2" name="coveragePerCartonM2" className="text-control" inputMode="decimal" /></div>
        <div className="business-field"><label htmlFor="price">Price ({currency})</label><input id="price" name="price" className="text-control" inputMode="decimal" /></div>
        <div className="business-field"><label htmlFor="priceUnit">Price is</label>
          <select id="priceUnit" name="priceUnit" className="text-control" defaultValue="carton"><option value="carton">per carton</option><option value="tile">per tile</option><option value="m2">per m²</option></select></div>
        <div className="business-field"><label htmlFor="floorPrice">Floor price (internal)</label><input id="floorPrice" name="floorPrice" className="text-control" inputMode="decimal" /><small>Never shown to customers. Staff get a warning if a discount goes below it.</small></div>
        <label className="business-check business-span"><input type="checkbox" name="rights" required /> I have the right to use this product and price data in TileLoop.</label>
        {state.error && <p className="auth-feedback auth-error business-span" role="alert">{state.error}</p>}
        {state.saved && <p className="auth-feedback auth-success business-span" role="status">Product saved.{state.warnings?.length ? ` Note: ${state.warnings.join(" ")}` : ""}</p>}
        <div className="business-span"><button className="primary-action inline-action" type="submit" disabled={pending}>{pending ? "Saving…" : "Save product"}</button></div>
      </form>
    </section>
  );
}
