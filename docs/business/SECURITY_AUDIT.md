# Showroom quoting: security review (2026-12-29)

Scope: the Business (showroom) tables, functions and pages as of PR 26. This is a review by the developer's assistant of code and tests, plus the checks listed below. It is not an independent penetration test.

## Checked and how
| Area | Result | Evidence |
| --- | --- | --- |
| Tenant isolation (catalog, quotes, orders, projects, rooms, stock, members) | Another showroom reads and changes nothing | SQL tests 100 to 900 on plain PostgreSQL (246 checks, last run 2026-12-29, all pass); same flow through PostgREST in `scripts/business-integration.sh` |
| Customer link output | No floor price, internal notes, offcut or reuse detail, `belowFloor` flag | Integration flow inspects the customer view and PDF; unit test on the customer job view |
| Link tokens | Random, stored only as SHA-256 hashes, revocable, expiring | `lib/business/tokens.js`, `quote_links`, SQL test 500 |
| Quote immutability | Sent versions cannot be edited; edits create a new version | DB trigger `freeze_quote_version`, SQL tests 400 and the integration flow |
| Writes | Business tables have no direct writes for app users; changes go through functions that check role and organization | SQL tests; `save_project` checks organization, role and that each product belongs to the organization |
| Server-side recomputation | Prices, quantities and tax are recomputed on the server from the database; browser figures are not trusted | `app/actions/quotes.js` |
| Input limits | Quote and project: at most 30 rooms, room sizes 300 mm to 50 m, outline and settings capped at 60 kB, text lengths capped | zod schemas, DB check constraints |
| Dependencies | `npm audit --audit-level=high` passes in CI | CI `verify` job |
| Browser path | Sign-in, quote build, send and customer link on a phone, on a disposable local Supabase stack | CI `e2e` job (8 tests) |

## Findings
1. **Anonymous callers could grow the audit log (found here, exists in the database now).** `get_customer_quote` and `respond_to_quote` are callable without signing in and wrote an audit row for every unknown token. Measured on a disposable database: 200 anonymous calls added 200 rows. Not a data leak, but unbounded storage growth and log noise. **Fix written, not yet applied anywhere:** migration `20261211000000_customer_link_audit_throttle.sql` stops logging unknown tokens and logs a dead (revoked or expired) link at most once per 10 minutes; SQL test 950 covers it, and test 500's old expectation was changed to match. This is a live-database step for the owner, because migrations are not applied automatically.
2. **No request throttling on public routes (open).** `/q/*`, the accept and decline calls and the sign-in pages have no rate limit in the app. Tokens are long and random, so guessing is impractical, but nothing limits volume. Needs Vercel Firewall rate-limit rules or equivalent, set by the project owner. Not changed.
3. **Server CPU per send (low).** Sending a quote re-plans the job on the server. Measured about 5 s for 40 rooms, so roughly 4 s at the 30-room cap. Only signed-in sellers reach it. A queue or a shorter cap would be the fix if it becomes a problem.
4. **Customer pricing is returned as stored (design note).** `get_customer_quote` returns the version's `pricing` JSON whole, so safety depends on the builder only storing customer-safe data there (internal fields live under `plan`). A test guards it today; a database-side allowlist would be sturdier. Not changed.

## Not reviewed
HTTP security headers and CSP, Supabase dashboard settings (auth rate limits, email confirmation, backups, point-in-time recovery), secrets handling in the hosting environment, the older non-Business planner tables beyond what the existing tests cover, and any penetration testing from outside.
