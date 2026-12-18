begin;

insert into auth.users (id, aud, role, email) values
  ('a0000000-0000-0000-0000-0000000000d1', 'authenticated', 'authenticated', 'pv-owner@example.test'),
  ('a0000000-0000-0000-0000-0000000000d2', 'authenticated', 'authenticated', 'pv-staff@example.test'),
  ('b0000000-0000-0000-0000-0000000000d3', 'authenticated', 'authenticated', 'pv-other@example.test');

set local role service_role;
select public.create_organization('PV A', 'pv-a', 'dealer', 'a0000000-0000-0000-0000-0000000000d1', true, '{"quoteValidityDays": 7, "whatsappNumber": "+971500000021"}'::jsonb) as org_a \gset
select public.create_organization('PV B', 'pv-b', 'dealer', 'b0000000-0000-0000-0000-0000000000d3', true, '{}'::jsonb) as org_b \gset
select public.add_organization_member(:'org_a', 'a0000000-0000-0000-0000-0000000000d2', 'staff');
reset role;

select encode(sha256('pv-token'::bytea), 'hex') as h \gset
select tl_test.as_user('a0000000-0000-0000-0000-0000000000d1');
select public.send_quote(:'org_a', 'e0000000-0000-0000-0000-000000000001', '{"name": "Real Name", "whatsapp": "+971509998877", "consent": true}'::jsonb, null, null,
  '{"rooms": []}'::jsonb, repeat('a', 64), '{"totalMinor": 100, "lines": []}'::jsonb, '{}'::jsonb, :'h') as sent \gset
reset role;
select id as cust from public.customers where organization_id = :'org_a' \gset

select tl_test.as_user('a0000000-0000-0000-0000-0000000000d2');
select tl_test.throws(format($$select public.anonymise_customer(%L, %L)$$, :'org_a', :'cust'), '42501', 'staff cannot remove a customer');
reset role;
select tl_test.as_user('b0000000-0000-0000-0000-0000000000d3');
select tl_test.throws(format($$select public.anonymise_customer(%L, %L)$$, :'org_a', :'cust'), '42501', 'another tenant''s owner cannot remove a customer');
reset role;

select tl_test.as_user('a0000000-0000-0000-0000-0000000000d1');
select public.anonymise_customer(:'org_a', :'cust');
select tl_test.throws(format($$select public.anonymise_customer(%L, %L)$$, :'org_a', :'cust'), 'P0002', 'a customer can be removed only once');
reset role;
select tl_test.ok((select name = 'Removed customer' and whatsapp_e164 <> '+971509998877' and whatsapp_e164 ~ '^\+[0-9]{8,15}$' and anonymised_at is not null from public.customers where id = :'cust'), 'name and number are replaced');
select tl_test.ok((select count(*) from public.quotes where organization_id = :'org_a') = 1, 'the quote record is kept');
select tl_test.as_anon();
select tl_test.ok((public.get_customer_quote(:'h') ->> 'status') = 'unavailable', 'the customer''s links stop working');
reset role;
select tl_test.ok(exists (select 1 from public.audit_log where action = 'customer.anonymised' and organization_id = :'org_a'), 'the removal is audited');

rollback;
