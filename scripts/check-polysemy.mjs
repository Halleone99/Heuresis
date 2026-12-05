// Behaviour of Polysemy's pure rules: cells, pasted rows, ordering, and stored data that is read back.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadTs } from "./lib/load-ts.mjs";

const {
  writeCell, readCell, isBlank, positionBetween, parsePastedRows, normaliseLayout, normaliseEntry, collectionEntries, entryLabel,
} = loadTs("src/lib/polysemy/model.ts");

const blank = () => normaliseEntry({ id: "e1", user_id: "u1", words: {}, fields: {} });

// One row is one meaning: words per language, a grammar note per word, the person's own columns, an optional sense.
let entry = blank();
assert.equal(isBlank(entry), true, "a new row is blank");
entry = writeCell(entry, "w:de", "widerlegen");
entry = writeCell(entry, "g:ru", "impf · pf опровергнуть");
entry = writeCell(entry, "w:ru", "опровергать");
entry = writeCell(entry, "f:col-1", "argument");
entry = writeCell(entry, "sense", "to prove false");
assert.equal(readCell(entry, "w:de"), "widerlegen");
assert.equal(readCell(entry, "g:ru"), "impf · pf опровергнуть", "a grammar note can be written before its word");
assert.equal(readCell(entry, "f:col-1"), "argument");
assert.equal(readCell(entry, "sense"), "to prove false");
assert.equal(isBlank(entry), false);

// Clearing a cell removes it instead of storing empty strings.
entry = writeCell(entry, "f:col-1", "  ");
assert.equal("col-1" in entry.fields, false, "an emptied column value is not stored");
let cleared = writeCell(writeCell(entry, "g:ru", ""), "w:ru", "");
assert.equal("ru" in cleared.words, false, "a language with no word and no note is removed");

// Chinese: the reading follows the word until the person writes their own.
const suggest = (text) => ({ "学习": "xué xí", "学": "xué" })[text] ?? "";
let zh = writeCell(blank(), "w:zh", "学习", suggest);
assert.equal(readCell(zh, "r:zh"), "xué xí", "pinyin is suggested");
zh = writeCell(zh, "r:zh", "xuéxí");
zh = writeCell(zh, "w:zh", "学", suggest);
assert.equal(readCell(zh, "r:zh"), "xuéxí", "a reading written by hand is kept");

// Writing a cell never changes the entry it was given (state stays predictable).
const before = blank();
writeCell(before, "w:en", "power");
assert.deepEqual(before.words, {}, "writeCell returns a new entry");

// Order: positions between neighbours, at either end, and in an empty collection.
assert.equal(positionBetween(null, null), 1024);
assert.equal(positionBetween(1024, null), 2048);
assert.equal(positionBetween(null, 1024), 0);
assert.equal(positionBetween(1024, 2048), 1536);
let low = 1024, high = 2048;
for (let index = 0; index < 40; index += 1) { const middle = positionBetween(low, high); assert.ok(middle > low && middle < high, "room for many insertions"); high = middle; }

// Pasting from a spreadsheet or ChatGPT: tab-separated rows, quoted cells, blank lines ignored.
assert.deepEqual(parsePastedRows("to claim\tbehaupten\tутверждать\r\nto refute\twiderlegen\tопровергать\n\n"),
  [["to claim", "behaupten", "утверждать"], ["to refute", "widerlegen", "опровергать"]]);
assert.deepEqual(parsePastedRows('"a, b"\t"he said ""yes"""\n'), [["a, b", 'he said "yes"']]);
assert.deepEqual(parsePastedRows("single"), [["single"]]);
assert.deepEqual(parsePastedRows(""), []);

// Stored layouts and entries are read defensively: unknown languages, duplicates and junk are dropped.
assert.deepEqual(normaliseLayout([{ lang: "de" }, { lang: "de" }, { lang: "xx" }, { column: "c1" }, { column: "" }, null, "de"]),
  [{ lang: "de" }, { column: "c1" }]);
const read = normaliseEntry({ id: "e2", user_id: "u", words: { de: { text: "Macht", grammar: "f" }, xx: { text: "?" }, ru: { text: "" } }, fields: { c: 3, d: "x" }, sense: null });
assert.deepEqual(read.words, { de: { text: "Macht", grammar: "f" } });
assert.deepEqual(read.fields, { d: "x" });
assert.equal(read.sense, "");

// A collection lists its own live entries in their arranged order.
const entries = new Map([["a", { ...blank(), id: "a" }], ["b", { ...blank(), id: "b" }]]);
const memberships = [
  { id: "m2", collection_id: "k", entry_id: "b", position: 1024 },
  { id: "m1", collection_id: "k", entry_id: "a", position: 2048 },
  { id: "m3", collection_id: "k", entry_id: "deleted", position: 10 },
  { id: "m4", collection_id: "other", entry_id: "a", position: 1 },
];
assert.deepEqual(collectionEntries("k", memberships, entries).map((row) => row.entry.id), ["b", "a"]);
assert.equal(entryLabel(writeCell(blank(), "w:ru", "сила"), ["en", "ru"]), "сила");

// Wiring: own section, own tables, in the PC backup, and the design preview is gone.
const app = readFileSync("src/App.tsx", "utf8");
assert.match(app, /import\("\.\/components\/polysemy\/PolysemySection"\)/, "Polysemy is loaded on first use");
assert.doesNotMatch(app, /PolysemyPreview|prototypes\/polysemy\.html/, "the static preview is no longer embedded");
assert.match(readFileSync("src/lib/localBackup.ts", "utf8"), /OPTIONAL_BACKUP_TABLES[^;]*"polysemy_entries"/, "Polysemy is in the PC backup");
const migration = readFileSync("supabase/migrations/20261203224554_polysemy.sql", "utf8");
for (const table of ["polysemy_collections", "polysemy_entries", "polysemy_memberships", "polysemy_columns"]) {
  assert.match(migration, new RegExp(`create table if not exists public\\.${table}`), `${table} is created`);
  assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`), `${table} is owner-only`);
}
assert.doesNotMatch(migration, /\b(drop table|alter table public\.(?!polysemy_)|delete from)\b/i, "the migration touches no other table");
const css = readFileSync("src/components/polysemy/polysemy.css", "utf8");
assert.doesNotMatch(css, /!important/, "Polysemy styles never use !important");
assert.doesNotMatch(css, /--c-(cinnabar|amber|indigo|sage)/, "no per-language colours");
// A row must not change height when a cell loses focus, or clicks aimed below it land on nothing.
assert.doesNotMatch(css, /:focus-within\s+\.py-sub/, "the grammar line's height is not tied to focus");
assert.match(readFileSync("src/components/polysemy/PolysemyTable.tsx", "utf8"), /pointerup[\s\S]*data-editing|data-editing[\s\S]*pointerup/, "the grammar line closes only after a press ends");

// Native to Heuresis: every surface comes from the application's palette (--ws-*). Polysemy never styles
// the document. Its three designs (designs.css) add only their own marks, each declared once as a --pyd-*
// token (ivory, brass, bordeaux and gilt): no other rule there carries a colour of its own.
const settingsCss = readFileSync("src/components/polysemy/settings.css", "utf8");
const designsCss = readFileSync("src/components/polysemy/designs.css", "utf8");
const section = readFileSync("src/components/polysemy/PolysemySection.tsx", "utf8");
const preferences = readFileSync("src/lib/polysemy/design.ts", "utf8");
for (const sheet of [css, settingsCss]) {
  assert.doesNotMatch(sheet, /#[0-9a-f]{3,8}\b|rgba?\(/i, "no hard-coded colours: the palette decides");
  assert.doesNotMatch(sheet, /--py-(paper|ink|accent|sheet|text|muted|rule)/, "no Polysemy palette tokens");
}
for (const sheet of [css, settingsCss, designsCss]) {
  assert.doesNotMatch(sheet, /html\[data-py|:root\[data-py/, "nothing applied to the whole document");
  assert.doesNotMatch(sheet, /!important/, "no !important");
}
const designDeclarations = designsCss.replace(/\/\*[\s\S]*?\*\//g, "").split(/[;{}]/).map((part) => part.trim()).filter(Boolean);
for (const declaration of designDeclarations) {
  if (/#[0-9a-f]{3,8}\b|rgba?\(/i.test(declaration)) assert.match(declaration, /^--pyd-[a-z-]+\s*:/, `a design colour outside its --pyd-* marks: ${declaration}`);
}
for (const id of ["library", "instrument", "athenaeum"]) {
  assert.match(designsCss, new RegExp(`\\.py-root\\[data-py-design="${id}"\\]`), `design ${id} is drawn`);
  assert.match(designsCss, new RegExp(`:root\\[data-theme="dark"\\] :is\\(\\.py-root, \\.pys-sample\\)\\[data-py-design="${id}"\\]`), `design ${id} has dark marks`);
}
assert.match(designsCss, /background: var\(--ws-surface\)|background: var\(--ws-raised\)/, "design surfaces are the palette's");
for (const [, selector, body] of designsCss.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  if (/\bth\b/.test(selector)) assert.doesNotMatch(body, /(^|;)\s*position\s*:/, `a design must not move header cells (they are sticky): ${selector.trim()}`);
}
assert.match(css, /var\(--ws-accent\)/, "the accent is the application's");
assert.doesNotMatch(section, /documentElement|dataset\.pyDesign/, "the section never styles the document");
assert.match(section, /data-py-design=\{design\}/, "the design is set on Polysemy's own root");
assert.doesNotMatch(readFileSync("src/components/polysemy/parts.tsx", "utf8"), /py-dialog/, "dialogs are the application's own");
for (const id of ["standard", "library", "instrument", "athenaeum"]) assert.match(preferences, new RegExp(`id: "${id}"`), `design ${id}`);
for (const id of ["library", "index", "workspace"]) assert.match(preferences, new RegExp(`id: "${id}"`), `collections layout ${id}`);
assert.match(preferences, /manuscript: "athenaeum", lexicon: "library"/, "earlier table styles carry over to the nearest design");
assert.match(preferences, /"standard", FORMER\)/, "Heuresis is the default design; anything unknown falls back to it");
assert.match(readFileSync("src/components/SettingsModal.tsx", "utf8"), /id: "polysemy", label: "Polysemy"/, "Settings has a Polysemy tab");
const table = readFileSync("src/components/polysemy/PolysemyTable.tsx", "utf8");
assert.match(table, /isComposing \|\| event\.keyCode === 229\) return;/, "keys belong to an input method while it composes");
assert.match(table, /event\.key === "ContextMenu"/, "the row menu opens from the keyboard");
assert.match(table, /event\.key === "Enter" && event\.shiftKey/, "Shift+Enter reaches the grammar and pinyin lines");

console.log("Polysemy checks passed.");
