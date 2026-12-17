#!/usr/bin/env bash
# Applies every migration to a scratch database on plain PostgreSQL, then runs the Business
# security tests. Usage: PGHOST=... PGPORT=... PGUSER=... supabase/tests/business/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
DB="${TL_TEST_DB:-tileloop_business_test}"
export PGDATABASE=postgres
psql -v ON_ERROR_STOP=1 -q -c "drop database if exists ${DB}" -c "create database ${DB}"
export PGDATABASE="${DB}"
psql -v ON_ERROR_STOP=1 -q -f supabase/tests/business/00_bootstrap.sql
for migration in supabase/migrations/*.sql; do
  echo "migration: ${migration}"
  psql -v ON_ERROR_STOP=1 -q -f "${migration}"
done
psql -v ON_ERROR_STOP=1 -q -f supabase/tests/business/helpers.sql
status=0
for test_file in supabase/tests/business/[0-9][0-9][0-9]_*.sql; do
  echo "== ${test_file}"
  if output=$(psql -v ON_ERROR_STOP=1 -q -o /dev/null -f "${test_file}" 2>&1); then
    echo "${output}" | grep -E "ok - " | sed 's/^.*NOTICE:  /   /' || true
  else
    echo "${output}" | grep -vE "^$" | sed 's/^/   /'
    status=1
  fi
done
exit ${status}
