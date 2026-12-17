"use client";

import { useActionState } from "react";
import { updateSettingsAction } from "../../app/actions/business.js";

function Field({ id, label, hint, error, children }) {
  return (
    <div className="business-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <small>{hint}</small>}
      {error && <small className="business-error" role="alert">{error}</small>}
    </div>
  );
}

export default function SettingsForm({ settings, supportContact, readOnly }) {
  const [state, formAction, pending] = useActionState(updateSettingsAction, {});
  const errors = state.errors || {};
  return (
    <form className="business-form" action={formAction}>
      <fieldset disabled={readOnly || pending}>
        <Field id="quoteValidityDays" label="Quote validity (days)" hint="How long a sent quote can be accepted. Required to send quotes." error={errors.quoteValidityDays}>
          <input id="quoteValidityDays" name="quoteValidityDays" className="text-control" inputMode="numeric" defaultValue={settings.quote_validity_days ?? ""} />
        </Field>
        <Field id="whatsappNumber" label="WhatsApp number for customers" hint="Customers tap this on the quote page. Required to send quotes." error={errors.whatsappNumber}>
          <input id="whatsappNumber" name="whatsappNumber" className="text-control" inputMode="tel" placeholder="050 123 4567" defaultValue={settings.whatsapp_number ?? ""} />
        </Field>
        <Field id="deliveryArea" label="Delivery area" hint="Shown on quotes, for example the emirates you deliver to." error={errors.deliveryArea}>
          <input id="deliveryArea" name="deliveryArea" className="text-control" defaultValue={settings.delivery_area ?? ""} />
        </Field>
        <Field id="supportContact" label="Support contact" hint="Who your customers or TileLoop should contact about a quote." error={errors.supportContact}>
          <input id="supportContact" name="supportContact" className="text-control" defaultValue={supportContact} />
        </Field>
        <Field id="taxRatePercent" label="Tax rate (%)" hint="Enter the rate you charge, or leave empty for no tax line. TileLoop does not work out tax rules, and a quote is not a tax invoice." error={errors.taxRatePercent}>
          <input id="taxRatePercent" name="taxRatePercent" className="text-control" inputMode="decimal" defaultValue={settings.tax_rate_percent ?? ""} />
        </Field>
        <label className="business-check"><input type="checkbox" name="pricesIncludeTax" defaultChecked={Boolean(settings.prices_include_tax)} /> My listed prices already include tax</label>
        <label className="business-check"><input type="checkbox" name="sellsFullCartonsOnly" defaultChecked={settings.sells_full_cartons_only ?? true} /> I sell full cartons only</label>
        <Field id="reservePercent" label="Default reserve (%)" hint="Extra tiles for cuts and breakage. 10% is the planner's starting value until pilot results justify changing it." error={errors.reservePercent}>
          <input id="reservePercent" name="reservePercent" className="text-control" inputMode="decimal" defaultValue={settings.reserve_percent ?? 10} />
        </Field>
        <Field id="termsText" label="Quote terms" hint="Shown to the customer. The version is recorded when they accept. Whether acceptance binds anyone depends on your terms and local law; take advice before relying on it." error={errors.termsText}>
          <textarea id="termsText" name="termsText" className="text-control" rows={6} defaultValue={settings.terms_text ?? ""} />
        </Field>
      </fieldset>
      {state.error && <p className="auth-feedback auth-error" role="alert">{state.error}</p>}
      {state.saved && <p className="auth-feedback auth-success" role="status">Settings saved.</p>}
      {!readOnly && <button className="primary-action inline-action" type="submit" disabled={pending}>{pending ? "Saving…" : "Save settings"}</button>}
    </form>
  );
}
