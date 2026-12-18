begin;

insert into auth.users (id, aud, role, email) values
  ('a0000000-0000-0000-0000-0000000000e1', 'authenticated', 'authenticated', 'st-owner@example.test'),
  ('a0000000-0000-0000-0000-0000000000e2', 'authenticated', 'authenticated', 'st-sales@example.test'),
  ('a0000000-0000-0000-0000-0000000000e3', 'authenticated', 'authenticated', 'st-wh@example.test'),
  ('b0000000-0000-0000-0000-0000000000e4', 'authenticated', 'authenticated', 'st-other@example.test');

set local role service_role;
select public.create_organization('ST A', 'st-a', 'dealer', 'a0000000-0000-0000-0000-0000000000e1', true, '{"quoteValidityDays": 7, "whatsappNumber": "+971500000031"}'::jsonb) as org_a \gset
select public.create_organization('ST B', 'st-b', 'dealer', 'b0000000-0000-0000-0000-0000000000e4', true, '{}'::jsonb) as org_b \gset
select public.add_organization_member(:'org_a', 'a0000000-0000-0000-0000-0000000000e2', 'staff');
select public.add_organization_member(:'org_a', 'a0000000-0000-0000-0000-0000000000e3', 'warehouse');
select public.stage_catalog_import(:'org_a', 's.csv', repeat('e', 64), 'x', 'Owner', now(), '{}', '{}',
  '[{"rowNumber":2,"status":"passed","issues":[],"cartonOutput":true,"spec":{"productCode":"S-1","nominalWidthMm":"600","nominalHeightMm":"600","piecesPerCarton":4,"coveragePerCartonM2":"1.44"},"listing":{"price":"90","priceUnit":"carton","currency":"AED","floorPrice":"70"}}]'::jsonb) as imp \gset
select public.publish_catalog_import(:'org_a', :'imp', 'Reviewer');
reset role;
select id as prod from public.product_specifications where organization_id = :'org_a' \gset

-- A quote for the sales-only checks.
select tl_test.as_user('a0000000-0000-0000-0000-0000000000e2');
select public.send_quote(:'org_a', 'f0000000-0000-0000-0000-000000000001', '{"name": "C", "whatsapp": "+971501212121", "consent": true}'::jsonb, null, null, '{"rooms": []}'::jsonb, repeat('a', 64), '{"totalMinor": 1}'::jsonb, '{}'::jsonb, repeat('1', 64)) as sent \gset
select tl_test.ok(tl_test.count('select 1 from public.quotes') = 1, 'sales staff read quotes');
select tl_test.ok(tl_test.count('select 1 from public.listing_internal_prices') = 1, 'sales staff read floor prices');
select tl_test.throws(format($$select public.set_stock(%L, %L, 'L1', null, 10, 'cartons', 2, now())$$, :'org_a', :'prod'), '42501', 'sales staff cannot change stock');
reset role;

select tl_test.as_user('a0000000-0000-0000-0000-0000000000e3');
select tl_test.ok(tl_test.count('select 1 from public.quotes') = 0 and tl_test.count('select 1 from public.customers') = 0 and tl_test.count('select 1 from public.quote_versions') = 0, 'warehouse sees no quotes or customers');
select tl_test.ok(tl_test.count('select 1 from public.listing_internal_prices') = 0, 'warehouse sees no floor prices');
select tl_test.ok(tl_test.count('select 1 from public.product_specifications') = 1, 'warehouse sees products');
select tl_test.throws(format($$select public.send_quote(%L, gen_random_uuid(), '{"name":"X","whatsapp":"+971502222222","consent":true}'::jsonb, null, null, '{}'::jsonb, repeat('a',64), '{}'::jsonb, '{}'::jsonb, repeat('3',64))$$, :'org_a'), '42501', 'warehouse cannot send quotes');
select public.set_stock(:'org_a', :'prod', 'LOT-A', 'Grey', 40, 'cartons', 10, now());
select public.set_stock(:'org_a', :'prod', 'LOT-A', 'Grey', 36, 'cartons', 10, now());
select tl_test.ok((select quantity from public.stock_entries where lot_code = 'LOT-A') = 36, 'warehouse can update stock');
select tl_test.ok(tl_test.count('select 1 from public.stock_history') = 2, 'warehouse reads the stock history');
select tl_test.throws(format($$select public.set_stock(%L, %L, 'LOT-B', null, -1, 'cartons', null, now())$$, :'org_a', :'prod'), '23514', 'negative stock is refused');
select tl_test.throws(format($$select public.set_stock(%L, %L, 'LOT-B', null, 1, 'cartons', null, now() + interval '3 days')$$, :'org_a', :'prod'), '22023', 'future dates are refused');
select tl_test.throws($$update public.stock_entries set quantity = 999$$, '42501', 'stock has no direct writes');
reset role;

select tl_test.ok((select set_by from public.stock_entries where lot_code = 'LOT-A') = 'a0000000-0000-0000-0000-0000000000e3', 'stock records who set it');
select tl_test.ok((select previous_quantity from public.stock_history where quantity = 36) = 40, 'history keeps the previous quantity');
select tl_test.throws($$update public.stock_history set quantity = 1$$, '42501', 'stock history is append-only');

select tl_test.as_user('a0000000-0000-0000-0000-0000000000e1');
select public.set_stock(:'org_a', :'prod', 'LOT-OWN', null, 5, 'cartons', null, now());
select tl_test.ok(tl_test.count('select 1 from public.stock_entries') = 2, 'the owner can set and read stock');
reset role;

select tl_test.as_user('b0000000-0000-0000-0000-0000000000e4');
select tl_test.ok(tl_test.count('select 1 from public.stock_entries') = 0 and tl_test.count('select 1 from public.stock_history') = 0, 'another tenant sees no stock');
select tl_test.throws(format($$select public.set_stock(%L, %L, 'X', null, 1, 'cartons', null, now())$$, :'org_a', :'prod'), '42501', 'another tenant cannot set stock');
reset role;

rollback;
