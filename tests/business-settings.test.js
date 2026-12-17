import assert from "node:assert/strict";
import test from "node:test";
import { parseSettingsForm, quoteReadiness, termsVersionFor } from "../lib/business/settings.js";
import { parseTenantConfig } from "../lib/business/tenant-config.js";
import { readFileSync } from "node:fs";

test("a seller cannot send quotes until the settings the audit leaves to them are set", () => {
  assert.equal(quoteReadiness({}, { pricedProducts: 0 }).ready, false);
  assert.deepEqual(quoteReadiness({}, { pricedProducts: 0 }).missing.map((entry) => entry.key), ["quote_validity_days", "whatsapp_number", "products"]);
  assert.equal(quoteReadiness({ quote_validity_days: 7, whatsapp_number: "+971501234567" }, { pricedProducts: 3 }).ready, true);
});

test("the settings form parses numbers, normalises the WhatsApp number and invents nothing", () => {
  const result = parseSettingsForm({ quoteValidityDays: "7", taxRatePercent: "", whatsappNumber: "050 123 4567", reservePercent: "", deliveryArea: " Ras Al Khaimah ", pricesIncludeTax: "on", sellsFullCartonsOnly: "on" });
  assert.equal(result.ok, true);
  assert.deepEqual(result.values, {
    quote_validity_days: 7, tax_rate_percent: null, prices_include_tax: true, sells_full_cartons_only: true,
    reserve_percent: 10, whatsapp_number: "+971501234567", delivery_area: "Ras Al Khaimah", terms_text: null,
  });
});

test("the settings form rejects out-of-range and malformed values", () => {
  assert.equal(parseSettingsForm({ quoteValidityDays: "0" }).ok, false);
  assert.equal(parseSettingsForm({ quoteValidityDays: "2.5" }).ok, false);
  assert.equal(parseSettingsForm({ taxRatePercent: "101" }).ok, false);
  assert.equal(parseSettingsForm({ reservePercent: "21" }).ok, false);
  assert.equal(parseSettingsForm({ whatsappNumber: "12" }).errors.whatsappNumber.length > 0, true);
});

test("terms are versioned by content", () => {
  assert.equal(termsVersionFor(null), null);
  assert.match(termsVersionFor("Payment on confirmation."), /^terms-[a-f0-9]{12}$/);
  assert.notEqual(termsVersionFor("a"), termsVersionFor("b"));
  assert.equal(termsVersionFor("a"), termsVersionFor("a"));
});

test("the example tenant config is valid and marked as a placeholder", () => {
  const example = JSON.parse(readFileSync(new URL("../docs/business/examples/tenant-config.example.json", import.meta.url), "utf8"));
  const parsed = parseTenantConfig(example);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.equal(parsed.config.placeholder, true);
  assert.equal(parsed.config.settings.whatsappNumber, "+971500000000");
});

test("tenant config rejects unknown keys and bad values, so a tenant is exactly what the config says", () => {
  assert.equal(parseTenantConfig({ name: "X", slug: "x", type: "dealer", ownerEmail: "a@example.test" }).ok, false, "slug too short");
  assert.equal(parseTenantConfig({ name: "X Co", slug: "x-co", type: "reseller", ownerEmail: "a@example.test" }).ok, false);
  assert.equal(parseTenantConfig({ name: "X Co", slug: "x-co", type: "dealer", ownerEmail: "a@example.test", settings: { surprise: 1 } }).ok, false);
  const ok = parseTenantConfig({ name: "X Co", slug: "x-co", type: "dealer", ownerEmail: "a@example.test" });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.config.settings, {}, "unset settings stay unset");
});
