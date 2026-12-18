import "server-only";

import { cache } from "react";
import { getAuthContext } from "../supabase/server.js";

/**
 * The signed-in user's Business memberships and active organisation.
 * Access is enforced by the database (row-level security); this only decides what to show.
 * Returns { status, ... } where status is one of: anonymous, unconfigured, unavailable, no-business, ready.
 */
export const getBusinessContext = cache(async function getBusinessContext() {
  const auth = await getAuthContext();
  if (auth.status !== "authenticated") return { status: auth.status, auth };

  const { supabase, claims } = auth;
  const [{ data: memberships, error }, { data: preference }] = await Promise.all([
    supabase.from("memberships").select("role, organization:organizations (id, name, slug, org_type, business_enabled, currency, support_contact)").eq("user_id", claims.sub),
    supabase.from("user_preferences").select("active_organization_id").eq("user_id", claims.sub).maybeSingle(),
  ]);
  if (error) return { status: "unavailable", auth };

  const organisations = (memberships || [])
    .filter((entry) => entry.organization?.business_enabled)
    .map((entry) => ({ ...entry.organization, role: entry.role }));
  if (!organisations.length) return { status: "no-business", auth, organisations: [] };

  const active = organisations.find((org) => org.id === preference?.active_organization_id) || organisations[0];
  const { data: settings } = await supabase.from("organization_settings").select("*").eq("organization_id", active.id).maybeSingle();
  return { status: "ready", auth, organisations, active, settings: settings || {}, role: active.role, isOwner: active.role === "owner", canSell: active.role !== "warehouse", canManageStock: active.role !== "staff" };
});

export async function hasBusinessAccess() {
  const context = await getBusinessContext();
  return context.status === "ready";
}
