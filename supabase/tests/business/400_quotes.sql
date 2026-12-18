begin;

insert into auth.users (id, aud, role, email) values
  ('a0000000-0000-0000-0000-0000000000a1', 'authenticated', 'authenticated', 'q-owner-a@example.test'),
  ('a0000000-0000-0000-0000-0000000000a2', 'authenticated', 'authenticated', 'q-staff-a@example.test'),
  ('b0000000-0000-0000-0000-0000000000b1', 'authenticated', 'authenticated', 'q-owner-b@example.test');

set local role service_role;
select public.create_organization('Quotes A', 'quotes-a', 'dealer', 'a0000000-0000-0000-0000-0000000000a1', true,
  '{"quoteValidityDays": 7, "whatsappNumber": "+971500000001"}'::jsonb) as org_a \gset
select public.create_organization('Quotes B', 'quotes-b', 'dealer', 'b0000000-0000-0000-0000-0000000000b1', true,
  '{"quoteValidityDays": 7, "whatsappNumber": "+971500000002"}'::jsonb) as org_b \gset
select public.create_organization('Quotes Unset', 'quotes-unset', 'dealer', 'b0000000-0000-0000-0000-0000000000b1', true, '{}'::jsonb) as org_unset \gset
select public.create_organization('Quotes Off', 'quotes-off', 'dealer', 'b0000000-0000-0000-0000-0000000000b1', false,
  '{"quoteValidityDays": 7, "whatsappNumber": "+971500000003"}'::jsonb) as org_off \gset
select public.add_organization_member(:'org_a', 'a0000000-0000-0000-0000-0000000000a2', 'staff');
reset role;

-- Send a new quote as the owner of A.
select tl_test.as_user('a0000000-0000-0000-0000-0000000000a1');
select public.send_quote(:'org_a', 'c0000000-0000-0000-0000-000000000001',
  '{"name": "Test Customer", "whatsapp": "+971501111111", "consent": true}'::jsonb, null, null,
  '{"rooms": []}'::jsonb, repeat('a', 64), '{"total": "100.00"}'::jsonb, '{"floor": "80.00"}'::jsonb, repeat('1', 64)) as sent \gset
select tl_test.ok((:'sent'::jsonb ->> 'version_number')::int = 1 and (:'sent'::jsonb ->> 'quote_number') = 'Q-0001', 'a first send creates version 1 with a per-tenant number');
select tl_test.ok((:'sent'::jsonb ->> 'replayed') = 'false', 'the first send is not a replay');

-- Replay with the same idempotency key returns the same quote and creates nothing.
select public.send_quote(:'org_a', 'c0000000-0000-0000-0000-000000000001',
  '{"name": "Test Customer", "whatsapp": "+971501111111", "consent": true}'::jsonb, null, null,
  '{"rooms": []}'::jsonb, repeat('a', 64), '{"total": "100.00"}'::jsonb, '{}'::jsonb, repeat('2', 64)) as replay \gset
select tl_test.ok((:'replay'::jsonb ->> 'replayed') = 'true' and (:'replay'::jsonb ->> 'quote_id') = (:'sent'::jsonb ->> 'quote_id'), 'a replay returns the original result');
select tl_test.ok((select count(*) from public.quotes) = 1 and (select count(*) from public.quote_links) = 1, 'a replay creates no second quote or link');

-- Settings gate, consent, validation.
select tl_test.throws(format($$select public.send_quote(%L, gen_random_uuid(), '{"name":"X","whatsapp":"+971502222222","consent":true}'::jsonb, null, null, '{}'::jsonb, repeat('a',64), '{}'::jsonb, '{}'::jsonb, repeat('3',64))$$, :'org_unset'), '42501', 'a member-less organisation cannot send');
select tl_test.throws(format($$select public.send_quote(%L, gen_random_uuid(), '{"name":"X","whatsapp":"+971502222222"}'::jsonb, null, null, '{}'::jsonb, repeat('a',64), '{}'::jsonb, '{}'::jsonb, repeat('3',64))$$, :'org_a'), '22023', 'a new customer needs recorded consent');
select tl_test.throws(format($$select public.send_quote(%L, gen_random_uuid(), '{"name":"X","whatsapp":"12345","consent":true}'::jsonb, null, null, '{}'::jsonb, repeat('a',64), '{}'::jsonb, '{}'::jsonb, repeat('3',64))$$, :'org_a'), '23514', 'a malformed WhatsApp number is refused');
select tl_test.throws(format($$select public.send_quote(%L, gen_random_uuid(), '{"name":"X","whatsapp":"+971502222222","consent":true}'::jsonb, null, null, '{}'::jsonb, 'nothex', '{}'::jsonb, '{}'::jsonb, repeat('3',64))$$, :'org_a'), '23514', 'a bad plan hash is refused');

-- Tenant B cannot send into A, and an organisation with the flag off cannot send at all.
select tl_test.as_user('b0000000-0000-0000-0000-0000000000b1');
select tl_test.throws(format($$select public.send_quote(%L, gen_random_uuid(), '{"name":"X","whatsapp":"+971502222222","consent":true}'::jsonb, null, null, '{}'::jsonb, repeat('a',64), '{}'::jsonb, '{}'::jsonb, repeat('3',64))$$, :'org_a'), '42501', 'tenant B cannot send into tenant A');
select tl_test.throws(format($$select public.send_quote(%L, gen_random_uuid(), '{"name":"X","whatsapp":"+971502222222","consent":true}'::jsonb, null, null, '{}'::jsonb, repeat('a',64), '{}'::jsonb, '{}'::jsonb, repeat('3',64))$$, :'org_off'), '42501', 'the feature flag gates sending');
select tl_test.throws(format($$select public.send_quote(%L, gen_random_uuid(), '{"name":"X","whatsapp":"+971502222222","consent":true}'::jsonb, null, null, '{}'::jsonb, repeat('a',64), '{}'::jsonb, '{}'::jsonb, repeat('3',64))$$, :'org_unset'), '22023', 'sending needs validity and a WhatsApp number in settings');

-- Isolation on every new table.
select tl_test.ok(tl_test.count('select 1 from public.quotes') = 0, 'B sees no quotes of A');
select tl_test.ok(tl_test.count('select 1 from public.quote_versions') = 0, 'B sees no versions of A');
select tl_test.ok(tl_test.count('select 1 from public.quote_version_internal') = 0, 'B sees no internal detail of A');
select tl_test.ok(tl_test.count('select 1 from public.customers') = 0, 'B sees no customers of A');
select tl_test.ok(tl_test.count('select 1 from public.business_projects') = 0, 'B sees no projects of A');
select tl_test.ok(tl_test.count('select 1 from public.quote_links') = 0, 'B sees no links of A');
select tl_test.ok(tl_test.count('select 1 from public.quote_responses') = 0, 'B sees no responses of A');

-- Staff of A can read; the token hash is not readable by anyone signed in.
select tl_test.as_user('a0000000-0000-0000-0000-0000000000a2');
select tl_test.ok(tl_test.count('select 1 from public.quote_versions') = 1, 'staff read their organisation''s quotes');
select tl_test.ok(tl_test.count('select id, scope, expires_at from public.quote_links') = 1, 'staff can list links without the hash');
select tl_test.throws('select token_hash from public.quote_links', '42501', 'the token hash column is not readable');
select tl_test.throws('select * from public.quote_links', '42501', 'select * on links is refused because of the hash column');
select tl_test.throws($$update public.quote_versions set pricing = '{}'::jsonb$$, '42501', 'versions are not writable directly');
select tl_test.throws($$insert into public.quotes (organization_id, project_id, customer_id, quote_number) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'X')$$, '42501', 'quotes are not writable directly');

-- Anonymous reads nothing.
select tl_test.as_anon();
select tl_test.throws('select 1 from public.quote_versions', '42501', 'anonymous cannot read quote versions');
select tl_test.throws('select 1 from public.quote_version_internal', '42501', 'anonymous cannot read internal detail');
select tl_test.throws('select 1 from public.quote_links', '42501', 'anonymous cannot read links');
reset role;

-- A sent version is frozen.
select tl_test.throws($$update public.quote_versions set pricing = '{"total": "1.00"}'::jsonb$$, '42501', 'sent pricing cannot be edited');
select tl_test.throws($$update public.quote_versions set plan = '{}'::jsonb$$, '42501', 'a sent plan cannot be edited');
select tl_test.throws($$delete from public.quote_versions$$, '42501', 'a version cannot be deleted');
select tl_test.ok((select count(*) from public.quote_transitions) = 12, 'the transition table is seeded');

-- Another link for the same version.
select tl_test.as_user('a0000000-0000-0000-0000-0000000000a1');
select public.issue_quote_link(:'org_a', (:'sent'::jsonb ->> 'version_id')::uuid, repeat('4', 64));
select tl_test.ok(tl_test.count('select 1 from public.quote_links') = 2, 'a second link can be issued');
select tl_test.throws(format($$select public.issue_quote_link(%L, %L, 'short')$$, :'org_a', (:'sent'::jsonb ->> 'version_id')), '23514', 'a malformed token hash is refused');

-- Revising supersedes the sent version.
select public.send_quote(:'org_a', 'c0000000-0000-0000-0000-000000000002', '{}'::jsonb, null, (:'sent'::jsonb ->> 'quote_id')::uuid,
  '{"rooms": [1]}'::jsonb, repeat('b', 64), '{"total": "90.00"}'::jsonb, '{}'::jsonb, repeat('5', 64)) as rev \gset
select tl_test.ok((:'rev'::jsonb ->> 'version_number')::int = 2 and (:'rev'::jsonb ->> 'quote_number') = 'Q-0001', 'a revision is version 2 of the same quote');
reset role;
select tl_test.ok((select state from public.quote_versions where id = (:'sent'::jsonb ->> 'version_id')::uuid) = 'superseded', 'the earlier version is superseded');
select tl_test.ok((select state from public.quote_versions where id = (:'rev'::jsonb ->> 'version_id')::uuid) = 'sent', 'the new version is sent');
select tl_test.ok((select supersedes_version_id from public.quote_versions where id = (:'rev'::jsonb ->> 'version_id')::uuid) = (:'sent'::jsonb ->> 'version_id')::uuid, 'the revision records what it supersedes');
select tl_test.ok((select pricing ->> 'total' from public.quote_versions where id = (:'sent'::jsonb ->> 'version_id')::uuid) = '100.00', 'the superseded version keeps its original price');

-- Accept-once and append-only responses.
insert into public.quote_responses (organization_id, quote_id, version_id, kind) values (:'org_a', (:'rev'::jsonb ->> 'quote_id')::uuid, (:'rev'::jsonb ->> 'version_id')::uuid, 'accept');
select tl_test.throws(format($$insert into public.quote_responses (organization_id, quote_id, version_id, kind) values (%L, %L, %L, 'accept')$$, :'org_a', (:'rev'::jsonb ->> 'quote_id'), (:'rev'::jsonb ->> 'version_id')), '23505', 'a version can be accepted only once');
select tl_test.throws($$update public.quote_responses set message = 'x'$$, '42501', 'responses are append-only');

-- Withdraw revokes links; a withdrawn quote has no new links.
select tl_test.as_user('a0000000-0000-0000-0000-0000000000a1');
select public.withdraw_quote(:'org_a', (:'sent'::jsonb ->> 'quote_id')::uuid);
reset role;
select tl_test.ok((select state from public.quote_versions where id = (:'rev'::jsonb ->> 'version_id')::uuid) = 'withdrawn', 'withdrawing moves the latest version to withdrawn');
select tl_test.ok(not exists (select 1 from public.quote_links where quote_id = (:'sent'::jsonb ->> 'quote_id')::uuid and revoked_at is null), 'withdrawing revokes every link');
select tl_test.as_user('a0000000-0000-0000-0000-0000000000a1');
select tl_test.throws(format($$select public.issue_quote_link(%L, %L, repeat('6', 64))$$, :'org_a', (:'rev'::jsonb ->> 'version_id')), '55000', 'a withdrawn quote gets no new link');
select tl_test.throws(format($$select public.withdraw_quote(%L, %L)$$, :'org_a', (:'sent'::jsonb ->> 'quote_id')), '55000', 'a withdrawn quote cannot be withdrawn again (state machine)');
reset role;

-- Audit trail.
select tl_test.ok((select count(*) from public.audit_log where organization_id = :'org_a' and action in ('quote.sent','quote.revised','quote.link_issued')) >= 3, 'sending, revising and issuing links are audited');

rollback;
