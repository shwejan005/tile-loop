# Business tenancy (Phase 1)

TileLoop Independent and TileLoop Business share one codebase and one database. An individual account is an *independent user*: it has no organisation and nothing about it changed. A Business tenant is an `organizations` row, created by the operator from configuration (`create_organization`, service role only).

## Rules every Business table follows
- Carries `organization_id` and enables row-level security.
- Policies call `is_org_member`, `is_org_owner` or `has_business_access` (all answer only about the calling user).
- Operator-controlled columns (`business_enabled`, `org_type`, `slug`) are not writable by tenants; owners can edit `name`, `support_contact` and their settings.
- Meaningful events go through `log_org_event` into the append-only `audit_log`; usage goes through `record_usage_event`.

## Roles
Phase 1 has two organisation roles, `owner` and `staff`. Record-level permissions and per-record sharing between staff are deferred until a seller has several salespeople to keep apart. An organisation cannot lose its last owner.

## Tests
`supabase/tests/business/run.sh` applies every migration to scratch PostgreSQL (with `00_bootstrap.sql` standing in for Supabase's `auth` schema and roles) and runs the SQL tests. CI runs it against a Postgres service. `090_harness_detects_leaks.sql` proves the isolation probe fails on a deliberately mis-scoped table.

```
PGHOST=... PGPORT=... PGUSER=... bash supabase/tests/business/run.sh
```
