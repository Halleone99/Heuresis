// Import: quoted cells that span lines (audit finding C2) and no second copy of an existing
// review direction (C5). Real sources, no duplicate of the logic.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadTs } from "./lib/load-ts.mjs";

const { parseDelimited, detectDelimiter } = loadTs("src/lib/importParse.ts");
const rows = (text) => parseDelimited(text).rows;

// --- C2: the parser -----------------------------------------------------------------
assert.deepEqual(parseDelimited('Term,Meaning,Example\n学习,to study,"我在学习。\n他也在学习。"\n工作,to work,x'), {
  headers: ["Term", "Meaning", "Example"],
  rows: [["学习", "to study", "我在学习。\n他也在学习。"], ["工作", "to work", "x"]],
}, "a quoted cell with a line break stays one cell of one card");
assert.deepEqual(rows('a,b\r\n"x\r\ny",2\r\n'), [["x\ny", "2"]], "Windows line endings inside and outside quotes");
assert.deepEqual(rows('Term,Meaning\nHund,"dog, hound"'), [["Hund", "dog, hound"]], "a comma inside quotes");
assert.deepEqual(rows('Term,Meaning\nsagen,"to say ""hello"""'), [["sagen", 'to say "hello"']], "doubled quotes");
assert.deepEqual(rows('Term,Meaning\nNagel,5" nail\nHund,dog'), [["Nagel", '5" nail'], ["Hund", "dog"]], "a quote in the middle of a cell is an ordinary character");
assert.deepEqual(rows('Term,Meaning\n"Hund,dog\nKatze,cat'), [["Hund,dog"], ["Katze", "cat"]], "an unclosed quote never swallows the following cards");
assert.deepEqual(rows('Term\tMeaning\nHund\tdog, hound'), [["Hund", "dog, hound"]], "tab separated");
assert.deepEqual(rows('Term;Meaning\nHund;dog'), [["Hund", "dog"]], "semicolon separated");
assert.deepEqual(rows('\uFEFFTerm,Meaning\n\n  \nHund , dog \n,\n'), [["Hund", "dog"]], "byte-order mark, blank lines, empty rows and padding");
assert.deepEqual(parseDelimited(""), { headers: [], rows: [] });
assert.deepEqual(parseDelimited("Term,Meaning"), { headers: ["Term", "Meaning"], rows: [] });
assert.equal(detectDelimiter("a\tb,c"), "\t"); assert.equal(detectDelimiter("a;b"), ";"); assert.equal(detectDelimiter("a;b,c"), ",");
assert.match(readFileSync("src/components/ImportModal.tsx", "utf8"), /parseDelimited\(text\)/, "the import dialog uses the tested parser");

// --- C5: an import reuses the direction the topic already has -----------------------
function backend({ templates, defaultTemplateId }) {
  const log = { inserted: [], defaultSetTo: undefined };
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: "u" } }, error: null }) },
    from(table) {
      const q = {
        select: () => q, eq: () => q, order: async () => ({ data: templates, error: null }),
        maybeSingle: async () => ({ data: { default_template_id: defaultTemplateId }, error: null }),
        insert(row) { log.inserted.push(row); return { select: () => ({ single: async () => ({ data: { id: "new" }, error: null }) }) }; },
        update(value) { if (table === "heuresis_packs") log.defaultSetTo = value.default_template_id; return { eq: async () => ({ error: null }) }; },
      };
      return q;
    },
  };
  return { log, save: loadTs("src/lib/importLayout.ts", { "./supabase": { supabase } }).saveImportStudyLayout };
}
const BUILT_IN = { id: "a", user_id: null, name: "Russian → English", front: ["term"], back: ["meaning"], details: [], sort_order: 0 };
const REVERSE = { id: "b", user_id: null, name: "English → Russian", front: ["meaning"], back: ["term"], details: [], sort_order: 1 };
const layout = { packId: "p", cardTypeId: "t", name: "Topic import", front: ["term"], back: ["meaning"], details: ["example"] };

let test = backend({ templates: [BUILT_IN, REVERSE], defaultTemplateId: "a" });
assert.equal(await test.save(layout), "a", "the existing direction is returned");
assert.deepEqual([test.log.inserted.length, test.log.defaultSetTo], [0, undefined], "same front and back, other details: nothing is added and the default is left alone");

test = backend({ templates: [BUILT_IN, REVERSE], defaultTemplateId: "b" });
assert.equal(await test.save(layout), "a");
assert.deepEqual([test.log.inserted.length, test.log.defaultSetTo], [0, "a"], "the existing equivalent direction becomes the default; no copy is created");

test = backend({ templates: [BUILT_IN, REVERSE], defaultTemplateId: "a" });
assert.equal(await test.save({ ...layout, front: ["term", "reading"] }), "new");
assert.deepEqual([test.log.inserted.length, test.log.defaultSetTo], [1, "new"], "a genuinely new direction is still created");

console.log("Import parser and layout checks passed.");
