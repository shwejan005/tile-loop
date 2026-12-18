# Operator runbook (Phase 1)

Business is off for every organisation until an operator creates one. Nothing changes for the public demo or the
installer app.

## Switch Business on in production

1. Apply the migrations in `supabase/migrations/` (the `2026120*` files) to the production database, in order.
   They are additive and do not change existing tables except by adding new ones.
2. Create the seller's organisation with `scripts/business-create-tenant.js` and a configuration file based on
   `docs/business/examples/tenant-config.example.json` (use real values from the seller, not the example ones).
3. Import their catalog with `scripts/business-import-catalog.js`. Blocked rows are reported and never published.
   Name the reviewer who checked the import.
4. Ask the owner to sign in, open Settings and confirm validity, WhatsApp number, tax and terms.
5. The owner creates a test quote and opens the customer link on a phone.

## Switch Business off for an organisation

Set `organizations.business_enabled = false`. Staff lose access and every customer link for that organisation stops
working immediately. Data is kept.

## Remove a customer's details

An owner opens a quote and chooses "Remove customer details". The name and number are replaced, their links stop
working, and the quote record stays. The action is in the activity log.

## Export

Owners can download quotes and customers from the Activity page. Each export is logged.
