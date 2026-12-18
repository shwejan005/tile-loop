import "server-only";

import { getBusinessContext } from "../business/context.js";

/** Stock rows for the active organisation, each with its product and the name of who last set it. */
export async function getStock() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return { entries: [], products: [] };
  const { supabase, active } = { supabase: context.auth.supabase, active: context.active };
  const [stock, products] = await Promise.all([
    supabase.from("stock_entries").select("id, product_id, lot_code, shade, quantity, unit, low_stock_threshold, as_of").eq("organization_id", active.id).limit(5000),
    supabase.from("product_specifications").select("id, product_code, brand, name").eq("organization_id", active.id).eq("status", "published").order("product_code").limit(2000),
  ]);
  if (stock.error || products.error) throw new Error("Could not load stock.");
  const byId = new Map(products.data.map((product) => [product.id, product]));
  const entries = stock.data.filter((row) => byId.has(row.product_id)).map((row) => ({ ...row, product: byId.get(row.product_id) }))
    .sort((a, b) => a.product.product_code.localeCompare(b.product.product_code) || a.lot_code.localeCompare(b.lot_code));
  return { entries, products: products.data };
}
