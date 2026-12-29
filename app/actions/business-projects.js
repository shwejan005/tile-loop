"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getBusinessContext } from "../../lib/business/context.js";

const roomSchema = z.object({
  name: z.string().trim().max(80),
  widthMm: z.number().int().min(300).max(50000),
  lengthMm: z.number().int().min(300).max(50000),
  productId: z.string().uuid().nullable(),
  geometry: z.record(z.string(), z.unknown()).nullish().refine((value) => !value || JSON.stringify(value).length <= 60000, "Room outline is too large."),
});
const schema = z.object({
  projectId: z.string().uuid().nullish(),
  name: z.string().trim().min(1).max(120),
  location: z.string().trim().max(200).optional(),
  reference: z.string().trim().max(60).optional(),
  settings: z.record(z.string(), z.unknown()).refine((value) => JSON.stringify(value).length <= 60000, "Settings are too large."),
  rooms: z.array(roomSchema).max(30),
});

/** Save (create or replace) a project and its rooms in one database transaction. */
export async function saveBusinessProjectAction(raw) {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Check the project name and room sizes (300 mm to 50 m)." };
  const context = await getBusinessContext();
  if (context.status !== "ready" || !context.canSell) return { ok: false, error: "Business is not available for this account." };
  const input = parsed.data;
  const { data, error } = await context.auth.supabase.rpc("save_project", {
    p_organization_id: context.active.id, p_project_id: input.projectId || null, p_name: input.name, p_location: input.location || null,
    p_reference: input.reference || null, p_settings: input.settings, p_rooms: input.rooms.map((room) => ({ ...room, geometry: room.geometry ?? null })),
  });
  if (error) return { ok: false, error: error.message.length < 200 ? error.message : "Could not save the project." };
  revalidatePath("/business/projects");
  return { ok: true, projectId: data, savedAt: new Date().toISOString() };
}

export async function deleteBusinessProjectAction(projectId) {
  const id = z.string().uuid().safeParse(projectId);
  const context = await getBusinessContext();
  if (!id.success || context.status !== "ready" || !context.canSell) return { ok: false, error: "Business is not available for this account." };
  const { error } = await context.auth.supabase.rpc("delete_project", { p_organization_id: context.active.id, p_project_id: id.data });
  if (error) return { ok: false, error: error.message.length < 200 ? error.message : "Could not delete the project." };
  revalidatePath("/business/projects");
  return { ok: true };
}
