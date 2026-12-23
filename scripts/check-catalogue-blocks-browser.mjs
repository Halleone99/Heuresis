// Faster writing (audit of 23 December 2026, phase 4): text over several blocks, tables,
// pictures from the clipboard, headings and quotations from a paragraph, and the small
// shortcuts of an ordinary document editor.
import assert from "node:assert/strict";
import { catalogueBrowser, heading, runChecks, text } from "./lib/catalogue-browser.mjs";

const bench = await catalogueBrowser("catalogue-blocks");
const { page, canvas, body, seed, open, saved, blocks, articles, network } = bench;
const wait = (ms = 320) => page.waitForTimeout(ms);
const caretAt = (id, line, offset) => body(id).evaluate((field, { line, offset }) => {
  field.focus();
  const element = field.querySelectorAll("p, li, h2, h3, h4, td, th")[line];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode(); let left = offset < 0 ? element.textContent.length : offset;
  while (node && left > node.data.length) { left -= node.data.length; node = walker.nextNode(); }
  getSelection().collapse(node ?? element, node ? left : 0);
}, { line, offset });
const shape = (id) => blocks(id).map((block) => block.type === "text" ? block.content : block.type === "heading" ? `[${block.level}] ${block.text}` : block.type === "quote" ? `[quote] ${block.text}` : `[${block.type}]`);
const point = (selector, text, atEnd = false) => page.evaluate(({ selector, text, atEnd }) => {
  const walker = document.createTreeWalker(document.querySelector(selector), NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) { const at = node.data.indexOf(text); if (at < 0) continue; const range = document.createRange(); range.setStart(node, at + (atEnd ? text.length : 0)); range.collapse(true); const box = range.getBoundingClientRect(); return { x: box.x, y: box.y + box.height / 2 }; }
  return null;
}, { selector, text, atEnd }).then((found) => found ?? assert.fail(`"${text}" is not in ${selector}`));
const drag = async (from, to) => { await page.mouse.move(from.x + 1, from.y); await page.mouse.down(); await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 }); await page.mouse.move(to.x, to.y, { steps: 6 }); await page.mouse.up(); await wait(120); };
const of = (id) => `.ct-live-page [data-block-id="${id}"]`;
const clip = () => page.evaluate(async () => { const [item] = await navigator.clipboard.read(); return { plain: await (await item.getType("text/plain")).text(), html: await (await item.getType("text/html")).text() }; });
const three = () => seed([[heading("o", "", "opening"), text("a", "Erster Absatz.\nZweiter Absatz hier."), heading("h", "Die Mitte"), text("b", "Dritter Absatz dort.\nVierter Absatz.")], [heading("i", "Seite zwei"), text("c", "Fünfter Absatz.")]], { title: "Drei" });
const png = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 10; canvas.height = 5; canvas.getContext("2d").fillRect(0, 0, 10, 5); return canvas.toDataURL("image/png").split(",")[1]; });
const pastePicture = () => page.evaluate(async (data) => { const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0)); await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) })]); }, png);

await runChecks("Catalogue blocks", bench, [
  ["text is selected with the mouse over several blocks, copied and deleted", async () => {
    const id = three();
    await open(id);
    await drag(await point(of("a"), "Absatz hier"), await point(of("b"), "dort."));
    assert.equal(await page.evaluate(() => getSelection().toString().replace(/\s+/g, " ").trim()), "Absatz hier. Die Mitte Dritter Absatz");
    await page.keyboard.press("Control+c"); await wait(100);
    const copied = await clip();
    assert.equal(copied.plain, "Absatz hier.\nDie Mitte\nDritter Absatz ");
    assert.match(copied.html, /<h2>Die Mitte<\/h2>/);
    await page.keyboard.press("Delete"); await wait(); await saved();
    assert.deepEqual(shape(id), ["[opening] ", "Erster Absatz.\nZweiter dort.\nVierter Absatz.", "[section] Seite zwei", "Fünfter Absatz."]);
    await page.keyboard.type("und "); await wait(); await saved();
    assert.equal(shape(id)[1], "Erster Absatz.\nZweiter und dort.\nVierter Absatz.", "writing goes on where the text was");
    await page.keyboard.press("Control+z"); await wait(150); await page.keyboard.press("Control+z"); await wait(150); await saved();
    assert.deepEqual(shape(id).slice(1), ["Erster Absatz.\nZweiter Absatz hier.", "[section] Die Mitte", "Dritter Absatz dort.\nVierter Absatz.", "[section] Seite zwei", "Fünfter Absatz."], "Undo gives it back in one step");
    // Pasted elsewhere, the heading is a heading again.
    await caretAt("c", 0, 8); await page.keyboard.press("Control+v"); await wait(); await saved();
    assert.deepEqual(shape(id).slice(5), ["Fünfter Absatz hier.", "[section] Die Mitte", "Dritter Absatz Absatz."].map((value) => value));
  }],
  ["typing replaces a selection over several blocks, also from page to page", async () => {
    const id = three();
    await open(id);
    // Drawn to the lower edge, the pages scroll on under the mouse.
    const from = await point(of("b"), "Vierter"); const view = await canvas.boundingBox();
    await page.mouse.move(from.x + 1, from.y); await page.mouse.down(); await page.mouse.move(from.x + 40, view.y + view.height - 4, { steps: 6 });
    for (let index = 0; index < 60 && await page.evaluate((selector) => document.querySelector(selector).getBoundingClientRect().bottom > innerHeight - 120, of("c")); index += 1) { await page.mouse.move(from.x + 40 + index % 2, view.y + view.height - 4); await page.waitForTimeout(60); }
    await page.mouse.move(from.x + 40, view.y + view.height / 2, { steps: 4 }); await wait(250);
    const to = await point(of("c"), "Absatz");
    await page.mouse.move(to.x, to.y, { steps: 6 }); await page.mouse.up(); await wait(120);
    await page.keyboard.type("Neuer "); await wait(); await saved();
    assert.deepEqual(shape(id), ["[opening] ", "Erster Absatz.\nZweiter Absatz hier.", "[section] Die Mitte", "Dritter Absatz dort.\nNeuer Absatz."]);
    assert.equal(articles.get(id).pages.length, 1, "the page that held nothing else is gone");
  }],
  ["a selection that comes back into its field is an ordinary one", async () => {
    const id = three();
    await open(id);
    const from = await point(of("a"), "Zweiter"); const out = await point(of("b"), "dort."); const back = await point(of("a"), "hier.");
    await page.mouse.move(from.x + 1, from.y); await page.mouse.down(); await page.mouse.move(out.x, out.y, { steps: 8 }); await page.mouse.move(back.x, back.y, { steps: 8 }); await page.mouse.up(); await wait(120);
    await page.keyboard.type("X"); await wait(); await saved();
    assert.equal(shape(id)[1], "Erster Absatz.\nXhier.");
    // A press makes everything editable again.
    await drag(await point(of("a"), "Erster"), await point(of("b"), "dort."));
    await page.locator(of("c")).locator("p").first().click(); await page.keyboard.press("End"); await page.keyboard.type(" Ende."); await wait(); await saved();
    assert.equal(shape(id).at(-1), "Fünfter Absatz. Ende.");
  }],
  ["Ctrl+A takes the text, and the second time the whole article", async () => {
    const id = three();
    await open(id);
    await caretAt("a", 0, 3);
    await page.keyboard.press("Control+a");
    assert.equal(await page.evaluate(() => getSelection().toString().replace(/\s+/g, " ").trim()), "Erster Absatz. Zweiter Absatz hier.");
    await page.keyboard.press("Control+a"); await wait(100);
    await page.keyboard.press("Control+c"); await wait(100);
    assert.match((await clip()).plain, /^Erster Absatz\.[\s\S]*Fünfter Absatz\.$/);
    await page.keyboard.press("Delete"); await wait(); await saved();
    assert.deepEqual(shape(id), ["[opening] ", ""], "the title stays, and there is a line to write in");
    assert.equal(articles.get(id).title, "Drei");
    await page.keyboard.type("Neu."); await wait(); await saved();
    assert.deepEqual(shape(id), ["[opening] ", "Neu."]);
  }],
  ["selected blocks can be duplicated, deleted, cut and pasted", async () => {
    const id = seed([[text("a", "Eins."), text("b", "Zwei."), text("c", "Drei.")]]);
    await open(id);
    await page.getByRole("button", { name: "Select blocks" }).click();
    await body("a").click(); await body("b").click();
    await page.keyboard.press("Control+d"); await wait(); await saved();
    assert.deepEqual(shape(id), ["Eins.", "Zwei.", "Eins.", "Zwei.", "Drei."]);
    await page.keyboard.press("Delete"); await wait(); await saved();
    assert.deepEqual(shape(id), ["Eins.", "Zwei.", "Drei."]);
    await body("b").click(); await page.keyboard.press("Control+x"); await wait(); await saved();
    assert.deepEqual(shape(id), ["Eins.", "Drei."]);
    await page.getByRole("button", { name: "Select blocks" }).click();
    await body("c").click(); await page.keyboard.press("Escape"); await page.keyboard.press("Control+v"); await wait(); await saved();
    assert.deepEqual(shape(id), ["Eins.", "Drei.", "Zwei."]);
  }],
  ["a table: put in, written with Tab, changed and removed", async () => {
    const id = seed([text("t", "Davor.\nDanach.")]);
    await open(id);
    await caretAt("t", 0, -1);
    await page.getByRole("button", { name: "Table", exact: true }).click(); await wait(120);
    for (const word of ["Wort", "Art", "Sinn", "gehen", "Verb", "aller"]) { await page.keyboard.type(word); await page.keyboard.press("Tab"); }
    await wait(); await saved();
    const empty = "|  |  |  |";
    assert.equal(shape(id)[0], `Davor.\n| Wort | Art | Sinn |\n| --- | --- | --- |\n| gehen | Verb | aller |\n${empty}\nDanach.`);
    const menu = async (name) => { await page.getByRole("button", { name: "Change the table" }).click(); await page.getByRole("menuitem", { name }).click(); await wait(80); };
    await menu("Delete row"); await caretAt("t", 5, 0); await menu("Delete column"); await caretAt("t", 1, 0); await menu("Column right"); await page.keyboard.type("Neu"); await wait(); await saved();
    assert.equal(shape(id)[0], "Davor.\n| Wort | Neu | Sinn |\n| --- | --- | --- |\n| gehen |  | aller |\nDanach.");
    await menu("Delete table"); await wait(); await saved();
    assert.equal(shape(id)[0], "Davor.\nDanach.");
    // From the slash menu.
    await caretAt("t", 0, -1); await page.keyboard.press("Enter"); await page.keyboard.press("/"); await page.keyboard.type("Table"); await page.keyboard.press("Enter"); await wait(200);
    await page.keyboard.type("Kopf"); await wait(); await saved();
    assert.match(shape(id)[0], /^Davor\.\n\| Kopf \|  \|  \|\n[\s\S]*\nDanach\.$/);
  }],
  ["a picture is pasted at the caret, and dropped on a page", async () => {
    const id = seed([text("t", "Davor und danach.")]);
    await open(id);
    await caretAt("t", 0, 6);
    await pastePicture(); await page.keyboard.press("Control+v"); await wait(900); await saved();
    assert.deepEqual(shape(id), ["Davor", "[image]", "und danach."].map((value) => value), "in the middle of the text");
    const picture = blocks(id)[1].image;
    assert.deepEqual([picture.width, picture.height, picture.aspect, network.objects.size > 0], [10, 5, "original", true]);
    await page.evaluate(({ data, selector }) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0)); const parts = new DataTransfer(); parts.items.add(new File([bytes], "Der_Hafen.png", { type: "image/png" }));
      const target = document.querySelector(selector); for (const type of ["dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: parts }));
    }, { data: png, selector: ".ct-live-page .ap-text:last-child p" });
    await wait(900); await saved();
    assert.deepEqual(shape(id), ["Davor", "[image]", "und danach.", "[image]"]);
    assert.equal(blocks(id)[3].image.alt, "Der Hafen");
    await page.evaluate((selector) => { const parts = new DataTransfer(); parts.items.add(new File(["x"], "Liste.txt", { type: "text/plain" })); document.querySelector(selector).dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: parts })); }, ".ct-live-page p");
    await page.getByText("Only pictures can be put on a page.").waitFor();
  }],
  ["a paragraph becomes a heading or a quotation, and text again", async () => {
    const id = seed([text("t", "Davor.\nDer **neue** Teil\nDanach.")]);
    await open(id);
    const style = page.locator('select[aria-label="Block style"]');
    for (const [kind, made] of [["heading", "[section] Der neue Teil"], ["quote", "[quote] Der neue Teil"], ["subheading", "[subheading] Der neue Teil"]]) {
      await body("t").first().click(); await caretAt("t", 1, 4); await wait(60);
      await style.selectOption(kind); await wait(); await saved();
      assert.deepEqual(shape(id), ["Davor.", made, "Danach."], kind);
      await style.selectOption("text"); await wait(); await saved();
      assert.deepEqual(shape(id), ["Davor.\nDer neue Teil\nDanach."], "and text again");
    }
  }],
  ["shortcuts at the beginning of a line", async () => {
    const id = seed([text("t", "Anfang.")]);
    await open(id);
    await caretAt("t", 0, -1);
    await page.keyboard.press("Enter"); await page.keyboard.type("## Unterpunkt", { delay: 15 });
    await page.keyboard.press("Enter"); await page.keyboard.type("Text.", { delay: 15 });
    await page.keyboard.press("Enter"); await page.keyboard.type("1. eins", { delay: 15 });
    await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await page.keyboard.type("2. zwei", { delay: 15 });
    await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await page.keyboard.type("13. Dezember 2026 war kalt.", { delay: 15 });
    await wait(); await saved();
    assert.equal(shape(id)[0], "Anfang.\n## Unterpunkt\nText.\n1. eins\n2. zwei\n13. Dezember 2026 war kalt.");
    await page.keyboard.press("Enter"); await page.keyboard.type("# Neuer Teil", { delay: 15 }); await wait(); await saved();
    assert.deepEqual(shape(id).slice(1), ["[section] Neuer Teil"]);
    await open(id);
    assert.equal((await bench.lines("t")).at(-1), "P:13. Dezember 2026 war kalt.", "a date is not a list");
  }],
  ["Enter twice leaves a box, and an emptied heading goes away", async () => {
    const id = seed([text("r", "Die Regel.", { callout: "rule" }), heading("h", "Weg"), text("t", "Unten.")]);
    await open(id);
    await caretAt("r", 0, -1);
    await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await page.keyboard.type("Danach."); await wait(); await saved();
    assert.deepEqual(blocks(id).map((block) => [block.callout ?? "", block.content ?? block.text]), [["rule", "Die Regel."], ["", "Danach."], ["", "Weg"], ["", "Unten."]]);
    await canvas.locator(`${of("h").replace(".ct-live-page ", "")} .ap-section-title`).click();
    for (let index = 0; index < 4; index += 1) await page.keyboard.press("Backspace");
    await wait(); await saved();
    assert.deepEqual(blocks(id).map((block) => block.content ?? block.text), ["Die Regel.", "Danach.", "Unten."]);
    await page.keyboard.type(" Weiter."); await wait(); await saved();
    assert.equal(blocks(id)[1].content, "Danach. Weiter.");
  }],
  ["a press on the empty part of a page goes on writing, after any block", async () => {
    const id = seed([text("t", "Oben."), { id: "q", type: "quote", text: "Zitat", attribution: "", style: "centred" }]);
    await open(id);
    const press = async () => { const box = await canvas.locator(".ct-live-page").first().boundingBox(); await page.mouse.click(box.x + box.width / 2, Math.min(box.y + box.height - 150, 820)); await wait(150); };
    const start = JSON.stringify(articles.get(id).pages);
    await press(); await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); await wait(500); await page.keyboard.press("Control+s"); await wait(300);
    assert.equal(JSON.stringify(articles.get(id).pages), start, "nothing written, nothing left behind");
    await press(); await page.keyboard.type("Weiter."); await wait(); await saved();
    assert.deepEqual(shape(id), ["Oben.", "[quote] Zitat", "Weiter."]);
  }],
  ["the toolbar shows what the caret stands in", async () => {
    const id = seed([text("t", "Ein **fettes** und *leises* Wort.\n- Punkt")]);
    await open(id);
    const on = async (name) => page.getByRole("button", { name, exact: true }).getAttribute("aria-pressed");
    await caretAt("t", 0, 7); await wait(120);
    assert.deepEqual([await on("Bold"), await on("Italic"), await on("Bulleted list")], ["true", "false", "false"]);
    await caretAt("t", 0, 17); await wait(120);
    assert.deepEqual([await on("Bold"), await on("Italic")], ["false", "true"]);
    await caretAt("t", 1, 2); await wait(120);
    assert.equal(await on("Bulleted list"), "true");
    await caretAt("t", 0, -1); await page.keyboard.press("Control+b"); await wait(120);
    assert.equal(await on("Bold"), "true", "also before the next letter is typed");
  }],
]);
