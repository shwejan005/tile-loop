// Create a Business tenant from a JSON config file (operator only, service role).
//
//   node scripts/business-create-tenant.js tenant.json [--dry-run]
//
// The owner must already have a TileLoop account (they sign up as usual); the script finds them by email.
// See docs/business/examples/tenant-config.example.json. Values the seller has not decided stay unset.
import nextEnv from "@next/env";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { parseTenantConfig } from "../lib/business/tenant-config.js";

nextEnv.loadEnvConfig(process.cwd());

async function main() {
  const file = process.argv[2];
  if (!file || file.startsWith("--")) throw new Error("Pass the path of a tenant config JSON file.");
  const parsed = parseTenantConfig(JSON.parse(await readFile(file, "utf8")));
  if (!parsed.ok) throw new Error(`Invalid tenant config:\n${parsed.errors.map((line) => `  ${line}`).join("\n")}`);
  const { config } = parsed;
  if (config.placeholder) console.warn("This config is marked placeholder: its values are examples, not a real seller's settings.");
  if (process.argv.includes("--dry-run")) { console.log(`Valid. Would create "${config.name}" (${config.slug}, ${config.type}).`); return; }

  const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: secretKey } = process.env;
  if (!url || !secretKey) throw new Error("Set the Supabase URL and server-only secret key.");
  const supabase = createClient(url, secretKey, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });

  let owner = null;
  for (let page = 1; page <= 20 && !owner; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Could not look up the owner: ${error.message}`);
    owner = data.users.find((user) => user.email?.toLowerCase() === config.ownerEmail.toLowerCase()) || null;
    if (data.users.length < 200) break;
  }
  if (!owner) throw new Error(`No TileLoop account exists for ${config.ownerEmail}. Ask them to sign up first.`);

  const { data, error } = await supabase.rpc("create_organization", {
    p_name: config.name, p_slug: config.slug, p_org_type: config.type, p_owner_user_id: owner.id,
    p_business_enabled: config.businessEnabled, p_settings: config.settings,
  });
  if (error) throw new Error(`Could not create the tenant: ${error.message}`);
  console.log(`Created organisation ${data}. Next: node scripts/business-import-catalog.js --org ${config.slug} --file <catalog.csv> ...`);
}

main().catch((error) => { console.error(error.message); process.exit(1); });
