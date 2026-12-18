import "server-only";

import { getBusinessContext } from "../business/context.js";

/** Owner-only: recent audit entries and 30-day usage counts for the active organisation. */
export async function getActivity() {
  const context = await getBusinessContext();
  if (context.status !== "ready" || !context.isOwner) return null;
  const { supabase, active } = { supabase: context.auth.supabase, active: context.active };
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const [audit, usage] = await Promise.all([
    supabase.from("audit_log").select("id, created_at, action, actor_kind, subject_type, subject_id").eq("organization_id", active.id).order("created_at", { ascending: false }).limit(100),
    supabase.from("usage_events").select("event").eq("organization_id", active.id).gte("created_at", since).limit(10000),
  ]);
  const counts = {};
  for (const row of usage.data || []) counts[row.event] = (counts[row.event] || 0) + 1;
  return { audit: audit.data || [], usage: counts };
}
