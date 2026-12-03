#!/usr/bin/env bash
# Applies the Polysemy migration to a database that holds Notebook, Study and Catalogue
# data but not yet Polysemy, then proves that:
#   - every existing table is byte-for-byte unchanged and running it again changes nothing;
#   - a person can see and change only their own Polysemy rows, and cannot forge ownership
#     or attach another person's entry to their collection;
#   - collection titles are unique among live collections only.
# Needs the harness from setup.sh (PostgreSQL on $PGHOST:$PGPORT).
set -euo pipefail
cd "$(dirname "$0")/.."
PGHOST="${PGHOST:-/tmp}"; PGPORT="${PGPORT:-54329}"
export PGOPTIONS="-c client_min_messages=warning"
P="psql -h $PGHOST -p $PGPORT -U postgres -v ON_ERROR_STOP=1 -q -At"
DB=heuresis_polysemy_migration
POLYSEMY=../supabase/migrations/20261203224554_polysemy.sql
V2=20261012090000_knowledge_workspace_v2.sql
fail() { echo "✗ $1"; exit 1; }
pass() { echo "  ✓ $1"; }

echo "— Polysemy migration on existing data"
$P -c "drop database if exists $DB" >/dev/null
$P -c "create database $DB template heuresis_v1_baseline"
for f in ../supabase/migrations/*.sql; do
  name="$(basename "$f")"
  [[ "$name" < "$V2" ]] && continue
  [[ "$name" == "$(basename "$POLYSEMY")" ]] && continue
  $P -d "$DB" -1 -f "$f" >/dev/null 2>&1 || fail "migration failed: $name"
done
$P -d "$DB" -f sql/20_showcase.sql >/dev/null
[ "$($P -d "$DB" -c "select count(*) from pg_tables where tablename like 'polysemy_%'")" = "0" ] || fail "the test database already has Polysemy tables"
notes="$($P -d "$DB" -c "select count(*) from knowledge_records")"
[ "$notes" -gt 5 ] || fail "the test database has no Notebook notes"
pass "a database with $notes Notebook notes and no Polysemy"

fingerprint() {
  $P -d "$DB" -c "select string_agg(format('%s.%s', schemaname, tablename), ' ' order by schemaname, tablename) from pg_tables
    where schemaname in ('public', 'storage') and tablename not like 'polysemy_%'" | tr ' ' '\n' | while read -r table; do
    [ -n "$table" ] && echo "$table $($P -d "$DB" -c "select count(*) || ':' || md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from $table t")"
  done
  $P -d "$DB" -c "select string_agg(policyname || '@' || tablename, ' ' order by tablename, policyname) from pg_policies where tablename not like 'polysemy_%'"
}
before="$(fingerprint)"
$P -d "$DB" -1 -f "$POLYSEMY" >/dev/null || fail "the Polysemy migration failed"
after="$(fingerprint)"
[ "$before" = "$after" ] || { diff <(echo "$before") <(echo "$after"); fail "existing data or policies changed"; }
pass "every existing table, row and policy is unchanged ($(echo "$before" | wc -l) tables and the policy list compared)"
$P -d "$DB" -1 -f "$POLYSEMY" >/dev/null || fail "running the migration again failed"
[ "$(fingerprint)" = "$before" ] || fail "running it again changed existing data"
[ "$($P -d "$DB" -c "select count(*) from pg_tables where tablename like 'polysemy_%'")" = "4" ] || fail "the four Polysemy tables are missing"
pass "running it a second time changes nothing"

A=11111111-1111-4111-8111-111111111111
B=22222222-2222-4222-8222-222222222222
$P -d "$DB" -c "insert into auth.users(id) values ('$A'), ('$B') on conflict do nothing" >/dev/null
as() { $P -d "$DB" -c "set role authenticated; set request.jwt.claims = '{\"sub\": \"$1\", \"role\": \"authenticated\"}'; $2"; }
C=aaaaaaaa-0000-4000-8000-000000000001
E=aaaaaaaa-0000-4000-8000-000000000002
as "$A" "insert into polysemy_collections(id, title, layout) values ('$C', 'Communication & Reasoning', '[{\"lang\":\"de\"},{\"lang\":\"ru\"}]')" >/dev/null
as "$A" "insert into polysemy_entries(id, words) values ('$E', '{\"de\":{\"text\":\"widerlegen\"},\"ru\":{\"text\":\"опровергать\",\"grammar\":\"impf\"}}')" >/dev/null
as "$A" "insert into polysemy_memberships(collection_id, entry_id, position) values ('$C', '$E', 1024)" >/dev/null
[ "$(as "$A" "select words->'ru'->>'text' from polysemy_entries")" = "опровергать" ] || fail "the owner cannot read the entry"
[ "$(as "$B" "select count(*) from polysemy_entries")" = "0" ] || fail "another person can see the entry"
[ "$(as "$B" "select count(*) from polysemy_collections")" = "0" ] || fail "another person can see the collection"
as "$B" "update polysemy_entries set words = '{}' where id = '$E'" >/dev/null
[ "$($P -d "$DB" -c "select words->'de'->>'text' from polysemy_entries")" = "widerlegen" ] || fail "another person changed the entry"
if as "$A" "update polysemy_entries set user_id = '$B' where id = '$E'" >/dev/null 2>&1; then fail "the owner column can be changed"; fi
if as "$B" "insert into polysemy_entries(user_id, words) values ('$A', '{}')" >/dev/null 2>&1; then fail "an entry can be created for someone else"; fi
BC=bbbbbbbb-0000-4000-8000-000000000001
as "$B" "insert into polysemy_collections(id, title) values ('$BC', 'Mine')" >/dev/null
if as "$B" "insert into polysemy_memberships(collection_id, entry_id) values ('$BC', '$E')" >/dev/null 2>&1; then fail "another person's entry can be put in a collection"; fi
pass "each person sees and changes only their own rows; ownership cannot be moved, forged or borrowed"

before_update="$($P -d "$DB" -c "select updated_at from polysemy_entries where id = '$E'")"
as "$A" "update polysemy_entries set sense = 'to prove false' where id = '$E'" >/dev/null
[ "$($P -d "$DB" -c "select updated_at > '$before_update'::timestamptz from polysemy_entries where id = '$E'")" = "t" ] || fail "an edit does not move the revision"
pass "every edit moves the entry's revision, so saves can be compare-and-swap"

NEW=aaaaaaaa-0000-4000-8000-000000000003
LINK=aaaaaaaa-0000-4000-8000-000000000004
missing=cccccccc-0000-4000-8000-000000000001
draft="{\"id\":\"$NEW\",\"words\":{\"en\":{\"text\":\"draft\"}},\"fields\":{},\"sense\":\"\",\"note\":\"\",\"source\":\"\",\"created_at\":\"2026-12-03T22:00:00Z\",\"updated_at\":\"2026-12-03T22:00:00Z\"}"
create_entry() {
  as "$A" "select polysemy_create_entry('$draft', '{\"id\":\"$LINK\",\"collection_id\":\"$1\",\"position\":2048}')"
}
if create_entry "$missing" >/dev/null 2>&1; then fail "creating a row in a missing collection succeeded"; fi
[ "$(as "$A" "select count(*) from polysemy_entries where id = '$NEW'")" = "0" ] || fail "a rejected collection link left an entry behind"
if create_entry "$BC" >/dev/null 2>&1; then fail "the create function linked a row to another owner's collection"; fi
[ "$(create_entry "$C")" = "t" ] || fail "the same draft could not be saved after a rejected collection link"
as "$A" "update polysemy_entries set sense = 'edited after save' where id = '$NEW'" >/dev/null
[ "$(create_entry "$C")" = "f" ] || fail "the function did not recognise a repeated create"
[ "$(as "$A" "select sense from polysemy_entries where id = '$NEW'")" = "edited after save" ] || fail "a repeated create overwrote an edit"
[ "$(as "$A" "select count(*) from polysemy_memberships where entry_id = '$NEW' and collection_id = '$C'")" = "1" ] || fail "the retried row did not have exactly one link"
pass "entry creation rolls back if linking fails and retrying saves exactly one linked row"

if as "$A" "insert into polysemy_collections(title) values ('communication & reasoning')" >/dev/null 2>&1; then fail "two live collections can share a title"; fi
as "$A" "update polysemy_collections set deleted_at = now() where id = '$C'" >/dev/null
as "$A" "insert into polysemy_collections(title) values ('Communication & Reasoning')" >/dev/null || fail "a deleted collection's title cannot be reused"
[ "$(as "$A" "select count(*) from polysemy_memberships")" = "2" ] || fail "soft-deleting a collection removed its memberships"
pass "titles are unique among live collections; soft deletion keeps the rows for restoring"

$P -c "drop database $DB" >/dev/null
echo "Polysemy migration checks passed."
