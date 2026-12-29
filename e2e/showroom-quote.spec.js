import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

nextEnv.loadEnvConfig(process.cwd());

// Whole showroom path in a real browser against a local Supabase stack (CI starts one; see .github/workflows/ci.yml):
// sign in as a seller, build a two-room quote, compare the layouts, pick one, send it, open the customer link on a phone.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
async function localApiIsReady() {
  if (!supabaseUrl || !secretKey) return false;
  try {
    if (!["localhost", "127.0.0.1", "::1"].includes(new URL(supabaseUrl).hostname)) return false;
    return (await fetch(`${supabaseUrl.replace(/\/$/, "")}/rest/v1/`, { headers: { apikey: secretKey } })).ok;
  } catch { return false; }
}
const ready = await localApiIsReady();
test.use({ actionTimeout: 20_000, navigationTimeout: 90_000 });
const password = "TileLoopE2E!Secure2026";

test("a seller builds, compares, sends a two-room quote and the customer opens it on a phone", async ({ browser }) => {
  test.setTimeout(240_000);
  test.info().annotations.push({ type: "note", description: "diagnostics are printed on failure" });
  test.skip(!ready, "Local Supabase is not reachable.");
  const admin = createClient(supabaseUrl, secretKey, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  const run = `${Date.now()}`;
  const email = `showroom-${run}@example.test`;
  let userId; let orgId;
  try {
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    expect(created.error, "seller setup").toBeNull();
    userId = created.data.user.id;
    const org = await admin.rpc("create_organization", { p_name: `E2E Showroom ${run}`, p_slug: `e2e-${run}`, p_org_type: "dealer", p_owner_user_id: userId, p_business_enabled: true, p_settings: { quoteValidityDays: 14, whatsappNumber: "+971500000077", taxRatePercent: 5, reservePercent: 3 } });
    expect(org.error, "organization setup").toBeNull();
    orgId = org.data;
    // The service role has no table grants on the business tables (by design), so the catalog is seeded the way an operator would: SQL on the local database.
    const dbUrl = process.env.LOCAL_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
    const specId = execFileSync("psql", [dbUrl, "-X", "-A", "-t", "-q", "-v", "ON_ERROR_STOP=1", "-c", `with s as (insert into public.product_specifications (organization_id, product_code, brand, name, nominal_width_mm, nominal_height_mm, pieces_per_carton, coverage_per_carton_m2, carton_output_enabled, supplied_by) values ('${orgId}', 'E2E-60120', 'Demo', 'E2E Porcelain 60x120', 600, 1200, 2, 1.44, true, 'seller') returning id), l as (insert into public.seller_listings (organization_id, specification_id, price, price_unit, currency) select '${orgId}', id, 120, 'carton', 'AED' from s) select id from s`], { encoding: "utf8" }).trim().split("\n")[0];
    expect(specId).toMatch(/^[0-9a-f-]{36}$/);

    const seller = await browser.newPage();
    seller.on("console", (m) => { if (m.type() === "error") console.log("[seller console]", m.text().slice(0, 300)); });
    seller.on("pageerror", (e) => console.log("[seller pageerror]", String(e).slice(0, 300)));
    try {
    await seller.goto("/login");
    await seller.getByLabel("Email address").fill(email);
    await seller.getByLabel("Password", { exact: true }).fill(password);
    await seller.getByRole("button", { name: "Sign in" }).click();
    await expect(seller).toHaveURL(/\/dashboard$/);

    await seller.goto("/business/quotes/new", { waitUntil: "domcontentloaded" });
    await seller.getByLabel("Room 1 name").fill("Living");
    await seller.getByLabel("Room 1 width in metres").fill("3.2");
    await seller.getByLabel("Room 1 length in metres").fill("4.1");
    await seller.getByLabel("Room 1 tile").selectOption(specId);
    await seller.getByRole("button", { name: "Add room" }).click();
    await seller.getByLabel("Room 2 name").fill("Bedroom");
    await seller.getByLabel("Room 2 width in metres").fill("3.5");
    await seller.getByLabel("Room 2 length in metres").fill("3.8");
    await seller.getByLabel("Room 2 tile").selectOption(specId);

    // Both layouts are calculated and shown side by side; the seller picks the minimum-tile one.
    await expect(seller.getByRole("heading", { name: "Layout options" })).toBeVisible();
    const minimum = seller.getByRole("radio", { name: /Minimum tiles/ });
    await expect(minimum).toBeVisible({ timeout: 60_000 });
    await expect(seller.getByRole("radio", { name: /Balanced/ })).toBeVisible();
    await expect(seller.getByText("Full tiles required for the layout")).toBeVisible();
    await minimum.check();
    await expect(minimum).toBeChecked();

    await seller.getByLabel("Customer name").fill("Test Customer");
    await seller.getByLabel("Customer WhatsApp").fill("050 123 4567");
    await seller.getByLabel(/agreed to receive this quote on WhatsApp/).check();
    const send = seller.getByRole("button", { name: "Create quote and link" });
    await expect(send).toBeEnabled({ timeout: 60_000 });
    await send.click();
    const link = seller.getByLabel("Customer quote link");
    await expect(link).toBeVisible({ timeout: 30_000 });
    const url = await link.inputValue();
    expect(url).toMatch(/^https?:\/\//);

    // The customer opens the link on a phone without signing in.
    const phone = await browser.newContext({ viewport: { width: 375, height: 740 } });
    const page = await phone.newPage();
    await page.goto(url);
    await expect(page.getByRole("heading", { name: /Hello Test, here is your quote/ })).toBeVisible();
    await page.getByText("How the quantities were worked out").click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "no horizontal scrolling on a 375 px screen").toBeLessThanOrEqual(1);
    const body = (await page.locator("body").innerText()).toLowerCase();
    for (const secret of ["floor price", "internal note", "below floor"]) expect(body).not.toContain(secret);
    await phone.close();
    } catch (error) {
      console.log("[failure at]", seller.url(), "\n", (await seller.locator("body").innerText().catch(() => "")).slice(0, 2500));
      throw error;
    }
    await seller.close();
  } finally {
    if (orgId) await admin.from("organizations").delete().eq("id", orgId);
    if (userId) await admin.auth.admin.deleteUser(userId);
  }
});
