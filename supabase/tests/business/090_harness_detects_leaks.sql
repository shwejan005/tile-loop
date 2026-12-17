-- The isolation tests must be able to fail. Here a deliberately mis-scoped table (a policy that
-- ignores the organisation) is checked with the same probe the real tests use: the probe must see
-- the leak, and a correctly scoped table must show none.
begin;

insert into auth.users (id, aud, role, email) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'harness-a@example.test'),
  ('b1000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'harness-b@example.test');
set local role service_role;
select public.create_organization('Harness A', 'harness-a', 'dealer', 'a1000000-0000-0000-0000-00000000000a') as org_a \gset
select public.create_organization('Harness B', 'harness-b', 'dealer', 'b1000000-0000-0000-0000-00000000000b') as org_b \gset
reset role;

create table public.tl_probe_leaky (id serial primary key, organization_id uuid not null, note text);
create table public.tl_probe_scoped (id serial primary key, organization_id uuid not null, note text);
insert into public.tl_probe_leaky (organization_id, note) values (:'org_a', 'a'), (:'org_b', 'b');
insert into public.tl_probe_scoped (organization_id, note) values (:'org_a', 'a'), (:'org_b', 'b');
alter table public.tl_probe_leaky enable row level security;
alter table public.tl_probe_scoped enable row level security;
grant select on public.tl_probe_leaky, public.tl_probe_scoped to authenticated;
create policy "mis-scoped on purpose" on public.tl_probe_leaky for select to authenticated using (true);
create policy "scoped" on public.tl_probe_scoped for select to authenticated using (public.is_org_member(organization_id));

select tl_test.as_user('a1000000-0000-0000-0000-00000000000a');
select tl_test.ok(tl_test.visible_foreign_rows('public.tl_probe_leaky', 'organization_id', :'org_a') > 0, 'the probe detects a mis-scoped table, so a leak would fail the suite');
select tl_test.ok(tl_test.visible_foreign_rows('public.tl_probe_scoped', 'organization_id', :'org_a') = 0, 'and reports none for a correctly scoped table');
reset role;

rollback;
