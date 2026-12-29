"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getBusinessContext } from "../../lib/business/context.js";
import { getProducts } from "../../lib/data/business.js";
import { toBuilderProducts, prepareQuote } from "../../lib/business/quote-input.js";
import { hashPlan } from "../../lib/business/plan-hash.js";
import { createLinkToken } from "../../lib/business/tokens.js";
import { normalizeWhatsappNumber, whatsappLink } from "../../lib/business/phone.js";
import { formatMoney } from "../../lib/business/money.js";
import { quoteReadiness } from "../../lib/business/settings.js";

const discountSchema = z.object({ kind: z.enum(["percent", "fixed"]), value: z.string().max(20), reason: z.string().max(200).optional() }).nullish();
const inputSchema = z.object({
  idempotencyKey: z.string().uuid(),
  projectId: z.string().uuid().nullish(),
  quoteId: z.string().uuid().nullish(),
  customer: z.object({ name: z.string().trim().max(120), whatsapp: z.string().trim().max(30), consent: z.boolean() }).partial().optional(),
  projectName: z.string().trim().max(120).optional(),
  rooms: z.array(z.object({ id: z.string().max(60).optional(), name: z.string().max(80), widthM: z.string().max(10).optional(), lengthM: z.string().max(10).optional(), productId: z.string().uuid(), geometry: z.record(z.string(), z.unknown()).nullish().refine((value) => !value || JSON.stringify(value).length <= 60000, "Room outline is too large.") })).min(1).max(30),
  assumptions: z.object({ pattern: z.string().max(40).optional(), groutMm: z.coerce.number().min(0).max(30).optional(), kerfMm: z.coerce.number().min(0).max(10).optional(), reservePercent: z.coerce.number().min(0).max(20).optional() }).optional(),
  adjustments: z.record(z.string().uuid(), z.object({
    priceOverride: z.object({ price: z.string().max(20), reason: z.string().max(200).optional() }).nullish(),
    discount: discountSchema,
    spareTiles: z.string().max(6).optional(),
  })).optional(),
  strategy: z.enum(["balanced", "minimum"]).optional(),
  quoteDiscount: discountSchema,
  deliveryAmount: z.string().max(20).optional(),
});

/** Prices, tax and quantities are recomputed here from the database. Nothing the browser computed is trusted. */
export async function sendQuoteAction(raw) {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Check the quote details and try again." };
  const input = parsed.data;
  const context = await getBusinessContext();
  if (context.status !== "ready") return { ok: false, error: "Business is not available for this account." };
  const { supabase, active, settings } = { supabase: context.auth.supabase, active: context.active, settings: context.settings };

  const products = await getProducts({ includeFloor: true });
  const readiness = quoteReadiness(settings, { pricedProducts: products.filter((p) => p.listing?.price != null).length });
  if (!readiness.ready) return { ok: false, error: `Finish setup before sending: ${readiness.missing.map((item) => item.label).join(", ")}.` };

  const prepared = prepareQuote({ input, products: toBuilderProducts(products), settings });
  if (!prepared.ok) return { ok: false, error: prepared.errors.join(" ") };

  let customer = {};
  if (!input.quoteId) {
    const phone = normalizeWhatsappNumber(input.customer?.whatsapp || "");
    if (!input.customer?.name?.trim()) return { ok: false, error: "Enter the customer's name." };
    if (!phone.ok) return { ok: false, error: phone.error };
    if (!input.customer.consent) return { ok: false, error: "Confirm the customer agreed to receive the quote on WhatsApp." };
    customer = { name: input.customer.name.trim(), whatsapp: phone.e164, consent: true };
  }

  const { quote } = prepared;
  const { token, tokenHash } = createLinkToken();
  const pricing = { ...quote.customer, currency: active.currency, rooms: prepared.rooms.map(({ name, areaM2, productId }) => ({ name, areaM2, productId })) };
  const common = { p_organization_id: active.id, p_idempotency_key: input.idempotencyKey, p_customer: customer, p_quote_id: input.quoteId || null, p_plan: quote.plan, p_plan_hash: hashPlan(quote.plan), p_pricing: pricing, p_internal: quote.internal, p_token_hash: tokenHash };
  const { data, error } = input.projectId && !input.quoteId
    ? await supabase.rpc("send_project_quote", { p_project_id: input.projectId, ...common })
    : await supabase.rpc("send_quote", { ...common, p_project_name: input.projectName || null });
  if (error) return { ok: false, error: error.message.length < 200 ? error.message : "Could not send the quote. Please try again." };
  if (data.replayed) return { ok: false, error: "This quote was already sent. Open it from the quotes list to get a new link." };

  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host");
  const proto = h.get("x-forwarded-proto") || "https";
  const url = `${proto}://${host}/q/${token}`;
  revalidatePath("/business/quotes");
  const digits = (customer.whatsapp || "").replace(/\D/g, "");
  const message = `Hello, here is your tile quote ${data.quote_number} from ${active.name}: ${formatMoney(quote.customer.totalMinor, active.currency)}. ${url}`;
  return { ok: true, quoteId: data.quote_id, quoteNumber: data.quote_number, url, whatsapp: digits ? whatsappLink(digits, message) : null, versionNumber: data.version_number };
}

/** A fresh link for an existing version. The earlier token cannot be shown again because only its hash is kept. */
export async function issueLinkAction(versionId) {
  const id = z.string().uuid().safeParse(versionId);
  const context = await getBusinessContext();
  if (!id.success || context.status !== "ready") return { ok: false, error: "Business is not available for this account." };
  const { token, tokenHash } = createLinkToken();
  const { error } = await context.auth.supabase.rpc("issue_quote_link", { p_organization_id: context.active.id, p_version_id: id.data, p_token_hash: tokenHash });
  if (error) return { ok: false, error: error.message.length < 200 ? error.message : "Could not create the link." };
  const h = await headers();
  return { ok: true, url: `${h.get("x-forwarded-proto") || "https"}://${h.get("x-forwarded-host") || h.get("host")}/q/${token}` };
}

export async function withdrawQuoteAction(quoteId) {
  const id = z.string().uuid().safeParse(quoteId);
  const context = await getBusinessContext();
  if (!id.success || context.status !== "ready") return { ok: false, error: "Business is not available for this account." };
  const { error } = await context.auth.supabase.rpc("withdraw_quote", { p_organization_id: context.active.id, p_quote_id: id.data });
  if (error) return { ok: false, error: error.message.length < 200 ? error.message : "Could not withdraw the quote." };
  revalidatePath("/business/quotes");
  return { ok: true };
}

/** Owner-only: remove a customer's name and number. Quotes stay on record without them. */
export async function anonymiseCustomerAction(customerId) {
  const id = z.string().uuid().safeParse(customerId);
  const context = await getBusinessContext();
  if (!id.success || context.status !== "ready" || !context.isOwner) return { ok: false, error: "Only an organisation owner can do this." };
  const { error } = await context.auth.supabase.rpc("anonymise_customer", { p_organization_id: context.active.id, p_customer_id: id.data });
  if (error) return { ok: false, error: "Could not remove the customer." };
  revalidatePath("/business", "layout");
  return { ok: true };
}
