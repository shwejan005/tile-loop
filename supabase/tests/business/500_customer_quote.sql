begin;

insert into auth.users (id, aud, role, email) values
  ('a0000000-0000-0000-0000-0000000000c1', 'authenticated', 'authenticated', 'cq-owner-a@example.test'),
  ('b0000000-0000-0000-0000-0000000000c2', 'authenticated', 'authenticated', 'cq-owner-b@example.test');

set local role service_role;
select public.create_organization('CQ A', 'cq-a', 'dealer', 'a0000000-0000-0000-0000-0000000000c1', true, '{"quoteValidityDays": 7, "whatsappNumber": "+971500000011", "supportContact": "Support A"}'::jsonb) as org_a \gset
select public.create_organization('CQ B', 'cq-b', 'dealer', 'b0000000-0000-0000-0000-0000000000c2', true, '{"quoteValidityDays": 7, "whatsappNumber": "+971500000012"}'::jsonb) as org_b \gset
reset role;

select encode(sha256('token-one'::bytea), 'hex') as h1, encode(sha256('token-two'::bytea), 'hex') as h2, encode(sha256('token-b'::bytea), 'hex') as hb, encode(sha256('token-rev'::bytea), 'hex') as hrev \gset

select tl_test.as_user('a0000000-0000-0000-0000-0000000000c1');
select public.send_quote(:'org_a', 'd0000000-0000-0000-0000-000000000001', '{"name": "Cust One", "whatsapp": "+971501111122", "consent": true}'::jsonb, null, null,
  '{"rooms": []}'::jsonb, repeat('a', 64), '{"totalMinor": 10000, "lines": [{"name": "Tile"}]}'::jsonb, '{"floorTotal": "87654.32"}'::jsonb, :'h1') as sent \gset
reset role;
select tl_test.as_user('b0000000-0000-0000-0000-0000000000c2');
select public.send_quote(:'org_b', 'd0000000-0000-0000-0000-000000000002', '{"name": "Cust B", "whatsapp": "+971501111133", "consent": true}'::jsonb, null, null,
  '{"rooms": []}'::jsonb, repeat('b', 64), '{"totalMinor": 5}'::jsonb, '{}'::jsonb, :'hb') as sent_b \gset
reset role;

-- Anonymous customer reads through the link.
select tl_test.as_anon();
select public.get_customer_quote(:'h1') as got \gset
select tl_test.ok((:'got'::jsonb ->> 'status') = 'ok' and (:'got'::jsonb ->> 'quoteNumber') = 'Q-0001' and (:'got'::jsonb ->> 'sellerName') = 'CQ A', 'a valid link returns that seller''s quote');
select tl_test.ok((:'got'::jsonb ->> 'state') = 'sent' and (:'got'::jsonb ->> 'isLatest')::boolean, 'a current quote is sent and latest');
select tl_test.ok(position('87654' in :'got') = 0 and position('internal' in lower(:'got')) = 0 and position('floor' in lower(:'got')) = 0, 'floor price and internal detail never appear in the customer result');
select tl_test.ok(position('Cust B' in :'got') = 0 and (:'got'::jsonb ->> 'customerName') = 'Cust One', 'only this link''s customer is named');
select tl_test.ok(not (:'got'::jsonb ? 'organization_id') and not (:'got'::jsonb ? 'token_hash'), 'no identifiers or token hashes are returned');
select public.get_customer_quote('nothex') as bad1 \gset
select public.get_customer_quote(repeat('0', 64)) as bad2 \gset
select tl_test.ok((:'bad1'::jsonb) = '{"status":"unavailable"}'::jsonb and (:'bad2'::jsonb) = '{"status":"unavailable"}'::jsonb, 'tampered and unknown tokens return nothing');
reset role;
select tl_test.ok((select count(*) from public.audit_log where action = 'quote_link.unknown' and organization_id is null) = 1, 'an unknown token is logged without an organisation');

-- Accept once.
select tl_test.as_anon();
select public.respond_to_quote(:'h1', 'accept', 'Looks good') as r1 \gset
select public.respond_to_quote(:'h1', 'accept') as r2 \gset
select tl_test.ok((:'r1'::jsonb ->> 'ok')::boolean and (:'r1'::jsonb ->> 'state') = 'accepted', 'accepting records intent');
select tl_test.ok((:'r2'::jsonb ->> 'already')::boolean, 'accepting twice is a no-op');
select public.respond_to_quote(:'h1', 'decline') as r3 \gset
select tl_test.ok(not (:'r3'::jsonb ->> 'ok')::boolean, 'an accepted quote cannot then be declined');
select tl_test.ok((public.get_customer_quote(:'h1') ->> 'state') = 'accepted', 'the customer sees the accepted state');
reset role;
select tl_test.ok((select count(*) from public.quote_responses where kind = 'accept') = 1, 'one acceptance is stored');
select tl_test.ok((select message from public.quote_responses where kind = 'accept') = 'Looks good', 'the message is stored');
select tl_test.ok((select count(*) from public.quotes where organization_id = :'org_a') = 1 and (select count(*) from public.orders) = 0 and to_regclass('public.reservations') is null, 'acceptance alone creates no order and there is no stock reservation');

-- Seller sends B's quote (separate tenant): A's link never exposes it.
select tl_test.as_anon();
select tl_test.ok((public.get_customer_quote(:'hb') ->> 'sellerName') = 'CQ B' and (public.get_customer_quote(:'h1') ->> 'sellerName') = 'CQ A', 'each link shows only its own tenant');
reset role;

-- Revision: the old link shows it is outdated; the latest link shows the new version.
select tl_test.as_user('b0000000-0000-0000-0000-0000000000c2');
select public.send_quote(:'org_b', 'd0000000-0000-0000-0000-000000000003', '{}'::jsonb, null, (:'sent_b'::jsonb ->> 'quote_id')::uuid,
  '{"rooms": [1]}'::jsonb, repeat('c', 64), '{"totalMinor": 4}'::jsonb, '{}'::jsonb, :'hrev') as rev \gset
reset role;
select tl_test.as_anon();
select public.get_customer_quote(:'hb') as old \gset
select tl_test.ok((:'old'::jsonb ->> 'state') = 'superseded' and not (:'old'::jsonb ->> 'isLatest')::boolean and (:'old'::jsonb ->> 'latestVersionNumber')::int = 2, 'the old link shows it is outdated');
select tl_test.ok((public.get_customer_quote(:'hb', 'latest') ->> 'versionNumber')::int = 2 and (public.get_customer_quote(:'hb', 'latest') ->> 'isLatest')::boolean, 'the latest mode shows the newest version');
select tl_test.ok((public.respond_to_quote(:'hb', 'accept') ->> 'error') = 'outdated', 'an outdated version cannot be accepted');
reset role;

-- Expiry: answers are refused; a refresh request is allowed.
alter table public.quote_versions disable trigger quote_versions_freeze;
update public.quote_versions set valid_until = now() - interval '1 day' where id = (:'rev'::jsonb ->> 'version_id')::uuid;
alter table public.quote_versions enable trigger quote_versions_freeze;
select tl_test.as_anon();
select tl_test.ok((public.get_customer_quote(:'hrev') ->> 'state') = 'expired', 'a version past its validity date reads as expired');
select tl_test.ok((public.respond_to_quote(:'hrev', 'accept') ->> 'error') = 'expired', 'an expired quote cannot be accepted');
select tl_test.ok((public.respond_to_quote(:'hrev', 'request_refresh') ->> 'ok')::boolean, 'an expired quote can ask for a refresh');
reset role;
select tl_test.ok(exists (select 1 from public.quote_responses where kind = 'request_refresh'), 'the refresh request is stored for the seller');

-- Link expiry and revocation.
update public.quote_links set expires_at = now() - interval '1 minute' where token_hash = :'hrev';
select tl_test.as_anon();
select tl_test.ok((public.get_customer_quote(:'hrev') ->> 'status') = 'unavailable', 'an expired link returns nothing');
select tl_test.ok((public.respond_to_quote(:'hrev', 'decline') ->> 'error') = 'unavailable', 'an expired link cannot answer');
reset role;
select tl_test.ok(exists (select 1 from public.audit_log where action = 'quote_link.refused' and details ->> 'reason' = 'expired'), 'a refused expired link is logged');

select tl_test.as_user('a0000000-0000-0000-0000-0000000000c1');
select public.send_quote(:'org_a', 'd0000000-0000-0000-0000-000000000004', '{"name": "Cust Two", "whatsapp": "+971501111144", "consent": true}'::jsonb, null, null,
  '{"rooms": []}'::jsonb, repeat('d', 64), '{"totalMinor": 7}'::jsonb, '{}'::jsonb, :'h2') as second \gset
select public.withdraw_quote(:'org_a', (:'second'::jsonb ->> 'quote_id')::uuid);
reset role;
select tl_test.as_anon();
select tl_test.ok((public.get_customer_quote(:'h2') ->> 'status') = 'unavailable', 'a withdrawn quote''s links are revoked');
select tl_test.ok((public.respond_to_quote(:'h2', 'accept') ->> 'error') = 'unavailable', 'a revoked link cannot answer');
reset role;

-- Feature flag off: links stop working.
update public.organizations set business_enabled = false where id = :'org_b';
select tl_test.as_anon();
select tl_test.ok((public.get_customer_quote(:'hb', 'latest') ->> 'status') = 'unavailable', 'switching Business off closes customer links');
select tl_test.throws('select * from public.quote_links', '42501', 'anonymous cannot list links');
reset role;

rollback;
