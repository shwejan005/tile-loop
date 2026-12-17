"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getBusinessContext } from "../../lib/business/context.js";
import { parseSettingsForm, termsVersionFor } from "../../lib/business/settings.js";
import { prepareCatalogImport } from "../../lib/business/catalog-stage.js";
import { csvCell } from "../../lib/cut-list-export.js";
import { CATALOG_CSV_COLUMNS } from "../../lib/business/catalog-import.js";

async function requireBusiness({ owner = false } = {}) {
  const context = await getBusinessContext();
  if (context.status === "unconfigured") redirect("/setup");
  if (context.status === "anonymous") redirect("/login");
  if (context.status !== "ready") return { error: "Business is not available for this account." };
  if (owner && !context.isOwner) return { error: "Only an organisation owner can do this." };
  return { context };
}

export async function switchOrganisationAction(formData) {
  const id = z.string().uuid().safeParse(formData.get("organizationId"));
  if (!id.success) return;
  const { context, error } = await requireBusiness();
  if (error) return;
  await context.auth.supabase.rpc("switch_active_organization", { p_organization_id: id.data });
  revalidatePath("/business", "layout");
  redirect("/business");
}

export async function updateSettingsAction(_previousState, formData) {
  const { context, error } = await requireBusiness({ owner: true });
  if (error) return { error };

  const parsed = parseSettingsForm(Object.fromEntries(formData));
  if (!parsed.ok) return { errors: parsed.errors, error: "Check the highlighted fields." };
  const values = { ...parsed.values, terms_version: termsVersionFor(parsed.values.terms_text) };

  const { supabase, active } = { supabase: context.auth.supabase, active: context.active };
  const [settings, details] = await Promise.all([
    supabase.from("organization_settings").update(values).eq("organization_id", active.id).select("organization_id").maybeSingle(),
    supabase.from("organizations").update({ support_contact: parsed.supportContact }).eq("id", active.id).select("id").maybeSingle(),
  ]);
  if (settings.error || !settings.data || details.error) return { error: "Could not save the settings. Please try again." };
  await supabase.rpc("log_org_event", { p_organization_id: active.id, p_action: "settings.updated", p_subject_type: "organization", p_subject_id: active.id, p_details: { fields: Object.keys(values) } });
  revalidatePath("/business", "layout");
  return { saved: true };
}

const productSchema = z.object({
  productCode: z.string().trim().min(1).max(100),
  brand: z.string().trim().max(120).optional(),
  name: z.string().trim().max(240).optional(),
  nominalWidthMm: z.string().trim(),
  nominalHeightMm: z.string().trim(),
  piecesPerCarton: z.string().trim().optional(),
  coveragePerCartonM2: z.string().trim().optional(),
  price: z.string().trim().optional(),
  priceUnit: z.string().trim().optional(),
  floorPrice: z.string().trim().optional(),
  rights: z.literal("on", { message: "Confirm you have the right to use this product data." }),
});

/** Manual entry goes through the same validation, staging and publishing path as a CSV import. */
export async function addProductAction(_previousState, formData) {
  const { context, error } = await requireBusiness({ owner: true });
  if (error) return { error };
  const parsed = productSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message || "Check the product details." };
  const input = parsed.data;

  const row = {
    product_code: input.productCode, brand: input.brand, name: input.name,
    nominal_width_mm: input.nominalWidthMm, nominal_height_mm: input.nominalHeightMm,
    pieces_per_carton: input.piecesPerCarton, coverage_per_carton_m2: input.coveragePerCartonM2,
    price: input.price, price_unit: input.priceUnit, currency: input.price ? context.active.currency : "", floor_price: input.floorPrice,
  };
  const csvText = `${CATALOG_CSV_COLUMNS.join(",")}\r\n${CATALOG_CSV_COLUMNS.map((column) => csvCell(row[column] ?? "")).join(",")}\r\n`;
  const { validation, args } = prepareCatalogImport({
    csvText, filename: "manual entry",
    rights: { confirmed: true, confirmedBy: context.auth.claims.email || context.auth.claims.sub, confirmedAt: new Date().toISOString() },
    thresholds: {
      ...(context.settings.coverage_tolerance_percent != null ? { coverageTolerancePercent: Number(context.settings.coverage_tolerance_percent) } : {}),
      ...(context.settings.price_outlier_ratio != null ? { priceOutlierRatio: Number(context.settings.price_outlier_ratio) } : {}),
    },
  });
  const [result] = validation.rows;
  if (!args || !result || result.status === "blocked") {
    return { error: (result?.issues.filter((issue) => issue.severity === "blocked").map((issue) => issue.message).join(" ") || validation.importIssues.map((issue) => issue.message).join(" ")) || "The product could not be validated." };
  }

  const supabase = context.auth.supabase;
  const staged = await supabase.rpc("stage_catalog_import", { p_organization_id: context.active.id, ...args });
  if (staged.error) return { error: "Could not save the product. Please try again." };
  const published = await supabase.rpc("publish_catalog_import", { p_organization_id: context.active.id, p_import_id: staged.data, p_reviewer_label: null });
  if (published.error) return { error: "Could not publish the product. Please try again." };
  revalidatePath("/business", "layout");
  return { saved: true, warnings: result.issues.filter((issue) => issue.severity === "warning").map((issue) => issue.message) };
}
