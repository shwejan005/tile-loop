import { getBusinessContext } from "../../../lib/business/context.js";
import { csvCell } from "../../../lib/cut-list-export.js";

const FILES = { "quotes.csv": "quotes", "customers.csv": "customers", "all.json": "all" };

export async function GET(_request, { params }) {
  const { file } = await params;
  const kind = FILES[file];
  const context = await getBusinessContext();
  if (!kind || context.status !== "ready" || !context.isOwner) return new Response("Not available.", { status: 404 });
  const { supabase, active } = { supabase: context.auth.supabase, active: context.active };

  const [customers, quotes] = await Promise.all([
    supabase.from("customers").select("id, name, whatsapp_e164, consent_confirmed_at, anonymised_at, created_at").eq("organization_id", active.id).limit(10000),
    supabase.from("quotes").select("id, quote_number, created_at, customer:customers (name), versions:quote_versions (version_number, state, valid_until, sent_at, pricing, plan)").eq("organization_id", active.id).limit(10000),
  ]);
  if (customers.error || quotes.error) return new Response("Could not prepare the export.", { status: 500 });
  await supabase.rpc("log_org_event", { p_organization_id: active.id, p_action: "data.exported", p_subject_type: "export", p_subject_id: kind, p_details: { file } });

  const headers = { "cache-control": "no-store", "content-disposition": `attachment; filename="tileloop-${file}"`, "x-robots-tag": "noindex" };
  if (kind === "all") return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), organisation: active.name, customers: customers.data, quotes: quotes.data }, null, 2), { headers: { ...headers, "content-type": "application/json" } });
  const rows = kind === "customers"
    ? [["name", "whatsapp", "consent_confirmed_at", "removed_at", "created_at"], ...customers.data.map((c) => [c.name, c.whatsapp_e164, c.consent_confirmed_at, c.anonymised_at, c.created_at])]
    : [["quote_number", "version", "state", "customer", "total_minor", "currency", "sent_at", "valid_until"],
       ...quotes.data.flatMap((q) => q.versions.map((v) => [q.quote_number, v.version_number, v.state, q.customer?.name, v.pricing?.totalMinor, v.pricing?.currency || active.currency, v.sent_at, v.valid_until]))];
  return new Response(rows.map((row) => row.map(csvCell).join(",")).join("\n"), { headers: { ...headers, "content-type": "text/csv; charset=utf-8" } });
}
