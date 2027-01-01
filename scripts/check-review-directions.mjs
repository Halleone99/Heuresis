// One review direction per set of fields, and one eligibility rule on every surface
// (audit findings R1 and R2). Real sources; the screens are checked for using the shared functions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadTs } from "./lib/load-ts.mjs";

const stubs = { "./supabase": { supabase: null } };
const cache = new Map();
const engine = loadTs("src/lib/recommend.ts", stubs, cache);
const progress = loadTs("src/lib/cardProgress.ts", stubs, cache);
const states = loadTs("src/lib/knowledgeState.ts", stubs, cache);

const DAY = 86_400_000;
const NOW = new Date(2027, 0, 10, 12).getTime();
const template = (id, name, front, back, sort_order) => ({ id, card_type_id: "t", name, front, back, details: [], sort_order });
// A topic as found in the live library: the built-in pair plus a second "term → meaning" direction that is the default.
const A = template("a", "Russian → English", ["term"], ["meaning"], 0);
const B = template("b", "English → Russian", ["meaning"], ["term"], 1);
const C = template("c", "Word → English", ["term"], ["meaning"], 2);
const TEMPLATES = [A, B, C];
const DEFAULT = "c";
const card = (id, byTemplate = {}) => {
  const total = (grade) => Object.values(byTemplate).reduce((sum, row) => sum + (row[grade] ?? 0), 0);
  return { id, pack_id: "p", retention: "learning", data: { term: id, meaning: "m", _sorted_at: "2026-11-01T00:00:00Z" }, note: null, favourite: false, interesting: false,
    interest_rank: null, created_at: "", updated_at: "", tags: [],
    stats: { encounter_count: 1, study_count: 1, known_count: 0, again_count: total("again"), hard_count: total("hard"), good_count: total("good"), easy_count: total("easy"),
      first_encountered_at: null, last_encountered_at: null, by_template: byTemplate } };
};
const ev = (cardId, templateId, grade, daysAgo) => ({ cardId, templateId, grade, at: NOW - daysAgo * DAY });

// --- Canonical directions -----------------------------------------------------------
assert.deepEqual(engine.defaultDirections(TEMPLATES, DEFAULT).map((t) => t.id), ["c", "b"], "the topic's own pair");
assert.deepEqual([...engine.canonicalDirections(TEMPLATES, DEFAULT)], [["a", "c"], ["b", "b"], ["c", "c"]], "the duplicate reads as the topic's direction");
assert.deepEqual([...engine.canonicalDirections(TEMPLATES, "a")], [["a", "a"], ["b", "b"], ["c", "a"]], "whichever is the default is canonical");
assert.deepEqual(engine.canonicalDirectionIds(["a", "b"], TEMPLATES, DEFAULT), ["c", "b"], "a session asked for the duplicate runs in the canonical direction");
assert.deepEqual(engine.canonicalDirectionIds(["a", "c"], TEMPLATES, DEFAULT), ["c"], "two copies of one direction are one direction");
assert.equal(engine.directionSignature({ front: ["reading", "term"], back: ["meaning"] }), engine.directionSignature({ front: ["term", "reading"], back: ["meaning"] }), "field order does not make a new direction");
assert.notEqual(engine.directionSignature({ front: ["term", "reading"], back: ["meaning"] }), engine.directionSignature(A), "different fields are a different direction");

// --- History is read, not rewritten ---------------------------------------------------
const history = [ev("x", "a", "good", 5), ev("x", "b", "good", 4), ev("x", "c", "good", 3), ev("x", "b", "good", 2), ev("x", null, "good", 40)];
const reconciled = engine.reconcileGradeEvents(history, TEMPLATES, DEFAULT);
assert.equal(reconciled.length, history.length, "every review is kept, once");
assert.deepEqual(reconciled.map((e) => e.templateId), ["c", "b", "c", "b", null]);
assert.deepEqual(history.map((e) => e.templateId), ["a", "b", "c", "b", null], "the stored events are not modified");
assert.deepEqual(engine.reconcileGradeEvents(reconciled, TEMPLATES, DEFAULT), reconciled, "reading twice changes nothing");
assert.equal(engine.reconcileGradeEvents(null, TEMPLATES, DEFAULT), null);
const plain = [ev("x", "a", "good", 1)];
assert.equal(engine.reconcileGradeEvents(plain, [A, B], "a"), plain, "a topic without duplicates is untouched");

// --- Progress counts reviews made under the duplicate ---------------------------------
const pair = engine.defaultDirections(TEMPLATES, DEFAULT).map((t) => t.id);
const bars = (events) => progress.cardBarProgress(card("x", { a: { good: 1 }, b: { good: 1 } }), events, null, pair, NOW);
const underDuplicate = [ev("x", "a", "good", 5), ev("x", "b", "good", 4)];
assert.equal(bars(underDuplicate).bars, 0, "before: a success under the duplicate direction earned nothing");
assert.equal(bars(engine.reconcileGradeEvents(underDuplicate, TEMPLATES, DEFAULT)).bars, 1, "after: the completed pair earns its bar");
const withMiss = [ev("x", "c", "easy", 9), ev("x", "b", "easy", 8), ev("x", "a", "again", 3)];
assert.equal(bars(withMiss).bars, 4, "before: a miss under the duplicate direction was ignored");
assert.equal(bars(engine.reconcileGradeEvents(withMiss, TEMPLATES, DEFAULT)).bars, 3, "after: the miss counts");
// The same review is never counted twice: one success in each copy on the same day is one success.
const sameDay = [ev("x", "a", "good", 5), ev("x", "c", "good", 5), ev("x", "b", "good", 4)];
assert.equal(bars(engine.reconcileGradeEvents(sameDay, TEMPLATES, DEFAULT)).bars, 1, "no double counting");

// --- Stored per-direction counts follow --------------------------------------------------
const [merged] = engine.reconcileCardDirections([card("x", { a: { good: 2, revealed: 2 }, c: { good: 1, again: 1 }, b: { hard: 1 } })], TEMPLATES, DEFAULT);
assert.deepEqual(merged.stats.by_template, { c: { good: 3, revealed: 2, again: 1 }, b: { hard: 1 } });
assert.equal(merged.stats.good_count, 3, "card totals are unchanged");
const untouched = [card("y", { c: { good: 1 } })];
assert.equal(engine.reconcileCardDirections(untouched, TEMPLATES, DEFAULT)[0], untouched[0], "cards without duplicate counts are returned as they are");

// --- The launcher offers exactly what the Review window accepts ----------------------------
// Both now derive directions with defaultDirections and progress with packCardProgress; this is
// what each of them computes for a session started from the topic launcher.
function offered(spaced, c, events) {           // StudyModal
  const selected = engine.defaultDirections(TEMPLATES, DEFAULT).map((t) => t.id);
  const grades = engine.reconcileGradeEvents(events, TEMPLATES, DEFAULT).filter((e) => e.cardId === c.id);
  const old = states.assessState(states.directionEvidence(c, null, grades)).state;
  return progress.reviewEligibleForMode(progress.packCardProgress(spaced, c, grades, old, selected, NOW), grades, null, false, NOW, spaced ? selected.slice(0, 1) : selected);
}
function accepted(spaced, c, events, requested) { // CosmosWindow
  const active = engine.canonicalDirectionIds(requested, TEMPLATES, DEFAULT).slice(0, spaced ? 1 : undefined);
  const progressPair = engine.defaultDirections(TEMPLATES, DEFAULT).map((t) => t.id);
  const grades = engine.reconcileGradeEvents(events, TEMPLATES, DEFAULT).filter((e) => e.cardId === c.id);
  const old = states.assessState(states.directionEvidence(c, null, grades)).state;
  return progress.reviewEligibleForMode(progress.packCardProgress(spaced, c, grades, old, progressPair, NOW), grades, null, false, NOW, active);
}
const mastered = [9, 8, 7, 6].flatMap((d, i) => [ev("m", i % 2 ? "b" : "c", "easy", d)]).concat([ev("m", "c", "good", 5), ev("m", "b", "good", 4)]);
const cases = [
  ["never reviewed", card("n"), []],
  ["in progress under the duplicate", card("x", { a: { good: 1 } }), [ev("x", "a", "good", 3)]],
  ["mastered in the topic's pair", card("m", { c: { easy: 2, good: 1 }, b: { easy: 2, good: 1 } }), mastered],
  ["recalled today", card("t", { c: { good: 1 } }), [ev("t", "c", "good", 0)]],
];
for (const [label, c, events] of cases) {
  for (const requested of [["a", "b"], ["c", "b"]]) {
    assert.equal(offered(false, c, events), accepted(false, c, events, requested), `${label}: launcher and Review agree (session asked for ${requested})`);
  }
}
assert.equal(offered(false, cases[2][1], cases[2][2]), false, "a Mastered card is not offered for ordinary Review");
assert.equal(offered(false, cases[1][1], cases[1][2]), true);

// --- Applied topics: the knowledge curve decides, in the launcher too (R2) ------------------
const applied = card("r", { c: { good: 2 } });
const notDue = [ev("r", "c", "good", 3), ev("r", "c", "good", 2)];   // next due tomorrow
assert.equal(progress.reviewEligibleForMode(progress.cardBarProgress(applied, notDue, null, []), notDue, null, false, NOW, ["c"]), true, "before: language rules called it available");
assert.equal(offered(true, applied, notDue), false, "after: not offered before its due day");
assert.equal(offered(true, applied, notDue), accepted(true, applied, notDue, ["c", "b"]), "launcher and Review agree for Applied cards");
const due = [ev("r", "c", "good", 6), ev("r", "c", "good", 5)];
assert.equal(offered(true, applied, due), true, "offered once it is due");

// --- The screens use the shared functions --------------------------------------------------
const source = (file) => readFileSync(file, "utf8");
const launcher = source("src/components/StudyModal.tsx");
assert.match(launcher, /defaultDirections\(templates, defaultTemplateId\)/, "the launcher takes its directions from defaultDirections");
assert.match(launcher, /packCardProgress\(spaced, card, events, legacyState, pairedIds\)/, "the launcher judges progress like the Review window");
assert.match(launcher, /reconcileGradeEvents\(grades, setup\.templates, setup\.defaultTemplateId\)/);
assert.doesNotMatch(launcher, /directionPairs|cardBarProgress\(/, "the launcher has no direction or progress rule of its own");
const review = source("src/components/CosmosWindow.tsx");
assert.match(review, /reconcileGradeEvents\(loadedHistory, nextTemplates, setup\.defaultTemplateId\)/);
assert.match(review, /reconcileCardDirections\(loadedCards, nextTemplates, setup\.defaultTemplateId\)/);
assert.match(review, /canonicalDirectionIds\(config\.templateIds\.length/);
assert.match(source("src/components/PackView.tsx"), /setEvents\(reconcileGradeEvents\(history, setup\.templates, setup\.defaultTemplateId\)\)/);
assert.match(source("src/lib/reviewOverview.ts"), /reconcileGradeEvents\(history, setup\.templates, setup\.defaultTemplateId\)/);

console.log("Review direction and eligibility checks passed.");
