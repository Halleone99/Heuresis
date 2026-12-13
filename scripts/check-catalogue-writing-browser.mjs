// Writing in the Catalogue designer behaves like a document editor (audit of 13 December 2026):
// the caret is never left nowhere, blocks chosen at the caret go at the caret's line, the
// last words survive a refresh, empty lines are content, and pasted formatting is kept.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { createServer } from "vite";

const userId = randomUUID();
const date = new Date().toISOString();
const articles = new Map();
const text = (id, content = "") => ({ id, type: "text", content, align: "justify", columns: 1 });
const heading = (id, value = "", level = "section") => ({ id, type: "heading", level, kicker: "", text: value, intro: "", align: "left" });
function seed(blocks, title = "Writing check") {
  const id = randomUUID();
  articles.set(id, { id, user_id: userId, title, status: "draft", updated_at: date, created_at: date, deleted_at: null, pages: [{ id: randomUUID(), blocks }] });
  return id;
}

const folder = mkdtempSync("catalogue-writing-test-");
process.env.VITE_SUPABASE_URL = "https://catalogue-writing.test";
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "test-key";
writeFileSync(`${folder}/index.html`, '<!doctype html><html><body><div id="root"></div><script type="module" src="./fixture.tsx"></script></body></html>');
writeFileSync(`${folder}/fixture.tsx`, `
  import React from "react";
  import { createRoot } from "react-dom/client";
  import CatalogueSection from "../src/components/catalogue/CatalogueSection";
  import { WorkspaceProvider } from "../src/components/workspace/WorkspaceContext";
  import "../src/components/workspace/workspace.css";
  const userId = ${JSON.stringify(userId)};
  createRoot(document.getElementById("root")!).render(
    <WorkspaceProvider userId={userId} section="catalogue" onSection={() => {}}>
      <CatalogueSection userId={userId} />
    </WorkspaceProvider>
  );
`);

const server = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/${folder}/`;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let revision = 0;
  await context.route("https://catalogue-writing.test/**", async (route) => {
    const request = route.request();
    const target = new URL(request.url());
    let json = [];
    if (target.pathname.endsWith("/catalogue_articles")) {
      const id = target.searchParams.get("id")?.replace(/^eq\./, "");
      if (request.method() === "PATCH" && id && articles.has(id)) {
        const current = articles.get(id);
        assert.equal(target.searchParams.get("updated_at"), `eq.${current.updated_at}`, "save uses the current revision");
        articles.set(id, { ...current, ...request.postDataJSON(), updated_at: new Date(Date.parse(date) + ++revision).toISOString() });
        json = [articles.get(id)];
      } else json = id ? [articles.get(id)].filter(Boolean) : [...articles.values()];
      if ((request.headers().accept ?? "").includes("vnd.pgrst.object")) {
        return json.length === 1 ? route.fulfill({ json: json[0] }) : route.fulfill({ status: 406, json: { code: "PGRST116", message: "no rows" } });
      }
    }
    await route.fulfill({ json });
  });
  const page = await context.newPage();
  const stage = page.locator(".ct-canvas");
  const body = (id) => stage.locator(`[data-block-id="${id}"] .ap-text-body.ap-editable`);
  const stored = (id) => articles.get(id).pages.flatMap((item) => item.blocks);
  const focusedBlock = () => page.evaluate(() => document.activeElement?.closest("[data-block-id]")?.dataset.blockId ?? null);
  const focusIn = (selector) => page.waitForFunction((selector) => Boolean(document.activeElement?.closest(selector)), selector, { timeout: 3000 });
  const saved = () => page.waitForFunction(() => document.querySelector(".ct-save")?.textContent === "Saved");
  const open = async (id) => {
    await page.goto("about:blank");
    await page.goto(url);
    await page.evaluate(({ userId, id }) => sessionStorage.setItem(`heuresis.catalogue.route.v1:${userId}`, JSON.stringify({ view: "design", id })), { userId, id });
    await page.reload();
    await stage.locator(".ap-page").first().waitFor();
    await page.evaluate(() => document.fonts.ready);
  };

  // 1. Enter at the end of a title or heading continues in the text below.
  let id = seed([heading("o", "", "opening"), heading("h", "Der Dativ"), text("t", "Absatz.")], "");
  await open(id);
  await stage.locator(".ap-title.ap-editable").click();
  await page.keyboard.type("Grammatik");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => Boolean(document.activeElement?.closest(".ct-live-page .ap-text-body")), null, { timeout: 3000 })
    .catch(() => assert.fail("Enter in the title keeps the caret in the article, in a text below it"));
  await stage.locator('[data-block-id="h"] .ap-section-title').click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.closest("[data-block-id]")?.dataset.blockId === "t", null, { timeout: 2000 })
    .catch(() => assert.fail("Enter in a heading continues in the text below"));
  await page.keyboard.type("Neuer Absatz.");
  await page.keyboard.press("Control+s");
  await saved();
  assert.equal(stored(id).find((block) => block.id === "t").content, "Neuer Absatz.\nAbsatz.", "a new paragraph starts under the heading");
  assert.equal(articles.get(id).title, "Grammatik");

  // 2. The slash menu opens on a new empty line and puts the block at that line.
  id = seed([heading("o", "", "opening"), text("t", "Erster Absatz.\nZweiter Absatz.")]);
  await open(id);
  await body("t").locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.press("/");
  const quick = page.getByRole("dialog", { name: "Quick add block" });
  await quick.waitFor();
  await page.keyboard.type("Subheading");
  await page.keyboard.press("Enter");
  await focusIn(".ap-heading.is-subheading");
  await page.keyboard.type("Zwischentitel");
  await page.keyboard.press("Control+s");
  await saved();
  let blocks = stored(id);
  assert.deepEqual(blocks.map((block) => block.type === "text" ? block.content : block.type === "heading" ? `${block.level}:${block.text}` : block.type),
    ["opening:", "Erster Absatz.", "subheading:Zwischentitel", "Zweiter Absatz."], "the subheading is placed at the caret's line; the empty line is not kept");
  assert.ok(!blocks.some((block) => block.type === "text" && block.content.includes("/")), "the slash is not typed");
  // Undo takes back the typing, then the insertion: the text block is whole again, with the
  // empty line that was typed before the slash.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await saved();
  assert.deepEqual(stored(id).map((block) => block.content ?? block.level), ["opening", "Erster Absatz.\n\nZweiter Absatz."]);

  // 3. Ctrl+Enter adds a block just below the caret's line.
  id = seed([heading("o", "", "opening"), text("t", "Eins.\nZwei.\nDrei.")]);
  await open(id);
  await body("t").locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+Enter");
  await page.waitForFunction(() => { const id = document.activeElement?.closest("[data-block-id]")?.dataset.blockId; return Boolean(id && id !== "t"); }, null, { timeout: 3000 });
  await page.keyboard.type("Neu");
  await page.keyboard.press("Control+s");
  await saved();
  assert.deepEqual(stored(id).filter((block) => block.type === "text").map((block) => block.content), ["Eins.", "Neu", "Zwei.\nDrei."]);

  // 4. Arrows leave a field at its edge; Backspace removes an empty text block.
  id = seed([heading("o", "", "opening"), text("t", "Oben."), text("u", ""), text("v", "Unten.")]);
  await open(id);
  await body("t").click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowDown");
  assert.equal(await focusedBlock(), "u", "ArrowDown on the last line moves to the next block");
  await page.keyboard.press("ArrowDown");
  assert.equal(await focusedBlock(), "v");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Backspace");
  await page.waitForFunction(() => document.activeElement?.closest("[data-block-id]")?.dataset.blockId === "t", null, { timeout: 2000 })
    .catch(() => assert.fail("Backspace in an empty block returns to the end of the previous one"));
  await page.keyboard.type(" Weiter");
  await page.keyboard.press("Control+s");
  await saved();
  assert.deepEqual(stored(id).filter((block) => block.type === "text").map((block) => block.content), ["Oben. Weiter", "Unten."]);

  // 5. Undo while typing keeps the caret in the field.
  id = seed([heading("o", "", "opening"), text("t", "")]);
  await open(id);
  await body("t").click();
  await page.keyboard.type("Hallo Welt");
  await page.waitForTimeout(2600); // typing more than 1.6 s apart is a separate undo step
  await page.keyboard.type(" und mehr");
  await page.keyboard.press("Control+z");
  await page.waitForFunction(() => document.activeElement?.closest("[data-block-id]")?.dataset.blockId === "t"
    && document.activeElement.textContent === "Hallo Welt", null, { timeout: 3000 });
  await page.keyboard.type("!");
  assert.equal(await body("t").innerText(), "Hallo Welt!", "typing continues after undo");

  // 6. Empty lines are content: no placeholder over them, and they count when measured.
  id = seed([heading("o", "", "opening"), text("t", "\n\n"), text("u", "Danach.")]);
  await open(id);
  assert.equal(await body("t").getAttribute("data-empty"), null);
  const heights = await page.evaluate(() => {
    const canvas = document.querySelector(".ct-canvas");
    const field = document.querySelector('.ct-live-page [data-block-id="t"] .ap-text-body');
    const shown = field.getBoundingClientRect().height;
    canvas.classList.add("is-measuring");
    const measured = field.getBoundingClientRect().height;
    canvas.classList.remove("is-measuring");
    return { shown, measured };
  });
  assert.ok(heights.measured > 0 && Math.abs(heights.measured - heights.shown) < 1, "empty lines keep their space when the page is measured");

  // 7. A click in the empty part of the page below the last block continues the writing there.
  await page.mouse.click(...await (async () => { const box = await stage.locator(".ct-live-page").boundingBox(); return [box.x + box.width / 2, Math.min(box.y + box.height * 0.7, 860)]; })());
  assert.equal(await focusedBlock(), "u");
  await page.keyboard.type(" Ende");
  await page.keyboard.press("Control+s");
  await saved();
  assert.equal(stored(id).find((block) => block.id === "u").content, "Danach. Ende");

  // 8. Pasting formatted text keeps its structure; Google Docs' outer <b> is not bold.
  id = seed([heading("o", "", "opening"), text("t", ""), text("u", "")]);
  await open(id);
  await body("t").click();
  await body("t").evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/html", `<meta charset="utf-8"><b style="font-weight:normal" id="docs-internal-guid-1"><h2>Der Akkusativ</h2>
      <p><span style="font-weight:700">Akkusativ</span> ist der vierte Fall.</p>
      <ul><li><p>den Hund</p></li><li><p>die Katze</p></li></ul><p>Er antwortet auf <span style="font-style:italic">wen?</span></p></b>
      <img src="x" onerror="window.__pasteRan = true">`);
    data.setData("text/plain", "Der Akkusativ\n\nAkkusativ ist der vierte Fall.\n\nden Hund\ndie Katze\n\nEr antwortet auf wen?");
    element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await page.keyboard.press("Control+s");
  await saved();
  assert.equal(stored(id).find((block) => block.id === "t").content,
    "# Der Akkusativ\n**Akkusativ** ist der vierte Fall.\n- den Hund\n- die Katze\nEr antwortet auf *wen?*");
  assert.equal(await page.evaluate(() => window.__pasteRan ?? false), false, "pasted HTML is parsed inertly");
  // Plain text is still inserted exactly as it is.
  await body("u").click();
  await body("u").evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "\nZwei  Leerzeichen\n\nnach der Lücke");
    element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await page.keyboard.press("Control+s");
  await saved();
  assert.equal(stored(id).find((block) => block.id === "u").content, "\nZwei  Leerzeichen\n\nnach der Lücke");

  // 9. The last words typed before a refresh are kept on the device and restored.
  id = seed([heading("o", "", "opening"), text("t", "Anfang.")]);
  await open(id);
  await body("t").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" vor dem Neuladen");
  await page.reload();
  await body("t").waitFor();
  await page.waitForFunction(() => document.querySelector('.ct-live-page [data-block-id] .ap-text-body')?.textContent?.includes("Neuladen"), null, { timeout: 5000 });
  await saved();
  assert.equal(stored(id).find((block) => block.id === "t").content, "Anfang. vor dem Neuladen");

  // 10. The heading toolbar has no formatting buttons that would act on its introduction.
  id = seed([heading("o", "", "opening"), heading("h", "Der Dativ"), text("t", "Absatz.")]);
  await open(id);
  await stage.locator('[data-block-id="h"] .ap-section-title').click();
  const toolbar = page.getByRole("toolbar", { name: "Heading options" });
  await toolbar.waitFor();
  assert.equal(await toolbar.getByRole("button", { name: "Bold", exact: true }).count(), 0);
  assert.equal(await page.getByRole("toolbar", { name: "Text options" }).count(), 0);

  // 11. The toolbar has its own row: it never covers the page, and selecting moves nothing.
  id = seed([heading("o", "", "opening"), text("t", "Oben."), heading("h", "Der Dativ"), text("u", "Unten.")]);
  await open(id);
  const top = async (selector) => (await stage.locator(selector).boundingBox()).y;
  const before = { page: await top(".ct-live-page"), below: await top('[data-block-id="u"]') };
  await body("t").click();
  const bar = await page.locator(".ct-format-bar").boundingBox();
  const tools = await page.locator(".ct-format-bar .ct-block-toolbar").boundingBox();
  assert.ok(tools && tools.y >= bar.y && tools.y + tools.height <= bar.y + bar.height + 1, "the toolbar sits in its row");
  assert.ok((await stage.boundingBox()).y >= bar.y + bar.height - 1, "the pages start below the toolbar row");
  assert.equal(await top(".ct-live-page"), before.page, "selecting a block does not move the page");

  // 12. Optional fields appear on request only: clicking a heading moves nothing.
  await stage.locator('[data-block-id="h"] .ap-section-title').click();
  assert.equal(await top('[data-block-id="u"]'), before.below, "clicking a heading leaves the text below in place");
  assert.equal(await stage.locator('[data-block-id="h"] .ap-standfirst').count(), 0);
  await page.getByRole("button", { name: "Add a field" }).click();
  await page.getByRole("menuitem", { name: "Introduction" }).click();
  await focusIn('[data-block-id="h"] .ap-standfirst');
  await page.keyboard.type("Der dritte Fall.");
  await body("u").click();
  await page.keyboard.press("Control+s");
  await saved();
  assert.equal(stored(id).find((block) => block.id === "h").intro, "Der dritte Fall.");
  assert.equal(await stage.locator('[data-block-id="h"] .ap-standfirst').count(), 1, "a field with content stays");
  await stage.locator('[data-block-id="h"] .ap-section-title').click();
  await page.getByRole("button", { name: "Add a field" }).click();
  await page.getByRole("menuitem", { name: "Label" }).click();
  await focusIn('[data-block-id="h"] .ap-kicker');
  await body("u").click();
  await stage.locator('[data-block-id="h"] .ap-kicker').waitFor({ state: "detached", timeout: 3000 })
    .catch(() => assert.fail("an empty field hides again when its block is left"));

  // 13. A selected block is removed with Delete only.
  await body("t").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Backspace");
  assert.equal(await stage.locator('[data-block-id="t"]').count(), 1, "Backspace after Escape keeps the block");
  await page.keyboard.press("Delete");
  assert.equal(await stage.locator('[data-block-id="t"]').count(), 0, "Delete removes the selected block");
  await page.keyboard.press("Control+z");
  await stage.locator('[data-block-id="t"]').waitFor();

  // 14. The list shortcut can be taken back at once with Backspace or Ctrl+Z.
  id = seed([heading("o", "", "opening"), text("t", "")]);
  await open(id);
  await body("t").click();
  await page.keyboard.type("1. ");
  assert.equal(await body("t").locator("ol").count(), 1, "\"1. \" starts a numbered list");
  await page.keyboard.press("Backspace");
  assert.equal(await body("t").locator("ol").count(), 0, "Backspace straight away gives back the typed characters");
  await page.keyboard.type("Person Singular: ich");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- ");
  assert.equal(await body("t").locator("ul").count(), 1);
  await page.keyboard.press("Control+z");
  assert.equal(await body("t").locator("ul").count(), 0, "Ctrl+Z straight away gives back the typed characters");
  await page.keyboard.type("du");
  await page.keyboard.press("Control+s");
  await saved();
  const lines = () => body("t").locator("p").allTextContents();
  assert.deepEqual(await lines(), ["1. Person Singular: ich", "- du"]);
  await open(id);
  assert.deepEqual(await lines(), ["1. Person Singular: ich", "- du"], "the typed characters stay text after reopening");
  assert.equal(await body("t").locator("ol, ul").count(), 0);

  console.log("Catalogue writing checks passed in Chromium.");
} finally {
  await browser?.close();
  await server.close();
  rmSync(folder, { recursive: true, force: true });
}
