// Reading and finding (audit of 23 December 2026, phase 3): an article opens where it was left,
// every article can be read, search leads to the sentence, and the contents can be pressed,
// in the designer, the reader and the PDF.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { catalogueBrowser, heading, runChecks, text } from "./lib/catalogue-browser.mjs";

const apica = { id: "00000000-0000-4000-8000-00000000000a", name: "Apica", sort_order: 0, description: "", illustration: null };
const languages = { id: "00000000-0000-4000-8000-0000000000f1", subject_id: apica.id, name: "Languages" };
const sciences = { id: "00000000-0000-4000-8000-0000000000f2", subject_id: apica.id, name: "Sciences" };
const trio = { id: "00000000-0000-4000-8000-0000000000e1", title: "Trio", subtitle: "", edition: "", edition_date: null, cover: null, sort_order: 0, subject_id: apica.id };
const bench = await catalogueBrowser("catalogue-reading", { subjects: [apica], folders: [languages, sciences], volumes: [trio] });
const { page, canvas, body, seed, open, saved, articles } = bench;
const wait = (ms = 350) => page.waitForTimeout(ms);
const twelve = (more = {}) => seed(Array.from({ length: 12 }, (_, index) => [...(index ? [] : [heading("o", "", "opening")]), heading(`h${index}`, `Kapitel ${index + 1}`), text(`t${index}`, `Seite ${index + 1} hat ihren eigenen Text.`)]), { title: "Zwölf Seiten", ...more });
/** The page at the reading line, a third down the window. */
const at = (scope) => page.evaluate((selector) => { const box = document.querySelector(selector); const line = box.getBoundingClientRect().top + box.clientHeight * 0.35; return [...box.querySelectorAll("[data-slot]")].findIndex((slot) => slot.getBoundingClientRect().bottom >= line) + 1; }, scope);
const DESIGNER = ".ct-canvas"; const READER = ".ct-reader-scroll";
const scrollTo = async (scope, number) => { await page.evaluate(({ scope, number }) => { const box = document.querySelector(scope); const slot = box.querySelectorAll("[data-slot]")[number - 1]; box.scrollTo({ top: slot.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop + 60, behavior: "instant" }); }, { scope, number }); await wait(700); };
const bar = (name) => page.locator(`.ct-studio-bar button, .ct-reader-bar button`, { hasText: name });
const row = (title) => page.locator(".ct-continue li", { hasText: title });

await runChecks("Catalogue reading", bench, [
  ["an article opens at the page where it was left, for writing and for reading", async () => {
    const id = twelve();
    await open(id);
    assert.equal(await at(DESIGNER), 1);
    await scrollTo(DESIGNER, 9);
    await page.reload(); await canvas.locator(".ap-page").first().waitFor(); await wait();
    assert.equal(await at(DESIGNER), 9, "after a refresh");
    await bar("Preview").click(); await page.locator(".ct-reader").waitFor(); await wait();
    assert.equal(await at(READER), 9, "Preview shows the page being written");
    assert.equal(await page.locator(".ct-reader-page").innerText(), "9 / 12");
    await scrollTo(READER, 3); await page.keyboard.press("Escape"); await wait();
    assert.equal(await at(DESIGNER), 9, "and leaves the designer where it was");
    await page.locator(".ct-bar-back").click(); await page.locator(".ct-library").waitFor(); await wait();
    assert.match(await row("Zwölf Seiten").innerText(), /Page 9 of 12/);
    await row("Zwölf Seiten").locator("button").click(); await page.locator(".ct-studio").waitFor(); await wait();
    assert.equal(await at(DESIGNER), 9, "Continue goes on there");
    // Read on, then edit: the same place.
    await bench.go({ view: "read", id, from: { view: "library" } }); await page.locator(".ct-reader .ap-page").first().waitFor(); await wait();
    assert.equal(await at(READER), 9);
    await scrollTo(READER, 5); await bar("Edit").click(); await page.locator(".ct-studio").waitFor(); await wait();
    assert.equal(await at(DESIGNER), 5);
  }],
  ["the zoom keeps the place and is remembered; one-page sheets are shown whole", async () => {
    const id = twelve();
    await open(id);
    await scrollTo(DESIGNER, 6);
    const value = page.locator(".ct-zoom-value");
    assert.equal(await value.innerText(), "Width");
    await value.click(); await wait();
    assert.equal(await value.innerText(), "Page");
    const box = await canvas.locator(".ct-page-slot").nth(5).boundingBox(); const view = await canvas.boundingBox();
    assert.ok(box.height <= view.height, "the whole page fits");
    assert.equal(await at(DESIGNER), 6);
    for (let index = 0; index < 3; index += 1) { await page.locator('.ct-zoom button[aria-label="Zoom in"]').click(); await wait(120); }
    assert.equal(await at(DESIGNER), 6);
    const shown = await value.innerText();
    await page.reload(); await canvas.locator(".ap-page").first().waitFor(); await wait();
    assert.deepEqual([await value.innerText(), await at(DESIGNER)], [shown, 6]);
    const sheet = seed([[heading("o", "", "opening"), { id: "d", type: "details", items: [], look: "clear", mark: false }, text("s", "Wort")]], { source_label: "Didactica · Sheet", title: "Blatt" });
    await open(sheet);
    assert.equal(await value.innerText(), "Page");
  }],
  ["reading needs no publishing, in the list and in a volume", async () => {
    const first = seed([[heading("o", "", "opening"), text("a", "Erster.")]], { title: "Erster Teil", subject_id: apica.id, volume_id: trio.id, volume_order: 0 });
    seed([[heading("o2", "", "opening"), text("b", "Zweiter.")]], { title: "Zweiter Teil", subject_id: apica.id, volume_id: trio.id, volume_order: 1 });
    await bench.go({ view: "collection", id: apica.id }); await page.locator(".ct-library").waitFor();
    assert.doesNotMatch(await page.locator(".ct-library").innerText(), /draft|publish/i);
    await page.locator(".ct-index-entry", { hasText: "Erster Teil" }).hover();
    await page.getByRole("button", { name: "Read Erster Teil", exact: true }).click();
    await page.locator(".ct-reader").waitFor();
    assert.equal(await page.locator(".ct-reader-next .is-next").innerText().then((value) => /Zweiter Teil/.test(value)), true, "the next article of the volume");
    await bench.go({ view: "volume", id: trio.id });
    await page.locator('.ct-volume-actions button', { hasText: "Read" }).click();
    await page.locator(".ct-reader").waitFor();
    assert.equal(articles.get(first).status, "draft", "the stored state stays");
  }],
  ["search: titles first, arrows and Enter, and the article opens at the words", async () => {
    seed([[heading("e", "", "opening")], [text("e1", "Vorher.")], [text("e2", `${"Ein langer Anfang. ".repeat(40)}\nMon Zeppelin de pensées et notions.`)]], { title: "Ethos", updated_at: new Date().toISOString() });
    seed([[heading("z", "", "opening"), text("z1", "Nichts.")]], { title: "Zeppelin — 2023" });
    await bench.library();
    await page.locator(".ct-catalogue-search").click();
    await page.keyboard.type("zeppelin"); await wait(150);
    assert.deepEqual(await page.locator(".ct-note-list strong").allInnerTexts(), ["Zeppelin — 2023", "Ethos"]);
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
    await page.locator(".ct-reader").waitFor(); await wait(600);
    assert.equal(await page.locator(".ct-reader-title strong").innerText(), "Ethos");
    const seen = await page.evaluate(() => { const marks = CSS.highlights.get("ct-found"); const range = [...marks][0]; const box = range.getBoundingClientRect(); return [range.toString(), box.top > 60 && box.bottom < innerHeight]; });
    assert.deepEqual(seen, ["Zeppelin", true], "marked and in view");
    await scrollTo(READER, 1); await page.reload(); await page.locator(".ct-reader .ap-page").first().waitFor(); await wait(500);
    assert.equal(await at(READER), 1, "a refresh opens it where it was left, not at the words again");
  }],
  ["the contents can be pressed in the designer and the reader", async () => {
    const id = seed([[heading("o", "", "opening"), { id: "c", type: "contents", title: "Inhalt", style: "classical" }], ...Array.from({ length: 6 }, (_, index) => [heading(`k${index}`, `Teil ${index + 1}`), text(`x${index}`, `Text.\n## Unterpunkt ${index + 1}\nMehr.`)])], { title: "Mit Inhalt" });
    await open(id);
    await canvas.locator(".ap-toc-list li", { hasText: "Teil 5" }).click(); await wait(900);
    assert.equal(await at(DESIGNER), 6);
    await bench.go({ view: "read", id }); await page.locator(".ct-reader .ap-page").first().waitFor();
    await scrollTo(READER, 1);
    await page.locator(".ct-reader .ap-toc-list li", { hasText: "Unterpunkt 3" }).click(); await wait(900);
    assert.equal(await at(READER), 4);
    // The PDF: a link for every entry, and bookmarks with the inner headings below theirs.
    const download = page.waitForEvent("download");
    await bar("Export PDF").click();
    const pdf = await PDFDocument.load(readFileSync(await (await download).path()));
    const pages = pdf.getPages();
    const links = pages[0].node.Annots()?.asArray().map((ref) => pdf.context.lookup(ref, PDFDict)) ?? [];
    const target = (dict) => pages.findIndex((item) => item.ref === dict.lookup(PDFName.of("Dest"), PDFArray).get(0)) + 1;
    assert.deepEqual(links.map(target), [2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7]);
    const outline = pdf.catalog.lookup(PDFName.of("Outlines"), PDFDict);
    const read = (parent) => { const list = []; for (let ref = parent.get(PDFName.of("First")); ref; ref = pdf.context.lookup(ref, PDFDict).get(PDFName.of("Next"))) { const item = pdf.context.lookup(ref, PDFDict); list.push([item.lookup(PDFName.of("Title"), PDFHexString).decodeText(), target(item), read(item)]); } return list; };
    assert.deepEqual(read(outline).slice(0, 2), [["Teil 1", 2, [["Unterpunkt 1", 2, []]]], ["Teil 2", 3, [["Unterpunkt 2", 3, []]]]]);
    assert.equal(read(outline).length, 6);
  }],
  ["the PDF of a volume links its contents and has a bookmark for every article", async () => {
    await bench.go({ view: "volume", id: trio.id });
    const download = page.waitForEvent("download");
    await page.locator(".ct-volume-actions button", { hasText: "Export volume PDF" }).click();
    const pdf = await PDFDocument.load(readFileSync(await (await download).path()));
    const pages = pdf.getPages();
    const links = pages[1].node.Annots().asArray().map((ref) => pdf.context.lookup(ref, PDFDict).lookup(PDFName.of("Dest"), PDFArray).get(0));
    assert.deepEqual(links.map((ref) => pages.findIndex((item) => item.ref === ref) + 1), [3, 4]);
    const outline = pdf.catalog.lookup(PDFName.of("Outlines"), PDFDict);
    const first = pdf.context.lookup(outline.get(PDFName.of("First")), PDFDict);
    assert.equal(first.lookup(PDFName.of("Title"), PDFHexString).decodeText(), "Erster Teil");
  }],
  ["the folder can be chosen in Details, and Didactica keeps the folder it was started in", async () => {
    const id = seed([[heading("o", "", "opening"), text("t", "Wort.")]], { title: "Im Ordner", subject_id: apica.id, folder_id: languages.id });
    await open(id);
    await page.getByRole("button", { name: "Article details" }).click();
    const folder = page.locator(".ct-details").getByLabel("Folder");
    assert.equal(await folder.inputValue(), languages.id);
    await folder.selectOption(sciences.id); await saved();
    assert.equal(articles.get(id).folder_id, sciences.id);
    await bench.go({ view: "collection", id: apica.id, folderId: languages.id }); await page.locator(".ct-library").waitFor();
    const before = new Set(articles.keys());
    await page.locator("button.ct-create", { hasText: "New article" }).click();
    await page.locator(".ct-choice", { hasText: "Didactica" }).click();
    await page.locator(".ct-dialog details > summary").first().click();
    await page.locator(".dd-empty").click();
    await page.locator(".ct-studio").waitFor({ timeout: 15000 });
    const made = [...articles.values()].find((item) => !before.has(item.id));
    assert.deepEqual([made.subject_id, made.folder_id], [apica.id, languages.id]);
  }],
  ["the designer's top bar fits a window 1,100 pixels wide", async () => {
    const id = twelve();
    await page.setViewportSize({ width: 1100, height: 760 });
    await open(id);
    assert.equal(await page.evaluate(() => { const bar = document.querySelector(".ct-studio-bar"); return bar.scrollWidth <= bar.clientWidth && [...bar.children].every((item) => item.getBoundingClientRect().right <= innerWidth); }), true);
    await page.setViewportSize({ width: 1440, height: 900 });
  }],
]);
