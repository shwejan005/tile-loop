-- Saved showroom projects: a project holds rooms and its planning settings, so work survives a reload and can be
-- reopened for a new quote version. Quotes stay immutable snapshots; editing a project never changes a sent quote.
--
-- Writes go through functions that check the caller's role and replace the room list in ONE transaction, so a
-- failed save leaves the previous project untouched.

alter table public.business_projects
  alter column customer_id drop not null,
  add column location text check (location is null or char_length(location) <= 200),
  add column reference text check (reference is null or char_length(reference) <= 60),
  add column settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 65536),
  add column updated_at timestamptz not null default now();

create table public.project_rooms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid not null,
  position integer not null check (position between 0 and 99),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  width_mm integer not null check (width_mm between 300 and 50000),
  length_mm integer not null check (length_mm between 300 and 50000),
  product_id uuid,
  -- Full room outline with openings and obstacles (the planner's geometry schema); null means a plain rectangle.
  geometry jsonb check (geometry is null or (jsonb_typeof(geometry) = 'object' and pg_column_size(geometry) <= 65536)),
  created_at timestamptz not null default now(),
  unique (project_id, position),
  foreign key (project_id, organization_id) references public.business_projects (id, organization_id) on delete cascade,
  foreign key (product_id, organization_id) references public.product_specifications (id, organization_id) on delete set null (product_id)
);
create index project_rooms_project_idx on public.project_rooms (project_id, position);

alter table public.project_rooms enable row level security;
revoke all on table public.project_rooms from anon, authenticated;
grant select on table public.project_rooms to authenticated;
create policy "Sellers read project rooms" on public.project_rooms for select to authenticated using (public.can_sell(organization_id));
-- business_projects already has a seller read policy and no direct writes.

create or replace function public.save_project(
  p_organization_id uuid, p_project_id uuid, p_name text, p_location text, p_reference text, p_settings jsonb, p_rooms jsonb
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := p_project_id;
  v_room jsonb;
  v_index integer := 0;
  v_product uuid;
begin
  if not public.can_sell(p_organization_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 120 then raise exception 'A project needs a name of up to 120 characters' using errcode = '22023'; end if;
  if p_rooms is null or jsonb_typeof(p_rooms) <> 'array' or jsonb_array_length(p_rooms) > 30 then raise exception 'A project holds up to 30 rooms' using errcode = '22023'; end if;
  if v_id is null then
    insert into public.business_projects (organization_id, customer_id, name) values (p_organization_id, null, btrim(p_name)) returning id into v_id;
  else
    perform 1 from public.business_projects where id = v_id and organization_id = p_organization_id for update;
    if not found then raise exception 'Project not found' using errcode = 'P0002'; end if;
  end if;
  update public.business_projects
     set name = btrim(p_name), location = nullif(btrim(coalesce(p_location, '')), ''), reference = nullif(btrim(coalesce(p_reference, '')), ''),
         settings = coalesce(p_settings, '{}'::jsonb), updated_at = now()
   where id = v_id;
  delete from public.project_rooms where project_id = v_id;
  for v_room in select * from jsonb_array_elements(p_rooms) loop
    v_product := nullif(v_room ->> 'productId', '')::uuid;
    if v_product is not null and not exists (select 1 from public.product_specifications where id = v_product and organization_id = p_organization_id) then
      raise exception 'A room uses a tile that is not in your catalog' using errcode = '22023';
    end if;
    insert into public.project_rooms (organization_id, project_id, position, name, width_mm, length_mm, product_id, geometry)
    values (p_organization_id, v_id, v_index, coalesce(nullif(btrim(v_room ->> 'name'), ''), 'Room ' || (v_index + 1)),
            (v_room ->> 'widthMm')::integer, (v_room ->> 'lengthMm')::integer, v_product, nullif(v_room -> 'geometry', 'null'::jsonb));
    v_index := v_index + 1;
  end loop;
  perform public.write_audit_event(p_organization_id, auth.uid(), 'user', 'project.saved', 'project', v_id::text, jsonb_build_object('rooms', v_index));
  return v_id;
end;
$$;

create or replace function public.delete_project(p_organization_id uuid, p_project_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can_sell(p_organization_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.quotes where project_id = p_project_id and organization_id = p_organization_id) then
    raise exception 'A project with quotes cannot be deleted' using errcode = '55000';
  end if;
  delete from public.business_projects where id = p_project_id and organization_id = p_organization_id;
  if not found then raise exception 'Project not found' using errcode = 'P0002'; end if;
  perform public.write_audit_event(p_organization_id, auth.uid(), 'user', 'project.deleted', 'project', p_project_id::text, '{}'::jsonb);
end;
$$;

-- Send a quote for a saved project. One transaction: the quote is created (or revised) by send_quote, then it and the
-- customer are attached to the project and the throwaway project send_quote makes for a first quote is removed.
create or replace function public.send_project_quote(
  p_project_id uuid, p_organization_id uuid, p_idempotency_key uuid, p_customer jsonb, p_quote_id uuid,
  p_plan jsonb, p_plan_hash text, p_pricing jsonb, p_internal jsonb, p_token_hash text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_project public.business_projects;
  v_result jsonb;
  v_quote public.quotes;
  v_old_project uuid;
begin
  if not public.can_sell(p_organization_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into v_project from public.business_projects where id = p_project_id and organization_id = p_organization_id for update;
  if not found then raise exception 'Project not found' using errcode = 'P0002'; end if;
  v_result := public.send_quote(p_organization_id, p_idempotency_key, p_customer, v_project.name, p_quote_id, p_plan, p_plan_hash, p_pricing, p_internal, p_token_hash);
  if (v_result ->> 'replayed')::boolean then return v_result; end if;
  select * into v_quote from public.quotes where id = (v_result ->> 'quote_id')::uuid;
  if p_quote_id is null then
    v_old_project := v_quote.project_id;
    update public.business_projects set customer_id = coalesce(customer_id, v_quote.customer_id) where id = p_project_id;
    update public.quotes set project_id = p_project_id where id = v_quote.id;
    delete from public.business_projects where id = v_old_project and not exists (select 1 from public.quotes where project_id = v_old_project);
  end if;
  return v_result;
end;
$$;

revoke all on function public.save_project(uuid, uuid, text, text, text, jsonb, jsonb), public.delete_project(uuid, uuid),
  public.send_project_quote(uuid, uuid, uuid, jsonb, uuid, jsonb, text, jsonb, jsonb, text) from public, anon;
grant execute on function public.save_project(uuid, uuid, text, text, text, jsonb, jsonb), public.delete_project(uuid, uuid),
  public.send_project_quote(uuid, uuid, uuid, jsonb, uuid, jsonb, text, jsonb, jsonb, text) to authenticated;
