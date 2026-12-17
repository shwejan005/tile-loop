-- Cross-tenant isolation for the tenancy foundation. Runs as superuser, switching to the
-- authenticated role the same way PostgREST does, so row-level security is genuinely exercised.
begin;

insert into auth.users (id, aud, role, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'owner-a@example.test'),
  ('a0000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'staff-a@example.test'),
  ('b0000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'owner-b@example.test'),
  ('c0000000-0000-0000-0000-00000000000c', 'authenticated', 'authenticated', 'independent@example.test');

-- Tenants are created by the operator (service role), from configuration.
set local role service_role;
select public.create_organization('Tenant A', 'tenant-a', 'dealer', 'a0000000-0000-0000-0000-00000000000a', true,
  '{"quoteValidityDays": 7, "termsVersion": "test-terms-1"}'::jsonb) as org_a \gset
select public.create_organization('Tenant B', 'tenant-b', 'dealer', 'b0000000-0000-0000-0000-00000000000a', true, '{}'::jsonb) as org_b \gset
select public.create_organization('Disabled Tenant', 'tenant-off', 'dealer', 'b0000000-0000-0000-0000-00000000000a', false, '{}'::jsonb) as org_off \gset
select public.add_organization_member(:'org_a', 'a0000000-0000-0000-0000-00000000000b', 'staff');
reset role;

select tl_test.ok((select count(*) from public.audit_log where action = 'organization.created') = 3, 'tenant creation is audited');

-- Tenant A staff see only tenant A.
select tl_test.as_user('a0000000-0000-0000-0000-00000000000b');
select tl_test.ok((select count(*) from public.organizations) = 1, 'staff see exactly their own organisation');
select tl_test.ok((select slug from public.organizations) = 'tenant-a', 'and it is their own');
select tl_test.ok((select count(*) from public.organization_settings) = 1, 'staff read their own settings only');
select tl_test.ok((select quote_validity_days from public.organization_settings) = 7, 'settings carry what the operator configured');
select tl_test.ok((select count(*) from public.memberships) = 2, 'staff see the members of their own organisation only');
select tl_test.ok(tl_test.count(format($$select 1 from public.organizations where id = %L$$, :'org_b')) = 0, 'tenant A cannot read tenant B by id');
select tl_test.ok(tl_test.count(format($$select 1 from public.organization_settings where organization_id = %L$$, :'org_b')) = 0, 'tenant A cannot read tenant B settings');
select tl_test.ok(tl_test.count(format($$select 1 from public.memberships where organization_id = %L$$, :'org_b')) = 0, 'tenant A cannot list tenant B members');
reset role;

-- Staff cannot change anything an owner owns.
select tl_test.as_user('a0000000-0000-0000-0000-00000000000b');
update public.organizations set name = 'Hijacked' where id = :'org_a';
update public.organization_settings set quote_validity_days = 1 where organization_id = :'org_a';
reset role;
select tl_test.ok((select name from public.organizations where id = :'org_a') = 'Tenant A', 'staff cannot rename the organisation');
select tl_test.ok((select quote_validity_days from public.organization_settings where organization_id = :'org_a') = 7, 'staff cannot change settings');

-- Owners cannot write across tenants, nor flip operator-controlled columns.
select tl_test.as_user('a0000000-0000-0000-0000-00000000000a');
update public.organizations set name = 'Renamed by owner A' where id = :'org_a';
update public.organizations set name = 'Cross write' where id = :'org_b';
update public.organization_settings set quote_validity_days = 14 where organization_id = :'org_a';
update public.organization_settings set quote_validity_days = 14 where organization_id = :'org_b';
select tl_test.throws($$update public.organizations set business_enabled = false where slug = 'tenant-a'$$, '42501', 'an owner cannot switch the feature flag');
select tl_test.throws($$update public.organizations set org_type = 'manufacturer' where slug = 'tenant-a'$$, '42501', 'an owner cannot change the organisation type');
select tl_test.throws($$insert into public.organizations (name, slug, org_type) values ('Self made', 'self-made', 'dealer')$$, '42501', 'users cannot create organisations themselves in Phase 1');
select tl_test.throws($$insert into public.memberships (organization_id, user_id, role) values ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000000a', 'owner')$$, '42501', 'users cannot add memberships directly');
reset role;
select tl_test.ok((select name from public.organizations where id = :'org_a') = 'Renamed by owner A', 'an owner can rename their own organisation');
select tl_test.ok((select name from public.organizations where id = :'org_b') = 'Tenant B', 'but not another organisation');
select tl_test.ok((select quote_validity_days from public.organization_settings where organization_id = :'org_a') = 14, 'an owner can change their own settings');
select tl_test.ok((select quote_validity_days from public.organization_settings where organization_id = :'org_b') is null, 'but not another tenant''s');

-- Owners can remove staff, never themselves, and never the last owner.
select tl_test.as_user('a0000000-0000-0000-0000-00000000000a');
delete from public.memberships where organization_id = :'org_a' and user_id = 'a0000000-0000-0000-0000-00000000000a';
delete from public.memberships where organization_id = :'org_b' and user_id = 'b0000000-0000-0000-0000-00000000000a';
reset role;
select tl_test.ok(exists (select 1 from public.memberships where organization_id = :'org_a' and user_id = 'a0000000-0000-0000-0000-00000000000a'), 'an owner cannot remove themselves');
select tl_test.ok(exists (select 1 from public.memberships where organization_id = :'org_b' and user_id = 'b0000000-0000-0000-0000-00000000000a'), 'an owner cannot remove a member of another tenant');
select tl_test.throws(format($$delete from public.memberships where organization_id = %L and user_id = 'b0000000-0000-0000-0000-00000000000a'$$, :'org_b'), '23514', 'the last owner cannot be removed');
select tl_test.throws(format($$update public.memberships set role = 'staff' where organization_id = %L and user_id = 'b0000000-0000-0000-0000-00000000000a'$$, :'org_b'), '23514', 'the last owner cannot be demoted');
select tl_test.as_user('a0000000-0000-0000-0000-00000000000a');
delete from public.memberships where organization_id = :'org_a' and user_id = 'a0000000-0000-0000-0000-00000000000b';
reset role;
select tl_test.ok(not exists (select 1 from public.memberships where user_id = 'a0000000-0000-0000-0000-00000000000b'), 'an owner can remove staff');

-- An independent user (no organisation) sees nothing, and anonymous sees nothing.
select tl_test.as_user('c0000000-0000-0000-0000-00000000000c');
select tl_test.ok((select count(*) from public.organizations) = 0, 'an independent user sees no organisations');
select tl_test.ok((select count(*) from public.memberships) = 0, 'and no memberships');
select tl_test.throws(format($$select public.switch_active_organization(%L)$$, :'org_a'), '42501', 'an outsider cannot make a tenant their active organisation');
select tl_test.throws(format($$select public.log_org_event(%L, 'export.created')$$, :'org_a'), '42501', 'an outsider cannot write to a tenant''s audit log');
select tl_test.throws(format($$select public.record_usage_event(%L, 'quote_sent')$$, :'org_a'), '42501', 'an outsider cannot write usage events for a tenant');
reset role;
select tl_test.as_anon();
select tl_test.throws($$select count(*) from public.organizations$$, '42501', 'anonymous has no access to organisations');
select tl_test.throws($$select count(*) from public.audit_log$$, '42501', 'anonymous has no access to the audit log');
reset role;

-- Direct calls to operator functions are refused for clients.
select tl_test.as_user('c0000000-0000-0000-0000-00000000000c');
select tl_test.throws(format($$select public.create_organization('X', 'x-org', 'dealer', %L)$$, 'c0000000-0000-0000-0000-00000000000c'), '42501', 'clients cannot call the operator tenant-creation function');
select tl_test.throws($$select public.write_audit_event(null, null, 'user', 'fake.event')$$, '42501', 'clients cannot write audit rows directly');
reset role;

-- Switching organisation is explicit, validated and logged; the switch cannot reach another tenant.
select tl_test.as_user('b0000000-0000-0000-0000-00000000000a');
select public.switch_active_organization(:'org_b');
select tl_test.ok((select active_organization_id from public.user_preferences) = :'org_b', 'a member can switch to their organisation');
select tl_test.throws(format($$select public.switch_active_organization(%L)$$, :'org_a'), '42501', 'but not to one they do not belong to');
select tl_test.throws($$update public.user_preferences set active_organization_id = null$$, '42501', 'preferences are changed only through the logged function');
reset role;
select tl_test.ok(exists (select 1 from public.audit_log where action = 'organization.switch' and organization_id = :'org_b'), 'the organisation switch is in the audit log');

-- The audit log: owners read their own tenant's entries only, and nobody edits it.
select tl_test.as_user('b0000000-0000-0000-0000-00000000000a');
select public.log_org_event(:'org_b', 'export.created', 'export', 'e1', '{"rows": 3}'::jsonb);
select tl_test.ok((select count(*) from public.audit_log where organization_id = :'org_a') = 0, 'owners see only their own tenant''s audit entries');
select tl_test.ok((select count(*) from public.audit_log where action = 'export.created') = 1, 'owners read events their staff wrote');
select tl_test.throws($$update public.audit_log set action = 'tampered.event'$$, '42501', 'clients cannot edit the audit log');
select tl_test.throws($$delete from public.audit_log$$, '42501', 'clients cannot delete audit rows');
reset role;
select tl_test.throws($$update public.audit_log set action = 'tampered.event'$$, '42501', 'even a superuser path is blocked by the append-only trigger');
select tl_test.throws($$delete from public.audit_log$$, '42501', 'audit rows cannot be deleted');

-- Usage events respect the feature flag and tenant.
select tl_test.as_user('b0000000-0000-0000-0000-00000000000a');
select public.record_usage_event(:'org_b', 'quote_sent');
select tl_test.ok((select count(*) from public.usage_events) = 1, 'an owner reads their own usage');
reset role;
select tl_test.ok((select count(*) from public.usage_events where organization_id = :'org_a') = 0, 'no usage leaked to another tenant');

-- Business features reach only enabled tenants.
select tl_test.as_user('b0000000-0000-0000-0000-00000000000a');
select tl_test.ok(public.has_business_access(:'org_b'), 'Business access is true for an enabled tenant member');
select tl_test.ok(not public.has_business_access(:'org_off'), 'and false when the tenant flag is off');
select tl_test.ok(not public.has_business_access(:'org_a'), 'and false for another tenant');
select tl_test.throws(format($$select public.record_usage_event(%L, 'quote_sent')$$, :'org_off'), '42501', 'usage cannot be recorded for a disabled tenant');
reset role;

-- Existing installer data is unaffected by organisations: an individual's project stays private to them.
insert into public.projects (id, owner_id, name) values ('d0000000-0000-0000-0000-00000000000d', 'c0000000-0000-0000-0000-00000000000c', 'Independent project');
select tl_test.as_user('b0000000-0000-0000-0000-00000000000a');
select tl_test.ok((select count(*) from public.projects) = 0, 'an organisation owner cannot see an independent user''s project');
reset role;
select tl_test.as_user('c0000000-0000-0000-0000-00000000000c');
select tl_test.ok((select count(*) from public.projects) = 1, 'an independent user still sees their own project');
reset role;

rollback;
