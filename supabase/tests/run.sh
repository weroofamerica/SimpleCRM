#!/usr/bin/env bash
# Checks the schema and its security rules on a throwaway local Postgres (16+).
# Usage: PGHOST=/tmp PGPORT=5432 PGUSER=postgres supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")"
P="psql -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists simplecrm_test" -c "create database simplecrm_test"
$P -d simplecrm_test -f supabase-stub.sql 2>/dev/null
for f in ../migrations/*.sql; do $P -d simplecrm_test -f "$f"; done
export PGOPTIONS="-c test.org=00000000-0000-0000-0000-000000000000"
$P -d simplecrm_test -f security.sql | tee /dev/stderr | grep -q 'all checks passed'
echo "Security checks passed"
$P -d simplecrm_test -f proposals.sql | tee /dev/stderr | grep -q 'all proposal checks passed'
echo "Proposal checks passed"
$P -d simplecrm_test -f roles.sql | tee /dev/stderr | grep -q 'all role checks passed'
echo "Role, recycle bin and change log checks passed"
$P -d simplecrm_test -f email.sql | tee /dev/stderr | grep -q 'all email checks passed'
echo "Email and message record checks passed"
$P -d simplecrm_test -f push.sql | tee /dev/stderr | grep -q 'all push checks passed'
echo "Push notification and account deletion checks passed"
$P -d simplecrm_test -f company.sql | tee /dev/stderr | grep -q 'all company setup checks passed'
echo "Company setup, documents and calendar checks passed"
$P -d simplecrm_test -f hardening.sql | tee /dev/stderr | grep -q 'all hardening checks passed'
echo "Security hardening checks passed"
