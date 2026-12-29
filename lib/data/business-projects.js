import "server-only";

import { getBusinessContext } from "../business/context.js";

export async function getBusinessProjects() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return [];
  const { data, error } = await context.auth.supabase
    .from("business_projects")
    .select("id, name, location, reference, updated_at, customer:customers (name), rooms:project_rooms (id), quotes (id, quote_number)")
    .eq("organization_id", context.active.id)
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw new Error("Could not load projects.");
  return data || [];
}

export async function getBusinessProject(id) {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  const { data } = await context.auth.supabase
    .from("business_projects")
    .select("id, name, location, reference, settings, updated_at, customer:customers (name), rooms:project_rooms (id, position, name, width_mm, length_mm, product_id, geometry), quotes (id, quote_number)")
    .eq("id", id)
    .eq("organization_id", context.active.id)
    .maybeSingle();
  if (!data) return null;
  data.rooms.sort((a, b) => a.position - b.position);
  return data;
}
