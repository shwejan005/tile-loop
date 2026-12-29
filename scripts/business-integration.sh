#!/usr/bin/env bash
# Whole showroom flow against PostgREST and a disposable PostgreSQL. Needs: psql, a postgrest binary on PATH or in POSTGREST,
# and a running PostgreSQL reachable through PGHOST/PGPORT/PGUSER (a superuser). Never point this at a real project.
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${TL_INT_DB:-tileloop_integration}"
POSTGREST="${POSTGREST:-postgrest}"
export PGDATABASE=postgres
psql -q -v ON_ERROR_STOP=1 -c "drop database if exists ${DB}" -c "create database ${DB}"
export PGDATABASE="${DB}"
psql -q -v ON_ERROR_STOP=1 -f supabase/tests/business/00_bootstrap.sql
for migration in supabase/migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -f "${migration}"; done
psql -q -v ON_ERROR_STOP=1 -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if; end \$\$; grant anon, authenticated, service_role to authenticator;" -c "grant usage on schema auth to authenticator;"
export PGRST_JWT_SECRET="integration-secret-integration-secret-0123"
CONF="$(mktemp)"
cat > "${CONF}" <<CONF
db-uri = "host=${PGHOST:-localhost} port=${PGPORT:-5432} dbname=${DB} user=authenticator"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "${PGRST_JWT_SECRET}"
server-host = "127.0.0.1"
server-port = 3555
CONF
"${POSTGREST}" "${CONF}" > /tmp/postgrest-int.log 2>&1 &
PID=$!
trap 'kill ${PID} 2>/dev/null || true; rm -f "${CONF}"' EXIT
for _ in $(seq 1 40); do curl -sf http://127.0.0.1:3555/ >/dev/null 2>&1 && break; sleep 0.25; done
PGRST_URL=http://127.0.0.1:3555 node tests/integration/business-flow.mjs
