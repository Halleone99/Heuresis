#!/usr/bin/env bash
# Learn and the learner's local day (migration 20270101123215_heuresis_learn_local_day.sql).
#
# Proves, on a database built from every migration, that:
#   - an answer given offline and uploaded days later is accepted, lands inside its own day and
#     leaves today's allowance untouched (delayed upload);
#   - uploading the same answers again changes nothing (idempotent scoring);
#   - the daily allowance is judged by the caller's local day only, and the overview, begin and
#     record agree on it (midnight boundary);
#   - changing time zone moves the day boundary with the caller, nothing is counted twice;
#   - an impossible day start is refused, a small clock drift is tolerated;
#   - only signed-in users can call the functions.
# Needs the harness from setup.sh (PostgreSQL on $PGHOST:$PGPORT). Leaves the test databases as they were.
set -euo pipefail
cd "$(dirname "$0")/.."
PGHOST="${PGHOST:-/tmp}"; PGPORT="${PGPORT:-54329}"
export PGOPTIONS="-c client_min_messages=warning"
P="psql -h $PGHOST -p $PGPORT -U postgres -v ON_ERROR_STOP=1 -q -At"
DB=heuresis_learn_local_day
fail() { echo "✗ $1"; exit 1; }
pass() { echo "  ✓ $1"; }

echo "— Learn and the local day"
$P -c "drop database if exists $DB" >/dev/null
$P -c "create database $DB template heuresis_v2_baseline"

# Helpers for the scenarios: the signed-in learner, one card, compact calls.
$P -d "$DB" >/dev/null <<'SQL'
create schema t;
create function t.sign_in() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true) $$;
create function t.card() returns uuid language sql as $$
  select id from public.heuresis_cards where user_id = '11111111-1111-4111-8111-111111111111' and role = 'main' order by created_at, id limit 1 $$;
create function t.begin(r uuid, day timestamptz) returns jsonb language sql as $$
  select public.heuresis_learn_begin_round_v2(r, t.card(), 1, '[1,2,3,4,5]'::jsonb, day) $$;
create function t.answer(r uuid, pos int, ok boolean, day timestamptz) returns jsonb language sql as $$
  select public.heuresis_learn_record_attempt_v2(r, pos, 'recall', 'test', ok, false, 'a', 'a', day) $$;
create function t.answers(j jsonb) returns int language sql as $$ select jsonb_array_length(j -> 'attempts') $$;
create function t.overview(day timestamptz) returns jsonb language sql as $$
  select public.heuresis_learn_overview(array[t.card()], day, day - interval '6 days') -> 'cards' -> 0 $$;
-- A first round completed `ago` before now, with five right answers (50 points).
create function t.first_round_done(ago interval) returns void language plpgsql as $$
begin
  perform t.begin('aaaaaaaa-0000-4000-8000-000000000001', now() - interval '1 minute');
  perform t.answer('aaaaaaaa-0000-4000-8000-000000000001', g, true, now() - interval '1 minute') from generate_series(1, 5) g;
  update public.heuresis_learn_rounds set started_at = now() - ago, completed_at = now() - ago where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  update public.heuresis_learn_attempts set created_at = now() - ago, local_day_start = null where round_id = 'aaaaaaaa-0000-4000-8000-000000000001';
end $$;
SQL

run() { # run "name" <<SQL … a DO block that raises on failure
  local name="$1" out
  out="$($P -d "$DB" -f - 2>&1)" || fail "$name: $(echo "$out" | head -3)"
  pass "$name"
}

run "a round finished offline three days ago uploads now, inside its own day" <<'SQL'
begin;
do $$
declare day timestamptz := date_trunc('day', now()) - interval '3 days'; s jsonb; n int;
begin
  perform t.sign_in();
  s := t.begin('bbbbbbbb-0000-4000-8000-000000000001', day);
  assert s ->> 'status' = 'active', 'the late round was not opened';
  for n in 1..5 loop s := t.answer('bbbbbbbb-0000-4000-8000-000000000001', n, true, day); end loop;
  assert s ->> 'status' = 'completed' and (s ->> 'score')::int = 50, format('late answers were not all scored: %s', s ->> 'score');
  assert (select count(*) = 5 and bool_and(created_at >= day and created_at < day + interval '24 hours' and local_day_start = day)
            from public.heuresis_learn_attempts where round_id = 'bbbbbbbb-0000-4000-8000-000000000001'), 'late answers are not dated inside their own day';
  assert (select completed_at >= day and completed_at < day + interval '24 hours' and started_at < day + interval '24 hours'
            from public.heuresis_learn_rounds where id = 'bbbbbbbb-0000-4000-8000-000000000001'), 'the late round is not dated inside its own day';
  -- Today is untouched: the card is free, and the next round may start.
  assert (t.overview(date_trunc('day', now())) ->> 'blocked_today')::boolean = false, 'a late upload blocked today';
  s := t.begin('bbbbbbbb-0000-4000-8000-000000000002', date_trunc('day', now()));
  assert (s ->> 'round_number')::int = 2 and s ->> 'status' = 'active', 'the next round could not start today';
end $$;
rollback;
SQL

run "the same answers uploaded twice are scored once" <<'SQL'
begin;
do $$
declare day timestamptz := date_trunc('day', now()) - interval '1 day'; s jsonb; n int;
begin
  perform t.sign_in();
  perform t.begin('bbbbbbbb-0000-4000-8000-000000000001', day);
  for n in 1..3 loop perform t.answer('bbbbbbbb-0000-4000-8000-000000000001', n, true, day); end loop;
  s := t.begin('bbbbbbbb-0000-4000-8000-000000000001', day);
  for n in 1..3 loop s := t.answer('bbbbbbbb-0000-4000-8000-000000000001', n, n <> 2, day); end loop;
  assert t.answers(s) = 3 and (s ->> 'score')::int = 30, format('a replay changed the round: %s answers, score %s', t.answers(s), s ->> 'score');
  assert (select count(*) from public.heuresis_learn_rounds where card_id = t.card()) = 1, 'a replay opened a second round';
end $$;
rollback;
SQL

run "a late day keeps its own allowance: two answers score for that day, two more today" <<'SQL'
begin;
do $$
declare yesterday timestamptz := date_trunc('day', now()) - interval '1 day'; today timestamptz := date_trunc('day', now()); s jsonb; n int;
begin
  perform t.sign_in();
  perform t.first_round_done(interval '5 days');
  s := t.begin('bbbbbbbb-0000-4000-8000-000000000002', yesterday);
  for n in 1..3 loop s := t.answer('bbbbbbbb-0000-4000-8000-000000000002', n, true, yesterday); end loop;
  assert t.answers(s) = 2 and (s ->> 'score')::int = 70, format('yesterday allowed %s answers (score %s), expected 2 (70)', t.answers(s), s ->> 'score');
  for n in 3..5 loop s := t.answer('bbbbbbbb-0000-4000-8000-000000000002', n, true, today); end loop;
  assert t.answers(s) = 4 and (s ->> 'score')::int = 90, format('today allowed up to answer %s (score %s), expected 4 (90)', t.answers(s), s ->> 'score');
  assert (t.overview(today) ->> 'blocked_today')::boolean, 'the overview does not show today as used up';
end $$;
rollback;
SQL

run "midnight: points from before local midnight do not count today; overview, begin and record agree" <<'SQL'
begin;
do $$
declare midnight timestamptz := now() - interval '2 hours'; s jsonb; o jsonb;
begin
  perform t.sign_in();
  perform t.first_round_done(interval '5 days');
  -- 20 points earned one hour before local midnight: yesterday for this learner, whatever the UTC date.
  s := t.begin('bbbbbbbb-0000-4000-8000-000000000002', midnight - interval '20 hours');
  perform t.answer('bbbbbbbb-0000-4000-8000-000000000002', 1, true, midnight - interval '20 hours');
  perform t.answer('bbbbbbbb-0000-4000-8000-000000000002', 2, true, midnight - interval '20 hours');
  update public.heuresis_learn_attempts set created_at = midnight - interval '1 hour' where round_id = 'bbbbbbbb-0000-4000-8000-000000000002';
  o := t.overview(midnight);
  assert (o ->> 'daily_points')::int = 0 and (o ->> 'blocked_today')::boolean = false, format('points from before midnight count today: %s', o);
  s := t.answer('bbbbbbbb-0000-4000-8000-000000000002', 3, true, midnight);
  assert t.answers(s) = 3, 'an answer after midnight was not recorded although the overview showed the card as free';
  s := t.answer('bbbbbbbb-0000-4000-8000-000000000002', 4, true, midnight);
  o := t.overview(midnight);
  assert (o ->> 'daily_points')::int = 20 and (o ->> 'blocked_today')::boolean, format('today is not shown as used up: %s', o);
  s := t.answer('bbbbbbbb-0000-4000-8000-000000000002', 5, true, midnight);
  assert t.answers(s) = 4, 'a third scoring answer was recorded on the same local day';
end $$;
rollback;
SQL

run "midnight: the day a first round was completed is blocked for the overview and for begin alike" <<'SQL'
begin;
do $$
declare midnight timestamptz := now() - interval '2 hours'; refused boolean := false;
begin
  perform t.sign_in();
  perform t.first_round_done(interval '90 minutes');   -- half an hour after local midnight
  assert (t.overview(midnight) ->> 'blocked_today')::boolean, 'the overview shows the card as free on the day of its first round';
  begin perform t.begin('bbbbbbbb-0000-4000-8000-000000000002', midnight);
  exception when others then refused := sqlerrm like 'Learning allowance exhausted%'; end;
  assert refused, 'a second round started on the day of the first';
  -- The next local day (first round now "yesterday"): both agree again.
  assert (t.overview(now() - interval '30 minutes') ->> 'blocked_today')::boolean = false, 'still blocked after the next local midnight';
  assert (t.begin('bbbbbbbb-0000-4000-8000-000000000002', now() - interval '30 minutes') ->> 'status') = 'active', 'begin refused after the next local midnight';
end $$;
rollback;
SQL

run "time zone change: the day boundary moves with the learner and nothing counts twice" <<'SQL'
begin;
do $$
declare home timestamptz := now() - interval '10 hours'; east timestamptz := now() - interval '16 hours'; west timestamptz := now() - interval '3 hours'; s jsonb; o jsonb;
begin
  perform t.sign_in();
  perform t.first_round_done(interval '5 days');
  perform t.begin('bbbbbbbb-0000-4000-8000-000000000002', home);
  perform t.answer('bbbbbbbb-0000-4000-8000-000000000002', 1, true, home);
  s := t.answer('bbbbbbbb-0000-4000-8000-000000000002', 2, true, home);
  update public.heuresis_learn_attempts set created_at = now() - interval '5 hours' where round_id = 'bbbbbbbb-0000-4000-8000-000000000002';
  -- Travelling east (local midnight was earlier): the same 20 points still belong to today.
  o := t.overview(east);
  assert (o ->> 'daily_points')::int = 20 and (o ->> 'blocked_today')::boolean, format('east: %s', o);
  s := t.answer('bbbbbbbb-0000-4000-8000-000000000002', 3, true, east);
  assert t.answers(s) = 2, 'east: a third scoring answer was recorded';
  -- Travelling west (local midnight is later): those points now belong to the previous local day.
  o := t.overview(west);
  assert (o ->> 'daily_points')::int = 0 and (o ->> 'blocked_today')::boolean = false, format('west: %s', o);
  s := t.answer('bbbbbbbb-0000-4000-8000-000000000002', 3, true, west);
  assert t.answers(s) = 3 and (s ->> 'score')::int = 80, 'west: the answer was not recorded once';
  assert (select count(*) from public.heuresis_learn_attempts where round_id = 'bbbbbbbb-0000-4000-8000-000000000002') = 3, 'an answer was stored twice';
end $$;
rollback;
SQL

run "an impossible day start is refused; five minutes of clock drift are tolerated" <<'SQL'
begin;
do $$
declare refused int := 0;
begin
  perform t.sign_in();
  begin perform t.begin('bbbbbbbb-0000-4000-8000-000000000001', now() + interval '2 hours'); exception when others then if sqlerrm = 'Invalid local learning day' then refused := refused + 1; end if; end;
  begin perform t.begin('bbbbbbbb-0000-4000-8000-000000000001', now() - interval '120 days'); exception when others then if sqlerrm = 'Invalid local learning day' then refused := refused + 1; end if; end;
  begin perform t.begin('bbbbbbbb-0000-4000-8000-000000000001', null); exception when others then if sqlerrm = 'Invalid local learning day' then refused := refused + 1; end if; end;
  assert refused = 3, format('%s of 3 impossible day starts were refused', refused);
  assert (t.begin('bbbbbbbb-0000-4000-8000-000000000001', now() + interval '5 minutes') ->> 'status') = 'active', 'a device clock five minutes fast was refused';
  assert (t.answers(t.answer('bbbbbbbb-0000-4000-8000-000000000001', 1, true, now() + interval '5 minutes'))) = 1, 'an answer from a clock five minutes fast was refused';
end $$;
rollback;
SQL

run "accepting a wrong answer is judged by the local day of that answer" <<'SQL'
begin;
do $$
declare midnight timestamptz := now() - interval '2 hours'; s jsonb;
begin
  perform t.sign_in();
  perform t.first_round_done(interval '5 days');
  -- Yesterday (local): the full allowance of 20 points was used one hour before midnight.
  perform t.begin('bbbbbbbb-0000-4000-8000-000000000002', midnight - interval '20 hours');
  perform t.answer('bbbbbbbb-0000-4000-8000-000000000002', 1, true, midnight - interval '20 hours');
  perform t.answer('bbbbbbbb-0000-4000-8000-000000000002', 2, true, midnight - interval '20 hours');
  update public.heuresis_learn_attempts set created_at = midnight - interval '1 hour' where round_id = 'bbbbbbbb-0000-4000-8000-000000000002';
  -- Today (local): a wrong answer, then the learner accepts it as right. Today has no points yet.
  s := t.answer('bbbbbbbb-0000-4000-8000-000000000002', 3, false, midnight);
  assert t.answers(s) = 3 and (s ->> 'score')::int = 60, format('the wrong answer was not recorded: %s answers, score %s', t.answers(s), s ->> 'score');
  s := public.heuresis_learn_accept_answer('bbbbbbbb-0000-4000-8000-000000000002', 3);
  assert (s ->> 'score')::int = 80, format('accepting the answer gave score %s, expected 80', s ->> 'score');
  -- Accepting it again changes nothing.
  s := public.heuresis_learn_accept_answer('bbbbbbbb-0000-4000-8000-000000000002', 3);
  assert (s ->> 'score')::int = 80, 'accepting twice changed the score';
end $$;
rollback;
SQL

[ "$($P -d "$DB" -c "select bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('heuresis_learn_begin_round_v2','heuresis_learn_record_attempt_v2','heuresis_learn_overview','heuresis_learn_accept_answer')")" = "t" ] || fail "Learn functions are not limited to signed-in users"
[ "$($P -d "$DB" -c "select has_function_privilege('authenticated', 'public.heuresis_learn_allowed_on(uuid,uuid,integer,timestamptz)', 'execute')")" = "f" ] || fail "the allowance helper can be called directly"
pass "only signed-in users can call Learn; the allowance helper is internal"

$P -c "drop database $DB" >/dev/null
echo "Learn local-day checks passed."
