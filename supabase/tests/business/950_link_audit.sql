begin;
-- Anonymous callers cannot grow the audit log by guessing tokens, and a dead link logs a refusal at most every 10 minutes.
select count(*) as before_count from public.audit_log \gset
select tl_test.as_anon();
select count(*) as guessed from (select public.get_customer_quote(encode(sha256(g::text::bytea), 'hex')) from generate_series(1, 50) g) s \gset
select count(*) as guessed_respond from (select public.respond_to_quote(encode(sha256(('r' || g)::text::bytea), 'hex'), 'accept') from generate_series(1, 50) g) s \gset
reset role;
select tl_test.ok((select count(*) from public.audit_log) = :before_count, 'unknown tokens write nothing to the audit log');

insert into auth.users (id, aud, role, email) values ('a0000000-0000-0000-0000-0000000000d1', 'authenticated', 'authenticated', 'la-owner@example.test');
set local role service_role;
select public.create_organization('LA A', 'la-a', 'dealer', 'a0000000-0000-0000-0000-0000000000d1', true, '{"quoteValidityDays": 7, "whatsappNumber": "+971500000001"}'::jsonb) as org_a \gset
reset role;
select encode(sha256('la-token'::bytea), 'hex') as h \gset
select tl_test.as_user('a0000000-0000-0000-0000-0000000000d1');
select public.send_quote(:'org_a', 'd0000000-0000-0000-0000-0000000000d1', '{"name": "LA Cust", "whatsapp": "+971501111199", "consent": true}'::jsonb, null, null,
  '{"rooms": []}'::jsonb, repeat('c', 64), '{"totalMinor": 10000, "lines": [{"name": "Tile"}]}'::jsonb, '{}'::jsonb, :'h') as sent \gset
reset role;
update public.quote_links set revoked_at = now() where token_hash = :'h';
select tl_test.as_anon();
select count(*) as tries from (select public.get_customer_quote(:'h') from generate_series(1, 5) g) s \gset
select count(*) as tries2 from (select public.respond_to_quote(:'h', 'accept') from generate_series(1, 5) g) s \gset
reset role;
select tl_test.ok((select count(*) from public.audit_log where action = 'quote_link.refused' and organization_id = :'org_a') = 1, 'ten refused attempts on one dead link log one refusal');
rollback;
