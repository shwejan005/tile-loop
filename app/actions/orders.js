"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getBusinessContext } from "../../lib/business/context.js";

async function requireSales() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return { error: "Business is not available for this account." };
  if (!context.canSell) return { error: "Only owners and sales staff can manage orders." };
  return { context };
}

function failure(error) {
  if (error?.code === "42501") return "You cannot do this in your role.";
  if (error?.code === "22023" || error?.code === "P0002") return error.message;
  return "Something went wrong. Please try again.";
}

const id = z.string().uuid();

export async function createOrderAction(quoteId) {
  if (!id.safeParse(quoteId).success) return { ok: false, error: "Unknown quote." };
  const { context, error } = await requireSales();
  if (error) return { ok: false, error };
  const { data, error: rpcError } = await context.auth.supabase.rpc("create_order_from_quote", { p_organization_id: context.active.id, p_quote_id: quoteId });
  if (rpcError) return { ok: false, error: failure(rpcError) };
  revalidatePath("/business/orders");
  return { ok: true, orderId: data };
}

export async function confirmOrderAction(orderId, quantities, note) {
  const parsed = z.object({ orderId: id, quantities: z.record(id, z.number().int().min(0).max(1_000_000)), note: z.string().max(1000) }).safeParse({ orderId, quantities, note: note || "" });
  if (!parsed.success) return { ok: false, error: "Enter a whole number of cartons or tiles for every line." };
  const { context, error } = await requireSales();
  if (error) return { ok: false, error };
  const { error: rpcError } = await context.auth.supabase.rpc("confirm_order", { p_organization_id: context.active.id, p_order_id: orderId, p_quantities: parsed.data.quantities, p_note: parsed.data.note });
  if (rpcError) return { ok: false, error: failure(rpcError) };
  revalidatePath(`/business/orders/${orderId}`);
  return { ok: true };
}

export async function setOrderStatusAction(orderId, to, note) {
  const parsed = z.object({ orderId: id, to: z.enum(["ready", "delivered", "cancelled"]), note: z.string().max(1000) }).safeParse({ orderId, to, note: note || "" });
  if (!parsed.success) return { ok: false, error: "Unknown status." };
  const { context, error } = await requireSales();
  if (error) return { ok: false, error };
  const { error: rpcError } = await context.auth.supabase.rpc("set_order_status", { p_organization_id: context.active.id, p_order_id: orderId, p_to: parsed.data.to, p_note: parsed.data.note });
  if (rpcError) return { ok: false, error: failure(rpcError) };
  revalidatePath(`/business/orders/${orderId}`);
  revalidatePath("/business/orders");
  return { ok: true };
}
