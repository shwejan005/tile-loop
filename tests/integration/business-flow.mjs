// End-to-end check of the showroom flow against a real PostgREST and a disposable PostgreSQL (not Supabase, not production):
// catalog read -> whole-job calculation -> save project -> send quote for the project -> customer opens the link ->
// customer accepts -> seller still reads the saved snapshot. Run through scripts/business-integration.sh.
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { toBuilderProducts, prepareQuote } from "../../lib/business/quote-input.js";
import { hashPlan } from "../../lib/business/plan-hash.js";
import { quotePdf } from "../../lib/business/quote-pdf.js";
import { installationReportPdf } from "../../lib/job/installation-report.js";

const API = process.env.PGRST_URL;
const SECRET = process.env.PGRST_JWT_SECRET;
const psql = (sql) => execFileSync("psql", ["-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function jwt(claims) {
  const head = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ ...claims, exp: Math.floor(Date.now() / 1000) + 600 })}`;
  return `${head}.${createHmac("sha256", SECRET).update(head).digest("base64url")}`;
}
async function call(path, { token, method = "GET", body } = {}) {
  const response = await fetch(`${API}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}
const rpc = (name, body, token) => call(`/rpc/${name}`, { method: "POST", body, token });

const ownerId = randomUUID();
const otherId = randomUUID();
psql(`insert into auth.users (id, aud, role, email) values ('${ownerId}', 'authenticated', 'authenticated', 'flow-owner@example.test'), ('${otherId}', 'authenticated', 'authenticated', 'flow-other@example.test')`);
const orgId = psql(`select public.create_organization('Flow Showroom', 'flow-a', 'dealer', '${ownerId}', true, '{"quoteValidityDays": 14, "whatsappNumber": "+971500000077", "taxRatePercent": 5, "reservePercent": 3}'::jsonb)`);
const otherOrg = psql(`select public.create_organization('Other Showroom', 'flow-b', 'dealer', '${otherId}', true, '{}'::jsonb)`);
const specId = (code, org, price) => {
  const id = psql(`insert into public.product_specifications (organization_id, product_code, brand, name, nominal_width_mm, nominal_height_mm, pieces_per_carton, coverage_per_carton_m2, carton_output_enabled, supplied_by) values ('${org}', '${code}', 'Demo', 'Porcelain ${code}', 600, 1200, 2, 1.44, true, 'seller') returning id`).split("\n")[0];
  psql(`insert into public.seller_listings (organization_id, specification_id, price, price_unit, currency) values ('${org}', '${id}', ${price}, 'carton', 'AED')`);
  return id;
};
const tileA = specId("FLOW-A", orgId, 120);
const tileB = specId("FLOW-B", orgId, 150);
specId("OTHER-C", otherOrg, 99);

const owner = jwt({ sub: ownerId, role: "authenticated", aud: "authenticated" });
const other = jwt({ sub: otherId, role: "authenticated", aud: "authenticated" });

// Catalog as the app reads it
const catalog = await call(`/product_specifications?select=*,listing:seller_listings(*)&organization_id=eq.${orgId}`, { token: owner });
assert.equal(catalog.status, 200);
assert.equal(catalog.data.length, 2, "a showroom reads only its own catalog");
const products = toBuilderProducts(catalog.data.map((row) => ({ ...row, listing: Array.isArray(row.listing) ? row.listing[0] : row.listing })));
const settingsRow = (await call(`/organization_settings?select=*&organization_id=eq.${orgId}`, { token: owner })).data[0];

// Four rooms: three on one tile, one on another
const input = {
  rooms: [
    { id: "r1", name: "Living", widthM: "4.2", lengthM: "5.3", productId: tileA }, { id: "r2", name: "Bedroom", widthM: "3.5", lengthM: "3.8", productId: tileA },
    { id: "r3", name: "Hallway", widthM: "1.5", lengthM: "4.3", productId: tileA }, { id: "r4", name: "Bathroom", widthM: "2.2", lengthM: "2.7", productId: tileB },
  ],
  strategy: "minimum", assumptions: { reservePercent: 3 }, adjustments: { [tileA]: { spareTiles: "4" } },
};
const prepared = prepareQuote({ input, products, settings: settingsRow });
assert.ok(prepared.ok, prepared.errors?.join(" "));

// Save the project, reload it, and compare
const saveArgs = (rooms, id = null) => ({ p_organization_id: orgId, p_project_id: id, p_name: "Villa 12", p_location: "Ras Al Khaimah", p_reference: "REF-12", p_settings: { strategy: "minimum", assumptions: input.assumptions }, p_rooms: rooms });
const roomsPayload = input.rooms.map((r) => ({ name: r.name, widthMm: Number(r.widthM) * 1000, lengthMm: Number(r.lengthM) * 1000, productId: r.productId, geometry: null }));
const saved = await rpc("save_project", saveArgs(roomsPayload), owner);
assert.equal(saved.status, 200, JSON.stringify(saved.data));
const projectId = saved.data;
const reloaded = (await call(`/business_projects?select=*,rooms:project_rooms(*)&id=eq.${projectId}`, { token: owner })).data[0];
assert.equal(reloaded.rooms.length, 4);
assert.deepEqual(reloaded.rooms.sort((a, b) => a.position - b.position).map((r) => r.name), ["Living", "Bedroom", "Hallway", "Bathroom"]);
assert.equal(reloaded.settings.strategy, "minimum");

// A failed save leaves the project as it was
const bad = await rpc("save_project", saveArgs([...roomsPayload.slice(0, 1), { name: "Bad", widthMm: 5, lengthMm: 3000, productId: null, geometry: null }], projectId), owner);
assert.notEqual(bad.status, 200);
assert.equal((await call(`/project_rooms?select=id&project_id=eq.${projectId}`, { token: owner })).data.length, 4, "failed save changed nothing");

// Another showroom sees and changes nothing
assert.equal((await call(`/business_projects?select=id&id=eq.${projectId}`, { token: other })).data.length, 0);
assert.notEqual((await rpc("save_project", { ...saveArgs(roomsPayload, projectId), p_organization_id: otherOrg }, other)).status, 200);

// Send a quote for the project
const token = randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
const tokenHash = createHash("sha256").update(token).digest("hex");
const pricing = { ...prepared.quote.customer, currency: "AED", rooms: prepared.rooms };
const sent = await rpc("send_project_quote", {
  p_project_id: projectId, p_organization_id: orgId, p_idempotency_key: randomUUID(), p_customer: { name: "Pat Customer", whatsapp: "+971501234567", consent: true },
  p_quote_id: null, p_plan: prepared.quote.plan, p_plan_hash: hashPlan(prepared.quote.plan), p_pricing: pricing, p_internal: prepared.quote.internal, p_token_hash: tokenHash,
}, owner);
assert.equal(sent.status, 200, JSON.stringify(sent.data));
const quoteId = sent.data.quote_id;

// Customer opens the link on a phone: no account, only that quote, no internal data
const view = await rpc("get_customer_quote", { p_token_hash: tokenHash, p_mode: "exact" });
assert.equal(view.status, 200);
assert.equal(view.data.status, "ok");
assert.equal(view.data.pricing.totalMinor, prepared.quote.customer.totalMinor);
assert.equal(view.data.pricing.job.rooms.length, 4);
const raw = JSON.stringify(view.data);
for (const forbidden of ["floorPrice", "internal", "belowFloor", "offcuts", "reuses"]) assert.ok(!raw.includes(forbidden), `customer view leaks ${forbidden}`);
const pdf = quotePdf({ ...view.data, pricing: view.data.pricing });
assert.ok(pdf.length > 3000);
assert.equal((await call(`/quotes?select=id`)).status === 200 ? (await call(`/quotes?select=id`)).data.length : 0, 0, "anonymous reads no quotes");
assert.equal((await call(`/quote_versions?select=id`)).data?.length ?? 0, 0);

// Seller reads the saved snapshot; the installation report comes from it
const version = (await call(`/quote_versions?select=*&quote_id=eq.${quoteId}`, { token: owner })).data[0];
assert.equal(version.plan.job.algorithmVersion, "tileloop-job-1");
assert.equal(version.plan.strategy, "minimum");
assert.ok(installationReportPdf({ quoteNumber: "Q", versionNumber: 1, sellerName: "Flow", plan: version.plan }).length > 3000);
const q = (await call(`/quotes?select=project_id,customer_id&id=eq.${quoteId}`, { token: owner })).data[0];
assert.equal(q.project_id, projectId, "the quote is attached to the saved project");

// Editing the project does not change the sent quote
await rpc("save_project", saveArgs(roomsPayload.slice(0, 1), projectId), owner);
const after = (await call(`/quote_versions?select=plan_hash,pricing&quote_id=eq.${quoteId}`, { token: owner })).data[0];
assert.equal(after.plan_hash, version.plan_hash);
assert.equal(after.pricing.totalMinor, prepared.quote.customer.totalMinor);

// The version is immutable
assert.throws(() => psql(`update public.quote_versions set pricing = '{}'::jsonb where quote_id = '${quoteId}'`), /immutable/);

// Customer accepts; the decision and time are stored
const accept = await rpc("respond_to_quote", { p_token_hash: tokenHash, p_kind: "accept", p_message: null });
assert.equal(accept.data.ok, true);
const response = (await call(`/quote_responses?select=kind,created_at&quote_id=eq.${quoteId}`, { token: owner })).data;
assert.deepEqual(response.map((r) => r.kind), ["accept"]);
assert.ok(Date.now() - new Date(response[0].created_at) < 60_000);
assert.equal((await call(`/quote_versions?select=state&quote_id=eq.${quoteId}`, { token: owner })).data[0].state, "accepted");
console.log("business flow: ok");
