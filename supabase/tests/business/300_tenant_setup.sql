-- "Tenant setup: a new demo tenant is created with configuration and a catalog import, without a code change."
begin;

insert into auth.users (id, aud, role, email) values
  ('e0000000-0000-0000-0000-00000000000e', 'authenticated', 'authenticated', 'demo-owner@example.test');

set local role service_role;
select public.create_organization('Demo Tenant', 'demo-tenant', 'distributor', 'e0000000-0000-0000-0000-00000000000e', true,
  '{"quoteValidityDays": 5, "whatsappNumber": "+971500000000", "deliveryArea": "Demo area", "supportContact": "Demo support", "pricesIncludeTax": true}'::jsonb) as org \gset
select public.create_organization('Bare Tenant', 'bare-tenant', 'dealer', 'e0000000-0000-0000-0000-00000000000e', true, '{}'::jsonb) as bare \gset
select public.stage_catalog_import(:'org', 'demo.csv', repeat('e', 64), 'demo', 'Demo Owner', now(), '{}', '{}',
  '[{"rowNumber":2,"status":"passed","issues":[],"cartonOutput":true,"spec":{"productCode":"D-1","nominalWidthMm":"600","nominalHeightMm":"600","piecesPerCarton":4,"coveragePerCartonM2":"1.44"},"listing":{"price":"90","priceUnit":"carton","currency":"AED"}}]'::jsonb) as imp \gset
select public.publish_catalog_import(:'org', :'imp', 'Demo reviewer');
-- scripts/business-import-catalog.js finds the tenant by its slug with this role.
select tl_test.ok((select id = :'org' from public.organizations where slug = 'demo-tenant'), 'the import script can look up a tenant by its slug');
reset role;

select tl_test.ok((select supports_ready from (select (quote_validity_days is not null and whatsapp_number is not null) as supports_ready from public.organization_settings where organization_id = :'org') s), 'the configured tenant has the settings a quote needs');
select tl_test.ok((select delivery_area = 'Demo area' from public.organization_settings where organization_id = :'org'), 'delivery area comes from configuration');
select tl_test.ok((select support_contact = 'Demo support' from public.organizations where id = :'org'), 'the support contact comes from configuration');
select tl_test.ok((select count(*) from public.product_specifications where organization_id = :'org') = 1, 'its catalog arrived through an import');
select tl_test.ok((select quote_validity_days is null and tax_rate_percent is null and terms_version is null and whatsapp_number is null from public.organization_settings where organization_id = :'bare'), 'a tenant with no configuration has nothing invented for it');
select tl_test.ok((select reserve_percent = 10 from public.organization_settings where organization_id = :'bare'), 'except the planner''s own 10% reserve default');

rollback;
