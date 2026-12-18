import "server-only";

import { getBusinessContext } from "../business/context.js";

export async function getOrders() {
  const context = await getBusinessContext();
  if (context.status !== "ready" || !context.canSell) return [];
  const { data, error } = await context.auth.supabase
    .from("orders")
    .select("id, order_number, status, currency, quote_total_minor, differs_from_quote, created_at, status_changed_at, customer:customers (name), quote:quotes (id, quote_number)")
    .eq("organization_id", context.active.id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error("Could not load orders.");
  return data || [];
}

export async function getOrder(id) {
  const context = await getBusinessContext();
  if (context.status !== "ready" || !context.canSell) return null;
  const { data } = await context.auth.supabase
    .from("orders")
    .select(`id, order_number, status, currency, quote_total_minor, differs_from_quote, seller_note, created_at, status_changed_at,
      customer:customers (name, whatsapp_e164, anonymised_at), quote:quotes (id, quote_number),
      lines:order_lines (id, product_code, product_name, quantity_unit, requested_quantity, confirmed_quantity),
      events:order_events (id, from_status, to_status, note, created_at)`)
    .eq("id", id)
    .eq("organization_id", context.active.id)
    .maybeSingle();
  if (!data) return null;
  data.lines.sort((a, b) => a.product_code.localeCompare(b.product_code));
  data.events.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  return data;
}

export async function getOrderIdForQuote(quoteId) {
  const context = await getBusinessContext();
  if (context.status !== "ready" || !context.canSell) return null;
  const { data } = await context.auth.supabase.from("orders").select("id").eq("quote_id", quoteId).eq("organization_id", context.active.id).limit(1).maybeSingle();
  return data?.id || null;
}
