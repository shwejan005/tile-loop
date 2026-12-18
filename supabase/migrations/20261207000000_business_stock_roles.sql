-- Roles and stock (Phase 2, unvalidated prototype).
-- Roles: owner, staff (sales) and warehouse. A warehouse member sees products and stock, not customers, quotes or floor prices.

alter table public.memberships drop constraint memberships_role_check;
alter table public.memberships add constraint memberships_role_check check (role in ('owner', 'staff', 'warehouse'));

create or replace function public.org_role(p_organization_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role from public.memberships m
  join public.organizations o on o.id = m.organization_id
  where m.organization_id = p_organization_id and m.user_id = (select auth.uid()) and o.business_enabled;
$$;

-- Owners and sales staff: customers, quotes, prices.
create or replace function public.can_sell(p_organization_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(public.org_role(p_organization_id) in ('owner', 'staff'), false); $$;

-- Owners and warehouse staff: stock quantities.
create or replace function public.can_manage_stock(p_organization_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(public.org_role(p_organization_id) in ('owner', 'warehouse'), false); $$;

revoke all on function public.org_role(uuid), public.can_sell(uuid), public.can_manage_stock(uuid) from public, anon;
grant execute on function public.org_role(uuid), public.can_sell(uuid), public.can_manage_stock(uuid) to authenticated;

-- Tighten reads that carry customers and prices.
drop policy "Members read customers" on public.customers;
drop policy "Members read projects" on public.business_projects;
drop policy "Members read quotes" on public.quotes;
drop policy "Members read quote versions" on public.quote_versions;
drop policy "Members read internal quote detail" on public.quote_version_internal;
drop policy "Members read quote links" on public.quote_links;
drop policy "Members read customer responses" on public.quote_responses;
drop policy "Members read internal prices" on public.listing_internal_prices;
create policy "Sellers read customers" on public.customers for select to authenticated using (public.can_sell(organization_id));
create policy "Sellers read projects" on public.business_projects for select to authenticated using (public.can_sell(organization_id));
create policy "Sellers read quotes" on public.quotes for select to authenticated using (public.can_sell(organization_id));
create policy "Sellers read quote versions" on public.quote_versions for select to authenticated using (public.can_sell(organization_id));
create policy "Sellers read internal quote detail" on public.quote_version_internal for select to authenticated using (public.can_sell(organization_id));
create policy "Sellers read quote links" on public.quote_links for select to authenticated using (public.can_sell(organization_id));
create policy "Sellers read customer responses" on public.quote_responses for select to authenticated using (public.can_sell(organization_id));
create policy "Sellers read internal prices" on public.listing_internal_prices for select to authenticated using (public.can_sell(organization_id));

-- The seller functions check the same permission. (Bodies are unchanged except the first guard.)
do $$
declare
  fn text;
  src text;
begin
  foreach fn in array array['public.send_quote(uuid, uuid, jsonb, text, uuid, jsonb, text, jsonb, jsonb, text)', 'public.issue_quote_link(uuid, uuid, text)', 'public.withdraw_quote(uuid, uuid)'] loop
    src := pg_get_functiondef(fn::regprocedure);
    src := replace(src, 'if not public.has_business_access(p_organization_id) then', 'if not public.can_sell(p_organization_id) then');
    execute src;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Stock: quantity per product and lot, always with a date and who set it.
-- Writes go through set_stock, which also appends to an immutable history.
-- ---------------------------------------------------------------------------

create table public.stock_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  product_id uuid not null,
  lot_code text not null default '' check (char_length(lot_code) <= 80),
  shade text check (shade is null or char_length(shade) <= 80),
  quantity numeric(12, 2) not null check (quantity >= 0),
  unit text not null check (unit in ('cartons', 'tiles', 'm2')),
  low_stock_threshold numeric(12, 2) check (low_stock_threshold is null or low_stock_threshold >= 0),
  as_of timestamptz not null,
  set_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (organization_id, product_id, lot_code),
  foreign key (product_id, organization_id) references public.product_specifications (id, organization_id) on delete cascade
);

create table public.stock_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  product_id uuid not null,
  lot_code text not null,
  previous_quantity numeric(12, 2),
  quantity numeric(12, 2) not null,
  unit text not null,
  as_of timestamptz not null,
  set_by uuid,
  recorded_at timestamptz not null default now()
);
create index stock_history_product_idx on public.stock_history (organization_id, product_id, recorded_at desc);
create trigger stock_history_append_only before update or delete on public.stock_history
  for each row execute function public.reject_audit_change();

alter table public.stock_entries enable row level security;
alter table public.stock_history enable row level security;
revoke all on table public.stock_entries, public.stock_history from anon, authenticated;
grant select on table public.stock_entries, public.stock_history to authenticated;
create policy "Members read stock" on public.stock_entries for select to authenticated using (public.has_business_access(organization_id));
create policy "Stock managers read stock history" on public.stock_history for select to authenticated using (public.can_manage_stock(organization_id));

create or replace function public.set_stock(
  p_organization_id uuid, p_product_id uuid, p_lot_code text, p_shade text,
  p_quantity numeric, p_unit text, p_low_threshold numeric, p_as_of timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lot text := coalesce(btrim(p_lot_code), '');
  v_prev numeric;
  v_id uuid;
begin
  if not public.can_manage_stock(p_organization_id) then
    raise exception 'Only owners and warehouse staff can change stock' using errcode = '42501';
  end if;
  if p_as_of is null or p_as_of > now() + interval '1 day' then
    raise exception 'Stock needs a date that is not in the future' using errcode = '22023';
  end if;
  select quantity into v_prev from public.stock_entries where organization_id = p_organization_id and product_id = p_product_id and lot_code = v_lot for update;
  insert into public.stock_entries (organization_id, product_id, lot_code, shade, quantity, unit, low_stock_threshold, as_of, set_by, updated_at)
  values (p_organization_id, p_product_id, v_lot, nullif(btrim(coalesce(p_shade, '')), ''), p_quantity, p_unit, p_low_threshold, p_as_of, auth.uid(), now())
  on conflict (organization_id, product_id, lot_code) do update
    set shade = excluded.shade, quantity = excluded.quantity, unit = excluded.unit, low_stock_threshold = excluded.low_stock_threshold,
        as_of = excluded.as_of, set_by = excluded.set_by, updated_at = now()
  returning id into v_id;
  insert into public.stock_history (organization_id, product_id, lot_code, previous_quantity, quantity, unit, as_of, set_by)
  values (p_organization_id, p_product_id, v_lot, v_prev, p_quantity, p_unit, p_as_of, auth.uid());
  perform public.write_audit_event(p_organization_id, auth.uid(), 'user', 'stock.set', 'product', p_product_id::text, jsonb_build_object('lot', v_lot, 'quantity', p_quantity, 'unit', p_unit));
  return v_id;
end;
$$;
revoke all on function public.set_stock(uuid, uuid, text, text, numeric, text, numeric, timestamptz) from public, anon;
grant execute on function public.set_stock(uuid, uuid, text, text, numeric, text, numeric, timestamptz) to authenticated;
