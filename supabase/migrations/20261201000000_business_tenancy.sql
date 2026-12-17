-- TileLoop Business, Phase 1: tenancy foundation.
--
-- Additive only. Existing individual accounts, projects, room plans, snapshots, shares and the
-- supplier catalog are untouched: an individual account is an "independent user" with no
-- organisation. Every Business table carries organization_id and is protected by row-level
-- security through the helper functions below. Tenants are created by an operator (service role),
-- not self-served, in Phase 1.

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  org_type text not null check (org_type in ('manufacturer', 'distributor', 'dealer', 'installer_business')),
  region_code text not null default 'AE' check (region_code ~ '^[A-Z]{2}$'),
  currency text not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  -- Feature flag: Business features reach only enabled tenants.
  business_enabled boolean not null default false,
  support_contact text check (support_contact is null or char_length(support_contact) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Seller settings. NULL means the seller has not decided. The audit sets no numbers for quote
-- validity, tax, terms or import thresholds, and the quote builder refuses to send until the
-- settings it needs are present.
create table public.organization_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  quote_validity_days integer check (quote_validity_days is null or quote_validity_days between 1 and 365),
  tax_rate_percent numeric(5, 2) check (tax_rate_percent is null or tax_rate_percent between 0 and 100),
  prices_include_tax boolean not null default false,
  sells_full_cartons_only boolean not null default true,
  minimum_increment_tiles integer check (minimum_increment_tiles is null or minimum_increment_tiles >= 1),
  reserve_percent numeric(5, 2) not null default 10 check (reserve_percent between 0 and 20),
  terms_version text check (terms_version is null or char_length(terms_version) <= 40),
  terms_text text check (terms_text is null or char_length(terms_text) <= 20000),
  whatsapp_number text check (whatsapp_number is null or whatsapp_number ~ '^\+[0-9]{8,15}$'),
  coverage_tolerance_percent numeric(5, 2) check (coverage_tolerance_percent is null or coverage_tolerance_percent between 0 and 100),
  price_outlier_ratio numeric(6, 2) check (price_outlier_ratio is null or price_outlier_ratio > 1),
  updated_at timestamptz not null default now()
);

-- Phase 1 roles are organisation roles only. Record-level permissions are deferred until a
-- seller has several salespeople who must be kept apart.
create table public.memberships (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

-- The active organisation is chosen explicitly; switching is logged.
create table public.user_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  active_organization_id uuid references public.organizations (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Append-only. organization_id has no foreign key on purpose, so history survives tenant removal.
create table public.audit_log (
  id bigint generated always as identity primary key,
  organization_id uuid,
  actor_id uuid,
  actor_kind text not null check (actor_kind in ('user', 'customer', 'system', 'operator')),
  action text not null check (action ~ '^[a-z][a-z0-9_.]{1,63}$'),
  subject_type text check (subject_type is null or char_length(subject_type) <= 60),
  subject_id text check (subject_id is null or char_length(subject_id) <= 80),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 8192),
  created_at timestamptz not null default now()
);
create index audit_log_org_created_idx on public.audit_log (organization_id, created_at desc);

-- Usage is measured from day one so pricing can be set later from evidence.
create table public.usage_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  event text not null check (event ~ '^[a-z][a-z0-9_]{1,47}$'),
  quantity integer not null default 1 check (quantity between 1 and 100000),
  created_at timestamptz not null default now()
);
create index usage_events_org_created_idx on public.usage_events (organization_id, created_at desc);

create trigger organizations_set_updated_at before update on public.organizations
for each row execute function public.set_updated_at();
create trigger organization_settings_set_updated_at before update on public.organization_settings
for each row execute function public.set_updated_at();
create trigger user_preferences_set_updated_at before update on public.user_preferences
for each row execute function public.set_updated_at();

create or replace function public.reject_audit_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The audit log is append-only' using errcode = '42501';
end;
$$;

create trigger audit_log_append_only
before update or delete on public.audit_log
for each row execute function public.reject_audit_change();

-- ---------------------------------------------------------------------------
-- Access helpers. SECURITY DEFINER so policies on other tables can call them without
-- recursive policy evaluation; each one only ever answers about the calling user.
-- ---------------------------------------------------------------------------

create or replace function public.is_org_member(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = p_organization_id and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_org_owner(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = p_organization_id and m.user_id = (select auth.uid()) and m.role = 'owner'
  );
$$;

-- True when the organisation exists, the caller belongs to it, and Business is switched on for it.
create or replace function public.has_business_access(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = p_organization_id
      and m.user_id = (select auth.uid())
      and o.business_enabled
  );
$$;

revoke all on function public.is_org_member(uuid), public.is_org_owner(uuid), public.has_business_access(uuid) from public, anon;
grant execute on function public.is_org_member(uuid), public.is_org_owner(uuid), public.has_business_access(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.organization_settings enable row level security;
alter table public.memberships enable row level security;
alter table public.user_preferences enable row level security;
alter table public.audit_log enable row level security;
alter table public.usage_events enable row level security;

revoke all on table public.organizations, public.organization_settings, public.memberships,
  public.user_preferences, public.audit_log, public.usage_events from anon, authenticated;

grant select on table public.organizations to authenticated;
grant update (name, support_contact) on table public.organizations to authenticated;
grant select, update on table public.organization_settings to authenticated;
grant select, delete on table public.memberships to authenticated;
grant select on table public.user_preferences to authenticated;
grant select on table public.audit_log to authenticated;
grant select on table public.usage_events to authenticated;

create policy "Members read their organisations"
on public.organizations for select to authenticated
using (public.is_org_member(id));

create policy "Owners update organisation details"
on public.organizations for update to authenticated
using (public.is_org_owner(id))
with check (public.is_org_owner(id));

create policy "Members read settings"
on public.organization_settings for select to authenticated
using (public.is_org_member(organization_id));

create policy "Owners update settings"
on public.organization_settings for update to authenticated
using (public.is_org_owner(organization_id))
with check (public.is_org_owner(organization_id));

create policy "Members see who else is in their organisation"
on public.memberships for select to authenticated
using (public.is_org_member(organization_id));

create policy "Owners remove other members"
on public.memberships for delete to authenticated
using (public.is_org_owner(organization_id) and user_id <> (select auth.uid()));

create policy "Users read their own preferences"
on public.user_preferences for select to authenticated
using (user_id = (select auth.uid()));

create policy "Owners read the audit log"
on public.audit_log for select to authenticated
using (organization_id is not null and public.is_org_owner(organization_id));

create policy "Owners read usage"
on public.usage_events for select to authenticated
using (public.is_org_owner(organization_id));

-- An organisation must never lose its last owner.
create or replace function public.protect_last_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role = 'owner'
    and not exists (
      select 1 from public.memberships m
      where m.organization_id = old.organization_id and m.role = 'owner' and m.user_id <> old.user_id
    )
    and exists (select 1 from public.organizations o where o.id = old.organization_id) then
    raise exception 'An organisation must keep at least one owner' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger memberships_protect_last_owner
before delete or update of role on public.memberships
for each row execute function public.protect_last_owner();

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Internal: the only writer of audit_log. Not callable by clients.
create or replace function public.write_audit_event(
  p_organization_id uuid,
  p_actor_id uuid,
  p_actor_kind text,
  p_action text,
  p_subject_type text default null,
  p_subject_id text default null,
  p_details jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (organization_id, actor_id, actor_kind, action, subject_type, subject_id, details)
  values (p_organization_id, p_actor_id, p_actor_kind, p_action, p_subject_type, p_subject_id, coalesce(p_details, '{}'::jsonb));
$$;

revoke all on function public.write_audit_event(uuid, uuid, text, text, text, text, jsonb) from public, anon, authenticated;

-- Staff record a meaningful event in their own organisation (export, sign-in, and so on).
create or replace function public.log_org_event(
  p_organization_id uuid,
  p_action text,
  p_subject_type text default null,
  p_subject_id text default null,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_org_member(p_organization_id) then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  perform public.write_audit_event(p_organization_id, auth.uid(), 'user', p_action, p_subject_type, p_subject_id, p_details);
end;
$$;

create or replace function public.record_usage_event(p_organization_id uuid, p_event text, p_quantity integer default 1)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_business_access(p_organization_id) then
    raise exception 'Business is not enabled for this organisation' using errcode = '42501';
  end if;
  insert into public.usage_events (organization_id, event, quantity) values (p_organization_id, p_event, p_quantity);
end;
$$;

create or replace function public.switch_active_organization(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_organization_id is not null and not public.is_org_member(p_organization_id) then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  select active_organization_id into v_previous from public.user_preferences where user_id = auth.uid();
  insert into public.user_preferences (user_id, active_organization_id)
  values (auth.uid(), p_organization_id)
  on conflict (user_id) do update set active_organization_id = excluded.active_organization_id;
  perform public.write_audit_event(
    coalesce(p_organization_id, v_previous), auth.uid(), 'user', 'organization.switch', 'organization',
    p_organization_id::text, jsonb_build_object('from', v_previous, 'to', p_organization_id)
  );
end;
$$;

-- Operator-only (service role). Creates a tenant from configuration: no code change is needed to add one.
create or replace function public.create_organization(
  p_name text,
  p_slug text,
  p_org_type text,
  p_owner_user_id uuid,
  p_business_enabled boolean default true,
  p_settings jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.organizations (name, slug, org_type, business_enabled)
  values (p_name, p_slug, p_org_type, p_business_enabled)
  returning id into v_id;

  insert into public.organization_settings (
    organization_id, quote_validity_days, tax_rate_percent, prices_include_tax, sells_full_cartons_only,
    minimum_increment_tiles, reserve_percent, terms_version, terms_text, whatsapp_number,
    coverage_tolerance_percent, price_outlier_ratio
  ) values (
    v_id,
    (p_settings ->> 'quoteValidityDays')::integer,
    (p_settings ->> 'taxRatePercent')::numeric,
    coalesce((p_settings ->> 'pricesIncludeTax')::boolean, false),
    coalesce((p_settings ->> 'sellsFullCartonsOnly')::boolean, true),
    (p_settings ->> 'minimumIncrementTiles')::integer,
    coalesce((p_settings ->> 'reservePercent')::numeric, 10),
    p_settings ->> 'termsVersion',
    p_settings ->> 'termsText',
    p_settings ->> 'whatsappNumber',
    (p_settings ->> 'coverageTolerancePercent')::numeric,
    (p_settings ->> 'priceOutlierRatio')::numeric
  );

  insert into public.memberships (organization_id, user_id, role) values (v_id, p_owner_user_id, 'owner');
  perform public.write_audit_event(v_id, null, 'operator', 'organization.created', 'organization', v_id::text,
    jsonb_build_object('slug', p_slug, 'type', p_org_type, 'business_enabled', p_business_enabled));
  return v_id;
end;
$$;

create or replace function public.add_organization_member(p_organization_id uuid, p_user_id uuid, p_role text default 'staff')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.memberships (organization_id, user_id, role) values (p_organization_id, p_user_id, p_role)
  on conflict (organization_id, user_id) do update set role = excluded.role;
  perform public.write_audit_event(p_organization_id, null, 'operator', 'membership.added', 'user', p_user_id::text,
    jsonb_build_object('role', p_role));
end;
$$;

revoke all on function public.create_organization(text, text, text, uuid, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.add_organization_member(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.create_organization(text, text, text, uuid, boolean, jsonb) to service_role;
grant execute on function public.add_organization_member(uuid, uuid, text) to service_role;

revoke all on function public.log_org_event(uuid, text, text, text, jsonb) from public, anon;
revoke all on function public.record_usage_event(uuid, text, integer) from public, anon;
revoke all on function public.switch_active_organization(uuid) from public, anon;
grant execute on function public.log_org_event(uuid, text, text, text, jsonb) to authenticated;
grant execute on function public.record_usage_event(uuid, text, integer) to authenticated;
grant execute on function public.switch_active_organization(uuid) to authenticated;

revoke all on function public.reject_audit_change() from public, anon, authenticated;
revoke all on function public.protect_last_owner() from public, anon, authenticated;
