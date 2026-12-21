// Which offline changes wait for review, which are tried again, and what the learner is told.
import assert from "node:assert/strict";
import { loadTs } from "./lib/load-ts.mjs";

const { isPermanentRefusal, queuedRecordKeys, rejectionMessage } = loadTs("src/lib/offlineFetch.ts");
const at = (path) => `https://project.supabase.co/rest/v1/${path}`;
const keys = (path, body) => queuedRecordKeys({ url: at(path), body: body === undefined ? null : JSON.stringify(body) });

// A function call names the records it changes, so later changes to them wait with it and all others go ahead.
assert.deepEqual(keys("rpc/heuresis_patch_card_data", { p_card_id: "c1", p_patch: {} }), ["heuresis_cards:c1"]);
assert.deepEqual(keys("rpc/heuresis_set_card_tags", { p_card_id: "c1", p_tag_ids: ["t"] }), ["heuresis_cards:c1"]);
assert.deepEqual(keys("rpc/heuresis_learn_record_attempt_v2", { p_round_id: "r1", p_position: 2 }), ["heuresis_learn_rounds:r1"]);
assert.deepEqual(keys("rpc/heuresis_record_knowledge_recall", { p_record_id: "k1" }), ["knowledge_records:k1"]);
assert.deepEqual(keys("rpc/polysemy_create_entry", { p_entry: { id: "p1" } }), ["polysemy_entries:p1"]);
assert.deepEqual(keys("heuresis_cards?id=eq.c1", { note: "x" }), ["heuresis_cards:c1"]);
assert.deepEqual(keys("knowledge_records", [{ id: "a" }, { id: "b" }]), ["knowledge_records:a", "knowledge_records:b"]);
assert.deepEqual(keys("rpc/heuresis_reorder_collections", { p_ids: ["x"] }), []);

for (const status of [400, 403, 404, 406, 409, 422]) assert.equal(isPermanentRefusal(status), true, `HTTP ${status} is a refusal`);
for (const status of [401, 408, 425, 429, 500, 502, 503, 504]) assert.equal(isPermanentRefusal(status), false, `HTTP ${status} is tried again`);

const database = [
  [409, '{"code":"23503","message":"insert or update on table \\"heuresis_card_tags\\" violates foreign key constraint \\"heuresis_card_tags_tag_id_fkey\\""}'],
  [409, '{"code":"23505","message":"duplicate key value violates unique constraint \\"heuresis_tags_user_id_name_key\\""}'],
  [400, '{"code":"23514","message":"new row for relation \\"knowledge_practice_events\\" violates check constraint \\"knowledge_practice_events_source_check\\""}'],
  [404, '{"code":"PGRST202","message":"Could not find the function public.heuresis_patch_card_data in the schema cache"}'],
  [403, '{"code":"42501","message":"permission denied for table heuresis_cards"}'],
  [406, '{"code":"PGRST116","message":"JSON object requested, multiple (or no) rows returned"}'],
  [503, "<html>upstream connect error</html>"], [400, ""],
];
for (const [status, text] of database) {
  const message = rejectionMessage(status, text);
  assert.match(message, /^[A-Z].*\.$/, `a sentence for ${text}`);
  assert.doesNotMatch(message, /constraint|relation|schema|heuresis_|knowledge_|JSON|upstream|PGRST/i, `no database text for ${text}`);
}
assert.match(rejectionMessage(400, '{"code":"P0001","message":"Card unavailable"}'), /deleted on another device/);
console.log("Offline refusals: records, retries and wording are correct.");
