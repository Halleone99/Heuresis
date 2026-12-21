#!/usr/bin/env bash
# build-db.sh empty <name>    every migration on a new database with one account and no content
# build-db.sh library <name>  about 1,000 cards and rows in every backed-up table (needs setup.sh first)
set -euo pipefail
cd "$(dirname "$0")"
export PGHOST="${PGHOST:-/tmp}" PGPORT="${PGPORT:-54329}"
P="psql -h $PGHOST -p $PGPORT -U postgres -v ON_ERROR_STOP=1 -q"
kind="$1"; name="$2"; user_id="${3:-11111111-1111-4111-8111-111111111111}"
[[ "$name" =~ ^[a-z_0-9]+$ ]] || { echo "Unsafe database name"; exit 1; }
$P -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$name' and pid <> pg_backend_pid()" >/dev/null
$P -c "drop database if exists $name" 2>/dev/null
if [ "$kind" = library ]; then
  $P -c "create database $name template heuresis_showcase"
  $P -d "$name" -1 -f sql/05_personal_os.sql
  $P -d "$name" -1 -f sql/40_full_library.sql >/dev/null
else
  $P -c "create database $name"
  $P -d "$name" -f sql/00_supabase_stub.sql
  for f in ../supabase/migrations/*.sql; do $P -d "$name" -1 -f "$f" >/dev/null 2>&1 || { echo "migration failed: $f"; exit 1; }; done
  $P -d "$name" -1 -f sql/05_personal_os.sql
  $P -d "$name" -c "insert into auth.users(id, email) values ('$user_id', 'thomas@example.test')"
fi
