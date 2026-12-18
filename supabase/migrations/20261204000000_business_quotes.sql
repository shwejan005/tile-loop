-- TileLoop Business, Phase 1: customers, projects, immutable quote versions, customer links.
--
-- Rules (audit, "Commercial state machines", "Final reconciliation"):
--  * A quote version is immutable once sent; a revision is a new version.
--  * Customer acceptance records intent and notifies the seller. In Phase 1 NO order, reservation
--    or fulfilment object exists, and accepting never promises stock.
--  * Customers use a random link token; only its hash is stored. A link never reveals another record.
--  * Customer-facing reads go through functions that build their JSON from an explicit list of
--    fields, never from a table row, and the internal floor price is never part of a version.

alter table public.organization_settings
  -- PLACEHOLDER default: how long a customer link keeps opening after the quote's validity ends,
  -- so that an expired quote shows "expired" instead of nothing. A seller can change it.
  add column quote_link_grace_days integer not null default 90 check (quote_link_grace_days between 0 and 3650);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  whatsapp_e164 text not null check (whatsapp_e164 ~ '^\+[0-9]{8,15}$'),
  -- Stored with consent and kept minimal: name and WhatsApp number only.
  consent_confirmed_at timestamptz not null,
  consent_confirmed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, whatsapp_e164),
  unique (id, organization_id)
);

create table public.organization_counters (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  value bigint not null default 0,
  primary key (organization_id, name)
);

create table public.business_projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (customer_id, organization_id) references public.customers (id, organization_id) on delete restrict
);

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid not null,
  customer_id uuid not null,
  quote_number text not null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, quote_number),
  unique (id, organization_id),
  foreign key (project_id, organization_id) references public.business_projects (id, organization_id) on delete restrict,
  foreign key (customer_id, organization_id) references public.customers (id, organization_id) on delete restrict
);
create index quotes_org_created_idx on public.quotes (organization_id, created_at desc);

create table public.quote_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  quote_id uuid not null,
  version_number integer not null check (version_number >= 1),
  state text not null check (state in ('draft', 'sent', 'changes_requested', 'superseded', 'accepted', 'declined', 'expired', 'withdrawn')),
  plan jsonb not null check (jsonb_typeof(plan) = 'object'),
  plan_hash text not null check (plan_hash ~ '^[a-f0-9]{64}$'),
  pricing jsonb not null check (jsonb_typeof(pricing) = 'object'),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  valid_until timestamptz not null,
  terms_version text,
  terms_text text,
  seller_name text not null,
  seller_whatsapp text not null,
  delivery_area text,
  -- Every quantity carries a basis. Only a seller-confirmed quantity could ever go into an order (Phase 2).
  quantity_basis text not null default 'planner_estimate' check (quantity_basis in ('planner_estimate', 'estimator_reviewed', 'seller_confirmed')),
  supersedes_version_id uuid,
  sent_at timestamptz not null default now(),
  sent_by uuid default auth.uid() references auth.users (id) on delete set null,
  state_changed_at timestamptz not null default now(),
  unique (quote_id, version_number),
  unique (id, organization_id),
  foreign key (quote_id, organization_id) references public.quotes (id, organization_id) on delete cascade
);
create index quote_versions_quote_idx on public.quote_versions (quote_id, version_number desc);

-- Staff-only commercial detail of a version: discount reasons, floor-price warnings, overrides.
-- Kept out of quote_versions so no customer-facing read of a version can return it.
create table public.quote_version_internal (
  version_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  internal jsonb not null default '{}'::jsonb check (jsonb_typeof(internal) = 'object'),
  foreign key (version_id, organization_id) references public.quote_versions (id, organization_id) on delete cascade
);

create table public.quote_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  quote_id uuid not null,
  version_id uuid not null,
  customer_id uuid not null,
  scope text not null default 'quote' check (scope = 'quote'),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (version_id, organization_id) references public.quote_versions (id, organization_id) on delete cascade,
  foreign key (customer_id, organization_id) references public.customers (id, organization_id) on delete restrict
);
create index quote_links_quote_idx on public.quote_links (quote_id);

-- What the customer did. Phase 1: acceptance is intent only.
create table public.quote_responses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  quote_id uuid not null,
  version_id uuid not null,
  kind text not null check (kind in ('accept', 'decline', 'request_changes', 'request_refresh')),
  message text check (message is null or char_length(message) <= 1000),
  terms_version text,
  created_at timestamptz not null default now(),
  foreign key (version_id, organization_id) references public.quote_versions (id, organization_id) on delete cascade
);
-- Accepting twice records once.
create unique index quote_responses_one_accept_idx on public.quote_responses (version_id) where kind = 'accept';
create index quote_responses_quote_idx on public.quote_responses (quote_id, created_at desc);

-- A retry of the same send never creates a duplicate.
create table public.quote_send_requests (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  idempotency_key uuid not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (organization_id, idempotency_key)
);

-- Allowed transitions, mirrored from lib/business/quote-state.js (a test keeps the two in step).
-- Any transition not listed is rejected.
create table public.quote_transitions (
  from_state text not null,
  event text not null,
  actor text not null check (actor in ('seller', 'customer', 'system')),
  to_state text not null,
  primary key (from_state, event)
);
insert into public.quote_transitions (from_state, event, actor, to_state) values
  ('draft', 'send', 'seller', 'sent'),
  ('sent', 'request_changes', 'customer', 'changes_requested'),
  ('changes_requested', 'revise', 'seller', 'superseded'),
  ('sent', 'revise', 'seller', 'superseded'),
  ('expired', 'revise', 'seller', 'superseded'),
  ('sent', 'accept', 'customer', 'accepted'),
  ('sent', 'decline', 'customer', 'declined'),
  ('sent', 'expire', 'system', 'expired'),
  ('expired', 'request_refresh', 'customer', 'expired'),
  ('draft', 'withdraw', 'seller', 'withdrawn'),
  ('sent', 'withdraw', 'seller', 'withdrawn'),
  ('changes_requested', 'withdraw', 'seller', 'withdrawn');

-- ---------------------------------------------------------------------------
-- Immutability
-- ---------------------------------------------------------------------------

create or replace function public.freeze_quote_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.state <> 'draft' then raise exception 'A sent quote version cannot be deleted' using errcode = '42501'; end if;
    return old;
  end if;
  if old.state <> 'draft' and (
    new.plan is distinct from old.plan or new.plan_hash is distinct from old.plan_hash or new.pricing is distinct from old.pricing
    or new.currency is distinct from old.currency or new.valid_until is distinct from old.valid_until
    or new.terms_version is distinct from old.terms_version or new.terms_text is distinct from old.terms_text
    or new.seller_name is distinct from old.seller_name or new.seller_whatsapp is distinct from old.seller_whatsapp
    or new.delivery_area is distinct from old.delivery_area or new.quantity_basis is distinct from old.quantity_basis
    or new.supersedes_version_id is distinct from old.supersedes_version_id or new.sent_at is distinct from old.sent_at
    or new.version_number is distinct from old.version_number or new.quote_id is distinct from old.quote_id
    or new.organization_id is distinct from old.organization_id
  ) then
    raise exception 'A sent quote version is immutable; issue a revision instead' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger quote_versions_freeze before update or delete on public.quote_versions
for each row execute function public.freeze_quote_version();
create trigger quote_version_internal_append_only before update or delete on public.quote_version_internal
for each row execute function public.reject_audit_change();
create trigger quote_responses_append_only before update or delete on public.quote_responses
for each row execute function public.reject_audit_change();

-- ---------------------------------------------------------------------------
-- Row-level security: members of an enabled tenant read; every write goes through a function.
-- ---------------------------------------------------------------------------

alter table public.customers enable row level security;
alter table public.organization_counters enable row level security;
alter table public.business_projects enable row level security;
alter table public.quotes enable row level security;
alter table public.quote_versions enable row level security;
alter table public.quote_version_internal enable row level security;
alter table public.quote_links enable row level security;
alter table public.quote_responses enable row level security;
alter table public.quote_send_requests enable row level security;
alter table public.quote_transitions enable row level security;

revoke all on table public.customers, public.organization_counters, public.business_projects, public.quotes,
  public.quote_versions, public.quote_version_internal, public.quote_links, public.quote_responses,
  public.quote_send_requests, public.quote_transitions from anon, authenticated;
grant select on table public.customers, public.business_projects, public.quotes, public.quote_versions,
  public.quote_version_internal, public.quote_responses to authenticated;
-- Link rows are readable for the "share again" list, but never the token hash.
grant select (id, organization_id, quote_id, version_id, customer_id, scope, expires_at, revoked_at, created_at) on table public.quote_links to authenticated;

create policy "Members read customers" on public.customers for select to authenticated using (public.has_business_access(organization_id));
create policy "Members read projects" on public.business_projects for select to authenticated using (public.has_business_access(organization_id));
create policy "Members read quotes" on public.quotes for select to authenticated using (public.has_business_access(organization_id));
create policy "Members read quote versions" on public.quote_versions for select to authenticated using (public.has_business_access(organization_id));
create policy "Members read internal quote detail" on public.quote_version_internal for select to authenticated using (public.has_business_access(organization_id));
create policy "Members read quote links" on public.quote_links for select to authenticated using (public.has_business_access(organization_id));
create policy "Members read customer responses" on public.quote_responses for select to authenticated using (public.has_business_access(organization_id));

-- ---------------------------------------------------------------------------
-- State changes: the only writer of quote_versions.state.
-- ---------------------------------------------------------------------------

create or replace function public.apply_quote_event(p_version_id uuid, p_event text, p_actor text, p_actor_id uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.quote_versions;
  t public.quote_transitions;
begin
  select * into v from public.quote_versions where id = p_version_id for update;
  if not found then raise exception 'Quote version not found' using errcode = 'P0002'; end if;
  select * into t from public.quote_transitions where from_state = v.state and event = p_event;
  if not found then
    raise exception 'A quote version in state "%" cannot "%"', v.state, p_event using errcode = '55000';
  end if;
  if t.actor <> p_actor then
    raise exception 'Only the % can "%" a quote', t.actor, p_event using errcode = '42501';
  end if;
  if p_event in ('accept', 'decline', 'request_changes') and now() > v.valid_until then
    raise exception 'This quote has expired and cannot be answered' using errcode = '55000';
  end if;
  if p_event = 'expire' and now() <= v.valid_until then
    raise exception 'A quote version expires only after its validity date' using errcode = '55000';
  end if;
  update public.quote_versions set state = t.to_state, state_changed_at = now() where id = p_version_id;
  perform public.write_audit_event(v.organization_id, p_actor_id, case p_actor when 'seller' then 'user' when 'customer' then 'customer' else 'system' end,
    'quote.' || p_event, 'quote_version', p_version_id::text, jsonb_build_object('from', v.state, 'to', t.to_state, 'quote_id', v.quote_id));
  return t.to_state;
end;
$$;
revoke all on function public.apply_quote_event(uuid, text, text, uuid) from public, anon, authenticated;

-- Move any sent version whose validity has passed to expired. Safe to call at any time.
create or replace function public.expire_due_quote_versions(p_quote_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  n integer := 0;
begin
  for v in select id from public.quote_versions
    where state = 'sent' and valid_until < now() and (p_quote_id is null or quote_id = p_quote_id)
  loop
    perform public.apply_quote_event(v.id, 'expire', 'system');
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.expire_due_quote_versions(uuid) from public, anon, authenticated;
grant execute on function public.expire_due_quote_versions(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Seller functions
-- ---------------------------------------------------------------------------

create or replace function public.next_org_counter(p_organization_id uuid, p_name text)
returns bigint
language sql
security definer
set search_path = ''
as $$
  insert into public.organization_counters (organization_id, name, value) values (p_organization_id, p_name, 1)
  on conflict (organization_id, name) do update set value = public.organization_counters.value + 1
  returning value;
$$;
revoke all on function public.next_org_counter(uuid, text) from public, anon, authenticated;

-- Send a new quote, or a revision of an existing one, and issue its customer link.
-- p_pricing is customer-safe and frozen with the version; p_internal is staff-only.
create or replace function public.send_quote(
  p_organization_id uuid,
  p_idempotency_key uuid,
  p_customer jsonb,
  p_project_name text,
  p_quote_id uuid,
  p_plan jsonb,
  p_plan_hash text,
  p_pricing jsonb,
  p_internal jsonb,
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.organization_settings;
  v_org public.organizations;
  v_existing jsonb;
  v_customer_id uuid;
  v_project_id uuid;
  v_quote_id uuid := p_quote_id;
  v_quote_number text;
  v_latest public.quote_versions;
  v_version_id uuid;
  v_version_number integer := 1;
  v_valid_until timestamptz;
  v_result jsonb;
begin
  if not public.has_business_access(p_organization_id) then
    raise exception 'Business is not available for this organisation' using errcode = '42501';
  end if;
  select result into v_existing from public.quote_send_requests where organization_id = p_organization_id and idempotency_key = p_idempotency_key;
  if v_existing is not null then
    return v_existing || jsonb_build_object('replayed', true);
  end if;

  select * into v_org from public.organizations where id = p_organization_id;
  select * into v_settings from public.organization_settings where organization_id = p_organization_id;
  if v_settings.quote_validity_days is null or v_settings.whatsapp_number is null then
    raise exception 'Set quote validity and a WhatsApp number in settings before sending quotes' using errcode = '22023';
  end if;
  v_valid_until := now() + make_interval(days => v_settings.quote_validity_days);

  if v_quote_id is null then
    if coalesce((p_customer ->> 'consent')::boolean, false) is not true then
      raise exception 'Confirm the customer agreed to receive the quote on WhatsApp' using errcode = '22023';
    end if;
    insert into public.customers (organization_id, name, whatsapp_e164, consent_confirmed_at, consent_confirmed_by)
    values (p_organization_id, btrim(p_customer ->> 'name'), p_customer ->> 'whatsapp', now(), auth.uid())
    on conflict (organization_id, whatsapp_e164) do update set consent_confirmed_at = excluded.consent_confirmed_at
    returning id into v_customer_id;
    insert into public.business_projects (organization_id, customer_id, name)
    values (p_organization_id, v_customer_id, coalesce(nullif(btrim(p_project_name), ''), 'Quote for ' || btrim(p_customer ->> 'name')))
    returning id into v_project_id;
    v_quote_number := 'Q-' || lpad(public.next_org_counter(p_organization_id, 'quote')::text, 4, '0');
    insert into public.quotes (organization_id, project_id, customer_id, quote_number)
    values (p_organization_id, v_project_id, v_customer_id, v_quote_number)
    returning id into v_quote_id;
  else
    select q.customer_id, q.quote_number into v_customer_id, v_quote_number
      from public.quotes q where q.id = v_quote_id and q.organization_id = p_organization_id for update;
    if not found then raise exception 'Quote not found' using errcode = 'P0002'; end if;
    perform public.expire_due_quote_versions(v_quote_id);
    select * into v_latest from public.quote_versions where quote_id = v_quote_id order by version_number desc limit 1;
    -- Revising goes through the state machine: only sent, changes_requested or expired versions can be revised.
    perform public.apply_quote_event(v_latest.id, 'revise', 'seller', auth.uid());
    v_version_number := v_latest.version_number + 1;
  end if;

  insert into public.quote_versions (
    organization_id, quote_id, version_number, state, plan, plan_hash, pricing, currency, valid_until,
    terms_version, terms_text, seller_name, seller_whatsapp, delivery_area, supersedes_version_id
  ) values (
    p_organization_id, v_quote_id, v_version_number, 'sent', p_plan, p_plan_hash, p_pricing, v_org.currency, v_valid_until,
    v_settings.terms_version, v_settings.terms_text, v_org.name, v_settings.whatsapp_number, v_settings.delivery_area, v_latest.id
  ) returning id into v_version_id;
  insert into public.quote_version_internal (version_id, organization_id, internal) values (v_version_id, p_organization_id, coalesce(p_internal, '{}'::jsonb));
  insert into public.quote_links (organization_id, quote_id, version_id, customer_id, token_hash, expires_at)
  values (p_organization_id, v_quote_id, v_version_id, v_customer_id, p_token_hash, v_valid_until + make_interval(days => v_settings.quote_link_grace_days));

  perform public.write_audit_event(p_organization_id, auth.uid(), 'user', case when v_version_number = 1 then 'quote.sent' else 'quote.revised' end,
    'quote', v_quote_id::text, jsonb_build_object('version', v_version_number, 'quote_number', v_quote_number));
  insert into public.usage_events (organization_id, event) values (p_organization_id, 'quote_sent');

  v_result := jsonb_build_object('quote_id', v_quote_id, 'version_id', v_version_id, 'version_number', v_version_number, 'quote_number', v_quote_number, 'valid_until', v_valid_until);
  insert into public.quote_send_requests (organization_id, idempotency_key, result) values (p_organization_id, p_idempotency_key, v_result);
  return v_result || jsonb_build_object('replayed', false);
end;
$$;

-- Another link for the same version (the first link's token is never stored in the clear).
create or replace function public.issue_quote_link(p_organization_id uuid, p_version_id uuid, p_token_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.quote_versions;
  q public.quotes;
  v_grace integer;
begin
  if not public.has_business_access(p_organization_id) then
    raise exception 'Business is not available for this organisation' using errcode = '42501';
  end if;
  select * into v from public.quote_versions where id = p_version_id and organization_id = p_organization_id;
  if not found then raise exception 'Quote version not found' using errcode = 'P0002'; end if;
  if v.state = 'withdrawn' then raise exception 'A withdrawn quote has no links' using errcode = '55000'; end if;
  select * into q from public.quotes where id = v.quote_id;
  select quote_link_grace_days into v_grace from public.organization_settings where organization_id = p_organization_id;
  insert into public.quote_links (organization_id, quote_id, version_id, customer_id, token_hash, expires_at)
  values (p_organization_id, v.quote_id, v.id, q.customer_id, p_token_hash, v.valid_until + make_interval(days => coalesce(v_grace, 90)));
  perform public.write_audit_event(p_organization_id, auth.uid(), 'user', 'quote.link_issued', 'quote_version', p_version_id::text, '{}'::jsonb);
end;
$$;

create or replace function public.withdraw_quote(p_organization_id uuid, p_quote_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_latest public.quote_versions;
begin
  if not public.has_business_access(p_organization_id) then
    raise exception 'Business is not available for this organisation' using errcode = '42501';
  end if;
  perform 1 from public.quotes where id = p_quote_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  select * into v_latest from public.quote_versions where quote_id = p_quote_id order by version_number desc limit 1;
  perform public.apply_quote_event(v_latest.id, 'withdraw', 'seller', auth.uid());
  -- Links are revoked when the seller withdraws the quote.
  update public.quote_links set revoked_at = now() where quote_id = p_quote_id and revoked_at is null;
end;
$$;

revoke all on function public.send_quote(uuid, uuid, jsonb, text, uuid, jsonb, text, jsonb, jsonb, text) from public, anon;
revoke all on function public.issue_quote_link(uuid, uuid, text) from public, anon;
revoke all on function public.withdraw_quote(uuid, uuid) from public, anon;
grant execute on function public.send_quote(uuid, uuid, jsonb, text, uuid, jsonb, text, jsonb, jsonb, text) to authenticated;
grant execute on function public.issue_quote_link(uuid, uuid, text) to authenticated;
grant execute on function public.withdraw_quote(uuid, uuid) to authenticated;
revoke all on function public.freeze_quote_version() from public, anon, authenticated;
