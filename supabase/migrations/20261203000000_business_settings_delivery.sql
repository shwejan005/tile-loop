-- Delivery area is part of seller first-run setup. Additive.
alter table public.organization_settings
  add column delivery_area text check (delivery_area is null or char_length(delivery_area) <= 300);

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
  insert into public.organizations (name, slug, org_type, business_enabled, support_contact)
  values (p_name, p_slug, p_org_type, p_business_enabled, p_settings ->> 'supportContact')
  returning id into v_id;

  insert into public.organization_settings (
    organization_id, quote_validity_days, tax_rate_percent, prices_include_tax, sells_full_cartons_only,
    minimum_increment_tiles, reserve_percent, terms_version, terms_text, whatsapp_number,
    coverage_tolerance_percent, price_outlier_ratio, delivery_area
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
    (p_settings ->> 'priceOutlierRatio')::numeric,
    p_settings ->> 'deliveryArea'
  );

  insert into public.memberships (organization_id, user_id, role) values (v_id, p_owner_user_id, 'owner');
  perform public.write_audit_event(v_id, null, 'operator', 'organization.created', 'organization', v_id::text,
    jsonb_build_object('slug', p_slug, 'type', p_org_type, 'business_enabled', p_business_enabled));
  return v_id;
end;
$$;

revoke all on function public.create_organization(text, text, text, uuid, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.create_organization(text, text, text, uuid, boolean, jsonb) to service_role;
