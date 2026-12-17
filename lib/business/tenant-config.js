import { z } from "zod";
import { normalizeWhatsappNumber } from "./phone.js";

// A tenant is created from configuration: this file describes the config and nothing else
// decides what a tenant is. Values the audit leaves to the seller are optional and stay unset
// until the seller provides them.
const tenantSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/, "Use lowercase letters, digits and hyphens."),
  type: z.enum(["manufacturer", "distributor", "dealer", "installer_business"]),
  ownerEmail: z.string().email(),
  businessEnabled: z.boolean().default(true),
  placeholder: z.boolean().optional(),
  settings: z.object({
    quoteValidityDays: z.number().int().min(1).max(365).optional(),
    taxRatePercent: z.number().min(0).max(100).optional(),
    pricesIncludeTax: z.boolean().optional(),
    sellsFullCartonsOnly: z.boolean().optional(),
    minimumIncrementTiles: z.number().int().min(1).optional(),
    reservePercent: z.number().min(0).max(20).optional(),
    termsVersion: z.string().max(40).optional(),
    termsText: z.string().max(20000).optional(),
    whatsappNumber: z.string().optional(),
    deliveryArea: z.string().max(300).optional(),
    supportContact: z.string().max(200).optional(),
    coverageTolerancePercent: z.number().min(0).max(100).optional(),
    priceOutlierRatio: z.number().gt(1).optional(),
  }).strict().default({}),
}).strict();

export function parseTenantConfig(input) {
  const parsed = tenantSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`) };
  const config = parsed.data;
  if (config.settings.whatsappNumber) {
    const phone = normalizeWhatsappNumber(config.settings.whatsappNumber);
    if (!phone.ok) return { ok: false, errors: [`settings.whatsappNumber: ${phone.error}`] };
    config.settings.whatsappNumber = phone.e164;
  }
  return { ok: true, config };
}
