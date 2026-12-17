import "server-only";

import { getBusinessContext } from "../business/context.js";
import { quoteReadiness } from "../business/settings.js";

/** Products the signed-in staff member can quote, with prices. Floor prices come from their own table and never leave staff views. */
export async function getProducts({ includeFloor = false } = {}) {
  const context = await getBusinessContext();
  if (context.status !== "ready") return [];
  const { supabase, active } = { supabase: context.auth.supabase, active: context.active };
  const { data, error } = await supabase
    .from("product_specifications")
    .select(`
      id, product_code, brand, collection_name, name, colour, nominal_width_mm, nominal_height_mm, actual_width_mm, actual_height_mm,
      pieces_per_carton, coverage_per_carton_m2, carton_output_enabled, surface_finish, intended_use, mixed_format_carton,
      verification_status, supplied_by, status,
      listing:seller_listings (id, price, price_unit, currency, list_price, stock_quantity, stock_unit, stock_as_of, lot_code, shade, lead_time_days, active${includeFloor ? ", floor:listing_internal_prices (floor_price)" : ""})
    `)
    .eq("organization_id", active.id)
    .eq("status", "published")
    .order("brand", { nullsFirst: false })
    .order("name", { nullsFirst: false })
    .limit(2000);
  if (error) throw new Error("Could not load the catalog.");
  return (data || []).map((product) => ({ ...product, listing: Array.isArray(product.listing) ? product.listing[0] || null : product.listing }));
}

export async function getBusinessOverview() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  const products = await getProducts();
  const priced = products.filter((product) => product.listing?.price != null && product.listing.active);
  return { products: products.length, priced: priced.length, readiness: quoteReadiness(context.settings, { pricedProducts: priced.length }) };
}
