-- TileLoop Business, Phase 1: catalog.
--
-- Two record types stay separate so shared specifications can be added later:
--   product_specifications  describes the tile; in Phase 1 each organisation's are its own
--   seller_listings         one seller's commercial offer of that product
-- The internal floor price lives in its own table so that no customer-facing query that reads
-- seller_listings can ever return it. TileLoop never copies one tenant's catalog or prices to
-- another, and the public RAK UAE staging data (catalog_items) is not used by these tables.

create table public.catalog_imports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  source_filename text not null check (char_length(source_filename) between 1 and 200),
  source_sha256 text not null check (source_sha256 ~ '^[a-f0-9]{64}$'),
  -- The original file is kept so a bad import can be traced.
  source_text text not null check (char_length(source_text) <= 5242880),
  -- The tenant must confirm it has the right to upload this data, and who confirmed it and when.
  rights_confirmed_by text not null check (char_length(btrim(rights_confirmed_by)) between 1 and 200),
  rights_confirmed_at timestamptz not null,
  thresholds jsonb not null default '{}'::jsonb,
  summary jsonb not null default '{}'::jsonb,
  status text not null default 'previewed' check (status in ('previewed', 'published', 'rolled_back')),
  reviewed_by_label text check (reviewed_by_label is null or char_length(reviewed_by_label) <= 200),
  published_at timestamptz,
  rolled_back_at timestamptz,
  created_at timestamptz not null default now()
);
create index catalog_imports_org_idx on public.catalog_imports (organization_id, created_at desc);

create table public.catalog_import_rows (
  import_id uuid not null references public.catalog_imports (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  row_number integer not null check (row_number >= 1),
  status text not null check (status in ('passed', 'warning', 'blocked')),
  issues jsonb not null default '[]'::jsonb,
  normalized jsonb not null,
  primary key (import_id, row_number)
);

create table public.product_specifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  product_code text not null check (char_length(btrim(product_code)) between 1 and 100),
  brand text check (brand is null or char_length(brand) <= 120),
  collection_name text check (collection_name is null or char_length(collection_name) <= 120),
  name text check (name is null or char_length(name) <= 240),
  colour text check (colour is null or char_length(colour) <= 80),
  nominal_width_mm numeric(8, 2) not null check (nominal_width_mm > 0),
  nominal_height_mm numeric(8, 2) not null check (nominal_height_mm > 0),
  actual_width_mm numeric(8, 2) check (actual_width_mm is null or actual_width_mm > 0),
  actual_height_mm numeric(8, 2) check (actual_height_mm is null or actual_height_mm > 0),
  thickness_mm numeric(6, 2) check (thickness_mm is null or thickness_mm > 0),
  pieces_per_carton integer check (pieces_per_carton is null or pieces_per_carton between 1 and 1000),
  coverage_per_carton_m2 numeric(8, 4) check (coverage_per_carton_m2 is null or coverage_per_carton_m2 > 0),
  carton_output_enabled boolean not null default false,
  surface_finish text check (surface_finish is null or char_length(surface_finish) <= 80),
  intended_use text check (intended_use is null or char_length(intended_use) <= 120),
  slip_rating text check (slip_rating is null or char_length(slip_rating) <= 40),
  mixed_format_carton boolean not null default false,
  status text not null default 'published' check (status in ('published', 'archived')),
  -- Provenance: who supplied it, from which file and row, when, who reviewed it, and how far it is trusted.
  supplied_by text not null check (supplied_by in ('manufacturer', 'seller', 'tileloop_import')),
  verification_status text not null default 'unverified' check (verification_status in ('manufacturer-confirmed', 'seller-entered', 'unverified')),
  import_id uuid references public.catalog_imports (id) on delete set null,
  source_row integer,
  supplied_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_by_label text check (reviewed_by_label is null or char_length(reviewed_by_label) <= 200),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, product_code),
  unique (id, organization_id)
);
create index product_specs_org_status_idx on public.product_specifications (organization_id, status);

create table public.seller_listings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  specification_id uuid not null,
  price numeric(14, 4) check (price is null or price >= 0),
  price_unit text check (price_unit is null or price_unit in ('tile', 'carton', 'm2')),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  list_price numeric(14, 4) check (list_price is null or list_price >= 0),
  stock_quantity numeric(12, 2) check (stock_quantity is null or stock_quantity >= 0),
  stock_unit text check (stock_unit is null or stock_unit in ('tiles', 'cartons', 'm2')),
  stock_as_of timestamptz,
  stock_set_by uuid references auth.users (id) on delete set null,
  lot_code text check (lot_code is null or char_length(lot_code) <= 80),
  shade text check (shade is null or char_length(shade) <= 80),
  lead_time_days integer check (lead_time_days is null or lead_time_days between 0 and 365),
  minimum_order_quantity numeric(12, 2) check (minimum_order_quantity is null or minimum_order_quantity > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, specification_id),
  unique (id, organization_id),
  foreign key (specification_id, organization_id) references public.product_specifications (id, organization_id) on delete cascade,
  check (price is null or (price_unit is not null and currency is not null)),
  check (stock_quantity is null or (stock_unit is not null and stock_as_of is not null))
);

-- Internal only. Never returned by a customer-facing route, export or PDF.
create table public.listing_internal_prices (
  listing_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  floor_price numeric(14, 4) not null check (floor_price >= 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (listing_id, organization_id) references public.seller_listings (id, organization_id) on delete cascade
);

-- Change history for specifications, listings and floor prices. Append-only.
create table public.catalog_change_log (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  record_type text not null check (record_type in ('specification', 'listing', 'floor_price')),
  record_id uuid not null,
  change_kind text not null check (change_kind in ('created', 'updated', 'deleted')),
  import_id uuid,
  changed_by uuid,
  changed_at timestamptz not null default now(),
  before_values jsonb,
  after_values jsonb
);
create index catalog_change_log_record_idx on public.catalog_change_log (organization_id, record_type, record_id, id);

create trigger product_specifications_set_updated_at before update on public.product_specifications
for each row execute function public.set_updated_at();
create trigger seller_listings_set_updated_at before update on public.seller_listings
for each row execute function public.set_updated_at();

create or replace function public.log_catalog_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text := case tg_table_name
    when 'product_specifications' then 'specification'
    when 'seller_listings' then 'listing'
    else 'floor_price' end;
  v_id uuid;
  v_org uuid;
  v_before jsonb;
  v_after jsonb;
begin
  v_before := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_after := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  if tg_table_name = 'listing_internal_prices' then
    v_id := coalesce(new.listing_id, old.listing_id);
  else
    v_id := coalesce(new.id, old.id);
  end if;
  v_org := coalesce(new.organization_id, old.organization_id);
  if tg_op = 'UPDATE' and v_before = v_after then return new; end if;
  insert into public.catalog_change_log (organization_id, record_type, record_id, change_kind, import_id, changed_by, before_values, after_values)
  values (
    v_org, v_type, v_id,
    case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    nullif(current_setting('tileloop.import_id', true), '')::uuid,
    auth.uid(), v_before, v_after
  );
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger product_specifications_log after insert or update or delete on public.product_specifications
for each row execute function public.log_catalog_change();
create trigger seller_listings_log after insert or update or delete on public.seller_listings
for each row execute function public.log_catalog_change();
create trigger listing_internal_prices_log after insert or update or delete on public.listing_internal_prices
for each row execute function public.log_catalog_change();

create trigger catalog_change_log_append_only before update or delete on public.catalog_change_log
for each row execute function public.reject_audit_change();

-- ---------------------------------------------------------------------------
-- Row-level security: members of an enabled tenant read; all writes go through the functions below.
-- ---------------------------------------------------------------------------

alter table public.catalog_imports enable row level security;
alter table public.catalog_import_rows enable row level security;
alter table public.product_specifications enable row level security;
alter table public.seller_listings enable row level security;
alter table public.listing_internal_prices enable row level security;
alter table public.catalog_change_log enable row level security;

revoke all on table public.catalog_imports, public.catalog_import_rows, public.product_specifications,
  public.seller_listings, public.listing_internal_prices, public.catalog_change_log from anon, authenticated;
grant select on table public.catalog_imports, public.catalog_import_rows, public.product_specifications,
  public.seller_listings, public.listing_internal_prices, public.catalog_change_log to authenticated;

create policy "Members read imports" on public.catalog_imports for select to authenticated using (public.has_business_access(organization_id));
create policy "Members read import rows" on public.catalog_import_rows for select to authenticated using (public.has_business_access(organization_id));
create policy "Members read specifications" on public.product_specifications for select to authenticated using (public.has_business_access(organization_id));
create policy "Members read listings" on public.seller_listings for select to authenticated using (public.has_business_access(organization_id));
create policy "Members read internal prices" on public.listing_internal_prices for select to authenticated using (public.has_business_access(organization_id));
create policy "Owners read catalog history" on public.catalog_change_log for select to authenticated using (public.is_org_owner(organization_id));

-- ---------------------------------------------------------------------------
-- Functions. Owners and the operator (service role, no auth.uid()) manage the catalog.
-- ---------------------------------------------------------------------------

create or replace function public.can_manage_catalog(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.organizations o where o.id = p_organization_id and o.business_enabled)
    and (
      (select auth.uid()) is null
      or public.is_org_owner(p_organization_id)
    );
$$;
revoke all on function public.can_manage_catalog(uuid) from public, anon;
grant execute on function public.can_manage_catalog(uuid) to authenticated, service_role;

-- Stage a validated import for review. The original file and every row's result are kept.
create or replace function public.stage_catalog_import(
  p_organization_id uuid,
  p_source_filename text,
  p_source_sha256 text,
  p_source_text text,
  p_rights_confirmed_by text,
  p_rights_confirmed_at timestamptz,
  p_thresholds jsonb,
  p_summary jsonb,
  p_rows jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_import_id uuid;
begin
  if not public.can_manage_catalog(p_organization_id) then
    raise exception 'Not allowed to manage this catalog' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'An import needs at least one row' using errcode = '22023';
  end if;

  insert into public.catalog_imports (
    organization_id, source_filename, source_sha256, source_text, rights_confirmed_by, rights_confirmed_at, thresholds, summary
  ) values (
    p_organization_id, p_source_filename, p_source_sha256, p_source_text, p_rights_confirmed_by, p_rights_confirmed_at,
    coalesce(p_thresholds, '{}'::jsonb), coalesce(p_summary, '{}'::jsonb)
  ) returning id into v_import_id;

  insert into public.catalog_import_rows (import_id, organization_id, row_number, status, issues, normalized)
  select v_import_id, p_organization_id, (r ->> 'rowNumber')::integer, r ->> 'status',
         coalesce(r -> 'issues', '[]'::jsonb), jsonb_build_object('spec', r -> 'spec', 'listing', r -> 'listing', 'cartonOutput', r -> 'cartonOutput')
  from jsonb_array_elements(p_rows) as r;

  perform public.write_audit_event(p_organization_id, auth.uid(), case when auth.uid() is null then 'operator' else 'user' end,
    'catalog.import_staged', 'catalog_import', v_import_id::text, jsonb_build_object('filename', p_source_filename, 'rows', jsonb_array_length(p_rows)));
  return v_import_id;
end;
$$;

-- Publish a staged import. Blocked rows are never published, and the import must be one the
-- tenant staged with a recorded rights confirmation (a column constraint guarantees it).
create or replace function public.publish_catalog_import(
  p_organization_id uuid,
  p_import_id uuid,
  p_reviewer_label text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_import public.catalog_imports;
  v_row record;
  v_spec_id uuid;
  v_listing_id uuid;
  v_spec jsonb;
  v_listing jsonb;
  v_published integer := 0;
  v_skipped integer := 0;
  v_supplied_by text;
  v_verification text;
begin
  if not public.can_manage_catalog(p_organization_id) then
    raise exception 'Not allowed to manage this catalog' using errcode = '42501';
  end if;
  select * into v_import from public.catalog_imports where id = p_import_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Import not found' using errcode = 'P0002'; end if;
  if v_import.status <> 'previewed' then
    raise exception 'Only a previewed import can be published' using errcode = '55000';
  end if;
  if auth.uid() is null and nullif(btrim(coalesce(p_reviewer_label, '')), '') is null then
    raise exception 'The operator must name the reviewer' using errcode = '22023';
  end if;

  perform set_config('tileloop.import_id', p_import_id::text, true);
  v_supplied_by := case when auth.uid() is null then 'tileloop_import' else 'seller' end;
  v_verification := case when auth.uid() is null then 'unverified' else 'seller-entered' end;

  for v_row in
    select * from public.catalog_import_rows where import_id = p_import_id order by row_number
  loop
    if v_row.status = 'blocked' then v_skipped := v_skipped + 1; continue; end if;
    v_spec := v_row.normalized -> 'spec';
    v_listing := v_row.normalized -> 'listing';

    insert into public.product_specifications (
      organization_id, product_code, brand, collection_name, name, colour,
      nominal_width_mm, nominal_height_mm, actual_width_mm, actual_height_mm, thickness_mm,
      pieces_per_carton, coverage_per_carton_m2, carton_output_enabled, surface_finish, intended_use, slip_rating,
      mixed_format_carton, status, supplied_by, verification_status, import_id, source_row,
      reviewed_by, reviewed_by_label, reviewed_at
    ) values (
      p_organization_id, v_spec ->> 'productCode', v_spec ->> 'brand', v_spec ->> 'collection', v_spec ->> 'name', v_spec ->> 'colour',
      (v_spec ->> 'nominalWidthMm')::numeric, (v_spec ->> 'nominalHeightMm')::numeric,
      (v_spec ->> 'actualWidthMm')::numeric, (v_spec ->> 'actualHeightMm')::numeric, (v_spec ->> 'thicknessMm')::numeric,
      (v_spec ->> 'piecesPerCarton')::integer, (v_spec ->> 'coveragePerCartonM2')::numeric,
      coalesce((v_row.normalized ->> 'cartonOutput')::boolean, false), v_spec ->> 'surfaceFinish', v_spec ->> 'intendedUse', v_spec ->> 'slipRating',
      coalesce((v_spec ->> 'mixedFormatCarton')::boolean, false), 'published', v_supplied_by, v_verification, p_import_id, v_row.row_number,
      auth.uid(), coalesce(p_reviewer_label, null), now()
    )
    on conflict (organization_id, product_code) do update set
      brand = excluded.brand, collection_name = excluded.collection_name, name = excluded.name, colour = excluded.colour,
      nominal_width_mm = excluded.nominal_width_mm, nominal_height_mm = excluded.nominal_height_mm,
      actual_width_mm = excluded.actual_width_mm, actual_height_mm = excluded.actual_height_mm, thickness_mm = excluded.thickness_mm,
      pieces_per_carton = excluded.pieces_per_carton, coverage_per_carton_m2 = excluded.coverage_per_carton_m2,
      carton_output_enabled = excluded.carton_output_enabled, surface_finish = excluded.surface_finish,
      intended_use = excluded.intended_use, slip_rating = excluded.slip_rating, mixed_format_carton = excluded.mixed_format_carton,
      status = 'published', supplied_by = excluded.supplied_by, verification_status = excluded.verification_status,
      import_id = excluded.import_id, source_row = excluded.source_row, reviewed_by = excluded.reviewed_by,
      reviewed_by_label = excluded.reviewed_by_label, reviewed_at = excluded.reviewed_at, supplied_at = now()
    returning id into v_spec_id;

    insert into public.seller_listings (
      organization_id, specification_id, price, price_unit, currency, list_price,
      stock_quantity, stock_unit, stock_as_of, stock_set_by, lot_code, shade, lead_time_days, minimum_order_quantity, active
    ) values (
      p_organization_id, v_spec_id, (v_listing ->> 'price')::numeric, v_listing ->> 'priceUnit', v_listing ->> 'currency',
      (v_listing ->> 'listPrice')::numeric, (v_listing ->> 'stockQuantity')::numeric, v_listing ->> 'stockUnit',
      (v_listing ->> 'stockAsOf')::timestamptz, auth.uid(), v_listing ->> 'lotCode', v_listing ->> 'shade',
      (v_listing ->> 'leadTimeDays')::integer, (v_listing ->> 'minimumOrderQuantity')::numeric, true
    )
    on conflict (organization_id, specification_id) do update set
      price = excluded.price, price_unit = excluded.price_unit, currency = excluded.currency, list_price = excluded.list_price,
      stock_quantity = excluded.stock_quantity, stock_unit = excluded.stock_unit, stock_as_of = excluded.stock_as_of,
      stock_set_by = excluded.stock_set_by, lot_code = excluded.lot_code, shade = excluded.shade,
      lead_time_days = excluded.lead_time_days, minimum_order_quantity = excluded.minimum_order_quantity, active = true
    returning id into v_listing_id;

    if v_listing ->> 'floorPrice' is not null then
      insert into public.listing_internal_prices (listing_id, organization_id, floor_price, updated_by)
      values (v_listing_id, p_organization_id, (v_listing ->> 'floorPrice')::numeric, auth.uid())
      on conflict (listing_id) do update set floor_price = excluded.floor_price, updated_by = excluded.updated_by, updated_at = now();
    else
      delete from public.listing_internal_prices where listing_id = v_listing_id;
    end if;
    v_published := v_published + 1;
  end loop;

  update public.catalog_imports
    set status = 'published', published_at = now(), reviewed_by_label = coalesce(p_reviewer_label, reviewed_by_label)
    where id = p_import_id;
  perform set_config('tileloop.import_id', '', true);
  perform public.write_audit_event(p_organization_id, auth.uid(), case when auth.uid() is null then 'operator' else 'user' end,
    'catalog.published', 'catalog_import', p_import_id::text, jsonb_build_object('published', v_published, 'skipped_blocked', v_skipped));
  insert into public.usage_events (organization_id, event, quantity) values (p_organization_id, 'catalog_published', greatest(v_published, 1));
  return jsonb_build_object('published', v_published, 'skipped_blocked', v_skipped);
end;
$$;

-- Undo an import: products it created are archived and its listings deactivated; products it
-- updated are restored from the history recorded when the import ran.
create or replace function public.rollback_catalog_import(p_organization_id uuid, p_import_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_change record;
  v_archived integer := 0;
  v_restored integer := 0;
begin
  if not public.can_manage_catalog(p_organization_id) then
    raise exception 'Not allowed to manage this catalog' using errcode = '42501';
  end if;
  perform 1 from public.catalog_imports where id = p_import_id and organization_id = p_organization_id and status = 'published' for update;
  if not found then raise exception 'Only a published import can be rolled back' using errcode = '55000'; end if;
  perform set_config('tileloop.import_id', p_import_id::text, true);

  for v_change in
    select * from public.catalog_change_log
    where organization_id = p_organization_id and import_id = p_import_id and record_type in ('specification', 'listing')
    order by id desc
  loop
    if v_change.record_type = 'specification' and v_change.change_kind = 'created' then
      update public.product_specifications set status = 'archived' where id = v_change.record_id;
      v_archived := v_archived + 1;
    elsif v_change.record_type = 'listing' and v_change.change_kind = 'created' then
      update public.seller_listings set active = false where id = v_change.record_id;
    elsif v_change.record_type = 'specification' and v_change.change_kind = 'updated' then
      update public.product_specifications p set
        brand = b.brand, collection_name = b.collection_name, name = b.name, colour = b.colour,
        nominal_width_mm = b.nominal_width_mm, nominal_height_mm = b.nominal_height_mm,
        actual_width_mm = b.actual_width_mm, actual_height_mm = b.actual_height_mm, thickness_mm = b.thickness_mm,
        pieces_per_carton = b.pieces_per_carton, coverage_per_carton_m2 = b.coverage_per_carton_m2,
        carton_output_enabled = b.carton_output_enabled, surface_finish = b.surface_finish, intended_use = b.intended_use,
        slip_rating = b.slip_rating, mixed_format_carton = b.mixed_format_carton, status = b.status,
        supplied_by = b.supplied_by, verification_status = b.verification_status, import_id = b.import_id,
        source_row = b.source_row, reviewed_by = b.reviewed_by, reviewed_by_label = b.reviewed_by_label, reviewed_at = b.reviewed_at
      from jsonb_populate_record(null::public.product_specifications, v_change.before_values) b
      where p.id = v_change.record_id;
      v_restored := v_restored + 1;
    elsif v_change.record_type = 'listing' and v_change.change_kind = 'updated' then
      update public.seller_listings l set
        price = b.price, price_unit = b.price_unit, currency = b.currency, list_price = b.list_price,
        stock_quantity = b.stock_quantity, stock_unit = b.stock_unit, stock_as_of = b.stock_as_of,
        lot_code = b.lot_code, shade = b.shade, lead_time_days = b.lead_time_days,
        minimum_order_quantity = b.minimum_order_quantity, active = b.active
      from jsonb_populate_record(null::public.seller_listings, v_change.before_values) b
      where l.id = v_change.record_id;
    end if;
  end loop;

  update public.catalog_imports set status = 'rolled_back', rolled_back_at = now() where id = p_import_id;
  perform set_config('tileloop.import_id', '', true);
  perform public.write_audit_event(p_organization_id, auth.uid(), case when auth.uid() is null then 'operator' else 'user' end,
    'catalog.rolled_back', 'catalog_import', p_import_id::text, jsonb_build_object('archived', v_archived, 'restored', v_restored));
  return jsonb_build_object('archived', v_archived, 'restored', v_restored);
end;
$$;

revoke all on function public.stage_catalog_import(uuid, text, text, text, text, timestamptz, jsonb, jsonb, jsonb) from public, anon;
revoke all on function public.publish_catalog_import(uuid, uuid, text) from public, anon;
revoke all on function public.rollback_catalog_import(uuid, uuid) from public, anon;
grant execute on function public.stage_catalog_import(uuid, text, text, text, text, timestamptz, jsonb, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.publish_catalog_import(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.rollback_catalog_import(uuid, uuid) to authenticated, service_role;
revoke all on function public.log_catalog_change() from public, anon, authenticated;
