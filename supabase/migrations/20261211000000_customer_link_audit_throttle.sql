-- Anonymous callers can reach get_customer_quote and respond_to_quote with any token hash. Before this change every unknown
-- token wrote an audit row, so unauthenticated traffic could grow the audit log without limit (200 calls wrote 200 rows).
-- Unknown tokens are no longer logged, and a revoked or expired link logs a refusal at most once every 10 minutes.
-- Grants are unchanged by create or replace.
create or replace function public.get_customer_quote(p_token_hash text, p_mode text default 'exact')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.quote_links;
  q public.quotes;
  v public.quote_versions;
  latest public.quote_versions;
  org public.organizations;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('status', 'unavailable');
  end if;
  select * into l from public.quote_links where token_hash = p_token_hash;
  if not found then
    -- Unknown tokens are not written to the audit log: anyone can call this function without signing in, so each call would add a row.
    return jsonb_build_object('status', 'unavailable');
  end if;
  if l.revoked_at is not null or l.expires_at < now() then
    if not exists (select 1 from public.audit_log a where a.action = 'quote_link.refused' and a.subject_id = l.id::text and a.created_at > now() - interval '10 minutes') then
      perform public.write_audit_event(l.organization_id, null, 'customer', 'quote_link.refused', 'quote_link', l.id::text,
        jsonb_build_object('reason', case when l.revoked_at is not null then 'revoked' else 'expired' end));
    end if;
    return jsonb_build_object('status', 'unavailable');
  end if;
  if not exists (select 1 from public.organizations o where o.id = l.organization_id and o.business_enabled) then
    return jsonb_build_object('status', 'unavailable');
  end if;

  perform public.expire_due_quote_versions(l.quote_id);
  select * into q from public.quotes where id = l.quote_id;
  select * into latest from public.quote_versions where quote_id = l.quote_id order by version_number desc limit 1;
  select * into v from public.quote_versions where id = case when p_mode = 'latest' then latest.id else l.version_id end;
  select * into org from public.organizations where id = l.organization_id;

  return jsonb_build_object(
    'status', 'ok',
    'quoteNumber', q.quote_number,
    'versionNumber', v.version_number,
    'state', v.state,
    'isLatest', v.id = latest.id,
    'latestVersionNumber', latest.version_number,
    'validUntil', v.valid_until,
    'sentAt', v.sent_at,
    'currency', v.currency,
    'sellerName', v.seller_name,
    'sellerWhatsapp', v.seller_whatsapp,
    'deliveryArea', v.delivery_area,
    'supportContact', org.support_contact,
    'termsVersion', v.terms_version,
    'termsText', v.terms_text,
    'quantityBasis', v.quantity_basis,
    'pricing', v.pricing,
    'customerName', (select c.name from public.customers c where c.id = q.customer_id)
  );
end;
$$;

create or replace function public.respond_to_quote(p_token_hash text, p_kind text, p_message text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.quote_links;
  v public.quote_versions;
  latest public.quote_versions;
  v_event text;
  v_msg text := nullif(btrim(coalesce(p_message, '')), '');
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' or p_kind not in ('accept', 'decline', 'request_changes', 'request_refresh') then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;
  if v_msg is not null and char_length(v_msg) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'message-too-long');
  end if;
  select * into l from public.quote_links where token_hash = p_token_hash;
  if not found or l.revoked_at is not null or l.expires_at < now() then
    if found then
      if not exists (select 1 from public.audit_log a where a.action = 'quote_link.refused' and a.subject_id = l.id::text and a.created_at > now() - interval '10 minutes') then
        perform public.write_audit_event(l.organization_id, null, 'customer', 'quote_link.refused', 'quote_link', l.id::text, jsonb_build_object('reason', 'unavailable', 'attempt', p_kind));
      end if;
    end if;
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(l.quote_id::text, 0));
  perform public.expire_due_quote_versions(l.quote_id);
  select * into latest from public.quote_versions where quote_id = l.quote_id order by version_number desc limit 1;
  select * into v from public.quote_versions where id = l.version_id;

  if v.id <> latest.id then
    return jsonb_build_object('ok', false, 'error', 'outdated');
  end if;
  if v.state = 'withdrawn' then return jsonb_build_object('ok', false, 'error', 'withdrawn'); end if;
  if v.state = 'accepted' and p_kind = 'accept' then return jsonb_build_object('ok', true, 'already', true, 'state', 'accepted'); end if;
  if v.state = 'expired' and p_kind <> 'request_refresh' then return jsonb_build_object('ok', false, 'error', 'expired'); end if;
  if v.state <> 'expired' and p_kind = 'request_refresh' then return jsonb_build_object('ok', false, 'error', 'not-expired'); end if;
  if v.state not in ('sent', 'expired') then return jsonb_build_object('ok', false, 'error', 'not-answerable', 'state', v.state); end if;

  v_event := p_kind;
  perform public.apply_quote_event(v.id, v_event, 'customer');
  insert into public.quote_responses (organization_id, quote_id, version_id, kind, message, terms_version)
  values (l.organization_id, l.quote_id, v.id, p_kind, v_msg, case when p_kind = 'accept' then v.terms_version end);
  return jsonb_build_object('ok', true, 'already', false, 'state', (select state from public.quote_versions where id = v.id));
end;
$$;
