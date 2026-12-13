#!/usr/bin/env bash
# TEST ONLY: recreate a throwaway database, load the Supabase shim and apply migrations.
set -euo pipefail
DB=${1:-ims_test}
export PGPASSWORD=${PGPASSWORD:-postgres}
ADMIN=${PGADMIN:-postgres://postgres:postgres@localhost:5432}
psql "$ADMIN/postgres" -q -v ON_ERROR_STOP=1 -c "drop database if exists $DB with (force)" -c "create database $DB" </dev/null
psql "$ADMIN/$DB" -q -v ON_ERROR_STOP=1 -f tests/supabase-shim.sql </dev/null
DIRECT_URL="$ADMIN/$DB" node scripts/migrate.mjs
