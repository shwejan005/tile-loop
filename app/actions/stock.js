"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getBusinessContext } from "../../lib/business/context.js";
import { parseStockCsv, STOCK_UNITS } from "../../lib/business/stock.js";

const MAX_CSV_BYTES = 500_000;
const rowSchema = z.object({
  productId: z.string().uuid(),
  lotCode: z.string().trim().max(80).default(""),
  shade: z.string().trim().max(80).nullish(),
  quantity: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, "Quantity must be zero or more, with up to two decimals."),
  unit: z.enum(STOCK_UNITS),
  lowThreshold: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/).nullish(),
  asOf: z.string().datetime().optional(),
});

async function requireStockManager() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return { error: "Business is not available for this account." };
  if (!context.canManageStock) return { error: "Only owners and warehouse staff can change stock." };
  return { context };
}

async function applyRows(context, rows) {
  const { supabase, active } = { supabase: context.auth.supabase, active: context.active };
  for (const row of rows) {
    const { error } = await supabase.rpc("set_stock", {
      p_organization_id: active.id, p_product_id: row.productId, p_lot_code: row.lotCode ?? "", p_shade: row.shade || null,
      p_quantity: row.quantity, p_unit: row.unit, p_low_threshold: row.lowThreshold || null, p_as_of: row.asOf || new Date().toISOString(),
    });
    if (error) return { error: error.code === "42501" ? "You cannot change stock." : "Could not save stock. Nothing after this row was saved; check the list and try again." };
  }
  revalidatePath("/business/stock");
  return { saved: rows.length };
}

export async function setStockAction(_previous, formData) {
  const { context, error } = await requireStockManager();
  if (error) return { error };
  const parsed = rowSchema.safeParse({
    productId: formData.get("productId"), lotCode: formData.get("lotCode") ?? "", shade: formData.get("shade") || null,
    quantity: String(formData.get("quantity") ?? "").trim(), unit: formData.get("unit"), lowThreshold: String(formData.get("lowThreshold") ?? "").trim() || null,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message || "Check the stock details." };
  return applyRows(context, [parsed.data]);
}

/** All-or-nothing validation, then one set_stock call per row (each recorded in the history). */
export async function importStockAction(_previous, formData) {
  const { context, error } = await requireStockManager();
  if (error) return { error };
  const file = formData.get("file");
  if (!file || typeof file === "string" || !file.size) return { error: "Choose a CSV file." };
  if (file.size > MAX_CSV_BYTES) return { error: "That file is too large (500 KB limit)." };
  const { data: products, error: productError } = await context.auth.supabase.from("product_specifications").select("id, product_code").eq("organization_id", context.active.id).eq("status", "published").limit(5000);
  if (productError) return { error: "Could not read your catalog." };
  const parsed = parseStockCsv(await file.text(), new Map(products.map((product) => [product.product_code, product])));
  if (parsed.errors.length) return { error: "Nothing was imported.", errors: parsed.errors.slice(0, 20) };
  return applyRows(context, parsed.rows);
}
