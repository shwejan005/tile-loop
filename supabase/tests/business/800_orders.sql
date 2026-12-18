begin;

insert into auth.users (id, aud, role, email) values
  ('a0000000-0000-0000-0000-0000000000f1', 'authenticated', 'authenticated', 'or-owner@example.test'),
  ('a0000000-0000-0000-0000-0000000000f2', 'authenticated', 'authenticated', 'or-wh@example.test'),
  ('b0000000-0000-0000-0000-0000000000f4', 'authenticated', 'authenticated', 'or-other@example.test');

set local role service_role;
select public.create_organization('OR A', 'or-a', 'dealer', 'a0000000-0000-0000-0000-0000000000f1', true, '{"quoteValidityDays": 7, "whatsappNumber": "+971500000041"}'::jsonb) as org_a \gset
select public.create_organization('OR B', 'or-b', 'dealer', 'b0000000-0000-0000-0000-0000000000f4', true, '{}'::jsonb) as org_b \gset
select public.add_organization_member(:'org_a', 'a0000000-0000-0000-0000-0000000000f2', 'warehouse');
reset role;

select encode(sha256('or-token'::bytea), 'hex') as h1, encode(sha256('or-token-2'::bytea), 'hex') as h2 \gset
select tl_test.as_user('a0000000-0000-0000-0000-0000000000f1');
select public.send_quote(:'org_a', 'f0000000-0000-0000-0000-0000000000a1', '{"name": "C", "whatsapp": "+971501212199", "consent": true}'::jsonb, null, null, '{"rooms": []}'::jsonb, repeat('a', 64),
  '{"totalMinor": 67200, "lines": [{"productId": null, "code": "T-1", "name": "Tile", "basis": {"unit": "carton", "cartons": 7, "tiles": 28}}, {"code": "T-2", "name": "Other", "basis": {"unit": "carton", "cartons": 2, "tiles": 8}}]}'::jsonb, '{}'::jsonb, :'h1') as sent \gset
select (:'sent'::jsonb ->> 'quote_id') as quote_id \gset
select tl_test.throws(format($$select public.create_order_from_quote(%L, %L)$$, :'org_a', :'quote_id'), '22023', 'a quote that is only sent cannot become an order');
reset role;

select tl_test.as_anon();
select public.respond_to_quote(:'h1', 'accept');
reset role;

select tl_test.as_user('a0000000-0000-0000-0000-0000000000f1');
select public.create_order_from_quote(:'org_a', :'quote_id') as ord \gset
select tl_test.ok(public.create_order_from_quote(:'org_a', :'quote_id') = :'ord'::uuid, 'creating twice returns the same order');
select tl_test.ok(tl_test.count('select 1 from public.order_lines') = 2 and (select quote_total_minor from public.orders) = 67200, 'lines and total are copied from the accepted quote');
select tl_test.ok((select requested_quantity from public.order_lines where product_code = 'T-1') = 7, 'requested quantity comes from the quote');
select tl_test.ok((select order_number from public.orders) = 'O-0001' and (select status from public.orders) = 'requested', 'new order is requested and numbered');
select tl_test.throws(format($$select public.set_order_status(%L, %L, 'ready', null)$$, :'org_a', :'ord'), '22023', 'cannot skip confirmation');
select tl_test.throws(format($$select public.confirm_order(%L, %L, '{}'::jsonb, null)$$, :'org_a', :'ord'), '22023', 'every line needs a quantity');
select jsonb_object_agg(id::text, case product_code when 'T-1' then 6 else 2 end) as qty from public.order_lines \gset
select tl_test.throws(format($$select public.confirm_order(%L, %L, %L::jsonb, '')$$, :'org_a', :'ord', :'qty'), '22023', 'different quantities need a note');
select public.confirm_order(:'org_a', :'ord', :'qty'::jsonb, 'Only 6 cartons of one lot available');
select tl_test.ok((select status from public.orders) = 'confirmed' and (select differs_from_quote from public.orders), 'confirming records status and the difference');
select tl_test.throws(format($$select public.confirm_order(%L, %L, %L::jsonb, 'again')$$, :'org_a', :'ord', :'qty'), '22023', 'cannot confirm twice');
select tl_test.throws(format($$select public.set_order_status(%L, %L, 'cancelled', '')$$, :'org_a', :'ord'), '22023', 'cancelling needs a reason');
select public.set_order_status(:'org_a', :'ord', 'ready', null);
select public.set_order_status(:'org_a', :'ord', 'delivered', null);
select tl_test.throws(format($$select public.set_order_status(%L, %L, 'cancelled', 'late')$$, :'org_a', :'ord'), '22023', 'a delivered order is final');
select tl_test.ok(tl_test.count('select 1 from public.order_events') = 4, 'every status change is in the history');
select tl_test.throws($$update public.order_events set note = 'x'$$, '42501', 'order history is append-only');
select tl_test.throws($$update public.orders set status = 'requested'$$, '42501', 'orders have no direct writes');
reset role;

select tl_test.as_user('a0000000-0000-0000-0000-0000000000f2');
select tl_test.ok(tl_test.count('select 1 from public.orders') = 0 and tl_test.count('select 1 from public.order_lines') = 0, 'warehouse sees no orders');
select tl_test.throws(format($$select public.create_order_from_quote(%L, %L)$$, :'org_a', :'quote_id'), '42501', 'warehouse cannot create orders');
reset role;

select tl_test.as_user('b0000000-0000-0000-0000-0000000000f4');
select tl_test.ok(tl_test.count('select 1 from public.orders') = 0, 'another organisation sees no orders');
select tl_test.throws(format($$select public.set_order_status(%L, %L, 'cancelled', 'x')$$, :'org_b', :'ord'), 'P0002', 'cannot touch another organisation''s order');
reset role;

rollback;
