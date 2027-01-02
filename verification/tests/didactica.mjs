// Didactica — lesson documents from templates in the Catalogue, end to end in the browser
// against the local PostgreSQL + PostgREST harness (see verification/README.md).
//   node tests/didactica.mjs              (all scenarios)
//   node tests/didactica.mjs chinese      (scenarios whose name contains "chinese")
// Screenshots and exported PDFs: screenshots/didactica/. PDF checks use poppler when installed.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { check, launch, signIn, sql } from "./lib.mjs";

const here = fileURLToPath(new URL("..", import.meta.url));
const SHOTS = `${here}screenshots/didactica`;
mkdirSync(SHOTS, { recursive: true });
const only = process.argv[2] ?? "";
const PDF_TOOLS = spawnSync("pdftotext", ["-v"]).status === 0;
const PHONE = { width: 412, height: 915 };
const fixture = (name) => readFileSync(`${here}fixtures/didactica/${name}.md`, "utf8");

function restore() {
  execFileSync("./db.sh", ["restore", "heuresis_showcase"], { cwd: here, stdio: "ignore" });
  rmSync(`${here}storage`, { recursive: true, force: true });
}
const shot = (page, name, options = {}) => page.screenshot({ path: `${SHOTS}/${name}.png`, ...options });
async function articles() {
  return JSON.parse(await sql(`select coalesce(json_agg(a order by created_at), '[]') from (select a.id, a.title, a.subtitle, a.source_kind, a.source_label, a.typography_preset, a.colour_preset, a.page_numbers, a.pages, s.name as collection, a.created_at from catalogue_articles a left join catalogue_subjects s on s.id = a.subject_id where a.deleted_at is null) a`));
}
const blocksOf = (article) => article.pages.flatMap((page) => page.blocks);
const sections = (article) => blocksOf(article).filter((block) => block.type === "heading" && block.level === "section").map((block) => block.text);

async function openCatalogue(page) {
  await page.click('.hw-sections button:has-text("Catalogue")');
  await page.mouse.move(1000, 600);
  await page.waitForSelector(".ct-library", { timeout: 20000 });
}
async function openDidactica(page) {
  await page.click('button.ct-create:has-text("New article")');
  await page.click('.ct-choice:has-text("Didactica template")');
  await page.waitForSelector(".dd-create");
}
async function pickTemplate(page, language, name) {
  await page.getByRole("radio", { name: language, exact: true }).check();
  await page.getByRole("radio", { name, exact: true }).check();
}
async function waitSaved(page) {
  await page.waitForFunction(() => document.querySelector(".ct-save")?.textContent === "Saved", null, { timeout: 20000 });
}
async function createFromPaste(page, { language, template, file, shotName }) {
  if (!(await page.locator(".dd-create").count())) await openDidactica(page);
  await pickTemplate(page, language, template);
  await page.fill(".dd-input", fixture(file));
  await page.waitForSelector(".dd-recognised");
  if (shotName) await shot(page, shotName);
  await page.click(".dd-create-button");
  await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
  await waitSaved(page);
  await page.waitForTimeout(600);
}
async function exportPdf(page, name, { setPrefs, prefsShot } = {}) {
  await page.locator('.ct-bar-button:has-text("Export PDF")').click();
  await page.waitForSelector(".dd-export");
  if (setPrefs) for (const [label, on] of setPrefs) {
    const box = page.locator(".dd-export-options label", { hasText: label }).locator("input");
    if ((await box.isChecked()) !== on) await box.click();
  }
  await page.waitForTimeout(500);
  if (prefsShot) await shot(page, prefsShot);
  const download = page.waitForEvent("download", { timeout: 120000 }).catch((error) => error);
  await page.locator(".ws-dialog-actions button", { hasText: "Export PDF" }).click();
  const file = await download;
  if (file instanceof Error) throw new Error(`no PDF: ${(await page.locator(".ws-dialog").last().innerText()).slice(0, 300)}`);
  const path = `${SHOTS}/${name}.pdf`;
  await file.saveAs(path);
  await page.waitForSelector(".ct-export-result");
  await page.locator(".ws-dialog-actions button", { hasText: "Done" }).click();
  if (PDF_TOOLS) execFileSync("pdftoppm", ["-png", "-r", "110", path, `${SHOTS}/${name}-page`]);
  return path;
}
const pdfText = (path) => (PDF_TOOLS ? execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" }) : "");
/** The text in the order it was written into the PDF: a cell stays together when its words wrap. */
const pdfWritten = (path) => (PDF_TOOLS ? execFileSync("pdftotext", ["-raw", path, "-"], { encoding: "utf8" }) : "");
const pdfPages = (path) => (PDF_TOOLS ? Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [path], { encoding: "utf8" }))?.[1] ?? 0) : 0);
const pdfFonts = (path) => (PDF_TOOLS ? execFileSync("pdffonts", [path], { encoding: "utf8" }) : "");
const squash = (text) => text.replace(/\s+/g, "");
/** Labels set in spaced capitals: some pdftotext versions read the letter spacing as gaps, and
 * the text layer may hold the CSS capitals or the typed case. Every letter must be there, in order. */
const spacedIn = (text, phrase) => squash(text).toLowerCase().includes(squash(phrase).toLowerCase());
const countSpaced = (text, word) => (squash(text).toLowerCase().match(new RegExp(squash(word).toLowerCase(), "g")) ?? []).length;

// ---------------------------------------------------------------- older builds
const USER = "11111111-1111-4111-8111-111111111111";
const API = process.env.HEURESIS_API ?? "http://localhost:54321";
const OLD_URL = process.env.HEURESIS_OLD_URL ?? ""; // a build from before Didactica (e.g. main), for the real-client check
async function token() {
  const response = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json", apikey: "local" }, body: JSON.stringify({ email: "thomas@example.test", password: "heuresis" }) });
  return (await response.json()).access_token;
}
/** What a build from before Didactica does to the pages when it opens an article: its normalisation. */
function asOlderBuild(pages) {
  return pages.map((page) => ({ id: page.id, ...(page.name ? { name: page.name } : {}),
    blocks: page.blocks.filter((block) => block.type !== "details").map((block) => block.type === "divider" && !["rule", "ornament", "space"].includes(block.style) ? { id: block.id, type: "divider", style: "ornament" } : block) }));
}
/** A save exactly as the Catalogue store sends it (compare-and-swap on updated_at). */
async function restSave(id, updatedAt, patch) {
  const response = await fetch(`${API}/rest/v1/catalogue_articles?id=eq.${id}&user_id=eq.${USER}&updated_at=eq.${encodeURIComponent(updatedAt)}&deleted_at=is.null&select=id,updated_at`, {
    method: "PATCH", headers: { "content-type": "application/json", apikey: "local", authorization: `Bearer ${await token()}`, prefer: "return=representation" }, body: JSON.stringify(patch),
  });
  return { status: response.status, text: await response.text() };
}
async function row(id) {
  return JSON.parse(await sql(`select row_to_json(a) from (select id, title, pages, updated_at from catalogue_articles where id = '${id}') a`));
}

const scenarios = [
  ["german preparation: paste, edit, reopen, export", async () => {
    restore();
    const { browser, page, errors } = await launch({ width: 1440, height: 900 });
    try {
      await signIn(page);
      await openCatalogue(page);
      await openDidactica(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await shot(page, "01-desktop-create");
      await createFromPaste(page, { language: "German", template: "Preparation", file: "german-preparation", shotName: "02-german-preparation-paste" });
      await shot(page, "03-german-preparation-designer");
      let [doc] = await articles();
      check(doc.title === "Über Umweltschutz sprechen", "title from the pasted header");
      check(doc.collection === "Didactica", "saved in the Didactica collection (created on first use)");
      check(sections(doc).join(" | ") === "Topic and objectives | Essential vocabulary | Useful expressions | Grammar | Questions to prepare | Notes", "template sections in order");
      check(blocksOf(doc).some((b) => b.type === "text" && b.callout === "comment" && /Added/.test(b.calloutLabel)), "the AI addition is a labelled block");
      check(await page.locator(".ct-live-page .ap-details-row").count() === 1, "one Details line on the page");

      // Edit: write in a section and add ruled lines below it.
      const objectives = page.locator(".ct-live-page .ap-text:not([data-callout]) .ap-text-body.ap-editable > p").first();
      await objectives.click();
      await page.keyboard.press("End");
      await page.keyboard.type(" Mein Ziel: drei Vorschläge machen.");
      await page.locator(".ct-block-toolbar [aria-label='More block actions']").click();
      await page.getByRole("menuitem", { name: "Add block below" }).click();
      await page.locator(".ct-add-menu button", { hasText: "Divider" }).click();
      await page.locator(".ct-versions button", { hasText: "Writing lines" }).click();
      await page.waitForTimeout(500);
      await shot(page, "04-german-preparation-edited");
      // The added lines are more than page 1 holds: what follows goes on on the next page by itself.
      await page.waitForTimeout(700);
      check(!(await page.locator(".ct-overflow-pill").isVisible()), "after the insertion no page is too full");
      await waitSaved(page);
      [doc] = await articles();
      const index = blocksOf(doc).findIndex((b) => b.type === "text" && b.content.includes("drei Vorschläge"));
      check(index > 0, "typed text saved");
      check(blocksOf(doc)[index + 1]?.type === "divider" && blocksOf(doc)[index + 1]?.style === "lines", "inserted writing lines saved right below");

      // Reopen after a reload.
      await page.reload();
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      await page.waitForTimeout(800);
      check(await page.locator(".ct-live-page", { hasText: "drei Vorschläge" }).count() > 0, "reopened with the edit");

      const path = await exportPdf(page, "german-preparation", { prefsShot: "05-german-preparation-export" });
      if (PDF_TOOLS) {
        const text = pdfText(path);
        check(/Über Umweltschutz sprechen/.test(text), "PDF: title");
        check(/16 December 2026/.test(text) && /Lingoda/.test(text), "PDF: date and source by default");
        check(/die Umwelt/.test(text) && /Meiner Meinung nach/.test(text), "PDF: vocabulary and expressions");
        check(spacedIn(text, "Added · not in the source"), "PDF: the addition keeps its label");
        check(!/Write, or paste|Section heading|Add block/.test(text), "PDF: no editor controls");
        check(!/\{table:|\| *---/.test(text), "PDF: no raw Markdown");
        console.log(`  · ${pdfPages(path)} page(s)`);
      }
      check(!errors.length, "no page errors");
    } finally { await browser.close(); }
  }],

  ["a long vocabulary table divides between rows", async () => {
    restore();
    const { browser, page, errors } = await launch({ width: 1440, height: 900 });
    try {
      await signIn(page);
      await openCatalogue(page);
      const rows = Array.from({ length: 70 }, (_, i) => `| das Wort ${i + 1} (-e) | word ${i + 1} | Beispiel ${i + 1} |`).join("\n");
      await openDidactica(page);
      await pickTemplate(page, "German", "Synthesis");
      await page.fill(".dd-input", `---\ntitle: Großer Wortschatz\n---\n## Vocabulary\n| Deutsch | English | Note |\n| --- | --- | --- |\n${rows}\n## Synthesis\nEin Satz.`);
      await page.click(".dd-create-button");
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      await waitSaved(page);
      const path = await exportPdf(page, "long-table");
      const [doc] = await articles();
      const tables = blocksOf(doc).filter((b) => b.type === "text" && b.content.includes("| Deutsch | English | Note |"));
      check(doc.pages.length >= 2 && tables.length >= 2, `the table is divided across ${doc.pages.length} pages`);
      check(tables.every((b) => /\| Deutsch \| English \| Note \|\n\| --- \| --- \| --- \|/.test(b.content)), "every part starts with the header row (repeated)");
      const words = blocksOf(doc).map((b) => b.content ?? "").join("\n").match(/das Wort \d+ /g) ?? [];
      check(words.length === 70 && new Set(words).size === 70, "all 70 rows are there, none twice");
      if (PDF_TOOLS) {
        const text = pdfText(path);
        check(!/\{table:|\| *---|\| das Wort/.test(text), "PDF: no raw Markdown");
        check(countSpaced(text, "Deutsch") === doc.pages.filter((p) => p.blocks.some((b) => b.type === "text" && b.content.includes("| Deutsch |"))).length, "PDF: the header is printed on every page the table reaches");
      }
      check(!errors.length, "no page errors");
    } finally { await browser.close(); }
  }],

  ["german synthesis and saved template", async () => {
    restore();
    const { browser, page, errors } = await launch({ width: 1440, height: 900 });
    try {
      await signIn(page);
      await openCatalogue(page);
      await createFromPaste(page, { language: "German", template: "Synthesis", file: "german-synthesis" });
      await shot(page, "06-german-synthesis-designer");
      const path = await exportPdf(page, "german-synthesis");
      if (PDF_TOOLS) check(/Ich schlage vor, dass wir/.test(pdfText(path)), "PDF: reusable expressions");

      // Save the structure as a template, then make the next lesson from it.
      await page.click("[aria-label='Article details']");
      await page.click("button:has-text('Save as Didactica template')");
      await page.waitForSelector("button:has-text('Saved as a template')");
      await shot(page, "07-save-as-template");
      const all = await articles();
      const template = all.find((a) => a.collection === "Didactica templates");
      check(Boolean(template), "template saved in “Didactica templates”");
      check(template && !JSON.stringify(template.pages).includes("Mehrwegflasche"), "the template has no lesson words");
      check(template && sections(template).length === 6, "the template keeps the six sections");
      await page.click(".ct-bar-back");
      await page.waitForSelector(".ct-library", { timeout: 20000 });
      await page.locator(".ct-collection-card", { hasText: "Didactica" }).first().click();
      await page.click('button.ct-create:has-text("New article")');
      await page.waitForSelector(".dd-create");
      check(true, "New article inside the Didactica collection opens Didactica directly");
      await page.getByText("Advanced options", { exact: true }).click();
      await page.getByLabel("Your templates").selectOption(template.id);
      await page.getByLabel("Original lesson title").fill("Lektion 15: Wohnen in der Stadt");
      await shot(page, "08-your-templates");
      await page.getByRole("button", { name: "Create empty template" }).click();
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      await waitSaved(page);
      const next = (await articles()).find((a) => a.title === "Lektion 15: Wohnen in der Stadt");
      check(next && sections(next).join("|") === sections(template).join("|"), "the new document follows the saved template");
      check(!errors.length, "no page errors");
    } finally { await browser.close(); }
  }],

  ["chinese preparation and empty sheet", async () => {
    restore();
    const { browser, page, errors } = await launch({ width: 1440, height: 900 });
    try {
      await signIn(page);
      await openCatalogue(page);
      await createFromPaste(page, { language: "Chinese", template: "Preparation", file: "chinese-preparation", shotName: "09-chinese-preparation-paste" });
      await shot(page, "10-chinese-preparation-designer");
      const path = await exportPdf(page, "chinese-preparation");
      if (PDF_TOOLS) {
        const text = squash(pdfText(path));
        for (const sample of ["在饭馆点菜", "饭馆", "fànguǎn", "服务员，请给我菜单。", "Fúwùyuán,qǐnggěiwǒcàidān.", "你们有没有不辣的菜？"]) check(text.includes(squash(sample)), `PDF: ${sample}`);
        check(/Heuresis Catalogue SC|NotoSerifSC/i.test(pdfFonts(path)), "PDF: Chinese font embedded");
      }
      // An empty sheet from the template, to print and fill in by hand.
      await page.click(".ct-bar-back");
      await page.waitForSelector(".ct-library", { timeout: 20000 });
      await openDidactica(page);
      await pickTemplate(page, "Chinese", "Preparation");
      await page.getByText("Advanced options", { exact: true }).click();
      await page.getByLabel("Original lesson title").fill("第十课：问路");
      await page.getByRole("button", { name: "Create empty template" }).click();
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      await waitSaved(page);
      await shot(page, "11-chinese-empty-designer");
      const empty = await exportPdf(page, "chinese-empty-sheet");
      if (PDF_TOOLS) {
        const text = pdfText(empty);
        check(/汉字/.test(text) && spacedIn(text, "Pinyin"), "empty sheet: table columns printed");
        check(!/—/.test(text.split("\n").filter((line) => /LEVEL|DATE/i.test(line)).join("")), "empty details are not printed");
      }
      check(!errors.length, "no page errors");
    } finally { await browser.close(); }
  }],

  ["chinese revision: export preferences", async () => {
    restore();
    const { browser, page, errors } = await launch({ width: 1440, height: 900 });
    try {
      await signIn(page);
      await openCatalogue(page);
      await createFromPaste(page, { language: "Chinese", template: "Synthesis", file: "chinese-revision" });
      await shot(page, "12-chinese-revision-designer");
      const path = await exportPdf(page, "chinese-revision-print", {
        setPrefs: [["Date", false], ["Heuresis mark", false], ["Printer-friendly", true]], prefsShot: "13-chinese-revision-export-prefs",
      });
      if (PDF_TOOLS) {
        const text = pdfText(path);
        check(!/11 December 2026/.test(text), "PDF: the date left out");
        check(/HSK 2/.test(text), "PDF: the level kept");
        check(squash(text).includes("吃饭以前，我洗手。"), "PDF: revision answers");
      }
      // Preferences are remembered.
      await page.locator('.ct-bar-button:has-text("Export PDF")').click();
      await page.waitForSelector(".dd-export");
      check(!(await page.locator(".dd-export-options label", { hasText: "Date" }).locator("input").isChecked()), "export preferences remembered");
      check(await page.locator(".dd-export-options label", { hasText: "Printer-friendly" }).locator("input").isChecked(), "printer-friendly remembered");
      await page.locator(".ws-dialog-actions button", { hasText: "Cancel" }).click();
      // Restore the defaults, then a colour export for comparison.
      await exportPdf(page, "chinese-revision-colour", { setPrefs: [["Date", true], ["Heuresis mark", true], ["Printer-friendly", false]] });
      const [doc] = await articles();
      check(blocksOf(doc).find((b) => b.type === "details").items.length === 4, "the document itself kept all its details");
      check(!errors.length, "no page errors");
    } finally { await browser.close(); }
  }],

  ["older builds cannot remove Didactica blocks", async () => {
    restore();
    const { browser, page, errors } = await launch({ width: 1440, height: 900 });
    try {
      await signIn(page);
      await openCatalogue(page);
      await createFromPaste(page, { language: "German", template: "Preparation", file: "german-preparation" });
      const [doc] = await articles();
      const stored = await row(doc.id);
      check(stored.pages[0].format === 2, "this version marks the stored pages with format 2");
      const hasDetails = (pages) => pages.some((p) => p.blocks.some((b) => b.type === "details"));
      const hasLines = (pages) => pages.some((p) => p.blocks.some((b) => b.type === "divider" && b.style === "lines"));

      // An older build saves what it could show: the Details line and the ruled lines are gone.
      const old = await restSave(doc.id, stored.updated_at, { pages: asOlderBuild(stored.pages) });
      check(old.status >= 400 && /newer version of Heuresis/.test(old.text), `an older build's save is refused (${old.status})`);
      const after = await row(doc.id);
      check(hasDetails(after.pages) && hasLines(after.pages) && after.updated_at === stored.updated_at, "the article on the server is unchanged");

      // Other changes by an older build still work: the title, moving, trash.
      const title = await restSave(doc.id, stored.updated_at, { title: "Umweltschutz (renamed by an older build)" });
      check(title.status === 200 && (await row(doc.id)).title.includes("renamed"), "an older build can still rename it");

      // An ordinary article (no Didactica blocks) is edited by an older build as before.
      const plainId = "dddddddd-0000-4000-8000-000000000001";
      await sql(`insert into catalogue_articles (id, user_id, title, pages) values ('${plainId}', '${USER}', 'Ordinary article', '[{"id":"p1","blocks":[{"id":"b1","type":"text","content":"Before","columns":1,"align":"justify","dropCap":false}]}]'::jsonb)`);
      const plain = await row(plainId);
      const plainSave = await restSave(plainId, plain.updated_at, { pages: [{ id: "p1", blocks: [{ id: "b1", type: "text", content: "After", columns: 1, align: "justify", dropCap: false }] }] });
      check(plainSave.status === 200 && JSON.stringify((await row(plainId)).pages).includes("After"), "an ordinary article is saved by an older build as before");

      // This version may remove the blocks on purpose (its saves carry the format mark).
      const fresh = await row(doc.id);
      const removed = fresh.pages.map((p, i) => ({ ...p, blocks: p.blocks.filter((b) => b.type !== "details"), ...(i === 0 ? { format: 2 } : {}) }));
      check((await restSave(doc.id, fresh.updated_at, { pages: removed })).status === 200, "this version can still delete a Details block deliberately");

      // A block type from a later version survives this version's normalisation and saves.
      const later = await row(doc.id);
      const withFuture = later.pages.map((p, i) => i === 0 ? { ...p, blocks: [...p.blocks, { id: "future-1", type: "flashcards", deck: "B1", cards: 12 }] } : p);
      await sql(`update catalogue_articles set pages = '${JSON.stringify(withFuture).replace(/'/g, "''")}'::jsonb where id = '${doc.id}'`);
      await page.reload();
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      check(await page.locator(".ct-live-page .ap-unknown").first().waitFor({ timeout: 15000 }).then(() => true, () => false), "a block from a later version is noted in the designer");
      const firstText = page.locator(".ct-live-page .ap-text:not([data-callout]) .ap-text-body.ap-editable > p").first();
      await firstText.click();
      await page.keyboard.press("End");
      await page.keyboard.type(" (edited)");
      await waitSaved(page);
      const kept = (await row(doc.id)).pages.flatMap((p) => p.blocks).find((b) => b.id === "future-1");
      check(kept && kept.type === "flashcards" && kept.cards === 12, "and written back unchanged after an edit");

      // A device draft written by an older build is never applied over newer blocks.
      await page.click(".ct-bar-back");
      await page.waitForSelector(".ct-library", { timeout: 20000 });
      await page.waitForTimeout(500);
      const current = await row(doc.id);
      const draft = { article: { ...current, user_id: USER, subtitle: "", author: "", subject_id: null, volume_id: null, volume_order: 0, source_note_id: null, source_kind: "blank", source_label: "", status: "draft", published_at: null, typography_preset: "archive", colour_preset: "white", page_numbers: true, running_header: false, cover: null, created_at: current.updated_at, pages: asOlderBuild(current.pages).map((p) => ({ ...p, blocks: p.blocks.filter((b) => b.type !== "flashcards") })) }, base: current.updated_at, savedAt: new Date().toISOString() };
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), [`heuresis.catalogue.draft.v1:${USER}:${doc.id}`, JSON.stringify(draft)]);
      await page.locator(".ct-collection-card", { hasText: "Didactica" }).first().click();
      await page.locator(".ct-index-open", { hasText: "renamed" }).first().click();
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      const told = await page.getByText("older version of Heuresis").first().waitFor({ timeout: 10000 }).then(() => true, () => false);
      await shot(page, "18-older-draft-not-applied");
      check(told, "the person is told the older draft was not applied");
      const untouched = await row(doc.id);
      check(untouched.updated_at === current.updated_at && hasLines(untouched.pages), "and the article is unchanged");
      await page.getByRole("button", { name: "Keep them as a separate article" }).first().click(); // StrictMode shows dev toasts twice
      await page.waitForTimeout(1500);
      check((await articles()).some((a) => a.title.endsWith("(older version)")), "the older draft can be kept as a separate article");
      check(!errors.length, "no page errors");
    } finally { await browser.close(); }
  }],

  ["real older build (needs HEURESIS_OLD_URL)", async () => {
    if (!OLD_URL) { console.log("  · skipped: set HEURESIS_OLD_URL to a build from before Didactica"); return; }
    restore();
    const fresh = await launch({ width: 1440, height: 900 });
    let id = "";
    try {
      await signIn(fresh.page);
      await openCatalogue(fresh.page);
      await createFromPaste(fresh.page, { language: "German", template: "Preparation", file: "german-preparation" });
      id = (await articles())[0].id;
    } finally { await fresh.browser.close(); }
    const before = await row(id);
    const { browser, page } = await launch({ width: 1440, height: 900 });
    try {
      await page.goto(OLD_URL);
      await page.fill("input[type=email]", "thomas@example.test");
      await page.fill("input[type=password]", "heuresis");
      await page.click("button[type=submit]");
      await page.waitForSelector(".heuresis-section-sidebar", { timeout: 20000 });
      await page.evaluate(([key, value]) => sessionStorage.setItem(key, value), [`heuresis.catalogue.route.v1:${USER}`, JSON.stringify({ view: "design", id })]);
      await page.click('.hw-sections button:has-text("Catalogue")');
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      await page.waitForTimeout(1000);
      check(await page.locator(".ct-live-page .ap-details-row").count() === 0, "the older build cannot show the Details line (expected)");
      const target = page.locator(".ct-live-page .ap-text:not([data-callout]) .ap-text-body.ap-editable > p").first();
      await target.click();
      await page.keyboard.press("End");
      await page.keyboard.type(" Edited in an older build.");
      await page.waitForTimeout(4000);
      await shot(page, "19-older-build-save-refused");
      const state = (await page.locator(".ct-save").textContent())?.trim();
      check(state !== "Saved", `the older build does not report the edit as saved (“${state}”)`);
      const after = await row(id);
      check(after.updated_at === before.updated_at && JSON.stringify(after.pages) === JSON.stringify(before.pages), "the article on the server is untouched");
    } finally { await browser.close(); }
  }],

  ["gallery: four templates, colour and printer-friendly", async () => {
    restore();
    const { browser, page, errors } = await launch({ width: 1440, height: 900 });
    const isNotesOnly = (blocks) => blocks.some((b) => b.type === "divider" && b.style === "lines") && blocks.every((b) => (b.type === "heading" && b.level !== "opening") || (b.type === "divider" && ["lines", "space"].includes(b.style)) || (b.type === "text" && !b.content.trim()));
    try {
      await signIn(page);
      await openCatalogue(page);
      for (const [language, template, file] of [["German", "Preparation", "german-preparation"], ["German", "Synthesis", "german-synthesis"], ["Chinese", "Preparation", "chinese-preparation"], ["Chinese", "Synthesis", "chinese-revision"]]) {
        await createFromPaste(page, { language, template, file });
        const doc = (await articles()).at(-1);
        const pages = doc.pages.length;
        const compact = doc.pages.flatMap((p) => p.blocks).some((b) => b.type === "details" && b.density === "compact");
        check(!(pages > 1 && isNotesOnly(doc.pages.at(-1).blocks)), `${file}: no last page with only the notes space (${pages} page${pages === 1 ? "" : "s"}${compact ? ", compact" : ""})`);
        if (pages > 1) check(!compact, `${file}: Compact is kept only when it brings the sheet to one page`);
        await shot(page, `gallery-${file}-designer`);
        await exportPdf(page, `gallery-${file}-colour`, { setPrefs: [["Printer-friendly", false], ["Date", true], ["Heuresis mark", true]] });
        await exportPdf(page, `gallery-${file}-print`, { setPrefs: [["Printer-friendly", true]] });
        if (PDF_TOOLS) check(pdfPages(`${SHOTS}/gallery-${file}-colour.pdf`) === pages, `${file}: the PDF has the document's ${pages} page${pages === 1 ? "" : "s"}`);
        await page.click(".ct-bar-back");
        await page.waitForSelector(".ct-library", { timeout: 20000 });
      }
      check(!errors.length, "no page errors");
    } finally { await browser.close(); }
  }],

  ["fast path: paste anywhere, template from the answer, Ctrl+Enter", async () => {
    restore();
    const { browser, page, errors } = await launch({ width: 1440, height: 900 });
    try {
      await signIn(page);
      await openCatalogue(page);
      // An answer as Claude or ChatGPT give it: a sentence, the document in a code block, a closing line.
      const answer = `Here is your revision sheet.\n\n\`\`\`markdown\n${fixture("chinese-revision").trim()}\n\`\`\`\n\nGood luck with your lesson!`;
      const started = Date.now();
      await openDidactica(page);
      const language = (name) => page.getByRole("radio", { name, exact: true });
      const content = page.getByLabel("Paste prepared content");
      const create = page.getByRole("button", { name: "Create document" });
      const collection = page.locator(".dd-placement select").first();
      check(await language("German").isChecked() && await language("One page").isChecked(), "a German one-page sheet is the first-use default");
      check(await content.isVisible() && await create.isDisabled(), "the paste field is ready and creation needs content");
      check(!(await page.getByLabel("Original lesson title").isVisible()), "manual options are collapsed");
      await content.fill("ordinary unstructured text");
      check(await create.isDisabled() && /No lesson content recognised/.test(await page.locator(".dd-recognised").innerText()), "an unstructured paste is rejected");
      await page.getByRole("button", { name: "Copy prompt", exact: true }).click();
      await page.getByRole("button", { name: "Copied", exact: true }).waitFor();
      const prompt = await page.evaluate(() => navigator.clipboard.readText());
      check(/inside ONE ```markdown code block/.test(prompt) && /## Das Wichtigste: /.test(prompt) && /## Wortschatz/.test(prompt), "Copy prompt writes the selected template's prompt");
      await page.evaluate((text) => navigator.clipboard.writeText(text), answer);
      await page.getByRole("heading", { name: "Didactica" }).click();
      await page.keyboard.press("Control+V");
      await page.waitForSelector(".dd-recognised");
      check((await content.inputValue()).includes("以前和以后"), "Ctrl+V outside a field fills the content box");
      check(await language("Chinese").isChecked() && await language("Synthesis").isChecked(), "the template named in the answer is selected");
      check(/以前和以后.*HSK 2/s.test(await page.locator(".dd-recognised").innerText()), "the recognised title and level are visible");
      await page.getByText("Advanced options", { exact: true }).click();
      check(await page.getByLabel("Original lesson title").inputValue() === "以前和以后", "advanced fields show the detected metadata");
      await page.getByLabel("Source", { exact: true }).fill("Manual source");
      await collection.selectOption("");
      check(await page.getByRole("button", { name: "Create empty template" }).isDisabled(), "an empty template cannot discard pasted content");
      await page.getByText("Advanced options", { exact: true }).click();
      await shot(page, "20-fast-path-paste");
      await page.keyboard.press("Control+Enter");
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      await waitSaved(page);
      const seconds = (Date.now() - started) / 1000;
      const [doc] = await articles();
      check(doc.title === "以前和以后" && sections(doc)[0] === "Main concepts", "Ctrl+Enter creates the document from the answer, chatter ignored");
      check(!JSON.stringify(doc.pages).includes("Good luck"), "the assistant's closing words are not in the document");
      check(seconds < 30, `from New article to a saved document in ${seconds.toFixed(1)} s of interface time`);
      const source = blocksOf(doc).find((block) => block.type === "details")?.items.find((item) => item.role === "source");
      check(source?.value === "Manual source", "manual metadata takes precedence over the parsed header");
      check(doc.collection === null, "the selected destination is used");
      // The template and destination are remembered while the next paste starts empty.
      await page.click(".ct-bar-back");
      await page.waitForSelector(".ct-library", { timeout: 20000 });
      await openDidactica(page);
      check(await language("Chinese").isChecked() && await language("Synthesis").isChecked(), "language and document type are remembered");
      check(await content.inputValue() === "" && !(await collection.isVisible()), "the next paste starts empty with advanced options closed");
      await page.getByText("Advanced options", { exact: true }).click();
      check(await collection.inputValue() === "", "the destination is remembered");
      check(!errors.length, "no page errors");
    } finally { await browser.close(); }
  }],

  ["one page: three looks, words added later, change of look", async () => {
    restore();
    const { browser, page, errors } = await launch({ width: 1440, height: 900 });
    const stored = async () => { const [doc] = await articles(); return { doc, texts: blocksOf(doc).map((b) => b.content ?? b.text ?? "").join("\n"), look: blocksOf(doc).find((b) => b.type === "details")?.look }; };
    const lookIs = (look) => page.waitForFunction((name) => document.querySelector(`.ct-live-page.ap-look-${name}`), look, { timeout: 20000 });
    try {
      await signIn(page);
      await openCatalogue(page);
      await openDidactica(page);
      check(await page.getByRole("radio", { name: "One page", exact: true }).isChecked(), "Didactica opens on the one-page sheet");
      check(await page.locator(".dd-look-page .ap-sheet").count() === 3, "the three looks are shown as real pages");
      await page.fill(".dd-input", fixture("german-one-page"));
      await page.waitForFunction(() => document.querySelectorAll(".dd-look-page")[2]?.textContent?.includes("Großstadt"));
      check(true, "the pasted lesson is previewed in every look");
      await shot(page, "18-one-page-looks");
      await page.getByRole("radio", { name: "Literature", exact: true }).check();
      await page.click(".dd-create-button");
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      await waitSaved(page);
      await page.waitForTimeout(600);
      let now = await stored();
      check(now.look === "literature" && now.doc.pages.length === 1, "a long lesson (20 words, grammar, idiom) is one page in the chosen look");
      check(sections(now.doc).join(" | ") === "Kurz gesagt | Stadt oder Land? | Wortschatz | Grammatik | Redewendung | Später ergänzt", "the lesson's own heading, grammar in its place, space for later");
      await shot(page, "19-one-page-designer");

      // Words added later: Tab goes on, Enter starts a new pair, Enter on an empty pair leaves the table.
      await page.locator(".ct-live-page .dsh-later td").first().click();
      await page.keyboard.type("der Balkon, -e");
      await page.keyboard.press("Tab");
      await page.keyboard.type("balcony");
      await page.keyboard.press("Tab");
      await page.keyboard.type("gemütlich");
      await page.keyboard.press("Tab");
      await page.keyboard.type("cosy");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Wohnungen: immo.example");
      await page.locator(".ct-live-page .dsh-words:not(.dsh-later) td").nth(1).click();
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await page.keyboard.type("der Umzug, -züge");
      await page.keyboard.press("Tab");
      await page.keyboard.type("move");
      await page.waitForTimeout(400);
      await page.keyboard.press("Escape");
      await waitSaved(page);
      now = await stored();
      const later = blocksOf(now.doc).at(-1).content;
      check(later === "{table:study}\n| Deutsch | English |\n| --- | --- |\n| der Balkon, -e | balcony |\n| gemütlich | cosy |\nWohnungen: immo.example", "words and a note added later are saved");
      check(/\| umziehen \| to move house \|\n\| der Umzug, -züge \| move \|\n/.test(now.texts), "a word added in the middle of the vocabulary");
      const text = now.texts;

      // Every look: the same text, one page, and a faithful PDF.
      const fonts = { clear: /Newsreader/, professional: /SourceSerif4/, literature: /EBGaramond/ };
      for (const look of ["clear", "professional", "literature"]) {
        if (look !== "literature" || now.look !== "literature") await page.getByLabel("Look", { exact: true }).selectOption(look);
        await lookIs(look);
        await page.waitForTimeout(900);
        await waitSaved(page);
        now = await stored();
        check(now.look === look && now.texts === text, `${look}: saved, with exactly the same text`);
        check(now.doc.pages.length === 1, `${look}: one page`);
        const path = await exportPdf(page, `one-page-${look}`);
        if (PDF_TOOLS) {
          check(pdfPages(path) === 1, `${look}: one page in the PDF`);
          const printed = squash(pdfWritten(path)).toLowerCase();
          const missing = ["Wohnen in der Großstadt", "Arbeit, Kultur und gute", "Man braucht kein Auto.", "die Geschwindigkeitsbegrenzung, -en", "speed limit", "öffentliche", "Verkehrsmittel",
            "deshalb ziehe ich um.", "jemandem fällt die Decke auf den Kopf", "cooped up at home", "der Balkon, -e", "cosy", "immo.example", "Lingoda"].filter((sample) => !printed.includes(squash(sample).toLowerCase()));
          check(!missing.length, `${look}: every part is in the PDF as text${missing.length ? ` (missing: ${missing.join("; ")})` : ""}`);
          if (missing.length) console.log(pdfWritten(path));
          check(!printed.includes("de_b1_3042s"), `${look}: the lesson code is not printed`);
          // The plural ending stays a whole word, wherever the line breaks.
          check(/(^|\s)-en(\s|$)/m.test(pdfWritten(path)), `${look}: plural endings are not divided`);
          check(!/Deutsch\s+English|not printed/.test(pdfText(path)), `${look}: no table header and no editing hints in the PDF`);
          check(fonts[look].test(pdfFonts(path)) && !/ no +(yes|no) +(yes|no) /.test(pdfFonts(path).split("\n").slice(2).join("\n")), `${look}: its own font, embedded`);
        }
      }
      await page.locator(".ct-canvas").evaluate((canvas) => canvas.scrollTo(0, 0));
      // Undo takes the look back as well.
      await page.getByLabel("Look", { exact: true }).selectOption("clear");
      await lookIs("clear");
      await page.waitForTimeout(500);
      await page.locator("[aria-label='Undo']").click();
      await lookIs("literature");
      check(true, "undo brings the previous look back");

      // Too long after all: tighter spacing first, then a second page. Nothing is cut off.
      const summary = page.locator(".ct-live-page .dsh-lead .ap-text-body");
      await summary.click();
      await page.keyboard.press("Control+End");
      await page.evaluate((more) => document.execCommand("insertText", false, more), ` ${"Auch die Nachbarn sind wichtig, denn man sieht sich jeden Tag. ".repeat(22)}`);
      await page.waitForTimeout(600);
      await page.keyboard.press("Escape");
      await page.locator("button:has-text('Fit on one page')").first().click();
      await page.waitForTimeout(1500);
      await waitSaved(page);
      now = await stored();
      check(now.doc.pages.length === 2 && (now.texts.match(/Nachbarn/g) ?? []).length === 22 && now.texts.includes("der Balkon, -e"), "a lesson far too long continues on a second page, complete");
      check(!errors.length, "no page errors");
    } finally { await browser.close(); }
  }],

  ["one page: empty sheet, own template, offline copy of an older build", async () => {
    restore();
    const { browser, page, errors } = await launch({ width: 1440, height: 900 });
    try {
      await signIn(page);
      await openCatalogue(page);
      await openDidactica(page);
      await page.getByRole("radio", { name: "Professional", exact: true }).check();
      await page.getByText("Advanced options", { exact: true }).click();
      check(await page.getByLabel("Reference", { exact: true }).count() === 0 && /^\d{1,2}\. \p{L}+ \d{4}$/u.test(await page.getByLabel("Date", { exact: true }).inputValue()), "no lesson code is asked for; the date is written in German");
      await page.getByLabel("Original lesson title").fill("Leere Seite");
      await page.getByRole("button", { name: "Create empty template" }).click();
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      await waitSaved(page);
      await shot(page, "20-one-page-empty");
      const path = await exportPdf(page, "one-page-empty");
      if (PDF_TOOLS) check(/Leere Seite/.test(pdfText(path)) && !/sentences…|Key points: |Deutsch|not printed/.test(pdfText(path)), "an empty sheet prints none of the hints");
      await page.click("[aria-label='Article details']");
      await page.click("button:has-text('Save as Didactica template')");
      await page.waitForSelector("button:has-text('Saved as a template')");
      await page.click(".ct-bar-back");
      await page.waitForSelector(".ct-library", { timeout: 20000 });
      await openDidactica(page);
      check(await page.getByRole("radio", { name: "Professional", exact: true }).isChecked(), "the last look is remembered");
      await page.getByText("Advanced options", { exact: true }).click();
      const own = (await articles()).find((a) => a.collection === "Didactica templates");
      await page.getByLabel("Your templates").selectOption(own.id);
      await page.fill(".dd-input", fixture("german-one-page").replace("template: german-one-page\n", ""));
      await page.waitForSelector(".dd-recognised");
      await page.click(".dd-create-button");
      await page.waitForSelector(".ct-live-page.ap-look-professional", { timeout: 30000 });
      await waitSaved(page);
      const made = (await articles()).find((a) => a.title === "Wohnen in der Großstadt");
      check(sections(made).at(-1) === "Später ergänzt" && made.pages.length === 1, "a sheet from an own template keeps the space for later");

      // A build from before the looks drops the look when it saves. The sheet is still shown as one.
      const kept = await row(made.id);
      const pages = kept.pages.map((item) => ({ ...item, blocks: item.blocks.map((block) => { const { look: _look, ...rest } = block; return rest; }) }));
      await sql(`update catalogue_articles set source_label = 'Didactica · German · One page · Professional · from prepared content' where id = '${made.id}'`);
      const after = await row(made.id);
      const save = await restSave(made.id, after.updated_at, { pages });
      check(save.status === 200, "an older build can save its edits");
      await page.reload();
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      check(await page.locator(".ct-live-page.ap-look-professional").count() === 1, "the look is found again");
      check(!errors.length, "no page errors");
    } finally { await browser.close(); }
  }],

  ["phone: create and edit", async () => {
    restore();
    const { browser, page, errors } = await launch(PHONE);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await signIn(page);
      await openCatalogue(page);
      await openDidactica(page);
      await shot(page, "14-phone-templates");
      await pickTemplate(page, "German", "Preparation");
      await page.evaluate((text) => navigator.clipboard.writeText(text), fixture("german-preparation"));
      await page.getByRole("button", { name: "Paste", exact: true }).click();
      await page.locator(".dd-recognised").waitFor();
      const dialogFits = await page.getByRole("dialog", { name: "Didactica" }).evaluate((dialog) =>
        dialog.scrollWidth <= dialog.clientWidth + 1 && dialog.scrollHeight <= dialog.clientHeight + 1);
      check(dialogFits, "the default creation flow fits on a phone without scrolling");
      await page.getByLabel("Paste prepared content").blur();
      await shot(page, "15-phone-create");
      await page.click(".dd-create-button");
      await page.waitForSelector(".ct-studio .ct-page-slot", { timeout: 30000 });
      await waitSaved(page);
      await page.waitForTimeout(600);
      await shot(page, "16-phone-designer");
      await page.locator(".ct-live-page .ap-details-row .ap-detail-value").first().click();
      await page.waitForTimeout(300);
      await shot(page, "17-phone-details-toolbar");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(overflow <= 1, `no sideways scrolling on a phone (${overflow}px)`);
      check(!errors.length, "no page errors");
    } finally { await browser.close(); }
  }],
];

for (const [name, run] of scenarios) {
  if (only && !name.includes(only)) continue;
  console.log(`\n▶ ${name}`);
  try { await run(); }
  catch (error) { console.log(`  ✗ ${name} threw: ${error.message.split("\n")[0]}`); process.exitCode = 1; }
}
