import { z } from "zod";
import { createHash } from "node:crypto";
import { normalizeWhatsappNumber } from "./phone.js";

/** What a seller must have set before the quote builder will send a quote. Nothing here is defaulted for them. */
export function quoteReadiness(settings, { pricedProducts = 0 } = {}) {
  const missing = [];
  if (!settings?.quote_validity_days) missing.push({ key: "quote_validity_days", label: "Set how long your quotes stay valid" });
  if (!settings?.whatsapp_number) missing.push({ key: "whatsapp_number", label: "Add the WhatsApp number customers will message" });
  if (!pricedProducts) missing.push({ key: "products", label: "Add at least one product with a price" });
  return { ready: missing.length === 0, missing };
}

const optionalText = (max) => z.string().trim().max(max).optional().transform((value) => value || null);
const optionalNumber = (min, max) => z.string().trim().optional().transform((value) => (value ? Number(value) : null))
  .refine((value) => value == null || (Number.isFinite(value) && value >= min && value <= max), `Must be between ${min} and ${max}.`);

const settingsSchema = z.object({
  quoteValidityDays: optionalNumber(1, 365).refine((value) => value == null || Number.isInteger(value), "Use a whole number of days."),
  taxRatePercent: optionalNumber(0, 100),
  pricesIncludeTax: z.boolean(),
  sellsFullCartonsOnly: z.boolean(),
  reservePercent: optionalNumber(0, 20),
  whatsappNumber: z.string().trim().optional(),
  deliveryArea: optionalText(300),
  supportContact: optionalText(200),
  termsText: optionalText(20000),
});

/** Parse the owner's settings form. Returns { ok, values } for the database update, or { ok: false, errors }. */
export function parseSettingsForm(input) {
  const parsed = settingsSchema.safeParse({
    ...input,
    pricesIncludeTax: input.pricesIncludeTax === true || input.pricesIncludeTax === "on",
    sellsFullCartonsOnly: input.sellsFullCartonsOnly === true || input.sellsFullCartonsOnly === "on",
  });
  if (!parsed.success) {
    const errors = {};
    for (const issue of parsed.error.issues) errors[issue.path[0]] ||= issue.message;
    return { ok: false, errors };
  }
  const value = parsed.data;
  let whatsapp = null;
  if (value.whatsappNumber) {
    const result = normalizeWhatsappNumber(value.whatsappNumber);
    if (!result.ok) return { ok: false, errors: { whatsappNumber: result.error } };
    whatsapp = result.e164;
  }
  return {
    ok: true,
    values: {
      quote_validity_days: value.quoteValidityDays,
      tax_rate_percent: value.taxRatePercent,
      prices_include_tax: value.pricesIncludeTax,
      sells_full_cartons_only: value.sellsFullCartonsOnly,
      reserve_percent: value.reservePercent ?? 10,
      whatsapp_number: whatsapp,
      delivery_area: value.deliveryArea,
      terms_text: value.termsText,
    },
    supportContact: value.supportContact,
  };
}

/** Terms are versioned by content, so an accepted quote can say exactly which text the customer saw. */
export function termsVersionFor(termsText) {
  if (!termsText) return null;
  return `terms-${createHash("sha256").update(termsText).digest("hex").slice(0, 12)}`;
}
