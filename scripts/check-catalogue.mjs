// Catalogue (editorial studio) checks: the separation from the Notebook, the data model,
// conversion, framing, licensed image search parsing, the migration and the backup.
// Browser behaviour (designer, reader, PDF) is covered by verification/tests/catalogue.mjs.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadTs } from "./lib/load-ts.mjs";

const read = (path) => readFileSync(path, "utf8");
const filesIn = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? filesIn(join(dir, entry.name)) : [join(dir, entry.name)]);

// ---------------------------------------------------------------- structure and separation
const app = read("src/App.tsx");
assert.match(app, /label: "Catalogue"/, "the section keeps its name");
assert.match(app, /lazy(?:Section)?\(\(\) => import\("\.\/components\/catalogue\/CatalogueSection"\)\)/, "the Catalogue is its own lazily loaded section");
assert.match(app, /section === "reference"[\s\S]{0,200}<CatalogueSection/, "the Catalogue section renders the new studio");
for (const removed of [
  "src/components/workspace/ReferenceLibrary.tsx", "src/components/workspace/ReferenceView.tsx",
  "src/components/workspace/knowledge-catalogue.css", "src/components/workspace/reference-library.css",
  "src/lib/referenceChapters.ts",
]) assert.ok(!existsSync(removed), `the old Notebook-mirroring catalogue is removed: ${removed}`);
const sources = filesIn("src").filter((file) => /\.(tsx?|css)$/.test(file));
for (const file of sources) {
  const text = read(file);
  assert.doesNotMatch(text, /ReferenceLibrary|referenceChapters|knowledge-catalogue\.css|lit-reference-/, `${file} must not use the old catalogue`);
}
const notebook = read("src/components/workspace/NotebookView.tsx");
assert.doesNotMatch(notebook, /referenceOnly|onExitReference|category !== "reference"/, "Reference notes are ordinary Notebook notes again");
assert.doesNotMatch(read("src/components/workspace/NotebookSidebarTree.tsx"), /category !== "reference"/);

// Catalogue code may read the Notebook (to copy a note) but never writes Notebook tables.
// Docs (saved files) lives in this module and owns exactly one table whose name starts
// with heuresis_. It is allowed by name only, after proving it belongs to Docs: created
// by the Docs migration, with no link to Notebook or Study rows, and used by no
// Notebook or Study code. Every other knowledge_, heuresis_ and capital_ table stays
// off-limits to Catalogue code. The backup reads every table of the account, Docs included.
const BACKUP_FILE = join("src", "lib", "localBackup.ts");
const DOCS_OWNED_TABLES = new Map([["heuresis_document_folders", "20261203223000_document_titles_and_folders.sql"]]);
const migrationNames = readdirSync("supabase/migrations");
const catalogueFiles = [...filesIn("src/components/catalogue"), ...filesIn("src/lib/catalogue")].filter((file) => /\.tsx?$/.test(file));
for (const [table, migrationName] of DOCS_OWNED_TABLES) {
  const creators = migrationNames.filter((name) => new RegExp(`create table (if not exists )?public\\.${table}\\b`).test(read(join("supabase/migrations", name))));
  assert.deepEqual(creators, [migrationName], `${table} is created only by the Docs migration`);
  const definition = read(join("supabase/migrations", migrationName)).match(new RegExp(`create table public\\.${table} \\(([\\s\\S]*?)\\);`))?.[1] ?? "";
  assert.ok(definition, `${table} has a readable definition`);
  assert.doesNotMatch(definition, /references public\.(knowledge_|heuresis_|capital_)/, `${table} keeps no link to Notebook or Study rows`);
  for (const file of sources.filter((path) => /\.tsx?$/.test(path) && !catalogueFiles.includes(path) && path !== BACKUP_FILE)) {
    assert.doesNotMatch(read(file), new RegExp(`["']${table}["']`), `${table} belongs to Docs, not to ${file}`);
  }
}
for (const file of catalogueFiles) {
  const text = read(file);
  for (const [, table] of text.matchAll(/from\(["']((?:knowledge_|heuresis_|capital_)\w*)/g)) {
    assert.ok(DOCS_OWNED_TABLES.has(table), `${file} must not touch Notebook or Study tables (${table})`);
  }
  assert.doesNotMatch(text, /workspace\.(save|update|remove|delete|move|add|create|archive)\w*\(/, `${file} must not change Notebook records`);
  assert.doesNotMatch(text, /heuresis-card-media/, `${file} must not use the flashcard image bucket`);
}
const create = read("src/components/catalogue/CreateArticleDialog.tsx");
assert.match(create, /source_kind: "notebook", source_note_id: entry\.id/, "a converted note remembers where it came from");
assert.match(create, /The note itself is unchanged/, "the person is told the note is untouched");
assert.doesNotMatch(create + read("src/lib/catalogue/docx.ts") + read("src/lib/catalogue/convert.ts") + read("src/lib/catalogue/compositions.ts"), /status:\s*"published"|published_at:/, "new, converted and imported articles are never published automatically");
const designer = read("src/components/catalogue/ArticleDesigner.tsx");
for (const file of ["ArticleDesigner.tsx", "ArticleReader.tsx", "CatalogueLibrary.tsx", "VolumeView.tsx"].map((name) => read(`src/components/catalogue/${name}`))) {
  assert.doesNotMatch(file, /status === "(?:published|draft)"|>Publish/, "drafts and published articles are treated alike");
}
assert.match(designer, /<ArticleReader articleId=\{article\.id\} preview=\{\{ article,/, "Preview shows the designer's own copy, not the last saved one");

// ---------------------------------------------------------------- migration
const migrations = readdirSync("supabase/migrations").filter((name) => name.includes("catalogue_publications"));
assert.equal(migrations.length, 1, "one Catalogue migration");
const migration = read(join("supabase/migrations", migrations[0]));
for (const table of ["catalogue_subjects", "catalogue_volumes", "catalogue_articles"]) {
  assert.match(migration, new RegExp(`create table if not exists public\\.${table}`), `${table} is created idempotently`);
  assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`), `${table} has row level security`);
}
assert.doesNotMatch(migration, /\b(drop table|truncate|delete from)\b[^;]*knowledge_/i, "the migration leaves Notebook tables alone");
assert.doesNotMatch(migration, /references public\.knowledge_records/i, "articles keep no foreign key to Notebook notes (copies, not links)");
assert.match(migration, /heuresis-catalogue-media/, "a separate private image bucket");
assert.match(migration, /storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/, "images are confined to the owner's folder");

// ---------------------------------------------------------------- backup
const backup = read("src/lib/localBackup.ts");
assert.match(backup, /OPTIONAL_BACKUP_TABLES = \["catalogue_subjects", "catalogue_volumes", "catalogue_articles"[,\]]/, "Catalogue tables are in the PC backup");
assert.match(backup, /absent_optional_tables/, "a server without the migration still backs up everything else");
assert.match(read("src-tauri/src/local_backup.rs"), /"heuresis-catalogue-media"/, "the native backup accepts Catalogue images");

// ---------------------------------------------------------------- model
const model = loadTs("src/lib/catalogue/model.ts");
{
  const toc = model.newBlock("contents");
  const heading = { ...model.newBlock("heading"), text: "Building an engine" };
  const blank = model.newBlock("heading");
  const sub = { ...model.newBlock("heading"), level: "subheading", text: "Case study" };
  const body = { ...model.newBlock("text"), content: "Ordinary paragraph\n## Externalisation\nMore text" };
  const opening = { ...model.newBlock("heading"), level: "opening", text: "Opening title" };
  const pages = [model.newPage([toc, opening]), model.newPage([heading, blank, body, sub])];
  assert.deepEqual(model.articleContents(pages).map(({ title, page, level }) => [title, page, level]), [
    ["Building an engine", 2, 0], ["Externalisation", 2, 1], ["Case study", 2, 1],
  ]);
  assert.equal(model.articleContents([pages[1], pages[0]], 4)[0].page, 5, "contents use current order and export folio offset");
  for (const style of ["classical", "editorial", "minimal"]) {
    const restored = model.normalisePages([{ id: "p", blocks: [{ ...toc, title: "Table des matières", style }] }])[0].blocks[0];
    assert.equal(restored.style, style);
    assert.equal(restored.title, "Table des matières");
  }
  assert.equal(model.normalisePages([{ id: "p", blocks: [{ ...toc, style: "invalid" }] }])[0].blocks[0].style, "classical");
}

const article = model.blankArticle("user-1", { title: "Essay" });
assert.equal(article.status, "draft", "new articles are drafts");
assert.equal(article.typography_preset, "classical");
assert.equal(article.colour_preset, "warm");
assert.equal(article.pages.length, 1);
assert.equal(article.pages[0].blocks[0].type, "heading");
assert.equal(Math.round(model.PAGE_WIDTH_PX), 794, "A4 width at 96 dpi");
assert.equal(Math.round(model.PAGE_HEIGHT_PX), 1123, "A4 height at 96 dpi");
assert.equal(Math.round(model.PAGE_WIDTH_PT), 595, "A4 width in points");
assert.equal(Math.round(model.PAGE_HEIGHT_PT), 842, "A4 height in points");
assert.deepEqual(model.COLOUR_PRESETS.map((preset) => [preset.id, preset.paper, preset.ink, preset.accent]), [
  ["warm", "#F5F0E7", "#3B2C24", "#A47D58"], ["white", "#FFFFFF", "#252321", "#D8D6D2"], ["dark", "#211D1B", "#F0E8DD", "#B59670"],
], "the three colour presets from the specification");
assert.deepEqual(model.TYPOGRAPHY_PRESETS.map((preset) => preset.label), ["Classical", "Literary", "Modern Archive"]);

let pages = model.insertPage(article.pages, 1);
pages = model.duplicatePage(pages, pages[1].id);
assert.equal(pages.length, 3);
assert.notEqual(pages[2].id, pages[1].id, "a duplicate gets new identities");
pages = model.movePage(pages, pages[2].id, 0);
pages = model.deletePage(pages, pages[0].id);
assert.equal(pages.length, 2);
const text = { ...model.newBlock("text"), content: "One two three" };
pages = model.insertBlock(pages, pages[1].id, 0, text);
assert.equal(model.findBlock(pages, text.id).pageIndex, 1);
const flow = await loadTs("src/lib/catalogue/textFlow.ts");
pages = flow.moveBlockToPage(pages, text.id, -1);
assert.equal(model.findBlock(pages, text.id).pageIndex, 0, "a block moves to the previous page");
pages = model.updateBlock(pages, text.id, { columns: 2 });
assert.equal(model.findBlock(pages, text.id).block.columns, 2);
assert.equal(model.wordCount({ ...article, pages }), 3);
pages = model.removeBlock(pages, text.id);
assert.equal(model.findBlock(pages, text.id), null);
{
  // Pages that flow: the marks, and what happens to a text that is divided over two pages.
  const part = (id, content, more = {}) => ({ ...model.newBlock("text"), id, content, ...more });
  const divided = () => [
    { id: "p1", blocks: [part("a", "Oben."), part("t", "Der Satz beginnt hier")] },
    { id: "p2", flow: true, blocks: [part("t2", "und endet dort.\nNoch ein Absatz.", { continued: true, seam: " " }), part("z", "Danach.")] },
    { id: "p3", blocks: [part("k", "Kapitel zwei.")] },
  ];
  const texts = (list) => list.map((page) => page.blocks.map((block) => block.content));
  const whole = "Der Satz beginnt hier und endet dort.\nNoch ein Absatz.";
  const kept = model.normalisePages(JSON.parse(JSON.stringify(model.serialisePages(divided()))));
  assert.deepEqual(kept.map((page) => page.flow), [undefined, true, undefined], "the mark of an added page is stored");
  assert.equal(kept[1].blocks[0].seam, " ", "and what stood at the division");
  assert.deepEqual([1, 2].map((index) => model.continuesPage(divided(), index)), [true, false], "only an added page continues the one before it");
  assert.deepEqual(texts(flow.moveBlock(divided(), "z", -1)), [["Oben."], ["Danach."], ["Kapitel zwei."]].map((item, index) => index === 0 ? ["Oben.", "Danach.", whole] : index === 1 ? [] : item), "a block passes a divided text as one");
  assert.deepEqual(texts(flow.moveBlock(divided(), "t2", -1)), [[whole, "Oben."], ["Danach."], ["Kapitel zwei."]], "and the text moves whole");
  assert.equal(flow.canMoveBlock(divided(), "z", 1), false, "a page made on purpose is a border");
  const put = (pages, pageId, index) => flow.keepContinuations(divided(), model.insertBlock(pages, pageId, index, part("new", "Neu.")));
  assert.deepEqual(texts(put(divided(), "p1", 2)), [["Oben.", whole, "Neu."], ["Danach."], ["Kapitel zwei."]], "what is put in at the division stands below the text");
  const without = flow.keepContinuations(divided(), model.removeBlock(divided(), "t"));
  assert.equal(without[1].blocks[0].continued, undefined, "a text whose beginning was deleted stands on its own");
  const swapped = flow.keepContinuations(divided(), model.movePage(divided(), "p3", 1));
  assert.deepEqual(swapped.map((page) => [page.id, page.flow]), [["p1", undefined], ["p3", undefined], ["p2", undefined]], "a page put in between ends the connection");
  assert.equal(swapped[0].blocks[1].content, whole, "without tearing the text");
  assert.equal(flow.joinContent("| A | B |\n| --- | --- |\n| 1 | 2 |", { content: "| A | B |\n| --- | --- |\n| 3 | 4 |", continued: "paragraph", seam: "" }), "| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |", "a table that goes on has one heading");
  assert.equal(flow.joinContent("| A | B |\n| --- | --- |\n| 1 | 2 |", { content: "| A | B |\n| --- | --- |\n| 3 | 4 |", continued: "paragraph", seam: "\n\n" }).split("| A | B |").length, 3, "two tables with the same heading stay two");
  assert.equal(flow.joinContent("**Ein fetter**", { content: "**Satz** endet", continued: true, seam: " " }), "**Ein fetter Satz** endet", "bold words divided by a page are one run again");
  assert.deepEqual(flow.divideInline("Ein **fetter Satz** endet", 13), ["Ein **fetter** ", "**Satz** endet"]);
}
{
  // Search: titles first, any spelling of an apostrophe or a hyphen, the words in any order.
  const search = await loadTs("src/lib/catalogue/search.ts");
  const made = (title, words, more = {}) => ({ ...article, id: title, title, subtitle: "", author: "", updated_at: "2026-12-01T00:00:00Z", pages: words.map((content, index) => ({ id: `${title}${index}`, blocks: [{ ...model.newBlock("text"), id: `${title}-${index}`, content }] })), ...more });
  const all = [
    made("Ethos", ["Offert le 23 juillet.", "Mon **Carnet** de pensées et notions."], { updated_at: "2026-12-20T00:00:00Z" }),
    made("Carnet de pensées — 2023", ["Rien."]), made("Thomas’ Sprachlogik", ["Wann, wenn, als oder ob? Die Straße."]),
    made("Trade law", ["Safeguards.", "To impose an anti-dumping duty, the authority investigates."]), made("中文", ["以前 和 以后"]),
  ];
  const found = (query, shelf) => search.searchCatalogue(all, query, shelf).map((hit) => hit.article.title);
  assert.deepEqual(found("carnet"), ["Carnet de pensées — 2023", "Ethos"], "a title comes before a text, however recent");
  for (const query of ["Thomas' Sprachlogik", "thomas’ sprachlogik", "sprachlogik thomas", "Thomas Sprachlogik!"]) assert.deepEqual(found(query), ["Thomas’ Sprachlogik"], query);
  for (const query of ["anti dumping", "Anti-Dumping", "antidumping", "duty anti-dumping"]) assert.deepEqual(found(query), ["Trade law"], query);
  assert.deepEqual([found("pensees"), found("strasse"), found("以后")], [["Carnet de pensées — 2023", "Ethos"], ["Thomas’ Sprachlogik"], ["中文"]], "accents, ß and Chinese");
  assert.deepEqual([found("’ - !"), found("dumping carnet")], [[], []], "signs alone find nothing, and every word must be there");
  assert.deepEqual(found("apica", (item) => item.title === "中文" ? "Apica › Languages" : ""), ["中文"], "the shelf counts as well");
  const { place } = search.searchCatalogue(all, "anti dumping")[0];
  assert.deepEqual([place.page, place.blockId, place.before, place.match], [1, "Trade law-1", "To impose an ", "anti-dumping"], "the sentence and its place");
}
{
  // Text over several blocks: copied, deleted and joined; paragraphs that become headings and back.
  const edit = await loadTs("src/lib/catalogue/editBlocks.ts");
  const part = (id, content, more = {}) => ({ ...model.newBlock("text"), id, content, ...more });
  const title = (id, text, level = "section") => ({ ...model.newBlock("heading"), id, text, level });
  const pages = () => [
    { id: "p1", blocks: [title("o", "", "opening"), part("a", "Eins **zwei drei** vier.\n- Punkt"), title("h", "Mitte"), part("b", "Fünf sechs")] },
    { id: "p2", flow: true, blocks: [part("b2", "sieben acht.\nEnde.", { continued: true, seam: " " })] }, { id: "p3", blocks: [title("i", "Drei"), part("c", "Letzter.")] },
  ];
  const texts = (list) => list.map((page) => page.blocks.map((block) => block.content ?? block.text));
  assert.deepEqual(edit.divideText("Eins **zwei drei** vier.\n- Punkt", 12), ["Eins **zwei** ", "**drei** vier.\n- Punkt"], "bold is closed and opened again");
  assert.deepEqual(edit.divideText("a\n- Punkt zwei", 10), ["a\n- Punkt ", "zwei"], "the rest of an item is no item");
  assert.deepEqual(edit.divideText("| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |", 40), ["| A | B |\n| --- | --- |\n| 1 | 2 |", "| A | B |\n| --- | --- |\n| 3 | 4 |"], "both parts of a table have its heading");
  assert.deepEqual(edit.copySpan(pages(), { blockId: "a", offset: 12 }, { blockId: "b2", offset: 6 }).map((block) => block.content ?? block.text), ["**drei** vier.\n- Punkt", "Mitte", "Fünf sechs sieben"], "a text divided over pages is copied as one");
  const cut = edit.deleteSpan(pages(), { blockId: "a", offset: 5 }, { blockId: "b", offset: 5 });
  assert.deepEqual([texts(cut.pages), cut.place], [[["", "Eins sechs sieben acht.\nEnde."], ["Drei", "Letzter."]], { blockId: "a", offset: 5 }], "what is left is one text, with its part on the next page");
  assert.deepEqual(texts(edit.deleteSpan(pages(), { blockId: "h", offset: 2 }, { blockId: "c", offset: 4 }).pages), [["", "Eins **zwei drei** vier.\n- Punkt", "Mi"], ["ter."]]);
  assert.deepEqual(texts(edit.deleteSpan(pages(), { blockId: "o", offset: null }, { blockId: "c", offset: 8 }).pages), [["", ""]], "everything but the title");
  const split = { before: "Davor.", lines: "- Der **neue** Teil", after: "Danach." };
  const turned = edit.turnInto([{ id: "p", blocks: [part("t", "Davor.\n- Der **neue** Teil\nDanach.")] }], "t", "heading", split);
  assert.deepEqual(texts(turned.pages), [["Davor.", "Der neue Teil", "Danach."]]);
  assert.deepEqual(texts(edit.turnInto(turned.pages, turned.place.blockId, "text").pages), [["Davor.\nDer neue Teil\nDanach."]]);
  const literal = edit.turnInto([{ id: "p", blocks: [title("h", "# 5 *Sterne* {u}")] }], "h", "text").pages[0].blocks[0].content;
  assert.equal(model.plainText(literal), "# 5 *Sterne* {u}", "a heading's signs stay what they are");
  const html = edit.blocksToClipboard(edit.copySpan(pages(), { blockId: "a", offset: 0 }, { blockId: "h", offset: 5 }), "<p>x</p>");
  assert.deepEqual(edit.blocksFromClipboard(html).map((block) => block.type), ["text", "heading"]);
  assert.deepEqual([edit.blocksFromClipboard("<p>x</p>"), edit.blocksFromClipboard('<div data-heuresis-blocks="AAAA">')], [null, null], "anything else is not a copy of blocks");
  // Dates are not list items; numbered lists still are.
  const format = await loadTs("src/lib/noteFormat.ts");
  const kinds = (value) => format.parseBlocks(value, true).map((block) => block.type);
  assert.deepEqual([kinds("13. Dezember 2026"), kinds("3. März 2026 war kalt"), kinds("13. Dezember"), kinds("1. eins\n2. zwei"), kinds("12. Dezember 2026\n13. Dezember 2026")], [["p"], ["p"], ["ol"], ["ol"], ["p", "p"]]);
  assert.deepEqual(["13. Dezember 2026", "13. Punkt"].map(format.protectLine), ["13. Dezember 2026", "13\\. Punkt"], "and a date is stored as it is written");
}
{
  // The contents stand in page order; a planned entry without a page stays behind the one it followed.
  const heading = (id, text) => ({ ...model.newBlock("heading"), id, text });
  const page = (...blocks) => model.newPage(blocks);
  const outline = [["b", "Zwei"], ["x", "Geplant"], ["c", "Drei"]].map(([key, title]) => ({ key, title, level: 0 }));
  const block = { ...model.newBlock("contents"), outline };
  assert.deepEqual(model.contentsEntries([page(block), page(heading("a", "Eins")), page(heading("b", "Zwei")), page(heading("c", "Drei"))], block).map((entry) => [entry.title, entry.page, entry.number]),
    [["Eins", 2, 1], ["Zwei", 3, 2], ["Geplant", null, 3], ["Drei", 4, 4]]);
}
assert.equal(model.roman(4), "IV");
assert.equal(model.roman(14), "XIV");
assert.equal(model.stableJson({ b: 1, a: { d: [1, { f: 1, e: 2 }], c: undefined } }), model.stableJson({ a: { d: [1, { e: 2, f: 1 }] }, b: 1 }), "diffs ignore key order (jsonb reorders keys)");
const stored = model.normaliseArticle({ ...article, pages: [{ id: "p", blocks: [{ id: "x", type: "unknown" }, { id: "t", type: "text", content: "Hi" }] }], published_at: "2026-10-30 09:00:00+01" });
assert.equal(stored.pages[0].blocks.length, 1, "unknown block types are dropped when reading");
assert.equal(stored.published_at, "2026-10-30T08:00:00.000Z", "timestamps are normalised so saves compare equal");
assert.throws(() => model.validateArticle({ ...article, pages: Array.from({ length: 401 }, () => model.newPage()) }), /pages/i, "the page limit is enforced before saving");

// ---------------------------------------------------------------- conversion (copies, never rewrites)
const convert = loadTs("src/lib/catalogue/convert.ts");
const report = { skippedHandwriting: 0 };
const note = "# Essay\nFirst paragraph with **bold** and [[Linked note]].\n\n# The battle\nText.\n> Alea iacta est.\n> — Caesar\n\n---\n> [!example]\n> A **formatted** example.\n>\n> With two paragraphs.\n> [!RULE]\n> A rule.\n> [!comment]\n> A comment.\nBack to the article.\n";
const { blocks, subtitle } = convert.noteToBlocks("Essay", "A subtitle", note, report);
assert.equal(subtitle, "A subtitle");
assert.deepEqual(blocks.map((block) => block.type), ["heading", "text", "heading", "text", "quote", "divider", "text", "text", "text", "text"]);
assert.equal(blocks[0].level, "opening", "the article opens with its title block");
assert.equal(blocks[1].content, "First paragraph with **bold** and Linked note.", "words are copied exactly; wiki links become plain text");
assert.equal(blocks[2].text, "The battle");
assert.deepEqual([blocks[4].text, blocks[4].attribution], ["Alea iacta est.", "Caesar"]);
assert.deepEqual(blocks.slice(6).map(({ callout, content }) => [callout, content]), [
  ["example", "A **formatted** example.\n\nWith two paragraphs."],
  ["rule", "A rule."],
  ["comment", "A comment."],
  [undefined, "Back to the article."],
]);
assert.deepEqual(model.normaliseBlock(blocks[6]), blocks[6], "a callout style survives loading from storage");
assert.equal(model.normaliseBlock({ ...blocks[6], callout: "other" }).callout, undefined);

// ---------------------------------------------------------------- page layouts and the illustrated arrangement
const compositions = loadTs("src/lib/catalogue/compositions.ts");
const essay = (sections) => sections.map((count, index) => `# Part ${index + 1}\n` + Array.from({ length: count }, (_, n) => `Paragraph ${n + 1} ${"word ".repeat(85).trim()}.`).join("\n")).join("\n");
const wordsOf = (blocks) => blocks.filter((block) => block.type === "text" || block.type === "image-text").map((block) => block.content).join(" ").split(/\s+/).filter(Boolean).length;
const converted = convert.noteToBlocks("Essay", "", essay([3, 3, 3, 2])).blocks;
const arranged = compositions.illustratedLayout(converted);
assert.equal(arranged.cover.type, "cover");
assert.equal(wordsOf(arranged.body), wordsOf(converted), "the illustrated arrangement keeps every word");
const frames = arranged.body.filter((block) => block.type === "image" || block.type === "image-text");
assert.ok(frames.length >= 1 && frames.length <= 3 && frames.every((block) => block.image === null && block.frame), "it adds one to three empty frames with a proposed proportion, never a picture");
assert.equal(arranged.frames, frames.length + 1, "the count includes the cover");
assert.ok(arranged.body.find((block) => block.type === "text").dropCap, "the first text gets a drop initial");
assert.equal(model.emptyPictureFrames({ pages: [{ blocks: [arranged.cover, ...arranged.body] }] }), arranged.frames, "empty frames are counted before publishing");
const short = compositions.illustratedLayout(convert.noteToBlocks("Short", "", "Only a few words here.").blocks);
assert.equal(short.frames, 1, "a short note gets only the cover frame");
const layouts = compositions.PAGE_KINDS.flatMap((kind) => kind.layouts);
assert.equal(compositions.PAGE_KINDS.length, 4, "four kinds of page");
assert.equal(layouts.length, 8, "with eight layouts between them");
for (const item of layouts) {
  const blocks = compositions.compositionBlocks(item.id);
  assert.ok(blocks.length && blocks.every((block) => !("image" in block) || block.image === null), `${item.label} starts without a picture`);
}
assert.equal(model.pageHasContent({ blocks: compositions.compositionBlocks("picture-text") }), false, "an untouched layout page can be deleted without a question");
assert.equal(model.pageHasContent({ blocks: [{ ...model.newBlock("text"), content: "Words" }] }), true);

// ---------------------------------------------------------------- adding: seven blocks, then their versions
const adding = loadTs("src/lib/catalogue/adding.ts");
const names = (query) => adding.findBlocks(query).map((item) => item.label);
assert.deepEqual(names(""), ["Text", "Heading", "Picture", "Table", "Quotation", "Note", "Divider"], "the menu offers seven blocks");
for (const [typed, found] of [["table", "Table"], ["sub", "Subheading"], ["regle", "Rule"], ["Règle", "Rule"], ["zitat", "Quotation"], ["image", "Picture"], ["contents", "Table of contents"], ["caption", "Caption and source"], ["details", "Details"], ["cover", "Cover page"], ["note", "Example"]]) {
  assert.equal(names(typed)[0], found, `"/${typed}" finds ${found}`);
}
assert.deepEqual(names("xyz"), []);
const every = (block) => adding.blockVersions(block)?.options.map((option) => option.label) ?? null;
assert.deepEqual(every({ ...model.newBlock("text"), callout: "example" }), ["Example", "Rule", "Comment", "Correction", "Tip"]);
assert.deepEqual(every(model.newBlock("heading")), ["Large", "Small"]);
assert.deepEqual(every(model.newBlock("image")), ["Full width", "Beside text"]);
assert.deepEqual(every(model.newBlock("divider")), ["Ornament", "Line", "Space", "Writing lines"]);
for (const block of [model.newBlock("text"), model.newBlock("quote"), model.newBlock("details"), model.openingBlock()]) assert.equal(every(block), null, `${block.type} has one version`);
{
  // Nothing written or chosen is lost when the version changes.
  const beside = { ...model.newBlock("image-text"), image: { path: "u/i.png" }, caption: "The Rhine", content: "Words beside it." };
  const [picture, below] = adding.blockInVersion(beside, "image");
  assert.deepEqual([picture.id, picture.type, picture.image.path, picture.caption, below.type, below.content], [beside.id, "image", "u/i.png", "The Rhine", "text", "Words beside it."]);
  assert.equal(adding.blockInVersion({ ...beside, content: "" }, "image").length, 1, "no empty text is left behind");
  const [note] = adding.blockInVersion({ ...model.newBlock("text"), callout: "example", calloutLabel: "Own label", content: "Kept." }, "rule");
  assert.deepEqual([note.callout, note.content, "calloutLabel" in note], ["rule", "Kept.", false]);
  const [lines] = adding.blockInVersion(model.newBlock("divider"), "lines");
  assert.equal(lines.lines, model.LINES_RANGE.default);
  assert.equal("lines" in adding.blockInVersion(lines, "rule")[0], false);
  const page = model.newPage(compositions.compositionBlocks("text"));
  assert.equal(adding.pageVersions(page, "text").options.length, 3);
  assert.equal(adding.pageInVersion(page, "section").id, page.id);
  const empty = [page, model.newPage([model.newBlock("contents")])];
  assert.equal("outline" in model.deletePage(empty, page.id)[0].blocks[0], false, "a contents page without entries is stored as it was, so the article counts as saved");
  assert.equal(adding.pageVersions({ ...page, blocks: [{ ...page.blocks[0], content: "Written" }] }, "text"), null, "a page with words keeps its layout");
}

// ---------------------------------------------------------------- non-destructive framing
const { frameGeometry, focalFromFramePoint } = loadTs("src/lib/catalogue/crop.ts");
const image = { path: "u/i.png", width: 2000, height: 1000, mime: "image/png", alt: "", aspect: "1:1", fit: "fill", zoom: 1, focalX: 0.5, focalY: 0.5, attribution: null };
assert.deepEqual(frameGeometry(image), { frameAspect: 1, left: -50, top: 0, width: 200, height: 100 }, "fill centres a wide picture in a square");
assert.equal(frameGeometry({ ...image, focalX: 0 }).left, 0, "the focal point is kept inside the frame");
assert.equal(frameGeometry({ ...image, focalX: 1 }).left, -100);
assert.deepEqual(frameGeometry({ ...image, fit: "fit" }), { frameAspect: 1, left: 0, top: 25, width: 100, height: 50 }, "fit shows the whole picture");
assert.equal(frameGeometry({ ...image, zoom: 2 }).width, 400, "zoom magnifies");
assert.deepEqual(focalFromFramePoint(image, 0.5, 0.5), { focalX: 0.5, focalY: 0.5 });

// ---------------------------------------------------------------- licensed image search
// Node has no DOMParser; this stand-in only strips tags (the browser suite uses the real one).
globalThis.DOMParser ??= class { parseFromString(html) { return { body: { textContent: html.replace(/<[^>]*>/g, "") } }; } };
const commons = loadTs("src/lib/catalogue/wikimedia.ts");
const results = commons.parseCommonsResponse({ query: { pages: [
  { title: "File:A.jpg", index: 2, imageinfo: [{ url: "https://upload.wikimedia.org/a.jpg", thumburl: "https://upload.wikimedia.org/t.jpg", width: 800, height: 600, mime: "image/jpeg", descriptionurl: "https://commons.wikimedia.org/wiki/File:A.jpg",
    extmetadata: { Artist: { value: "<a href='x'>Ann</a>" }, LicenseShortName: { value: "CC BY 4.0" }, LicenseUrl: { value: "https://creativecommons.org/licenses/by/4.0" } } }] },
  { title: "File:NoLicence.jpg", index: 1, imageinfo: [{ url: "https://upload.wikimedia.org/b.jpg", width: 800, height: 600, mime: "image/jpeg", extmetadata: {} }] },
  { title: "File:Sound.ogg", index: 3, imageinfo: [{ url: "https://upload.wikimedia.org/c.ogg", width: 0, height: 0, mime: "audio/ogg", extmetadata: { LicenseShortName: { value: "CC0" } } }] },
] } });
assert.equal(results.length, 1, "results without a licence, and non-images, are never offered");
assert.equal(results[0].attribution.author, "Ann", "HTML in metadata becomes plain text");
assert.equal(commons.attributionLine(results[0].attribution), "Ann · CC BY 4.0 · Wikimedia Commons");
assert.match(read("src/lib/catalogue/wikimedia.ts"), /commons\.wikimedia\.org\/w\/api\.php/, "a real provider is used");

// ---------------------------------------------------------------- page geometry, fonts, files
const presets = loadTs("src/lib/catalogue/presets.ts");
for (const preset of ["classical", "literary", "archive"]) {
  const size = presets.contentSize(preset);
  assert.ok(size.width >= 150 && size.width <= 175 && size.height >= 235 && size.height <= 260, `${preset} leaves 18–30 mm margins on A4 (${size.width} × ${size.height} mm)`);
}
const { parseUnicodeRanges } = loadTs("src/lib/catalogue/pdf/woff.ts");
assert.deepEqual(parseUnicodeRanges("U+0000-00FF, U+0131, U+4E??"), [[0, 255], [0x131, 0x131], [0x4e00, 0x4eff]]);
const { safeFileName } = loadTs("src/lib/catalogue/save.ts", { "../platform": { isAndroidRuntime: () => false } });
assert.equal(safeFileName('Battle: "Teutoburg" / AD 9'), "Battle Teutoburg AD 9.pdf");
const manifest = read("src/lib/catalogue/pdf/fontManifest.generated.ts");
for (const family of ["EB Garamond", "Cormorant Garamond", "Libre Caslon Display", "Noto Serif", "Inter", "Heuresis Catalogue SC"])
  assert.match(manifest, new RegExp(`family: "${family}"`), `${family} can be embedded in PDFs`);

console.log("Catalogue checks passed.");

// Page names and custom callout labels must survive the page JSON round-trip.
{
  const page = model.newPage([{ ...model.newBlock("text"), callout: "rule", calloutLabel: "First principle" }]);
  const restored = model.normalisePages([{ ...page, name: "My page" }])[0];
  assert.equal(model.pageNavigationName(restored), "My page");
  assert.equal(restored.blocks[0].calloutLabel, "First principle");
  assert.equal(model.pageNavigationName(model.newPage([{ ...model.newBlock("contents"), title: "Table des matières" }])), "Table des matières");
  assert.equal(model.clonePageWithNewIds(restored).name, "My page");
}

// Page removal keeps the contents plan, without phantom page numbers.
{
  const toc = model.newBlock("contents");
  const a = { ...model.newBlock("heading"), text: "First chapter" };
  const b = { ...model.newBlock("heading"), text: "Second chapter" };
  const pages = [model.newPage([toc]), model.newPage([a]), model.newPage([b])];
  const remaining = model.deletePage(pages, pages[1].id);
  const restored = model.normalisePages(remaining);
  const contents = restored[0].blocks[0];
  assert.deepEqual(model.contentsEntries(restored, contents).map(e => [e.title,e.page]), [["First chapter",null],["Second chapter",2]]);
  const newChapter = { ...model.newBlock("heading"), text: "First chapter" };
  const reattached = model.insertPage(restored, 1, model.newPage([newChapter]));
  assert.deepEqual(model.contentsEntries(reattached, contents).map(e => [e.title,e.page]), [["First chapter",2],["Second chapter",3]]);
  const emptied = model.deletePagesPreservingContents(pages, new Set(pages.map(p => p.id)));
  assert.equal(emptied.length,1);
  assert.equal(emptied[0].blocks[0].type,"contents");
  assert.deepEqual(model.contentsEntries(emptied, emptied[0].blocks[0]).map(e => e.page),[null,null]);
}
