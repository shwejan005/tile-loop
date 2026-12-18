-- Phase 2: order requests that the seller confirms. A customer accepting a quote records intent only; an order starts when
-- the seller turns an accepted quote into an order request and later confirms the quantities. Nothing here takes payment,
-- reserves stock or promises delivery. Sales roles (owner, staff) only: customers and prices are not shown to warehouse.

create table public.order_transitions (
  from_status text not null,
  to_status text not null,
  primary key (from_status, to_status)
);
insert into public.order_transitions (from_status, to_status) values
  ('requested', 'confirmed'), ('requested', 'cancelled'),
  ('confirmed', 'ready'), ('confirmed', 'cancelled'),
  ('ready', 'delivered'), ('ready', 'cancelled');
alter table public.order_transitions enable row level security;
revoke all on table public.order_transitions from anon, authenticated;
grant select on table public.order_transitions to authenticated;
create policy "Anyone signed in reads order transitions" on public.order_transitions for select to authenticated using (true);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  order_number text not null,
  quote_id uuid not null,
  quote_version_id uuid not null unique,
  customer_id uuid not null,
  status text not null default 'requested' check (status in ('requested', 'confirmed', 'ready', 'delivered', 'cancelled')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  quote_total_minor bigint not null check (quote_total_minor >= 0),
  -- True when the seller confirmed different quantities from the accepted quote: the customer must agree to the new total.
  differs_from_quote boolean not null default false,
  seller_note text check (seller_note is null or char_length(seller_note) <= 1000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  status_changed_at timestamptz not null default now(),
  unique (organization_id, order_number),
  unique (id, organization_id),
  foreign key (quote_id, organization_id) references public.quotes (id, organization_id) on delete restrict,
  foreign key (customer_id, organization_id) references public.customers (id, organization_id) on delete restrict
);
create index orders_org_created_idx on public.orders (organization_id, created_at desc);

create table public.order_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  order_id uuid not null,
  product_id uuid,
  product_code text not null,
  product_name text not null,
  quantity_unit text not null check (quantity_unit in ('cartons', 'tiles')),
  requested_quantity integer not null check (requested_quantity >= 0),
  confirmed_quantity integer check (confirmed_quantity is null or confirmed_quantity >= 0),
  foreign key (order_id, organization_id) references public.orders (id, organization_id) on delete cascade
);
create index order_lines_order_idx on public.order_lines (order_id);

create table public.order_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  order_id uuid not null,
  from_status text,
  to_status text not null,
  note text check (note is null or char_length(note) <= 1000),
  actor_id uuid,
  created_at timestamptz not null default now(),
  foreign key (order_id, organization_id) references public.orders (id, organization_id) on delete cascade
);
create index order_events_order_idx on public.order_events (order_id, created_at);
create trigger order_events_append_only before update or delete on public.order_events
  for each row execute function public.reject_audit_change();

alter table public.orders enable row level security;
alter table public.order_lines enable row level security;
alter table public.order_events enable row level security;
revoke all on table public.orders, public.order_lines, public.order_events from anon, authenticated;
grant select on table public.orders, public.order_lines, public.order_events to authenticated;
create policy "Sales read orders" on public.orders for select to authenticated using (public.can_sell(organization_id));
create policy "Sales read order lines" on public.order_lines for select to authenticated using (public.can_sell(organization_id));
create policy "Sales read order events" on public.order_events for select to authenticated using (public.can_sell(organization_id));

-- Turn the latest accepted version of a quote into an order request. Repeating the call returns the same order.
create or replace function public.create_order_from_quote(p_organization_id uuid, p_quote_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.quote_versions%rowtype;
  v_quote public.quotes%rowtype;
  v_order uuid;
  v_line jsonb;
begin
  if not public.can_sell(p_organization_id) then
    raise exception 'Only owners and sales staff can create orders' using errcode = '42501';
  end if;
  select * into v_quote from public.quotes where id = p_quote_id and organization_id = p_organization_id;
  if not found then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  select * into v_version from public.quote_versions
    where quote_id = p_quote_id and organization_id = p_organization_id order by version_number desc limit 1 for update;
  if v_version.state <> 'accepted' then
    raise exception 'Only an accepted quote can become an order request' using errcode = '22023';
  end if;
  select id into v_order from public.orders where quote_version_id = v_version.id;
  if found then return v_order; end if;

  insert into public.orders (organization_id, order_number, quote_id, quote_version_id, customer_id, currency, quote_total_minor)
  values (p_organization_id, 'O-' || lpad(public.next_org_counter(p_organization_id, 'order')::text, 4, '0'), p_quote_id, v_version.id,
          v_quote.customer_id, v_version.currency, coalesce((v_version.pricing ->> 'totalMinor')::bigint, 0))
  returning id into v_order;
  for v_line in select * from jsonb_array_elements(coalesce(v_version.pricing -> 'lines', '[]'::jsonb)) loop
    insert into public.order_lines (organization_id, order_id, product_id, product_code, product_name, quantity_unit, requested_quantity)
    values (p_organization_id, v_order, nullif(v_line ->> 'productId', '')::uuid, coalesce(v_line ->> 'code', ''), coalesce(v_line ->> 'name', ''),
            case when v_line #>> '{basis,cartons}' is not null then 'cartons' else 'tiles' end,
            coalesce((v_line #>> '{basis,cartons}')::integer, (v_line #>> '{basis,tiles}')::integer, 0));
  end loop;
  insert into public.order_events (organization_id, order_id, from_status, to_status, actor_id) values (p_organization_id, v_order, null, 'requested', auth.uid());
  perform public.write_audit_event(p_organization_id, auth.uid(), 'user', 'order.created', 'order', v_order::text, jsonb_build_object('quote_id', p_quote_id));
  return v_order;
end;
$$;

-- The seller confirms a quantity for every line. Different from the quote means the customer has to agree to a new total,
-- so a note is required and the order is flagged. TileLoop does not recalculate the price here.
create or replace function public.confirm_order(p_organization_id uuid, p_order_id uuid, p_quantities jsonb, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_line public.order_lines%rowtype;
  v_qty integer;
  v_differs boolean := false;
  v_total integer := 0;
begin
  if not public.can_sell(p_organization_id) then
    raise exception 'Only owners and sales staff can confirm orders' using errcode = '42501';
  end if;
  select * into v_order from public.orders where id = p_order_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Order not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.order_transitions where from_status = v_order.status and to_status = 'confirmed') then
    raise exception 'This order cannot be confirmed from % ', v_order.status using errcode = '22023';
  end if;
  for v_line in select * from public.order_lines where order_id = p_order_id for update loop
    if jsonb_typeof(p_quantities -> v_line.id::text) is distinct from 'number' then
      raise exception 'Every line needs a confirmed quantity' using errcode = '22023';
    end if;
    v_qty := (p_quantities ->> v_line.id::text)::integer;
    if v_qty < 0 then raise exception 'Quantities cannot be negative' using errcode = '22023'; end if;
    update public.order_lines set confirmed_quantity = v_qty where id = v_line.id;
    v_total := v_total + v_qty;
    if v_qty <> v_line.requested_quantity then v_differs := true; end if;
  end loop;
  if v_total = 0 then raise exception 'Confirm at least one line, or cancel the order' using errcode = '22023'; end if;
  if v_differs and btrim(coalesce(p_note, '')) = '' then
    raise exception 'A note is needed when quantities differ from the accepted quote' using errcode = '22023';
  end if;
  update public.orders set status = 'confirmed', differs_from_quote = v_differs, seller_note = nullif(btrim(coalesce(p_note, '')), ''), status_changed_at = now() where id = p_order_id;
  insert into public.order_events (organization_id, order_id, from_status, to_status, note, actor_id)
  values (p_organization_id, p_order_id, v_order.status, 'confirmed', nullif(btrim(coalesce(p_note, '')), ''), auth.uid());
  perform public.write_audit_event(p_organization_id, auth.uid(), 'user', 'order.confirmed', 'order', p_order_id::text, jsonb_build_object('differs_from_quote', v_differs));
end;
$$;

-- Ready, delivered and cancelled. Cancelling needs a reason.
create or replace function public.set_order_status(p_organization_id uuid, p_order_id uuid, p_to text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
begin
  if not public.can_sell(p_organization_id) then
    raise exception 'Only owners and sales staff can change orders' using errcode = '42501';
  end if;
  if p_to = 'confirmed' then raise exception 'Use confirm_order to confirm quantities' using errcode = '22023'; end if;
  select * into v_order from public.orders where id = p_order_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Order not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.order_transitions where from_status = v_order.status and to_status = p_to) then
    raise exception 'An order that is % cannot become %', v_order.status, p_to using errcode = '22023';
  end if;
  if p_to = 'cancelled' and btrim(coalesce(p_note, '')) = '' then
    raise exception 'Say why the order is cancelled' using errcode = '22023';
  end if;
  update public.orders set status = p_to, status_changed_at = now() where id = p_order_id;
  insert into public.order_events (organization_id, order_id, from_status, to_status, note, actor_id)
  values (p_organization_id, p_order_id, v_order.status, p_to, nullif(btrim(coalesce(p_note, '')), ''), auth.uid());
  perform public.write_audit_event(p_organization_id, auth.uid(), 'user', 'order.' || p_to, 'order', p_order_id::text, '{}'::jsonb);
end;
$$;

revoke all on function public.create_order_from_quote(uuid, uuid), public.confirm_order(uuid, uuid, jsonb, text), public.set_order_status(uuid, uuid, text, text) from public, anon;
grant execute on function public.create_order_from_quote(uuid, uuid), public.confirm_order(uuid, uuid, jsonb, text), public.set_order_status(uuid, uuid, text, text) to authenticated;
