begin;

insert into auth.users (id, aud, role, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'owner-a@example.test'),
  ('a0000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'staff-a@example.test'),
  ('b0000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'owner-b@example.test');

set local role service_role;
select public.create_organization('Catalog A', 'catalog-a', 'dealer', 'a0000000-0000-0000-0000-00000000000a') as org_a \gset
select public.create_organization('Catalog B', 'catalog-b', 'dealer', 'b0000000-0000-0000-0000-00000000000a') as org_b \gset
select public.create_organization('Catalog Off', 'catalog-off', 'dealer', 'b0000000-0000-0000-0000-00000000000a', false) as org_off \gset
select public.add_organization_member(:'org_a', 'a0000000-0000-0000-0000-00000000000b', 'staff');

-- The operator stages and publishes the first seller's catalog (concierge onboarding).
select public.stage_catalog_import(
  :'org_a', 'seller-a-prices.csv', repeat('a', 64), 'product_code,...', 'A. Seller (owner)', '2026-12-01T09:00:00Z', '{}'::jsonb, '{"total": 3}'::jsonb,
  $rows$[
    {"rowNumber": 2, "status": "passed", "issues": [], "cartonOutput": true,
     "spec": {"productCode": "A-001", "brand": "Example", "collection": "Stone", "name": "Grey Stone", "nominalWidthMm": "600", "nominalHeightMm": "600", "actualWidthMm": "597", "actualHeightMm": "597", "piecesPerCarton": 4, "coveragePerCartonM2": "1.43"},
     "listing": {"price": "96", "priceUnit": "carton", "currency": "AED", "listPrice": "110", "floorPrice": "80", "stockQuantity": "100", "stockUnit": "cartons", "stockAsOf": "2026-12-01"}},
    {"rowNumber": 3, "status": "warning", "issues": [{"code": "nominal-size-only"}], "cartonOutput": false,
     "spec": {"productCode": "A-002", "brand": "Example", "nominalWidthMm": "300", "nominalHeightMm": "600"},
     "listing": {"price": "7.5", "priceUnit": "tile", "currency": "AED"}},
    {"rowNumber": 4, "status": "blocked", "issues": [{"code": "code-missing"}], "cartonOutput": false,
     "spec": {"productCode": "A-BAD", "nominalWidthMm": "0", "nominalHeightMm": "600"}, "listing": {}}
  ]$rows$::jsonb
) as import_a \gset

select tl_test.throws(format($$select public.publish_catalog_import(%L, %L)$$, :'org_a', :'import_a'), '22023', 'the operator must name the reviewer');
select public.publish_catalog_import(:'org_a', :'import_a', 'Operator for A. Seller') as published \gset
reset role;

select tl_test.ok((:'published'::jsonb ->> 'published')::int = 2 and (:'published'::jsonb ->> 'skipped_blocked')::int = 1, 'blocked rows are never published');
select tl_test.ok((select count(*) from public.product_specifications where organization_id = :'org_a') = 2, 'only passed and warning rows became specifications');
select tl_test.ok(not exists (select 1 from public.product_specifications where product_code = 'A-BAD'), 'the blocked row is absent');
select tl_test.ok((select supplied_by || '/' || verification_status from public.product_specifications where product_code = 'A-001') = 'tileloop_import/unverified', 'an operator import is recorded as unverified, never manufacturer-confirmed');
select tl_test.ok((select import_id is not null and source_row = 2 and reviewed_by_label = 'Operator for A. Seller' and reviewed_at is not null from public.product_specifications where product_code = 'A-001'), 'provenance records the file, row, reviewer and time');
select tl_test.ok((select carton_output_enabled from public.product_specifications where product_code = 'A-001'), 'validated carton output is carried over');
select tl_test.ok((select count(*) from public.catalog_change_log where record_type = 'specification' and change_kind = 'created') = 2, 'specification change history starts at creation');
select tl_test.ok((select status from public.catalog_imports where id = :'import_a') = 'published', 'the import is marked published');
select tl_test.ok((select source_text from public.catalog_imports where id = :'import_a') = 'product_code,...', 'the original file is kept');
select tl_test.ok((select count(*) from public.catalog_import_rows where import_id = :'import_a') = 3, 'every row result is kept, including blocked ones');
select tl_test.ok((select count(*) from public.usage_events where event = 'catalog_published') = 1, 'catalog publication is counted for usage');

-- Rights confirmation is mandatory.
set local role service_role;
select tl_test.throws(format($$select public.stage_catalog_import(%L, 'x.csv', repeat('b', 64), 't', null, now(), '{}', '{}', '[{"rowNumber":2,"status":"passed","spec":{},"listing":{}}]')$$, :'org_a'), '23502', 'an import without the rights confirmation is refused by the database');
select tl_test.throws(format($$select public.stage_catalog_import(%L, 'x.csv', repeat('b', 64), 't', '   ', now(), '{}', '{}', '[{"rowNumber":2,"status":"passed","spec":{},"listing":{}}]')$$, :'org_a'), '23514', 'a blank rights confirmation is refused');
select tl_test.throws(format($$select public.publish_catalog_import(%L, %L, 'Operator')$$, :'org_a', :'import_a'), '55000', 'an import cannot be published twice');
reset role;

-- Tenant isolation across every catalog table.
select tl_test.as_user('b0000000-0000-0000-0000-00000000000a');
select tl_test.ok(tl_test.visible_foreign_rows('public.product_specifications', 'organization_id', :'org_b') = 0, 'tenant B sees no tenant A specifications');
select tl_test.ok(tl_test.visible_foreign_rows('public.seller_listings', 'organization_id', :'org_b') = 0, 'tenant B sees no tenant A listings or prices');
select tl_test.ok(tl_test.visible_foreign_rows('public.listing_internal_prices', 'organization_id', :'org_b') = 0, 'tenant B sees no tenant A floor prices');
select tl_test.ok(tl_test.visible_foreign_rows('public.catalog_imports', 'organization_id', :'org_b') = 0, 'tenant B sees no tenant A imports or source files');
select tl_test.ok(tl_test.visible_foreign_rows('public.catalog_import_rows', 'organization_id', :'org_b') = 0, 'tenant B sees no tenant A import rows');
select tl_test.ok(tl_test.visible_foreign_rows('public.catalog_change_log', 'organization_id', :'org_b') = 0, 'tenant B sees no tenant A catalog history');
select tl_test.throws(format($$select public.publish_catalog_import(%L, %L)$$, :'org_a', :'import_a'), '42501', 'tenant B cannot publish into tenant A');
select tl_test.throws(format($$select public.stage_catalog_import(%L, 'x.csv', repeat('b', 64), 't', 'B', now(), '{}', '{}', '[{"rowNumber":2,"status":"passed","spec":{},"listing":{}}]')$$, :'org_a'), '42501', 'tenant B cannot stage into tenant A');
select tl_test.throws(format($$select public.rollback_catalog_import(%L, %L)$$, :'org_a', :'import_a'), '42501', 'tenant B cannot roll back tenant A''s import');
select tl_test.throws(format($$select public.publish_catalog_import(%L, %L, 'B')$$, :'org_b', :'import_a'), 'P0002', 'an import id from another tenant is not found through tenant B''s own door');
reset role;

-- Staff of tenant A read the catalog, including floor prices, but cannot change it.
select tl_test.as_user('a0000000-0000-0000-0000-00000000000b');
select tl_test.ok((select count(*) from public.product_specifications) = 2, 'staff read their organisation''s catalog');
select tl_test.ok((select floor_price from public.listing_internal_prices) = 80, 'staff can read the floor price for the discount warning');
select tl_test.ok((select count(*) from public.catalog_change_log) = 0, 'catalog history is for owners only');
select tl_test.throws(format($$select public.publish_catalog_import(%L, %L, 'x')$$, :'org_a', :'import_a'), '42501', 'staff cannot publish');
select tl_test.throws(format($$select public.rollback_catalog_import(%L, %L)$$, :'org_a', :'import_a'), '42501', 'staff cannot roll back');
select tl_test.throws($$update public.product_specifications set brand = 'Hijack'$$, '42501', 'direct writes to specifications are not granted');
select tl_test.throws($$update public.seller_listings set price = 1$$, '42501', 'direct writes to listings are not granted');
select tl_test.throws($$delete from public.listing_internal_prices$$, '42501', 'direct writes to floor prices are not granted');
reset role;

-- Anonymous users and independent accounts see nothing.
select tl_test.as_anon();
select tl_test.throws($$select count(*) from public.product_specifications$$, '42501', 'anonymous cannot read specifications');
select tl_test.throws($$select count(*) from public.listing_internal_prices$$, '42501', 'anonymous cannot read floor prices');
reset role;

-- A disabled tenant has no Business catalog access at all.
select tl_test.as_user('b0000000-0000-0000-0000-00000000000a');
select tl_test.throws(format($$select public.stage_catalog_import(%L, 'x.csv', repeat('b', 64), 't', 'B', now(), '{}', '{}', '[{"rowNumber":2,"status":"passed","spec":{},"listing":{}}]')$$, :'org_off'), '42501', 'the feature flag gates catalog management');
reset role;

-- The owner re-imports: a second import updates a product, keeps history, and can be rolled back.
select tl_test.as_user('a0000000-0000-0000-0000-00000000000a');
select public.stage_catalog_import(
  :'org_a', 'seller-a-prices-2.csv', repeat('c', 64), 'second file', 'Owner A', '2026-12-05T09:00:00Z', '{}', '{}',
  $rows$[
    {"rowNumber": 2, "status": "passed", "issues": [], "cartonOutput": true,
     "spec": {"productCode": "A-001", "brand": "Example", "nominalWidthMm": "600", "nominalHeightMm": "600", "piecesPerCarton": 4, "coveragePerCartonM2": "1.43"},
     "listing": {"price": "99", "priceUnit": "carton", "currency": "AED", "floorPrice": "85"}},
    {"rowNumber": 3, "status": "passed", "issues": [], "cartonOutput": false,
     "spec": {"productCode": "A-003", "nominalWidthMm": "200", "nominalHeightMm": "200"},
     "listing": {"price": "5", "priceUnit": "tile", "currency": "AED"}}
  ]$rows$::jsonb
) as import_2 \gset
select public.publish_catalog_import(:'org_a', :'import_2');
select tl_test.ok((select price from public.seller_listings l join public.product_specifications s on s.id = l.specification_id where s.product_code = 'A-001') = 99, 'a re-import updates the price');
select tl_test.ok((select floor_price from public.listing_internal_prices) = 85, 'and the floor price');
select tl_test.ok((select supplied_by || '/' || verification_status from public.product_specifications where product_code = 'A-001') = 'seller/seller-entered', 'an owner import is recorded as seller-entered');
select tl_test.ok((select count(*) from public.catalog_change_log where record_type = 'listing' and change_kind = 'updated') >= 1, 'the price change is in the history');
select public.rollback_catalog_import(:'org_a', :'import_2') as rolled \gset
select tl_test.ok((select price from public.seller_listings l join public.product_specifications s on s.id = l.specification_id where s.product_code = 'A-001') = 96, 'rollback restores the earlier price');
select tl_test.ok((select status from public.product_specifications where product_code = 'A-003') = 'archived', 'rollback archives products the import created');
select tl_test.ok((select status from public.catalog_imports where id = :'import_2') = 'rolled_back', 'the import is marked rolled back');
reset role;

-- Table constraints still hold if a caller lies about a row's status.
set local role service_role;
select public.stage_catalog_import(:'org_a', 'lie.csv', repeat('d', 64), 't', 'Owner A', now(), '{}', '{}',
  $rows$[{"rowNumber": 2, "status": "passed", "spec": {"productCode": "LIE-1", "nominalWidthMm": "-5", "nominalHeightMm": "600"}, "listing": {}}]$rows$::jsonb) as import_lie \gset
select tl_test.throws(format($$select public.publish_catalog_import(%L, %L, 'Operator')$$, :'org_a', :'import_lie'), '23514', 'the database re-checks dimensions even if a row is mislabelled as passed');
reset role;
select tl_test.throws(format($$insert into public.seller_listings (organization_id, specification_id, price) select organization_id, id, 5 from public.product_specifications limit 1$$), '23514', 'a price without a unit and currency is refused');

-- The probe finds nothing foreign for tenant A either.
select tl_test.as_user('a0000000-0000-0000-0000-00000000000a');
select tl_test.ok(tl_test.visible_foreign_rows('public.seller_listings', 'organization_id', :'org_a') = 0, 'tenant A sees only its own listings');
reset role;

rollback;
