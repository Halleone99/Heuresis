// Pages that flow (audit of 23 December 2026, phase 2): what no longer fits moves to the next
// page while writing and comes back when there is room, no word is lost or doubled, the caret
// stays with its words, and pages made on purpose keep their beginning.
import assert from "node:assert/strict";
import { catalogueBrowser, heading, runChecks, text } from "./lib/catalogue-browser.mjs";

const bench = await catalogueBrowser("catalogue-pages");
const { page, canvas, body, seed, open, saved, caret, blocks, articles } = bench;
const wait = (ms = 420) => page.waitForTimeout(ms);
const sentence = (n) => `Satz ${n} erzählt in ruhigen Worten weiter, was vorher begonnen hat, und bleibt dabei einfach. `;
const prose = (from, count) => Array.from({ length: count }, (_, index) => sentence(from + index)).join("").trim();
const paragraphs = (count, size = 5) => Array.from({ length: count }, (_, index) => prose(index * size + 1, size)).join("\n");
const pages = (id) => articles.get(id).pages;
const words = (list) => list.flatMap((item) => item.blocks).filter((block) => block.type === "text").map((block) => block.content).join(" ").split(/\s+/).filter(Boolean);
const caretIn = (id, atEnd = true) => body(id).evaluate((field, end) => {
  field.focus();
  const range = document.createRange();
  range.selectNodeContents(field);
  range.collapse(!end);
  const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode(); let last = node;
  if (end) { while (node) { last = node; node = walker.nextNode(); } range.setStart(last, last.data.length); range.collapse(true); }
  else if (node) { range.setStart(node, 0); range.collapse(true); }
  getSelection().removeAllRanges(); getSelection().addRange(range);
}, atEnd);
const shown = () => page.evaluate(() => [...document.querySelectorAll(".ct-live-page")].map((sheet) => [...sheet.querySelectorAll(".ap-text-body")].map((item) => item.textContent).join(" | ")));
const troubles = () => page.locator(".ct-overflow-note, .ct-overflow-pill, .ct-overflow-band").count();

await runChecks("Catalogue pages", bench, [
  ["dividing and joining a text are exact opposites, whatever it holds", async () => {
    await open(seed([text("t", "Start.")]));
    const failures = await page.evaluate(async (seedling) => {
      const { PageStage, arrangePages, pageOverflowPx } = await import("/src/components/catalogue/stage.tsx");
      const { mergeFragments } = await import("/src/lib/catalogue/textFlow.ts");
      const { editorToMarkdown, markdownToEditorHtml } = await import("/src/lib/noteFormat.ts");
      const canonical = (value) => { const holder = document.createElement("div"); holder.innerHTML = markdownToEditorHtml(value, true); return editorToMarkdown(holder, true); };
      let state = seedling;
      const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const pick = (list) => list[Math.floor(random() * list.length)];
      const some = ["Haus", "gehen", "**wichtig**", "*leise*", "{color:red}rot und tief{/color}", "Übung", "3 * 4", "a_b", "–", "„Wort“", "ein  Abstand", "~~weg~~", "{u}unter{/u}", "**sehr *stark* betont und lang**", "Donaudampfschifffahrtsgesellschaft", "10.", "- nicht", "# keine"];
      const line = () => Array.from({ length: 4 + Math.floor(random() * 90) }, () => pick(some)).join(" ");
      const chinese = () => Array.from({ length: 30 + Math.floor(random() * 220) }, () => pick([..."学而时习之不亦说乎有朋自远方来，。"])).join("");
      const kinds = [line, line, line, () => "", () => "\n", chinese, () => `## ${pick(["Titel", "Abschnitt"])}`, () => `> ${line()}`,
        () => Array.from({ length: 3 + Math.floor(random() * 9) }, (_, index) => `${index + 1}. ${line()}`).join("\n"),
        () => Array.from({ length: 2 + Math.floor(random() * 6) }, () => `${pick(["", "", "  "])}- ${line()}`).join("\n"),
        () => `| Wort | Sinn |\n| --- | --- |\n${Array.from({ length: 3 + Math.floor(random() * 20) }, (_, index) => `| ${index} ${pick(some).replace(/\|/g, "")} | Bedeutung ${index} |`).join("\n")}`];
      const stage = new PageStage({ placeholders: true });
      const make = (list) => ({ id: "a", title: "T", source_kind: "blank", source_label: "", subtitle: "", author: "", typography_preset: "classical", colour_preset: "warm", page_numbers: true, running_header: false, cover: null, pages: list });
      const block = (content, more = {}) => ({ id: "t", type: "text", content, columns: 1, align: "justify", dropCap: false, ...more });
      const lay = (list, places) => arrangePages(stage, make(list), { pages: list.map((item) => item.id), places });
      // Two bold words with a space between them may come back as one bold run: the same letters, the same look.
      const plain = (value) => value.replace(/\*\* \*\*|(?<!\*)\* \*(?!\*)|~~ ~~|\{\/u\} \{u\}|\{\/color\} \{color:red\}/g, " ");
      const texts = (list) => list.map((item) => item.blocks.map((part) => plain(part.content)));
      const whole = (list) => plain(mergeFragments(list.flatMap((item) => item.blocks)).map((part) => part.content).join("\n@\n"));
      const found = [];
      let divided = 0;
      for (let round = 0; round < 30; round += 1) {
        const content = canonical(Array.from({ length: 6 + Math.floor(random() * 22) }, () => pick(kinds)()).join("\n"));
        const first = lay([{ id: "p", blocks: [block(content)] }]);
        const say = (what, more = "") => found.push(`round ${round}: ${what} ${more}`);
        divided += first.pages.length - 1;
        if (whole(first.pages) !== plain(content)) { const other = whole(first.pages); let at = 0; while (other[at] === content[at]) at += 1; say("the text changed", JSON.stringify([content.slice(at - 30, at + 40), other.slice(at - 30, at + 40)])); continue; }
        for (const [index, item] of first.pages.entries()) {
          const [element] = stage.render(make(first.pages), [item], index);
          if (pageOverflowPx(element) > 1) say(`page ${index + 1} is too full`);
        }
        if (lay(first.pages).changed) say("laying it out again changed it");
        // Shorter at the start: the same pages as if it had been written so; longer again: the first pages.
        const [head, ...others] = first.pages[0].blocks[0].content.split("\n");
        if (others.length && !head.startsWith("|")) {
          const shorter = [{ ...first.pages[0], blocks: [{ ...first.pages[0].blocks[0], content: others.join("\n") }] }, ...first.pages.slice(1)];
          const again = lay(shorter);
          const fresh = lay([{ id: "p", blocks: [block(canonical(content.slice(head.length + 1)))] }]);
          if (canonical(content.slice(head.length + 1)) === content.slice(head.length + 1) && JSON.stringify(texts(again.pages)) !== JSON.stringify(texts(fresh.pages))) say("shortened text is laid out differently from the same text written afresh", JSON.stringify(texts(again.pages).map((item) => item.map((part) => part?.slice(-40)))) + JSON.stringify(texts(fresh.pages).map((item) => item.map((part) => part?.slice(-40)))));
          const longer = [{ ...again.pages[0], blocks: [{ ...again.pages[0].blocks[0], content: `${head}\n${again.pages[0].blocks[0].content}` }] }, ...again.pages.slice(1)];
          const back = lay(longer);
          if (JSON.stringify(texts(back.pages)) !== JSON.stringify(texts(first.pages))) say("the first pages did not come back", JSON.stringify([head.slice(0, 40), others[0].slice(0, 40), texts(first.pages).map((item) => item[0].slice(-30)), texts(back.pages).map((item) => item[0].slice(-30))]));
        }
        // The caret stays between the same letters.
        for (let turn = 0; turn < 4; turn += 1) {
          const letters = [...content.matchAll(/\p{L}(?=\p{L})/gu)];
          const at = letters[Math.floor(random() * letters.length)].index + 1;
          const place = { blockId: "t", offset: at };
          const result = lay([{ id: "p", blocks: [block(content)] }], [place]);
          const part = result.pages.flatMap((item) => item.blocks).find((item) => item.id === place.blockId)?.content ?? "";
          if (part[place.offset - 1] !== content[at - 1] || part[place.offset] !== content[at]) say("the caret moved", JSON.stringify([content.slice(at - 9, at + 9), part.slice(place.offset - 9, place.offset + 9)]));
        }
      }
      stage.destroy();
      if (divided < 30) found.push(`only ${divided} page breaks were tried`);
      return found;
    }, Number(process.env.PAGES_SEED ?? 7));
    assert.deepEqual(failures.slice(0, 6), []);
  }],
  ["writing past the foot of a page simply goes on on the next one", async () => {
    const id = seed([text("t", paragraphs(9))]);
    await open(id);
    await caretIn("t");
    await page.keyboard.press("Enter");
    let typed = "";
    for (let index = 0; index < 14; index += 1) { const part = `Neu ${index} kommen hier noch einige Worte dazu, ohne Pause und ohne Halt. `; typed += part; await page.keyboard.type(part, { delay: 4 }); }
    assert.equal(await troubles(), 0, "nothing stands in the way");
    await wait();
    const at = await caret();
    assert.equal(at.page, 2, "the caret is on the second page");
    assert.ok(typed.trim().endsWith(at.before.trim()), `after the last word: ${at.before}`);
    assert.equal(await page.evaluate(() => { const box = getSelection().getRangeAt(0).getBoundingClientRect(); const view = document.querySelector(".ct-canvas").getBoundingClientRect(); return box.top > view.top && box.bottom < view.bottom; }), true, "and in view");
    await saved();
    const original = `${paragraphs(9)} ${typed}`.split(/\s+/).filter(Boolean);
    assert.deepEqual(words(pages(id)), original, "every word once, in order");
    assert.deepEqual(pages(id).map((item) => Boolean(item.flow)), [false, true]);
  }],
  ["an empty line at the foot of a page puts the caret on the next page, and leaves no empty page behind", async () => {
    const id = seed([text("t", paragraphs(1))]);
    await open(id);
    await caretIn("t");
    for (let index = 0; index < 48; index += 1) await page.keyboard.press("Enter");
    await wait();
    assert.equal((await caret()).page, 2);
    await page.keyboard.type("Unten weiter.", { delay: 10 }); await wait();
    assert.equal((await caret()).page, 2);
    assert.match((await caret()).before, /Unten weiter\.$/);
    for (let index = 0; index < 13; index += 1) await page.keyboard.press("Backspace");
    await wait();
    await page.keyboard.press("Escape"); await wait();
    await saved();
    assert.equal(pages(id).length, 1, "the page is gone again");
    assert.equal(await troubles(), 0);
  }],
  ["deleted text lets the next page move up, and a page left empty disappears", async () => {
    const id = seed([text("t", paragraphs(9))]);
    await open(id);
    await caretIn("t");
    await page.keyboard.press("Enter");
    await page.keyboard.type(prose(900, 12), { delay: 0 }); await wait();
    assert.equal(await canvas.locator(".ct-live-page").count(), 2);
    await saved();
    const before = pages(id).map((item) => item.blocks.map((block) => block.content));
    await body("t").locator("p").first().click({ clickCount: 3 });
    await page.keyboard.press("Delete"); await wait();
    await body("t").locator("p").nth(1).click({ clickCount: 3 });
    await page.keyboard.press("Delete"); await wait();
    await body("t").locator("p").nth(2).click({ clickCount: 3 });
    await page.keyboard.press("Delete"); await wait(700);
    assert.equal(await canvas.locator(".ct-live-page").count(), 1, "everything is back on one page");
    for (let index = 0; index < 3; index += 1) { await page.keyboard.press("Control+z"); await wait(200); }
    await wait();
    await saved();
    assert.deepEqual(pages(id).map((item) => item.blocks.map((block) => block.content)), before, "Undo gives back the text and its pages");
  }],
  ["one Undo takes back the words and the page they made", async () => {
    const id = seed([text("t", paragraphs(7)), text("u", "Schluss.")]);
    await open(id);
    const start = await shown();
    await caretIn("t");
    await page.keyboard.type(` ${prose(500, 16)}`, { delay: 0 }); await wait();
    assert.equal(await canvas.locator(".ct-live-page").count(), 2);
    for (let index = 0; index < 60 && await canvas.locator(".ct-live-page").count() > 1; index += 1) { await page.keyboard.press("Control+z"); await wait(60); }
    for (let index = 0; index < 60 && JSON.stringify(await shown()) !== JSON.stringify(start); index += 1) { await page.keyboard.press("Control+z"); await wait(60); }
    assert.deepEqual(await shown(), start);
    for (let index = 0; index < 120; index += 1) await page.keyboard.press("Control+y");
    await wait();
    await saved();
    assert.deepEqual(words(pages(id)), `${paragraphs(7)} ${prose(500, 16)} Schluss.`.split(/\s+/), "Redo brings every word back once");
  }],
  ["typing in the middle of a full page keeps the caret and moves the end on", async () => {
    const id = seed([text("t", paragraphs(11))]);
    await open(id);
    await body("t").evaluate((field) => { field.focus(); const node = field.children[4].firstChild; const range = document.createRange(); range.setStart(node, 24); range.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(range); });
    const insert = prose(700, 8);
    await page.keyboard.type(insert, { delay: 2 }); await wait();
    const at = await caret();
    assert.equal(at.page, 1);
    assert.ok(insert.endsWith(at.before.trim()));
    await saved();
    const source = paragraphs(11).split("\n");
    source[4] = source[4].slice(0, 24) + insert + source[4].slice(24);
    assert.deepEqual(words(pages(id)), source.join(" ").split(/\s+/));
    assert.equal(await troubles(), 0);
  }],
  ["a page made on purpose keeps its beginning", async () => {
    const id = seed([[text("a", paragraphs(9))], [heading("h", "Kapitel zwei"), text("b", paragraphs(3))], [heading("i", "Kapitel drei"), text("c", "Ende.")]]);
    await open(id);
    await caretIn("a");
    await page.keyboard.type(` ${prose(300, 20)}`, { delay: 0 }); await wait(); await saved();
    assert.deepEqual(pages(id).map((item) => [item.blocks[0].type, Boolean(item.flow)]), [["text", false], ["text", true], ["heading", false], ["heading", false]]);
    // With the page almost empty, the chapter still begins on its own page.
    await body("a").locator("p").nth(3).click();
    await page.keyboard.press("Control+a"); await page.keyboard.press("Delete"); await wait(700); await saved();
    assert.equal(pages(id).at(-2).blocks[0].text, "Kapitel zwei");
    assert.equal(pages(id).at(-1).blocks[0].text, "Kapitel drei");
  }],
  ["pictures and tables at the foot of a page move whole, or between two rows", async () => {
    const table = `| Wort | Sinn |\n| --- | --- |\n${Array.from({ length: 9 }, (_, index) => `| Wort ${index + 1} | Bedeutung ${index + 1} |`).join("\n")}`;
    const picture = { id: "m", type: "image", image: null, size: "full", placement: "center", bleed: false, caption: "", showCredit: true, frame: 2 };
    const id = seed([text("t", paragraphs(4)), text("w", `Vor der Tabelle.\n${table}\nNach der Tabelle.`), picture, text("z", "Nach dem Bild.")]);
    await open(id);
    await caretIn("t");
    await page.keyboard.type(` ${prose(400, 18)}`, { delay: 0 }); await wait(); await saved();
    const content = () => blocks(id).filter((block) => block.type === "text").map((block) => block.content).join("\n");
    for (let row = 1; row <= 9; row += 1) assert.equal(content().split(`| Wort ${row} |`).length, 2, `row ${row} is there once`);
    assert.equal(blocks(id).filter((block) => block.type === "image").length, 1);
    assert.equal(await troubles(), 0);
    await body("t").click(); await page.keyboard.press("Control+a"); await page.keyboard.type("Kurz."); await wait(700); await saved();
    assert.deepEqual(pages(id).map((item) => item.blocks.map((block) => block.id)), [["t", "w", "m", "z"]], "all on one page again");
    assert.equal(blocks(id)[1].content, `Vor der Tabelle.\n${table}\nNach der Tabelle.`, "and the table is whole");
  }],
  ["Backspace and Delete join two texts, also across pages the app added", async () => {
    const id = seed([text("a", "Erster Teil."), text("b", "Zweiter Teil.\nEnde."), heading("h", "Titel"), text("c", "Dritter.")]);
    await open(id);
    await caretIn("b", false);
    await page.keyboard.press("Backspace"); await page.keyboard.type(" "); await wait(); await saved();
    assert.deepEqual(blocks(id).map((block) => block.content ?? block.text), ["Erster Teil. Zweiter Teil.\nEnde.", "Titel", "Dritter."]);
    await page.keyboard.press("Control+z"); await wait(150); await page.keyboard.press("Control+z"); await wait(150);
    await caretIn("a");
    await page.keyboard.press("Delete"); await page.keyboard.type("+"); await wait(); await saved();
    assert.equal(blocks(id)[0].content, "Erster Teil.+Zweiter Teil.\nEnde.");
    await caretIn("c", false);
    await page.keyboard.press("Backspace"); await wait(150);
    assert.equal((await bench.focus()).label, "Heading", "above a heading the caret goes into it, nothing is removed");
    const long = seed([text("t", paragraphs(9))]);
    await open(long);
    await caretIn("t");
    await page.keyboard.type(` ${prose(500, 14)}`, { delay: 0 }); await wait();
    const second = await canvas.locator(".ct-page-slot").nth(1).locator("[data-block-id]").first().getAttribute("data-block-id");
    const start = (await body(second).textContent()).slice(0, 12);
    await caretIn(second, false);
    await page.keyboard.press("Backspace"); await wait(); await saved();
    assert.ok(words(pages(long)).join(" ").includes(start.trim().split(" ")[1]), "the text goes on");
    const joined = words(pages(long));
    assert.equal(joined.length, `${paragraphs(9)} ${prose(500, 14)}`.split(/\s+/).length - 1, "two words became one, nothing else changed");
  }],
  ["the arrows cross from one page to the next", async () => {
    const id = seed([text("t", paragraphs(9))]);
    await open(id);
    await caretIn("t");
    await page.keyboard.type(` ${prose(500, 14)}`, { delay: 0 }); await wait();
    await caretIn("t"); await page.keyboard.press("ArrowRight"); await wait(80);
    assert.deepEqual([(await caret()).page, (await caret()).before], [2, ""]);
    await page.keyboard.press("ArrowLeft"); await wait(80);
    assert.equal((await caret()).page, 1);
  }],
  ["a block put in at the caret takes the rest of the text along", async () => {
    const id = seed([text("t", paragraphs(9))]);
    await open(id);
    await caretIn("t");
    await page.keyboard.type(` ${prose(500, 14)}`, { delay: 0 }); await wait(); await saved();
    const before = words(pages(id));
    await body("t").evaluate((field) => { field.focus(); const node = field.children[2].firstChild; const range = document.createRange(); range.setStart(node, 5); range.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(range); });
    await body("t").evaluate((field) => { const node = field.children[2].lastChild; getSelection().collapse(node, node.data.length); });
    await page.keyboard.press("Enter"); await page.keyboard.press("/"); await wait(200);
    await page.keyboard.type("Divider"); await page.keyboard.press("Enter"); await wait(700); await saved();
    assert.deepEqual(words(pages(id)), before);
    assert.equal(blocks(id).filter((block) => block.type === "divider").length, 1);
    assert.equal(await troubles(), 0);
  }],
  ["a block put in at the foot of a page, or moved there, never tears the text that goes on", async () => {
    const id = seed([text("t", paragraphs(9)), text("z", "Danach.")]);
    await open(id);
    await caretIn("t");
    await page.keyboard.type(` ${prose(500, 14)}`, { delay: 0 }); await wait(); await saved();
    const before = words(pages(id));
    await page.locator(".ct-page-tools .ct-add-block").first().click();
    await page.locator('.ct-add-menu button', { hasText: "Quotation" }).click(); await wait(600);
    await page.keyboard.type("Ein Zitat."); await wait(); await saved();
    const order = () => pages(id).map((item) => item.blocks.map((block) => block.type === "text" ? (block.continued ? "text…" : "text") : block.type));
    assert.deepEqual(order(), [["text"], ["text…", "quote", "text"]], "it stands below the text");
    await page.keyboard.press("Escape"); await page.keyboard.press("Alt+ArrowUp"); await wait(700); await saved();
    assert.deepEqual(order(), [["quote", "text"], ["text…", "text"]], "and passes the text as one");
    assert.deepEqual(words(pages(id)), before);
    assert.equal(await troubles(), 0);
    await page.keyboard.press("Alt+ArrowDown"); await wait(700); await saved();
    assert.deepEqual(order(), [["text"], ["text…", "quote", "text"]]);
    assert.deepEqual(words(pages(id)), before);
  }],
  ["another typeface and back leaves the same pages, in one Undo each", async () => {
    const id = seed([[text("t", paragraphs(8))], [heading("h", "Zwei"), text("u", "Kurz.")]]);
    await open(id);
    const before = await shown();
    const type = page.locator('select[aria-label="Typography preset"]');
    for (const preset of ["archive", "literary", "classical"]) { await type.selectOption(preset); await wait(700); assert.equal(await troubles(), 0, preset); }
    assert.deepEqual(await shown(), before);
    await type.selectOption("literary"); await wait(700);
    const other = await shown();
    await page.locator('[aria-label="Undo"]').first().click(); await wait(500);
    assert.deepEqual([await shown(), await type.inputValue()], [before, "classical"]);
    await page.locator('[aria-label="Redo"]').first().click(); await wait(500);
    assert.deepEqual([await shown(), await type.inputValue()], [other, "literary"]);
  }],
  ["opening an article changes nothing, even one that is too full", async () => {
    const id = seed([[text("t", paragraphs(14))], [heading("h", "Zwei"), text("u", "Kurz.")]]);
    const start = JSON.stringify(articles.get(id));
    await open(id); await wait(900);
    assert.equal(await page.locator(".ct-overflow-note").count(), 1, "it is pointed out");
    await caretIn("u"); await page.keyboard.type(" Mehr."); await wait(); await saved();
    assert.equal(pages(id).length, 2, "writing elsewhere leaves it alone");
    assert.notEqual(JSON.stringify(articles.get(id)), start);
    await page.locator(".ct-overflow-note button").click(); await wait(900); await saved();
    assert.equal(pages(id).length, 3);
    assert.equal(await troubles(), 0);
    assert.equal(pages(id)[2].blocks[0].text, "Zwei");
    assert.deepEqual(words(pages(id)), `${paragraphs(14)} Kurz. Mehr.`.split(/\s+/));
  }],
  ["a page can be told to begin on its own, or to go on from the page before", async () => {
    const id = seed([[text("t", "Oben.")], [text("u", "Unten.")]]);
    await open(id);
    const act = async (index, name) => { await page.locator(".ct-page-tools .ct-menu-trigger, .ct-page-tools [aria-haspopup]").nth(index).click(); await page.locator('[role="menuitem"]', { hasText: name }).click(); await wait(600); };
    await act(1, "Continue from page before");
    assert.equal(await canvas.locator(".ct-live-page").count(), 1);
    await page.keyboard.press("Control+z"); await wait(500);
    assert.equal(await canvas.locator(".ct-live-page").count(), 2);
  }],
  ["closing the window in the middle of it loses nothing", async () => {
    const id = seed([text("t", paragraphs(9))]);
    await open(id);
    await caretIn("t");
    const typed = prose(500, 14);
    await page.keyboard.type(` ${typed}`, { delay: 0 });
    await page.reload();
    await canvas.locator(".ap-page").first().waitFor(); await wait(1500);
    const all = (await shown()).join(" ").split(/[\s|]+/).filter(Boolean).join(" ");
    assert.ok(all.replace(/\s/g, "").endsWith(typed.replace(/\s/g, "")), "the last word is there");
    assert.equal(all.replace(/\s/g, "").length, `${paragraphs(9)}${typed}`.replace(/\s/g, "").length);
  }],
]);
