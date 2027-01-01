# Stabilisation, January 2027

Repairs from the audit of 1 January 2027. Scope: correctness and data integrity (phase 1) and
Learn's handling of the local day (phase 2). The mastery model, the learning method and the
visual design are unchanged. Sort and Review responsiveness are a separate, later step.

## Phase 1: correctness and data integrity (code only, no database change)

| Finding | Change | Where |
| --- | --- | --- |
| C1 Card edits erased data written by Personal OS | `updateCard` builds the saved data from the stored data as it is, so values Heuresis does not model (lists of numbers, numbers, objects) survive. Both card editors save through it | `src/lib/heuresis.ts` |
| R1 Duplicate review directions | Templates that show the same fields are one direction. History and stored counts recorded under a duplicate are read as the topic's own direction; a session asked for a duplicate runs and records in that direction. The launcher takes its directions from the same function as the Review window | `src/lib/recommend.ts` (`canonicalDirections`, `reconcileGradeEvents`, `reconcileCardDirections`, `canonicalDirectionIds`), `StudyModal`, `CosmosWindow`, `PackView`, `reviewOverview` |
| R2 Applied topics in the launcher | The launcher judges progress with `packCardProgress` (knowledge curve for Applied cards), like the Review window | `src/components/StudyModal.tsx` |
| C2 Import split two-line cells | The parser reads quoted cells before line breaks; an unclosed quote falls back to line-by-line reading | `src/lib/importParse.ts` |
| C5 Import added a second copy of a direction | "Save review layout" reuses a direction with the same front and back, and leaves the topic default alone when it already is that direction | `src/lib/importLayout.ts` |

The reconciliation of duplicate directions is non-destructive: no event, template or count is
rewritten. Every review still counts exactly once; it is only read under one direction.

Consequence to expect: reviews recorded under a duplicate direction now count, including misses.
On the live library (1 January 2027) three cards go from Mastered to 3, 4 and 4 bars and return to
ordinary Review; no card gains Mastered.

## Phase 2: Learn and the local day (one migration, applied to production on 1 January 2027)

`supabase/migrations/20270101123215_heuresis_learn_local_day.sql`

- One definition of "today" everywhere: the caller's local day, `[p_day_start, p_day_start + 24 hours)`.
  The overview's `blocked_today`, opening a round, recording an answer and accepting an answer agree.
- A day start up to 90 days old is accepted (was: 26 hours). An answer uploaded late is recorded
  inside its own day, so it uses that day's allowance, not the upload day's.
- New nullable column `heuresis_learn_attempts.local_day_start`. No existing row is changed.
- Function signatures are unchanged: released clients keep working, and answers waiting in a
  device's offline queue are accepted at the next synchronisation after the migration.
- Scoring stays idempotent: one row per (round, position).

Applied with the owner's approval. Afterwards the five function bodies on production were compared
with this file (identical), the row counts of Learn rounds and answers were unchanged, and a
delayed upload was exercised inside a transaction that was rolled back. To go back, re-run
`20261123113000_heuresis_learn_manual_accept.sql` and `20261123120000_heuresis_learn_readiness_daily_limit.sql`
(the new column can stay).

## Tests added

| Test | Runs in | Covers |
| --- | --- | --- |
| `scripts/check-card-data-preservation.mjs` | Check workflow | C1 |
| `scripts/check-review-directions.mjs` | Check workflow | R1, R2 |
| `scripts/check-import-parse.mjs` | Check workflow | C2, C5 |
| `scripts/check-learn-contract.mjs`, `check-learn-mastery.mjs` | Check workflow (existed, were not run) | Learn rules |
| `verification/tests/learn-local-day.sh` | Browser workflow (database step) | L1, L2: delayed upload, replay, midnight, time zone change, clock drift |
| `verification/tests/stabilisation.mjs` | By hand for now (see below) | C1, R1, C2, C5 in the running app |

`stabilisation.mjs` is not yet in the browser workflow; add it to the "Regression scenarios" step
once it has passed there with the workflow's own Chromium.

## Before and after

In the running app (local PostgreSQL + PostgREST, the same scenarios against `main` and this branch):

| Scenario | `main` | This branch |
| --- | --- | --- |
| Edit a card that carries `_stress_positions`, a number and an object | All three deleted | All three kept |
| Duplicate direction, every card Mastered | Launcher offers 5; Review says "Nothing to review here" | Launcher offers 0; Start disabled |
| Duplicate direction, one card in progress | Launcher offers 5; Review opens with 1; grade recorded under the duplicate | Launcher offers 1; Review opens with 1; grade recorded under the topic's direction |
| Import a card whose example has two lines | 3 rows; a stray card; a new direction added | 2 rows; both lines kept; no new direction |
| Learn round begun offline yesterday, uploaded now (API) | HTTP 400 "Invalid local learning day", nothing stored | HTTP 200, round and answer stored |

On the live library, read-only:

| Measure | `main` | This branch |
| --- | --- | --- |
| Cards the topic launchers offer / cards Review accepts | 75 / 64 | 67 / 67 |
| Topics where the two disagree | 3 | 0 |
| Graded reviews ignored by the progress bars | 32 | 0 |

## Not verified, or left as it is

- Learn done offline overnight was verified in the database and through the API, and the existing
  Learn browser suite passes; the full click-through (go offline, answer, come back a day later) was not run.
- Browser runs used Google Chrome, not the Chromium build the workflow installs.
- The Windows (Tauri) and Android builds were not run.
- The local day is taken as 24 hours. On the two daylight-saving days a year the boundary is off by an hour.
- A late upload is dated at the end of its own day; the exact answer time is not transmitted.
- Flying west can give one extra allowance on the day of travel; flying east cannot.
- Duplicate directions stay in the database and may still be listed where directions are chosen.
  Merging them there is optional and would need its own reviewed migration.
- Personal OS writes to the same database and was not examined.
