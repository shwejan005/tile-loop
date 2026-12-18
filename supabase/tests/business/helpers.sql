-- Tiny assertion helpers (pgTAP is not available on plain PostgreSQL).
create schema if not exists tl_test;

create or replace function tl_test.ok(p_condition boolean, p_description text) returns void language plpgsql as $$
begin
  if p_condition is not true then raise exception 'FAIL: %', p_description; end if;
  raise notice 'ok - %', p_description;
end $$;

create or replace function tl_test.throws(p_sql text, p_sqlstate text, p_description text) returns void language plpgsql as $$
declare v_state text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    if v_state = p_sqlstate then raise notice 'ok - %', p_description; return; end if;
    raise exception 'FAIL: % (expected %, got % %)', p_description, p_sqlstate, v_state, sqlerrm;
  end;
  raise exception 'FAIL: % (statement succeeded)', p_description;
end $$;

-- Row count of a query, evaluated as the current role.
create or replace function tl_test.count(p_sql text) returns bigint language plpgsql as $$
declare v bigint;
begin
  execute format('select count(*) from (%s) q', p_sql) into v;
  return v;
end $$;

-- Run a statement as a given user (authenticated role), then restore the previous role.
create or replace function tl_test.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  execute 'set local role authenticated';
end $$;

create or replace function tl_test.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
end $$;

grant usage on schema tl_test to anon, authenticated, service_role;
grant execute on all functions in schema tl_test to anon, authenticated, service_role;

-- Cross-tenant probe: as the current role, how many rows of `p_table` belong to another tenant?
-- Later Business tables reuse this in their own tests.
create or replace function tl_test.visible_foreign_rows(p_table text, p_org_column text, p_own_org uuid) returns bigint language plpgsql as $$
declare v bigint;
begin
  execute format('select count(*) from %s where %I is distinct from %L', p_table, p_org_column, p_own_org) into v;
  return v;
end $$;
