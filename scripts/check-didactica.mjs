// Didactica (lesson documents from templates, inside the Catalogue): the import format,
// the five built-in templates, the one-page sheet and its three looks, building documents, saved templates and export preferences.
// Browser behaviour (creation, editing, PDF) is covered by verification/tests/didactica.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadTs } from "./lib/load-ts.mjs";

const format = loadTs("src/lib/didactica/format.ts");
const templates = loadTs("src/lib/didactica/templates.ts");
const build = loadTs("src/lib/didactica/build.ts");
const prefs = loadTs("src/lib/didactica/exportPrefs.ts");
const model = loadTs("src/lib/catalogue/model.ts");
const fixture = (name) => readFileSync(`verification/fixtures/didactica/${name}.md`, "utf8");
const blocksOf = (article) => article.pages.flatMap((page) => page.blocks);
const headings = (article) => blocksOf(article).filter((block) => block.type === "heading" && block.level === "section").map((block) => block.text);
const USER = "11111111-1111-4111-8111-111111111111";

// ---------------------------------------------------------------- templates
assert.deepEqual(templates.DIDACTICA_TEMPLATES.map((t) => t.id), ["german-preparation", "german-synthesis", "chinese-preparation", "chinese-synthesis", "german-one-page"]);
assert.equal(templates.DEFAULT_TEMPLATE.id, "german-one-page", "a new document starts as a one-page sheet");
for (const template of templates.DIDACTICA_TEMPLATES) {
  assert.ok(template.sections.length >= 5, `${template.id} has its sections`);
  assert.equal(new Set(template.sections.map((s) => s.key)).size, template.sections.length, `${template.id}: section keys are unique`);
  for (const section of template.sections) if (section.kind === "table") assert.ok(section.columns?.length >= 2 && section.example?.length === section.columns.length, `${template.id}/${section.key}: table columns and example row`);
}
assert.deepEqual(templates.templateById("chinese-preparation").sections[0].columns, ["汉字", "Pinyin", "English"], "Chinese vocabulary has characters, pinyin and translation");
assert.equal(templates.knownSection("Wortschatz", templates.templateById("german-preparation")).key, "vocabulary", "headings are recognised in German as well");
assert.equal(templates.knownSection("生词", templates.templateById("chinese-synthesis")).key, "vocabulary", "and in Chinese");

// ---------------------------------------------------------------- import format
const prep = format.parseDidactica(fixture("german-preparation"));
assert.equal(prep.meta.title, "Über Umweltschutz sprechen", "header read from inside a ``` fence");
assert.equal(prep.meta.level, "B1.2");
assert.equal(prep.meta.reference, "B1.2 · Lektion 14");
assert.deepEqual(prep.sections.map((s) => s.heading), ["Topic and objectives", "Essential vocabulary", "Useful expressions", "Grammar", "Questions to prepare"]);
const grammar = prep.sections.find((s) => s.heading === "Grammar");
assert.deepEqual(grammar.parts.map((p) => p.added), [false, true], "an [!added] block is kept apart, in place");
assert.match(grammar.parts[0].markdown, /^## Begründen mit/, "### inside a section becomes the note format's subheading");
assert.match(grammar.parts[1].markdown, /^Tip: \*deshalb\*/);
assert.equal(grammar.parts[1].label, format.ADDED_LABEL);
const synthesis = format.parseDidactica(fixture("german-synthesis"));
assert.equal(synthesis.sections.at(-1).parts.at(-1).label, "Extra example", "a label after [!added] is kept");
const loose = format.parseDidactica("# Mein Titel\n\nEin Satz.\n\n## Wortschatz\n| a | b |\n| --- | --- |\n| c | d |");
assert.equal(loose.meta.title, "Mein Titel", "a top-level # heading is the title when there is no header");
assert.equal(loose.preamble, "Ein Satz.");
assert.ok(!format.looksStructured(format.parseDidactica("just some words")), "a stray paste is not mistaken for content");

// ---------------------------------------------------------------- building documents
const builtin = (id) => ({ kind: "builtin", template: templates.templateById(id) });
const empty = build.buildDidacticaArticle({ userId: USER, choice: builtin("german-preparation"), details: { ...build.EMPTY_DETAILS, title: "Lektion 15" }, content: null });
assert.equal(empty.article.title, "Lektion 15");
assert.deepEqual(headings(empty.article), ["Topic and objectives", "Essential vocabulary", "Useful expressions", "Grammar", "Questions to prepare", "Notes"], "an empty document has every section of the template");
assert.equal(empty.article.typography_preset, "archive");
assert.equal(empty.article.source_kind, "blank", "no database change: the existing source kinds are used");
assert.match(empty.article.source_label, /^Didactica · German · Lesson preparation/);
const emptyBlocks = blocksOf(empty.article);
assert.equal(emptyBlocks[0].kicker, "German · Lesson preparation");
const details = emptyBlocks.find((b) => b.type === "details");
assert.equal(details.items.find((i) => i.role === "source").value, "Lingoda", "German templates default to Lingoda");
assert.ok(emptyBlocks.some((b) => b.type === "text" && b.content.startsWith("{table:study}\n| Deutsch | English | Note |")), "an empty vocabulary table to fill in");
assert.ok(emptyBlocks.some((b) => b.type === "divider" && b.style === "lines" && b.lines === 7), "ruled writing space for notes");
// Round trip through the stored form.
assert.deepEqual(model.normalisePages(JSON.parse(JSON.stringify(empty.article.pages))), empty.article.pages, "the document survives saving and reloading unchanged");

const filled = build.buildDidacticaArticle({ userId: USER, choice: builtin("german-preparation"), details: build.EMPTY_DETAILS, content: prep });
assert.equal(filled.article.title, "Über Umweltschutz sprechen", "details come from the pasted header when the fields are empty");
assert.equal(filled.article.subtitle, "Talking about environmental protection");
assert.deepEqual(headings(filled.article), ["Topic and objectives", "Essential vocabulary", "Useful expressions", "Grammar", "Questions to prepare", "Notes"]);
const vocabulary = blocksOf(filled.article).find((b) => b.type === "text" && b.content.includes("die Umwelt"));
assert.match(vocabulary.content, /^\{table:study\}\n\| Deutsch \| English \| Note \|/, "vocabulary tables use the study style");
assert.equal((vocabulary.content.match(/\{table:study\}/g) ?? []).length, 1);
const added = blocksOf(filled.article).filter((b) => b.type === "text" && b.callout === "comment");
assert.equal(added.length, 1, "AI additions become one labelled comment block");
assert.equal(added[0].calloutLabel, format.ADDED_LABEL);
const filledDetails = blocksOf(filled.article).find((b) => b.type === "details");
assert.deepEqual(filledDetails.items.map((i) => i.value), ["B1.2", "16 December 2026", "Lingoda", "B1.2 · Lektion 14"]);
assert.ok(blocksOf(filled.article).some((b) => b.type === "divider" && b.style === "lines"), "the personal notes space stays");
// Every word of the source reaches the document (nothing dropped, nothing rewritten).
const words = (text) => (text.match(/[\p{L}\p{N}]{3,}/gu) ?? []);
const docText = blocksOf(filled.article).map((b) => [b.text, b.content, b.intro, ...(b.items ?? []).map((i) => i.value)].filter(Boolean).join(" ")).join(" ") + " " + filled.article.title + " " + filled.article.subtitle;
const sourceBody = fixture("german-preparation").replace(/^[\s\S]*?\n---\n[\s\S]*?\n---\n/, "").replace(/^##.*$/gm, "").replace(/\[!added\]|```/g, "");
for (const word of words(sourceBody)) assert.ok(docText.includes(word), `“${word}” from the source is in the document`);

// Sections without material are left out; unknown sections are added before the notes.
const partial = format.parseDidactica("## Vocabulary\n| Deutsch | English | Note |\n| --- | --- | --- |\n| der Baum (-¨e) | tree | |\n\n## Cultural note\nIn Germany …");
const partialDoc = build.buildDidacticaArticle({ userId: USER, choice: builtin("german-preparation"), details: build.EMPTY_DETAILS, content: partial });
assert.deepEqual(headings(partialDoc.article), ["Essential vocabulary", "Cultural note", "Notes"], "nothing is forced into empty sections");
assert.ok(partialDoc.notices.some((n) => n.includes("Left out")) && partialDoc.notices.some((n) => n.includes("Cultural note")), "and the person is told");

// Chinese: characters and pinyin are kept exactly.
const zh = build.buildDidacticaArticle({ userId: USER, choice: builtin("chinese-preparation"), details: build.EMPTY_DETAILS, content: format.parseDidactica(fixture("chinese-preparation")) });
const zhText = blocksOf(zh.article).map((b) => b.content ?? "").join("\n");
for (const sample of ["| 饭馆 | fànguǎn | restaurant |", "我要一碗米饭。 Wǒ yào yì wǎn mǐfàn.", "Fúwùyuán, qǐng gěi wǒ càidān."]) assert.ok(zhText.includes(sample), `kept: ${sample}`);
const revision = build.buildDidacticaArticle({ userId: USER, choice: builtin("chinese-synthesis"), details: build.EMPTY_DETAILS, content: format.parseDidactica(fixture("chinese-revision")) });
assert.deepEqual(headings(revision.article), ["Main concepts", "Selected vocabulary", "Grammatical constructions", "Practical sentences", "Important distinctions", "Revision", "Personal discoveries"]);

// ---------------------------------------------------------------- saved templates
const saved = build.templateFromArticle({ ...filled.article, id: "a", title: "Lingoda B1" }, USER, "collection-1");
assert.equal(saved.subject_id, "collection-1");
assert.equal(saved.title, "German · Lesson preparation — my template", "a template is named after its kind, not the lesson");
assert.deepEqual(headings(saved), headings(filled.article), "a template keeps the sections");
const savedText = blocksOf(saved).map((b) => b.content ?? "").join("\n");
assert.ok(!savedText.includes("Umwelt"), "but not the lesson's words");
assert.match(savedText, /\{table:study\}\n\| Deutsch \| English \| Note \|\n\| --- \| --- \| --- \|\n\|   \|/, "tables keep their columns with blank rows");
assert.equal(blocksOf(saved).find((b) => b.type === "details").items.find((i) => i.role === "source").value, "Lingoda", "the usual source is kept");
assert.ok(!blocksOf(saved).some((b) => b.type === "text" && b.callout === "comment"), "AI additions are not part of the template");
const described = build.describeSaved(saved);
assert.equal(described.sections.find((s) => s.heading === "Essential vocabulary").kind, "table");
assert.deepEqual(described.sections.find((s) => s.heading === "Essential vocabulary").columns, ["Deutsch", "English", "Note"]);
assert.equal(described.sections.find((s) => s.heading === "Notes").kind, "personal");
assert.match(build.assistantPrompt(described), /## Essential vocabulary\n\| Deutsch \| English \| Note \|/, "the prompt follows the saved template");
const fromSaved = build.buildDidacticaArticle({ userId: USER, choice: { kind: "saved", article: saved }, details: build.EMPTY_DETAILS, content: synthesisLike() });
function synthesisLike() { return format.parseDidactica("---\ntitle: Lektion 16\n---\n## Essential vocabulary\n| Deutsch | English | Note |\n| --- | --- | --- |\n| die Sonne | the sun | |"); }
assert.equal(fromSaved.article.title, "Lektion 16");
assert.ok(blocksOf(fromSaved.article).every((b) => !blocksOf(saved).some((s) => s.id === b.id)), "a document made from a template never shares block ids with it");

// ---------------------------------------------------------------- prompt
const prompt = build.assistantPrompt(templates.templateById("chinese-synthesis"), { level: "HSK 2" });
assert.match(prompt, /level: HSK 2/);
assert.match(prompt, /tone marks/);
assert.match(prompt, /> \[!added\]/);
assert.match(prompt, /Do not write “Personal discoveries”/, "personal sections are never written by an assistant");
assert.doesNotMatch(prompt, /^## Personal discoveries/m);

// ---------------------------------------------------------------- export preferences
const off = prefs.applyExportPrefs(filled.article, { logo: false, date: false, source: false, pageNumbers: true, printFriendly: true });
const offDetails = blocksOf(off).find((b) => b.type === "details");
assert.deepEqual(offDetails.items.map((i) => i.role), ["level"], "date, source and lesson can be left out of the PDF");
assert.equal(offDetails.mark, false);
assert.equal(offDetails.tone, "mono");
assert.equal(off.colour_preset, "white");
assert.equal(off.page_numbers, false, "no page number on a single page");
assert.equal(blocksOf(filled.article).find((b) => b.type === "details").items.length, 4, "the document itself is unchanged");

// ---------------------------------------------------------------- model
const lines = model.normaliseBlock({ id: "x", type: "divider", style: "lines", lines: 99 });
assert.equal(lines.lines, 30, "ruled lines are bounded");
assert.equal(model.normaliseBlock({ id: "x", type: "divider", style: "rule", lines: 4 }).lines, undefined);
const detailsBlock = model.normaliseBlock({ id: "d", type: "details", items: [{ role: "nonsense", label: "X", value: "Y" }], mark: false, tone: "loud" });
assert.deepEqual(detailsBlock, { id: "d", type: "details", items: [{ role: "other", label: "X", value: "Y" }], mark: false });
assert.equal(model.blockText({ type: "details", items: [{ value: "B1.2" }, { value: "Lingoda" }] }), "B1.2 Lingoda", "details are searchable");

// ---------------------------------------------------------------- older and newer versions
// A block type from a later version is kept exactly and written back unchanged.
const future = { id: "f1", type: "flashcards", deck: "B1", cards: [1, 2], spaceBefore: "small" };
const futurePages = model.normalisePages([{ id: "p1", blocks: [{ id: "t1", type: "text", content: "x" }, future] }]);
assert.equal(futurePages[0].blocks[1].type, "unknown", "an unknown block type is kept, not dropped");
assert.deepEqual(model.serialisePages(futurePages)[0].blocks[1], future, "and stored again exactly as it was");
assert.equal(model.normaliseBlock({ id: "x" }), null, "a block without a type is still dropped (malformed)");
assert.equal(model.blockText(futurePages[0].blocks[1]), "", "an unknown block has no searchable text");
// The format mark: 1 for ordinary articles, 2 with Didactica blocks; never kept in memory.
assert.equal(model.serialisePages(model.normalisePages([{ id: "p", blocks: [{ id: "t", type: "text", content: "a" }] }]))[0].format, 1, "an ordinary article is marked format 1");
assert.equal(model.serialisePages(filled.article.pages)[0].format, 2, "a Didactica document is marked format 2");
assert.equal(model.serialisePages(filled.article.pages).slice(1).every((page) => !("format" in page)), true, "only the first page carries the mark");
assert.equal("format" in model.normalisePages(model.serialisePages(filled.article.pages))[0], false, "the mark is not part of the edited article");
assert.equal(model.isStudyArticle({ ...filled.article, pages: filled.article.pages.map((page) => ({ ...page, blocks: page.blocks.filter((b) => b.type !== "details") })) }), true, "a Didactica document keeps its look without the Details line");
const store = readFileSync("src/lib/catalogue/store.ts", "utf8");
assert.match(store, /pages: serialisePages\(article\.pages\)/, "created articles are stored through serialisePages");
assert.match(store, /changed\.pages = serialisePages\(/, "saved pages are stored through serialisePages");
const guard = readFileSync("supabase/migrations/20261213180000_catalogue_keep_newer_blocks.sql", "utf8");
assert.match(guard, /to_regclass\('public\.catalogue_articles'\) is null/, "the guard migration is safe without the Catalogue");
assert.match(guard, /before update of pages on public\.catalogue_articles/, "it watches only changes of pages");
assert.match(guard, /create or replace function[\s\S]*drop trigger if exists/, "it can be applied twice");
assert.doesNotMatch(guard, /\b(alter table|drop table|delete from|update public)\b/i, "it changes no table and no row");
assert.match(guard, /\$\[\*\]\.format/, "a save is recognised as format-aware by the mark on its pages");
const designer = readFileSync("src/components/catalogue/ArticleDesigner.tsx", "utf8");
assert.match(designer, /draftLosesBlocks\(draft, initial\)/, "a device draft from an older version is never applied over newer blocks");

// ---------------------------------------------------------------- integration
const create = readFileSync("src/components/catalogue/CreateArticleDialog.tsx", "utf8");
assert.match(create, /Didactica template/, "New article offers the Didactica templates");
const page = readFileSync("src/components/catalogue/ArticlePage.tsx", "utf8");
assert.match(page, /case "details"/);
assert.match(readFileSync("src/lib/catalogue/pdf/export.ts", "utf8"), /ap-vector/, "the PDF draws the mark as vectors");
assert.match(readFileSync("src/components/HeuresisMark.tsx", "utf8"), /HEURESIS_MARK_GLYPH/, "one epsilon artwork for the app and the documents");
for (const file of ["src/lib/didactica/format.ts", "src/lib/didactica/build.ts", "src/lib/didactica/templates.ts", "src/lib/didactica/exportPrefs.ts", "src/components/catalogue/DidacticaCreate.tsx"]) {
  const text = readFileSync(file, "utf8");
  assert.doesNotMatch(text, /from\(["']/, `${file} reaches the database only through the Catalogue store`);
  assert.doesNotMatch(text, /fetch\(|https?:\/\/(?!www\.w3)/, `${file} calls no external service`);
}

// ---------------------------------------------------------------- shared Catalogue fixes made for Didactica
const stage = readFileSync("src/components/catalogue/stage.tsx", "utf8");
assert.match(stage, /closest\("tr"\)[\s\S]{0,200}const block = row \?\?/, "a table row is one unit when a text is divided across pages");
assert.match(readFileSync("src/lib/catalogue/textFlow.ts", "utf8"), /repeatedHeader/, "a repeated table header is dropped when the parts join again");
assert.match(readFileSync("src/lib/catalogue/pdf/export.ts", "utf8"), /subset: !latinExtended/, "Latin Extended fonts are embedded whole, so pinyin tone marks print");

console.log("Didactica checks passed.");

// ---------------------------------------------------------------- one-page sheets: Clear, Professional, Literature
{
  const sheet = loadTs("src/lib/didactica/sheet.ts");
  const { SAMPLE_LESSON } = loadTs("src/lib/didactica/sample.ts");
  const content = format.parseDidactica(fixture("german-one-page"));
  const onePage = builtin("german-one-page");
  const make = (look, from = content) => build.buildDidacticaArticle({ userId: USER, choice: onePage, details: build.EMPTY_DETAILS, content: from, look });
  const textsOf = (article) => blocksOf(article).map((b) => b.content ?? b.text ?? "");

  // The same content in every look; the look is kept with the document.
  const [clear, professional, literature] = ["clear", "professional", "literature"].map((look) => make(look).article);
  assert.deepEqual([clear, professional, literature].map((a) => model.sheetLook(a)), ["clear", "professional", "literature"]);
  assert.deepEqual(textsOf(clear), textsOf(literature), "a look changes nothing in the text");
  assert.deepEqual(textsOf(clear), textsOf(professional));
  assert.deepEqual(headings(clear), ["Kurz gesagt", "Stadt oder Land?", "Wortschatz", "Grammatik", "Redewendung", "Später ergänzt"], "the lesson's own heading for its key points; grammar only because the lesson has it");
  assert.deepEqual(headings(make("clear", format.parseDidactica(SAMPLE_LESSON)).article), ["Kurz gesagt", "Warum Serien?", "Wortschatz", "Redewendung", "Später ergänzt"]);
  assert.deepEqual(model.normalisePages(JSON.parse(JSON.stringify(model.serialisePages(literature.pages)))), literature.pages, "the sheet survives saving and reloading, with its look");
  assert.equal(model.serialisePages(literature.pages)[0].format, 2);
  assert.equal(model.sheetLook(filled.article), null, "other Didactica documents have no look");
  assert.equal(model.normaliseBlock({ id: "d", type: "details", items: [], look: "baroque" }).look, undefined, "an unknown look is not kept");

  // Whatever punctuation the assistant chose, the looks get one form. No word changes.
  const points = blocksOf(clear)[5].content;
  assert.equal(points, "- **Arbeit** In der Stadt gibt es mehr Stellen.\n- **Verkehr** Man braucht kein Auto.\n- **Miete** Wohnungen sind teuer und klein.\n- **Natur** Auf dem Land ist es ruhig und grün.");
  assert.equal(blocksOf(clear).find((b) => b.content?.includes("Decke")).content.split("\n")[0], "**jemandem fällt die Decke auf den Kopf**", "the idiom stands on its own line");
  const sheetText = `${clear.title} ${clear.subtitle} ${textsOf(clear).join(" ")} ${blocksOf(clear).flatMap((b) => b.items ?? []).map((i) => i.value).join(" ")}`;
  for (const word of words(fixture("german-one-page").replace(/^[\s\S]*?\n---\n[\s\S]*?\n---\n/, "").replace(/^##.*$/gm, "").replace(/```/g, ""))) assert.ok(sheetText.includes(word), `“${word}” from the lesson is on the sheet`);
  // Key points without the agreed heading are recognised by their form, and stay in their place.
  const free = make("clear", format.parseDidactica("## Wortschatz\n| Deutsch | English |\n| --- | --- |\n| ruhig | quiet |\n\n## Warum umziehen?\n- **Arbeit** Es gibt Stellen.\n- **Familie** Sie wohnt dort.\n\n## Kurz gesagt\nEin Satz."));
  assert.deepEqual(headings(free.article), ["Kurz gesagt", "Warum umziehen?", "Wortschatz", "Später ergänzt"]);
  assert.deepEqual(free.notices.filter((n) => n.includes("not in the template")), []);

  // The plan of the page: every block has a place; nothing is hidden without being recognised.
  for (const [look, article] of [["clear", clear], ["professional", professional], ["literature", literature]]) {
    const blocks = blocksOf(article);
    const plan = sheet.planSheet(blocks, look, { last: true });
    assert.equal(plan.places.size, blocks.length, `${look}: every block has a place`);
    assert.ok(plan.open, `${look}: the space for later takes the rest of the page`);
    const hidden = blocks.filter((b) => plan.places.get(b.id).hidden).map((b) => b.text);
    assert.deepEqual(hidden, look === "clear" ? [] : ["Kurz gesagt", "Stadt oder Land?", "Redewendung"]);
    assert.equal(plan.places.get(blocks.at(-1).id).row, plan.rows, `${look}: the space for later is last`);
    const rowsUsed = blocks.map((b) => { const p = plan.places.get(b.id); return `${p.row}:${p.column}`; });
    assert.equal(new Set(rowsUsed).size, rowsUsed.length, `${look}: no two blocks share a place`);
  }
  // A section added by hand is always shown, with its heading.
  const extra = [...blocksOf(literature)]; extra.splice(-2, 0, { ...model.newBlock("heading"), text: "Kultur" }, { ...model.newBlock("text"), content: "In Berlin …" });
  assert.equal(sheet.planSheet(extra, "literature", { last: true }).places.get(extra.at(-4).id).hidden, false);
  assert.equal(sheet.leadCapitals("Serien sind heute beliebter als Filme."), "Serien sind heute beliebter".length);
  assert.equal(sheet.leadCapitals("Heute, am Montag, regnet es."), "Heute".length, "small capitals stop at a comma");
  assert.ok(sheet.isBlankText(blocksOf(make("clear").article).at(-1).content) && !sheet.isBlankText("| a | b |\n| --- | --- |\n| c | d |"));

  // Changing the look; a look lost by an older build is found again from the label.
  assert.equal(model.sheetLook(model.withSheetLook(clear, "literature")), "literature");
  const stripped = { ...literature, pages: literature.pages.map((page) => ({ ...page, blocks: page.blocks.map((b) => { const { look: _look, ...rest } = b; return rest; }) })) };
  assert.equal(model.sheetLook(stripped), "literature", "an older build cannot turn a sheet into another document");
  const without = { ...literature, pages: literature.pages.map((page) => ({ ...page, blocks: page.blocks.filter((b) => b.type !== "details") })) };
  assert.equal(model.sheetLook(model.withSheetLook(without, "clear")), "clear", "also after the details line was deleted");

  // Empty sheet, saved template, prompt.
  const blank = build.buildDidacticaArticle({ userId: USER, choice: onePage, details: build.EMPTY_DETAILS, content: null, look: "professional" }).article;
  assert.deepEqual(headings(blank), ["Kurz gesagt", "Das Wichtigste", "Wortschatz", "Redewendung", "Später ergänzt"]);
  const own = build.templateFromArticle({ ...literature, id: "s" }, USER, "collection-1");
  assert.equal(own.title, "German · One page · Literature — my template");
  assert.deepEqual(headings(own), ["Kurz gesagt", "Das Wichtigste", "Wortschatz", "Grammatik", "Redewendung", "Später ergänzt"], "the lesson's own heading is not part of the template");
  assert.ok(!textsOf(own).join(" ").includes("Miete"));
  const again = build.buildDidacticaArticle({ userId: USER, choice: { kind: "saved", article: own }, details: build.EMPTY_DETAILS, content });
  assert.equal(model.sheetLook(again.article), "literature", "a saved template keeps its look");
  assert.deepEqual(headings(again.article), headings(literature));
  const ask = build.assistantPrompt(templates.templateById("german-one-page"));
  assert.match(ask, /^template: german-one-page$/m);
  assert.match(ask, /^## Das Wichtigste: </m);
  assert.match(ask, /Everything must fit on ONE A4 page/);
  assert.doesNotMatch(ask, /^## Später ergänzt/m);
  assert.match(ask, /“Später ergänzt” is mine: write it only if I give you words I chose myself/, "the person's own words have their place");
  assert.match(ask, /^date: <the date of the lesson in German/m, "a one-page sheet has the date of the lesson");
  assert.doesNotMatch(ask, /^reference:/m, "no lesson code is asked for");

  // The standard sheet of 2 January 2027: Literature, the logo, no lesson code, own words in the space for later.
  assert.equal(model.DEFAULT_SHEET_LOOK, "literature");
  const lesson = format.parseDidactica(fixture("german-one-page-own-words"));
  assert.ok(lesson.meta.reference, "the fixture has a lesson code");
  const own2 = make("literature", lesson);
  const line = blocksOf(own2.article).find((b) => b.type === "details");
  assert.equal(line.mark, true, "the Heuresis logo is on the sheet");
  assert.deepEqual(line.items.map((item) => [item.role, item.value]), [["source", "Lingoda"], ["level", "B1 Lesen"], ["date", "2. Januar 2027"]], "where it comes from, and when; no lesson code");
  assert.deepEqual(headings(own2.article), ["Kurz gesagt", "Wortschatz", "Grammatik", "Redewendung", "Weitere Redewendungen", "Später ergänzt"]);
  assert.deepEqual(own2.notices.filter((n) => n.includes("not in the template")), [], "further idioms belong to the template");
  const places = sheet.planSheet(blocksOf(own2.article), "literature", { last: true });
  const classOf = (text) => places.places.get(blocksOf(own2.article).find((b) => b.content?.includes(text)).id).className;
  assert.match(classOf("to set off"), /\bdsh-words dsh-idioms\b/);
  assert.match(classOf("circumstances"), /\bdsh-later\b.*\bdsh-words\b/, "the chosen words are in the space for later");
  assert.ok(places.open && !classOf("circumstances").includes("dsh-idioms"));
  // German is not pinyin: "ü" alone once turned a summary into pinyin, without its small capitals.
  const { pinyinSegments } = loadTs("src/lib/noteFormat.ts");
  for (const text of ["Nach ihren Prüfungen geht sie nach Wien", "für Mädchen", "die Lüge, natürlich", "eine Brücke über den Fluss"]) assert.ok(pinyinSegments(text).every((part) => !part.pinyin), `“${text}” is German`);
  for (const text of ["nǐ hǎo", "lǜ chá", "nü", "lü xing", "Wǒmen yīnggāi"]) assert.ok(pinyinSegments(text).some((part) => part.pinyin), `“${text}” is pinyin`);
  console.log("One-page sheets: all checks passed.");
}
