// Concierge catalog onboarding (Phase 1). The operator converts a seller's price list to the
// TileLoop CSV format, runs this script to preview it, then publishes after a named person reviews it.
//
//   node scripts/business-import-catalog.js --org <slug> --file prices.csv \
//     --rights-by "Name of the seller's owner" --rights-at 2026-12-01 [--reviewer "Reviewer name" --publish]
//
// Without --publish this only validates and prints the report; --dry-run never touches the database.
import nextEnv from "@next/env";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { formatImportReport, prepareCatalogImport } from "../lib/business/catalog-stage.js";

nextEnv.loadEnvConfig(process.cwd());

function option(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? process.argv[index + 1] : undefined;
}

async function main() {
  const file = option("file");
  const slug = option("org");
  if (!file) throw new Error("Pass --file <catalog.csv>.");
  const csvText = await readFile(file, "utf8");
  const rights = option("rights-by") && option("rights-at")
    ? { confirmed: true, confirmedBy: option("rights-by"), confirmedAt: option("rights-at") }
    : { confirmed: false };
  const dryRun = process.argv.includes("--dry-run");

  const { validation, args } = prepareCatalogImport({ csvText, filename: file.split("/").at(-1), rights });
  console.log(formatImportReport(validation));
  if (!args) throw new Error("The import is blocked. Fix the issues above (a rights confirmation is required) and run again.");
  if (dryRun || !slug) { console.log("Dry run: nothing was written."); return; }

  const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: secretKey } = process.env;
  if (!url || !secretKey) throw new Error("Set the Supabase URL and server-only secret key.");
  const supabase = createClient(url, secretKey, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });

  const { data: organization, error: orgError } = await supabase.from("organizations").select("id, business_enabled").eq("slug", slug).maybeSingle();
  if (orgError) throw new Error(`Could not look up organisation "${slug}": ${orgError.message}`);
  if (!organization) throw new Error(`Organisation "${slug}" was not found.`);
  const { data: importId, error: stageError } = await supabase.rpc("stage_catalog_import", { p_organization_id: organization.id, ...args });
  if (stageError) throw new Error(`Staging failed: ${stageError.message}`);
  console.log(`Staged import ${importId}. Review the preview, then publish.`);

  if (!process.argv.includes("--publish")) return;
  const reviewer = option("reviewer");
  if (!reviewer) throw new Error("Publishing needs --reviewer with the name of the person who reviewed the preview.");
  const { data: result, error: publishError } = await supabase.rpc("publish_catalog_import", { p_organization_id: organization.id, p_import_id: importId, p_reviewer_label: reviewer });
  if (publishError) throw new Error(`Publishing failed: ${publishError.message}`);
  console.log(`Published ${result.published} rows; skipped ${result.skipped_blocked} blocked.`);
}

main().catch((error) => { console.error(error.message); process.exit(1); });
