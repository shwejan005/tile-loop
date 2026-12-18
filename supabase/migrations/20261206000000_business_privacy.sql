-- Customer privacy: owners can anonymise a customer. Quotes stay on record so totals and history are not rewritten,
-- but the person's name and number are removed and their links stop working.

alter table public.customers add column anonymised_at timestamptz;

create or replace function public.anonymise_customer(p_organization_id uuid, p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_digits text;
begin
  if not (public.is_org_owner(p_organization_id) and public.has_business_access(p_organization_id)) then
    raise exception 'Only an organisation owner can remove a customer' using errcode = '42501';
  end if;
  perform 1 from public.customers where id = p_customer_id and organization_id = p_organization_id and anonymised_at is null for update;
  if not found then raise exception 'Customer not found' using errcode = 'P0002'; end if;
  -- A unique placeholder in the same format, so the number constraint and uniqueness still hold.
  v_digits := lpad((('x' || substr(md5(p_customer_id::text), 1, 7))::bit(28)::int)::text, 9, '0');
  update public.customers
    set name = 'Removed customer', whatsapp_e164 = '+99' || v_digits, anonymised_at = now()
    where id = p_customer_id;
  update public.quote_links set revoked_at = coalesce(revoked_at, now()) where customer_id = p_customer_id;
  perform public.write_audit_event(p_organization_id, auth.uid(), 'user', 'customer.anonymised', 'customer', p_customer_id::text, '{}'::jsonb);
end;
$$;

revoke all on function public.anonymise_customer(uuid, uuid) from public, anon;
grant execute on function public.anonymise_customer(uuid, uuid) to authenticated;
