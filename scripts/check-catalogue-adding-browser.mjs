// Adding blocks and pages in the real Article Designer: the thing first, its version on the page.
import assert from "node:assert/strict";
import { catalogueBrowser, heading, runChecks, text } from "./lib/catalogue-browser.mjs";

const bench = await catalogueBrowser("catalogue-adding");
const { page, canvas, seed, open, blocks, saved, articles, focus, body } = bench;
const wait = (ms = 250) => page.waitForTimeout(ms);
const menu = page.getByRole("dialog", { name: "Add block" });
const versions = page.locator(".ct-versions");
const chosen = () => versions.locator('[aria-checked="true"]').textContent();
const plus = () => canvas.locator(".ap-inline-add");
const start = async (more = []) => { const id = seed([heading("o", "", "opening"), text("t", "Erster Absatz."), ...more]); await open(id); return id; };
const add = async (name) => { await plus().first().click(); await menu.getByRole("button", { name, exact: true }).click(); await wait(); };
const nextPage = async (name) => { await page.locator(".ct-next-page").getByRole("button", { name, exact: true }).click(); await wait(400); };

await runChecks("Catalogue adding checks", bench, [
  ["the + stands where the page ends, and its menu has seven words", async () => {
    await start();
    assert.equal(await plus().count(), 1, "one + on the page, with nothing selected");
    const [button, last] = [await plus().boundingBox(), await canvas.locator('[data-block-id="t"]').boundingBox()];
    assert.ok(Math.abs(button.y + button.height / 2 - (last.y + last.height)) < 3 && button.x + button.width < last.x, "beside the end of the last block");
    assert.ok(Math.abs(button.width - 34) < 1.5, `it is 34 px on the screen (${button.width})`);
    await plus().click();
    assert.deepEqual(await menu.getByRole("button").allTextContents(), ["Text", "Heading", "Picture", "Table", "Quotation", "Note", "Divider"]);
    const box = await menu.boundingBox();
    assert.ok(box.y >= button.y + button.height && box.y - button.y - button.height < 20 && Math.abs(box.x - button.x) < 4, "it opens at the +");
    assert.equal(await page.locator(".ct-anchored-backdrop").evaluate((el) => { const style = getComputedStyle(el); return `${style.backgroundColor} ${style.backdropFilter}`; }), "rgba(0, 0, 0, 0) none", "and leaves the page in sight");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Text");
    await page.keyboard.press("ArrowUp");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Divider");
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await wait();
    assert.equal((await focus()).label, "Heading", "the keyboard chooses too");
  }],
  ["leaving the menu gives the caret back and changes nothing", async () => {
    const id = await start();
    await body("t").click(); await page.keyboard.press("End");
    await plus().click(); await page.keyboard.press("Escape"); await wait();
    assert.equal(await menu.count(), 0);
    await page.keyboard.type(" Weiter."); await saved();
    assert.deepEqual(blocks(id).map((block) => block.content ?? block.type), ["heading", "Erster Absatz. Weiter."]);
    await plus().click(); await page.mouse.click(1200, 700); await wait();
    assert.equal(await menu.count(), 0, "a press beside it closes it");
  }],
  ["the menu stays on the screen at the foot of a page", async () => {
    await start();
    const button = page.locator(".ct-page-tools .ct-add-block").first();
    await button.evaluate((el) => el.scrollIntoView({ block: "end" })); await wait();
    await button.click();
    const [box, at] = [await menu.boundingBox(), await button.boundingBox()];
    assert.ok(box.y >= 0 && box.y + box.height <= 900, `within the window (${box.y}–${box.y + box.height})`);
    assert.ok(box.x >= at.x + at.width, "beside the button, not over what stands above it");
    await page.keyboard.press("Escape");
  }],
  ["a note becomes a rule with its words, and the choice goes away with the selection", async () => {
    const id = await start([text("z", "Danach.")]);
    await body("t").click();
    await add("Note");
    assert.deepEqual(await versions.getByRole("radio").allTextContents(), ["Example", "Rule", "Comment", "Correction", "Tip"]);
    assert.equal(await chosen(), "Example");
    await versions.getByRole("radio", { name: "Rule" }).click(); await wait();
    assert.equal(await chosen(), "Rule");
    await page.keyboard.type("Bewegung nimmt sein."); await wait();
    assert.equal(await versions.count(), 0, "with a text below it, the choice makes way for writing");
    await saved();
    assert.deepEqual(blocks(id).map((block) => `${block.callout ?? block.type}:${block.content ?? ""}`), ["heading:", "text:Erster Absatz.", "rule:Bewegung nimmt sein.", "text:Danach."], "below the block it was added from, and the caret never left it");
    await body("t").click();
    await add("Note");
    await body("z").click({ timeout: 3000 }); await wait();
    assert.equal(await versions.count(), 0, "the next line can be pressed, and the choice is gone");
  }],
  ["at the end of a page a note can change after it was written", async () => {
    const id = await start();
    await add("Note"); await page.keyboard.type("Bewegung nimmt sein");
    await versions.getByRole("radio", { name: "Tip" }).click(); await wait();
    await page.keyboard.type("."); await saved();
    assert.deepEqual([blocks(id)[2].callout, blocks(id)[2].content], ["tip", "Bewegung nimmt sein."]);
  }],
  ["a heading is large or small", async () => {
    const id = await start();
    await add("Heading");
    await page.keyboard.type("Unterwegs");
    await versions.getByRole("radio", { name: "Small" }).click(); await wait();
    assert.equal(await chosen(), "Small");
    await page.keyboard.type("!"); await saved();
    assert.deepEqual([blocks(id)[2].level, blocks(id)[2].text], ["subheading", "Unterwegs!"], "with its words and the caret after them");
  }],
  ["a picture stands above or beside text, and no word is lost", async () => {
    const id = await start();
    await add("Picture");
    await page.getByRole("dialog", { name: "Picture" }).waitFor();
    await page.keyboard.press("Escape"); await wait();
    await versions.getByRole("radio", { name: "Beside text" }).click(); await wait();
    await canvas.locator(".ap-image-text .ap-text-body.ap-editable").click();
    await page.keyboard.type("Neben dem Bild.");
    assert.equal(await chosen(), "Beside text");
    await versions.getByRole("radio", { name: "Full width" }).click(); await wait(); await saved();
    assert.deepEqual(blocks(id).slice(2).map((block) => block.content ?? block.type), ["image", "Neben dem Bild."]);
  }],
  ["a divider is a line, a space or writing lines; the cross takes it away again", async () => {
    const id = await start([text("z", "Danach.")]);
    await body("t").click();
    await add("Divider");
    assert.deepEqual(await versions.getByRole("radio").allTextContents(), ["Ornament", "Line", "Space", "Writing lines"]);
    await versions.getByRole("radio", { name: "Writing lines" }).click(); await wait(); await saved();
    assert.deepEqual([blocks(id)[2].style, blocks(id)[2].lines], ["lines", 6]);
    await versions.getByRole("radio", { name: "Line", exact: true }).click(); await wait(); await saved();
    assert.deepEqual([blocks(id)[2].style, blocks(id)[2].lines], ["rule", undefined]);
    await versions.getByRole("button", { name: "Remove this block" }).click(); await wait(); await saved();
    assert.equal(blocks(id).length, 3);
    await page.keyboard.press("Control+z"); await wait(); await saved();
    assert.equal(blocks(id)[2].style, "rule", "and Undo brings it back");
  }],
  ["text, a table and a quotation are ready to write in at once", async () => {
    const id = await start();
    await add("Quotation"); await page.keyboard.type("Es irrt der Mensch.");
    assert.equal(await versions.count(), 0, "one version, so nothing to choose");
    await add("Table"); await page.keyboard.type("Verb"); await wait();
    await add("Text"); await page.keyboard.type("Schluss."); await saved();
    const [quotation, table, last] = blocks(id).slice(2);
    assert.equal(quotation.text, "Es irrt der Mensch.");
    assert.match(table.content, /^\| Verb \|/);
    assert.equal(last.content, "Schluss.");
  }],
  ["/ offers the same seven, and finds everything by name in three languages", async () => {
    const id = await start();
    const find = async (typed) => {
      await body("t").click(); await page.keyboard.press("End"); await page.keyboard.press("Control+/");
      await page.keyboard.type(typed); await wait(100);
      return page.locator(".ct-quick-block-items button").allTextContents();
    };
    assert.deepEqual(await find(""), ["Text", "Heading", "Picture", "Table", "Quotation", "Note", "Divider"]);
    await page.keyboard.press("Escape");
    for (const [typed, name] of [["règle", "Rule"], ["zitat", "Quotation"], ["caption", "Caption and source"], ["details", "Details"], ["photo", "Picture"]]) {
      assert.equal((await find(typed))[0], name); await page.keyboard.press("Escape"); await wait(60);
    }
    await find("Regel"); await page.keyboard.press("Enter"); await wait(); await page.keyboard.type("Merke."); await saved();
    assert.deepEqual([blocks(id)[2].callout, blocks(id)[2].content], ["rule", "Merke."]);
  }],
  ["the next page is one press away, and its layout is chosen on it", async () => {
    const id = await start();
    assert.deepEqual(await page.locator(".ct-next-page button").allTextContents(), ["Text", "Picture", "Contents", "Cover"]);
    await nextPage("Text");
    assert.equal(await page.locator(".ct-page-slot").count(), 2);
    assert.deepEqual(await versions.getByRole("radio").allTextContents(), ["Plain", "New section", "With quotation"]);
    const top = await versions.boundingBox();
    assert.ok(top.y > 60 && top.y < 500, `the choice is in sight (${top.y})`);
    await versions.getByRole("radio", { name: "New section" }).click(); await wait(400);
    assert.equal((await focus()).label, "Heading", "ready for its heading");
    await page.keyboard.type("Zustand"); await page.keyboard.press("Tab"); await wait(500); await saved();
    assert.equal(await versions.count(), 0, "a page with words keeps its layout");
    assert.deepEqual(articles.get(id).pages[1].blocks.map((block) => block.text ?? block.type), ["Zustand", "text"]);
  }],
  ["a picture page, a contents page and a cover from the page list", async () => {
    const id = await start();
    const fromRail = async (name) => { await page.locator(".ct-rail-add").click(); await page.getByRole("dialog", { name: "Add page" }).getByRole("button", { name, exact: true }).click(); await wait(400); };
    await fromRail("Picture");
    await versions.getByRole("radio", { name: "Full page" }).click(); await wait(400); await saved();
    assert.deepEqual(articles.get(id).pages[1].blocks.map((block) => block.type), ["image"]);
    await fromRail("Contents");
    await versions.getByRole("radio", { name: "Minimal" }).click(); await wait(); await saved();
    assert.equal(articles.get(id).pages[2].blocks[0].style, "minimal");
    await fromRail("Cover");
    await versions.getByRole("radio", { name: "Type only" }).click(); await wait(); await saved();
    assert.equal(articles.get(id).pages[3].blocks[0].style, "plain");
    await versions.getByRole("button", { name: "Remove page 4" }).click(); await wait(); await saved();
    assert.equal(articles.get(id).pages.length, 3, "taken away without a question");
    await page.keyboard.press("Control+z"); await wait(); await saved();
    assert.equal(articles.get(id).pages.length, 4);
  }],
  ["a contents page added by mistake goes away with its cross", async () => {
    const id = await start();
    await nextPage("Contents");
    await versions.getByRole("button", { name: "Remove page 2" }).click(); await wait(); await saved();
    assert.deepEqual(articles.get(id).pages.map((item) => item.blocks.map((block) => block.type)), [["heading", "text"]]);
  }],
  ["on a phone the menu and the choices fit the screen", async () => {
    await page.setViewportSize({ width: 390, height: 780 });
    await start();
    assert.ok((await plus().boundingBox()).width >= 18);
    await page.locator(".ct-page-tools .ct-add-block").first().click();
    let box = await menu.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 780);
    await menu.getByRole("button", { name: "Note" }).click(); await wait(400);
    box = await versions.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390, `the versions fit (${box.x}–${box.x + box.width})`);
    await page.setViewportSize({ width: 1440, height: 900 });
  }],
]);
