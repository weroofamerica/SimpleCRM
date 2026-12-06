#!/usr/bin/env bash
# Checks the schema and its security rules on a throwaway local Postgres (16+).
# Usage: PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")"
P="psql -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists simplecrm_test" -c "create database simplecrm_test"
$P -d simplecrm_test -f supabase-stub.sql 2>/dev/null
$P -d simplecrm_test -f ../migrations/0001_init.sql
PGOPTIONS="-c test.org=00000000-0000-0000-0000-000000000000" $P -d simplecrm_test -f security.sql | grep -q 'all checks passed' && echo "Database checks passed"
