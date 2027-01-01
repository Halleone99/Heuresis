// Saving a card must never drop data this client does not model (audit finding C1).
// Personal OS stores, for instance, `_stress_positions` as a list of numbers on a card's data.
// Both card editors save through updateCard, so the real function is exercised here.
import assert from "node:assert/strict";
import { loadTs } from "./lib/load-ts.mjs";

const stored = {
  term: "молоко", meaning: "milk", old_field: "kept from an earlier structure",
  _stress_positions: [5], _numbers: 3, _flag: true, _nested: { a: [1, { b: null }] }, _mixed: ["a", 1],
  _sorted_at: "2026-10-01T00:00:00Z", _workspace_blocks: ["{\"id\":\"1\",\"type\":\"note\",\"text\":\"x\"}"], _empty: null,
};
let written = null; let filter = null;
const query = (result) => {
  const q = { select: () => q, eq: (column, value) => { if (column === "updated_at") filter = value; return q; },
    single: async () => result, maybeSingle: async () => result, update: (value) => { written = value; return q; } };
  return q;
};
const supabase = { from: () => query({ data: { id: "c1", data: structuredClone(stored) }, error: null }), rpc: async () => ({ error: null }) };
const { updateCard } = loadTs("src/lib/heuresis.ts", { "./supabase": { supabase, NETWORK_ONLY_HEADER: "x" } });
const pack = { id: "p", cardType: { id: "t", name: "Vocabulary", field_schema: [
  { key: "term", label: "Term", role: "term", required: true }, { key: "meaning", label: "Meaning", role: "meaning" }, { key: "reading", label: "Reading", role: "reading" },
] } };

await updateCard(pack, "c1", { term: "молоко", meaning: "milk (drink)", reading: "" }, { note: "n", favourite: true, interest_rank: 4, expectedUpdatedAt: "2026-12-01T00:00:00Z" });
assert.ok(written, "the card was saved");
for (const key of ["_stress_positions", "_numbers", "_flag", "_nested", "_mixed", "_sorted_at", "_workspace_blocks", "_empty", "old_field"]) {
  assert.deepEqual(written.data[key], stored[key], `${key} survives an edit unchanged`);
}
assert.equal(written.data.meaning, "milk (drink)", "the edited field is saved");
assert.equal("reading" in written.data, false, "a visible field left empty is cleared");
assert.equal(filter, "2026-12-01T00:00:00Z", "the revision guard is still applied");

// Explicit edits of the structured knowledge and accepted answers still replace those keys only.
await updateCard(pack, "c1", { term: "молоко", meaning: "milk" }, { workspaceBlocks: ["{}"], acceptedAnswers: [" молоко ", ""] });
assert.deepEqual(written.data._workspace_blocks, ["{}"]);
assert.deepEqual(written.data._accepted_answers, ["молоко"]);
assert.deepEqual(written.data._stress_positions, [5]);

// A card whose stored data is not an object (damaged row) is saved from the visible fields alone.
const damaged = { from: () => query({ data: { id: "c1", data: null }, error: null }), rpc: async () => ({ error: null }) };
const second = loadTs("src/lib/heuresis.ts", { "./supabase": { supabase: damaged, NETWORK_ONLY_HEADER: "x" } });
await second.updateCard(pack, "c1", { term: "a", meaning: "b" }, {});
assert.deepEqual(written.data, { term: "a", meaning: "b" });

console.log("Card data preservation checks passed.");
