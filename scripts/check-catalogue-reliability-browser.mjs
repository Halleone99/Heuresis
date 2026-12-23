// The Catalogue as a dependable place to write (audit of 23 December 2026, phase 1):
// the keyboard stays in the article, Undo takes back a sensible amount and nothing else,
// a failed save is tried again, and typed text is still the same text when reopened.
import assert from "node:assert/strict";
import { catalogueBrowser, heading, runChecks, text } from "./lib/catalogue-browser.mjs";

const bench = await catalogueBrowser("catalogue-reliability");
const { page, canvas, body, seed, open, saved, focus, caret, blocks, lines, network, articles } = bench;
const undo = async () => { await page.keyboard.press("Control+z"); await page.waitForTimeout(80); };
const words = async (sentence, delay = 25, pause = 90) => { for (const word of sentence.split(/(?<= )/)) { await page.keyboard.type(word, { delay }); await page.waitForTimeout(pause); } };
const paste = async (plain, html, key = "Control+v") => {
  await page.evaluate(async ({ plain, html }) => {
    const parts = { "text/plain": new Blob([plain], { type: "text/plain" }) };
    if (html) parts["text/html"] = new Blob([html], { type: "text/html" });
    await navigator.clipboard.write([new ClipboardItem(parts)]);
  }, { plain, html });
  await page.keyboard.press(key);
  await page.waitForTimeout(120);
};

await runChecks("Catalogue reliability", bench, [
  ["a new article is ready for its title, and no key reaches the page behind", async () => {
    await bench.library();
    await page.locator("button.ct-create", { hasText: "New article" }).first().click();
    await page.locator(".ct-choice", { hasText: "Blank Article" }).click();
    await canvas.locator(".ap-page").first().waitFor();
    await page.waitForTimeout(200);
    await page.keyboard.type("Mein Titel", { delay: 25 });
    await page.waitForTimeout(400);
    assert.equal(await page.locator(".ct-bar-title").inputValue(), "Mein Titel");
    assert.equal(await page.locator(".ws-dialog").count(), 0, "the space opened nothing");
    for (let index = 0; index < 40; index += 1) {
      await page.keyboard.press("Tab");
      assert.equal((await focus()).behind, false, "Tab stays in the designer");
    }
    await page.locator(".ct-bar-back").click();
    await page.locator(".ct-library").waitFor();
    assert.equal(await page.evaluate(() => document.getElementById("root").hasAttribute("inert")), false, "the library can be used again");
  }],
  ["an existing article scrolls with the keyboard at once", async () => {
    const id = seed([[heading("o", "", "opening"), text("t", "Eins.")], [text("u", "Zwei.")], [text("v", "Drei.")]]);
    await open(id);
    const top = () => page.evaluate(() => document.querySelector(".ct-canvas").scrollTop);
    await page.keyboard.press("ArrowDown"); await page.waitForTimeout(300);
    assert.ok(await top() > 0, "the arrow scrolls");
    const before = await top();
    await page.keyboard.press("Space"); await page.waitForTimeout(400);
    assert.ok(await top() > before + 200, "Space scrolls a screen");
    // Preview: the same, and the designer behind it is out of reach.
    await page.locator(".ct-studio-bar button", { hasText: "Preview" }).click();
    await page.locator(".ct-reader").waitFor();
    const read = () => page.evaluate(() => document.querySelector(".ct-reader-scroll").scrollTop);
    const start = await read();
    await page.keyboard.press("Space"); await page.waitForTimeout(700);
    assert.ok(await read() > start + 200, "Space scrolls the preview");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    assert.equal((await focus()).behind, false);
    assert.match((await focus()).tag, /ct-canvas/, "back in the designer, the pages have the keyboard");
  }],
  ["Undo takes back one sentence at a time", async () => {
    const id = seed([heading("o", "", "opening"), text("t", "")]);
    await open(id);
    await body("t").click();
    await words("Der erste Satz ist fertig. Der zweite folgt sofort. Und der dritte auch. ");
    await undo();
    assert.equal((await body("t").innerText()).trim(), "Der erste Satz ist fertig. Der zweite folgt sofort.");
    await undo();
    assert.equal((await body("t").innerText()).trim(), "Der erste Satz ist fertig.");
    assert.equal((await caret()).before.trimEnd().slice(-7), "fertig.", "the caret is where the text was taken back");
    await page.keyboard.press("Control+Shift+z"); await page.waitForTimeout(80);
    await page.keyboard.press("Control+Shift+z"); await page.waitForTimeout(80);
    assert.equal((await body("t").innerText()).trim(), "Der erste Satz ist fertig. Der zweite folgt sofort. Und der dritte auch.");
  }],
  ["a long sentence without a pause is taken back in parts, never in the middle of a word", async () => {
    const id = seed([heading("o", "", "opening"), text("t", "")]);
    await open(id);
    await body("t").click();
    const sentence = "Weil das Unternehmen vor jeder Lieferung klären muss wer die Ware erhält und wofür sie benutzt wird und ob dafür eine Genehmigung nötig ist und wer sie im Haus unterschreibt und wo das Ergebnis danach abgelegt wird";
    await words(sentence, 30, 60);
    await undo();
    const left = (await body("t").innerText()).trim();
    assert.ok(left.length > 40, `something is left (${left.length} of ${sentence.length})`);
    assert.ok(left.length < sentence.length - 10, "something was taken back");
    assert.ok(sentence.startsWith(`${left} `), `whole words only: “${left.slice(-15)}”`);
  }],
  ["lines, deleting, and a moved caret each begin a new step", async () => {
    const id = seed([heading("o", "", "opening"), text("t", "Anfang und Ende")]);
    await open(id);
    await body("t").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" eins", { delay: 20 });
    await page.keyboard.press("Enter");
    await page.keyboard.type("zwei", { delay: 20 });
    for (let index = 0; index < 2; index += 1) await page.keyboard.press("Backspace");
    await undo();
    assert.deepEqual(await lines("t"), ["P:Anfang und Ende eins", "P:zwei"], "the deleting is taken back on its own");
    await undo();
    assert.equal((await body("t").innerText()).trim(), "Anfang und Ende eins", "then the second line");
    await undo();
    assert.equal((await body("t").innerText()).trim(), "Anfang und Ende");
    // In the middle of a text, the caret comes back to the place of the change.
    await body("t").click(); await page.keyboard.press("Home");
    for (let index = 0; index < 7; index += 1) await page.keyboard.press("ArrowRight");
    await page.keyboard.type("Mitte ", { delay: 20 });
    await undo();
    assert.equal((await caret()).before, "Anfang ");
  }],
  ["Undo in a message never takes back something else", async () => {
    const id = seed([[heading("o", "", "opening"), text("t", "Text.")], []]);
    await open(id);
    const remove = async () => {
      await page.locator('.ct-canvas button[aria-label="Page 2 actions"]').last().click();
      await page.locator('[role="menuitem"]', { hasText: "Delete page" }).click();
      await page.locator(".ws-toast", { hasText: "Page 2 deleted" }).waitFor();
    };
    await remove();
    await page.locator(".ws-toast button", { hasText: "Undo" }).click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator(".ct-page-slot").count(), 2, "pressed at once, it brings the page back");
    await remove();
    await body("t").click(); await page.keyboard.press("End");
    await page.keyboard.type(" Neu.", { delay: 20 }); await page.waitForTimeout(400);
    assert.equal(await page.locator(".ws-toast button", { hasText: "Undo" }).count(), 0, "after another change the offer is gone");
    assert.equal((await body("t").innerText()).trim(), "Text. Neu.");
  }],
  ["Tab moves list items and table cells and never leaves the text", async () => {
    const id = seed([heading("o", "", "opening"), text("t", "- a\n- b"), text("p", "Absatz"), text("w", "| Wort | Word |\n| --- | --- |\n| Haus | house |")]);
    await open(id);
    await body("t").locator("li").nth(1).click(); await page.keyboard.press("End");
    await page.keyboard.press("Tab"); await page.keyboard.type("!", { delay: 10 }); await page.waitForTimeout(300);
    await saved();
    assert.equal(blocks(id).find((block) => block.id === "t").content, "- a\n  - b!");
    await page.keyboard.press("Shift+Tab"); await saved();
    assert.equal(blocks(id).find((block) => block.id === "t").content, "- a\n- b!");
    await body("p").click(); await page.keyboard.press("End"); await page.keyboard.press("Tab");
    await page.keyboard.type(" bleibt hier", { delay: 10 });
    assert.equal((await body("p").innerText()).trim(), "Absatz bleibt hier");
    // A plain table: Tab goes through every cell, then starts a new row.
    await body("w").locator("th").first().click(); await page.keyboard.press("End");
    await page.keyboard.press("Tab"); await page.keyboard.type("1", { delay: 10 });
    for (let index = 0; index < 3; index += 1) await page.keyboard.press("Tab");
    await page.keyboard.type("Baum", { delay: 10 }); await page.keyboard.press("Tab"); await page.keyboard.type("tree", { delay: 10 });
    await saved();
    assert.equal(blocks(id).find((block) => block.id === "w").content, "| Wort | Word1 |\n| --- | --- |\n| Haus | house |\n| Baum | tree |");
    // Titles: Tab goes to the next field.
    await canvas.locator(".ap-title.ap-editable").click(); await page.keyboard.press("Tab");
    assert.equal((await focus()).block, "t");
  }],
  ["a failed save is tried again without being asked", async () => {
    const id = seed([heading("o", "", "opening"), text("t", "")]);
    await open(id);
    await body("t").click();
    network.failWrites = 1;
    await page.keyboard.type("Nicht verloren", { delay: 15 });
    await page.waitForFunction(() => document.querySelector(".ct-save")?.textContent === "Not saved yet", null, { timeout: 5000 });
    await page.waitForFunction(() => document.querySelector(".ct-save")?.textContent === "Saved", null, { timeout: 9000 });
    assert.equal(blocks(id).find((block) => block.id === "t").content, "Nicht verloren");
    assert.equal((await focus()).block, "t", "and the caret stays in the text");
  }],
  ["typed text is the same text when the article is opened again", async () => {
    const id = seed([heading("o", "", "opening"), text("t", "")]);
    await open(id);
    await body("t").click();
    const typed = ["# Nummer", "> 3 kg", "---", "***", "| a | b |", "| --- | --- |", "| 1 | 2 |", "\\# Backslash", "{table:striped}", "> [!rule]", "## Titel", "13. Dezember 2026", "- kein", "a * b * c", "[[Klammern]]", "___", "Ende"];
    for (const line of typed) { await page.keyboard.insertText(line); if (line !== "Ende") await page.keyboard.press("Enter"); }
    await saved();
    const before = await lines("t");
    assert.deepEqual(before.map((line) => line.slice(2)), typed);
    await open(id);
    assert.deepEqual(await lines("t"), before);
    // Nothing is rewritten by a second visit.
    const stored = blocks(id).find((block) => block.id === "t").content;
    await body("t").click(); await page.keyboard.press("Control+End"); await page.keyboard.type("!"); await page.keyboard.press("Backspace"); await saved();
    assert.equal(blocks(id).find((block) => block.id === "t").content, stored);
  }],
  ["an answer pasted from an assistant is formatted at once, and Ctrl+Z gives back the plain text", async () => {
    const id = seed([heading("o", "", "opening"), text("t", "Davor.")]);
    await open(id);
    await body("t").click(); await page.keyboard.press("End"); await page.keyboard.press("Enter");
    const answer = "## Der Dativ\n\nText mit **fett** und *kursiv*.\n\n- eins\n    - eins a\n    - eins b\n- zwei\n\n| Deutsch | English |\n| --- | --- |\n| Haus | house |\n\n> Merksatz\n\nErster Absatz.\n\nZweiter Absatz.";
    await paste(answer);
    await saved();
    const formatted = "Davor.\n## Der Dativ\nText mit **fett** und *kursiv*.\n- eins\n  - eins a\n  - eins b\n- zwei\n| Deutsch | English |\n| --- | --- |\n| Haus | house |\n> Merksatz\nErster Absatz.\n\nZweiter Absatz.";
    assert.equal(blocks(id).find((block) => block.id === "t").content, formatted);
    const shown = await lines("t");
    await undo();
    assert.ok((await body("t").innerText()).includes("## Der Dativ"), "one Ctrl+Z: the text as it was copied");
    assert.ok((await body("t").innerText()).includes("**fett**"));
    await undo();
    assert.equal((await body("t").innerText()).trim(), "Davor.", "a second one: nothing pasted");
    await page.keyboard.press("Control+Shift+z"); await page.keyboard.press("Control+Shift+z"); await saved();
    await open(id);
    assert.deepEqual(await lines("t"), shown, "and it looks the same when opened again");
  }],
  ["ordinary text is pasted as it is, and Ctrl+Shift+V never converts", async () => {
    const id = seed([heading("o", "", "opening"), text("t", "")]);
    await open(id);
    await body("t").click();
    await paste("5 * 3 * 2 = 30 # nicht mehr\n1. Januar 2027\nPreis > 3");
    await saved();
    assert.deepEqual((await lines("t")).map((line) => line.slice(2)), ["5 * 3 * 2 = 30 # nicht mehr", "1. Januar 2027", "Preis > 3"]);
    await page.keyboard.press("Control+a"); await page.keyboard.press("Backspace");
    await paste("## Titel\n\n**fett**", undefined, "Control+Shift+v");
    assert.ok((await body("t").innerText()).includes("## Titel"));
    assert.ok((await body("t").innerText()).includes("**fett**"));
  }],
  ["paragraphs start at the left; the book style is a choice for the article", async () => {
    const id = seed([[heading("o", "", "opening"), text("t", "die Erziehung\ndie Ansicht\n\n**Titel**\nAbsatz.")], [text("u", "Oben.\nUnten.")]]);
    await open(id);
    const indents = (block) => body(block).evaluate((field) => Array.from(field.children, (line) => parseFloat(getComputedStyle(line).textIndent) > 1));
    assert.deepEqual(await indents("t"), [false, false, false, false, false]);
    await page.locator('.ct-studio-bar [aria-label="Article details"]').click();
    const box = page.getByLabel("Indent paragraphs");
    await box.check();
    assert.deepEqual(await indents("t"), [false, true, true, false, true], "a line that follows another is set in, not one after an empty line");
    await page.waitForFunction(() => document.querySelector(".ct-save")?.textContent === "Saved");
    await open(id);
    assert.deepEqual(await indents("u"), [false, true], "it is kept, for every page");
    await page.locator('.ct-studio-bar [aria-label="Article details"]').click();
    await box.uncheck();
    assert.deepEqual(await indents("u"), [false, false]);
    await page.waitForFunction(() => document.querySelector(".ct-save")?.textContent === "Saved");
    assert.ok(articles.get(id).pages.every((item) => !("indent" in item)));
  }],
]);
