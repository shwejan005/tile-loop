import "server-only";

import { getBusinessContext } from "../business/context.js";

export async function getQuotes() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return [];
  const { data, error } = await context.auth.supabase
    .from("quotes")
    .select("id, quote_number, created_at, customer:customers (name), versions:quote_versions (version_number, state, valid_until, pricing, sent_at)")
    .eq("organization_id", context.active.id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error("Could not load quotes.");
  return (data || []).map((quote) => {
    const latest = [...quote.versions].sort((a, b) => b.version_number - a.version_number)[0];
    return { ...quote, latest };
  });
}

export async function getQuote(id) {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  const { data } = await context.auth.supabase
    .from("quotes")
    .select(`id, quote_number, created_at, customer:customers (id, name, whatsapp_e164, anonymised_at),
      versions:quote_versions (id, version_number, state, valid_until, pricing, plan, sent_at, terms_version, supersedes_version_id, internal:quote_version_internal (internal), responses:quote_responses (id, version_id, kind, message, created_at))`)
    .eq("id", id)
    .eq("organization_id", context.active.id)
    .maybeSingle();
  if (!data) return null;
  data.versions.sort((a, b) => b.version_number - a.version_number);
  data.responses = data.versions.flatMap((version) => version.responses || []).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return data;
}
