import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { createServer } from "vite";

const userId = randomUUID();
const articleId = randomUUID();
const textId = randomUUID();
const legacyId = randomUUID();
const date = new Date().toISOString();
let article = {
  id: articleId, user_id: userId, title: "Catalogue editing", status: "draft",
  updated_at: date, created_at: date, deleted_at: null,
  pages: [{ id: randomUUID(), blocks: [
    { id: textId, type: "text", content: "", align: "left", columns: 1 },
    { id: legacyId, type: "text", content: "4. Existing item\n5. Another item", align: "left", columns: 1 },
  ] }],
};
const folder = mkdtempSync("catalogue-editor-test-");
process.env.VITE_SUPABASE_URL = "https://catalogue-editor.test";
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

const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/${folder}/`;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(({ userId, articleId }) => {
    sessionStorage.setItem(`heuresis.catalogue.route.v1:${userId}`, JSON.stringify({ view: "design", id: articleId }));
  }, { userId, articleId });
  let revision = 0;
  await context.route("https://catalogue-editor.test/**", async (route) => {
    const request = route.request();
    const target = new URL(request.url());
    let json = [];
    if (target.pathname.endsWith("/catalogue_articles")) {
      if (request.method() === "PATCH") {
        assert.equal(target.searchParams.get("updated_at"), `eq.${article.updated_at}`, "save uses the current revision");
        article = { ...article, ...request.postDataJSON(), updated_at: new Date(Date.parse(date) + ++revision).toISOString() };
      }
      json = [article];
    }
    await route.fulfill({ json });
  });
  const page = await context.newPage();
  await page.goto(url);
  const stage = page.locator(".ct-canvas");
  const field = stage.locator(`[data-block-id="${textId}"] .ap-text-body.ap-editable`);
  const legacy = stage.locator(`[data-block-id="${legacyId}"] ol`);
  const saved = () => page.waitForFunction(() => document.querySelector(".ct-save")?.textContent === "Saved");
  await field.click();
  await field.press("1");
  await field.press(".");
  await field.press("Space");
  await page.keyboard.type("First  item");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("Same item");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Second item");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("2026. Still a paragraph");
  assert.equal(await field.locator("ol > li").count(), 2);
  assert.equal(await field.locator("ol > li").first().innerText(), "First  item\nSame item");
  assert.equal(await field.locator("p").last().textContent(), "2026. Still a paragraph");
  assert.equal(await legacy.getAttribute("start"), "4");

  await page.keyboard.press("Enter");
  await field.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "Pasted  words\n\n\nAfter the gap");
    element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await page.keyboard.press("Control+s");
  await saved();
  assert.equal(await field.evaluate((el) => document.activeElement === el), true, "Ctrl+S keeps the editor focused");
  await page.keyboard.insertText(" continued");
  await page.keyboard.press("Control+s");
  await saved();
  const expected = "1. First  item\u2028Same item\n2. Second item\n2026\\. Still a paragraph\nPasted  words\n\n\nAfter the gap continued";
  assert.equal(article.pages[0].blocks[0].content, expected);
  await page.reload();
  await field.waitFor();
  assert.equal(await field.locator("ol > li").count(), 2);
  assert.equal(await field.locator("ol > li").first().locator("br").count(), 1);
  assert.equal(await field.locator("p").count(), 5);
  assert.equal(await field.locator("p").first().textContent(), "2026. Still a paragraph");
  assert.equal(await field.locator("p").nth(1).textContent(), "Pasted  words");
  assert.equal(await field.evaluate((el) => getComputedStyle(el).whiteSpace), "pre-wrap");

  await field.locator("p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" in the draft");
  await page.getByRole("button", { name: "More block actions" }).click();
  await page.getByRole("menuitem", { name: "Duplicate block" }).click();
  await saved();
  assert.equal(article.pages[0].blocks.length, 3);
  const [original, copy] = article.pages[0].blocks;
  assert.equal(original.content, expected + " in the draft");
  assert.notEqual(copy.id, original.id);
  assert.deepEqual({ ...copy, id: original.id }, original);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await saved();
  assert.equal(article.pages[0].blocks.length, 2);

  const block = stage.locator(`[data-block-id="${textId}"]`);
  // Arrows move whole blocks only after leaving the text field; the selected
  // block stays selected and boundary presses do not pollute undo history.
  const blockOrder = () => stage.locator(".ct-live-page [data-block-id]").evaluateAll((els) => els.map((el) => el.dataset.blockId));
  await field.click();
  await page.keyboard.press("ArrowDown");
  assert.deepEqual(await blockOrder(), [textId, legacyId], "typing arrows must not reorder blocks");
  await page.keyboard.press("Escape");
  assert.equal(await block.getAttribute("data-selected"), "true");
  // A selected block is only removed with Delete and only moved with Alt+arrows: Backspace
  // does nothing, and the plain arrows go to the neighbouring block.
  await page.keyboard.press("Backspace");
  assert.equal(await block.count(), 1, "Backspace after Escape does not delete the block");
  await page.keyboard.press("ArrowDown");
  assert.deepEqual(await blockOrder(), [textId, legacyId], "plain arrows do not move blocks");
  assert.equal(await stage.locator(`[data-block-id="${legacyId}"]`).getAttribute("data-selected"), "true", "plain arrows select the next block");
  await page.keyboard.press("ArrowUp");
  assert.equal(await block.getAttribute("data-selected"), "true");
  await page.keyboard.press("Alt+ArrowDown");
  await saved();
  assert.deepEqual(article.pages[0].blocks.map((b) => b.id), [legacyId, textId]);
  assert.equal(await block.getAttribute("data-selected"), "true");
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("Control+z");
  await saved();
  assert.deepEqual(await blockOrder(), [textId, legacyId], "undo skips boundary no-op");
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("Alt+ArrowUp");
  await saved();
  assert.deepEqual(await blockOrder(), [textId, legacyId]);
  await page.keyboard.press("Enter");
  assert.equal(await field.evaluate((el) => document.activeElement === el), true, "Enter resumes editing");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Select blocks", exact: true }).click();
  await page.keyboard.press("ArrowDown");
  await saved();
  assert.deepEqual(await blockOrder(), [legacyId, textId]);
  await page.keyboard.press("ArrowUp");
  await saved();
  assert.deepEqual(await blockOrder(), [textId, legacyId]);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await field.click();
  const style = page.getByRole("combobox", { name: "Block style" });
  assert.deepEqual(await style.locator("option").allTextContents(), ["Text", "Heading", "Subheading", "Quotation", "Example", "Rule", "Comment", "Correction", "Tip"]);
  await style.selectOption("example");
  await saved();
  assert.equal(await block.locator(".ap-callout-label").textContent(), "Example");
  assert.equal(article.pages[0].blocks[0].content, original.content);
  await style.selectOption("comment");
  await saved();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await saved();
  assert.equal(await block.getAttribute("data-callout"), "example");
  await page.reload();
  assert.equal(await block.getAttribute("data-callout"), "example");

  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const previewBlock = page.locator(`.ct-reader [data-block-id="${textId}"]`);
  const preview = previewBlock.locator(".ap-text-body");
  await preview.waitFor();
  assert.equal(await previewBlock.locator(".ap-callout-label").textContent(), "Example");
  assert.equal(await preview.locator("ol > li").first().locator("br").count(), 1);
  assert.equal(await preview.locator("p").count(), 5);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await field.click();
  await page.locator(".ct-block-toolbar.is-docked").getByRole("combobox", { name: "Block style" }).selectOption("rule");
  await saved();
  assert.equal(await block.locator(".ap-callout-label").textContent(), "Rule");
  await style.selectOption("text");
  await saved();
  assert.equal(await block.getAttribute("data-callout"), null);
  assert.equal(article.pages[0].blocks[0].content, original.content);
  await page.getByRole("button", { name: "More block actions" }).click();
  await page.getByRole("menuitem", { name: "Space above: large" }).click();
  await saved();
  assert.equal(article.pages[0].blocks[0].spaceBefore, "large");

  const legacyField = stage.locator(`[data-block-id="${legacyId}"] .ap-text-body.ap-editable`);
  await legacyField.locator("li").last().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("1.");
  await page.keyboard.press("Space");
  await page.keyboard.type("A new list starts at one");
  await page.keyboard.press("Control+s");
  await saved();
  await page.reload();
  await legacyField.waitFor();
  assert.equal(await legacyField.locator("ol").count(), 2);
  assert.equal(await legacyField.locator("ol").first().getAttribute("start"), "4");
  assert.equal(await legacyField.locator("ol").last().getAttribute("start"), null);
  assert.equal(await legacyField.locator("ol").last().innerText(), "A new list starts at one");

  const entries = Array.from({ length: 75 }, (_, i) => `${i + 4}. Entry ${i + 4}`);
  const flowed = await page.evaluate(async ({ article, entries }) => {
    const { flowOverflow } = await import("/src/components/catalogue/stage.tsx");
    const { normaliseArticle } = await import("/src/lib/catalogue/model.ts");
    const original = normaliseArticle(article);
    const page = original.pages[0];
    return flowOverflow({ ...original, pages: [{ ...page, blocks: [{ ...page.blocks[0], content: entries.join("\n") }] }] });
  }, { article, entries });
  assert.equal(flowed.unresolved.length, 0);
  assert.ok(flowed.pages.length > 1);
  assert.deepEqual(flowed.pages.flatMap((page) => page.blocks.flatMap((block) => block.content.split("\n"))), entries);
  // Exercise the new menu items themselves, not just the page renderer.
  await page.getByRole("button", { name: "Add block", exact: true }).first().click();
  await page.getByRole("dialog", { name: "Add block" }).getByRole("button", { name: "Heading", exact: true }).click();
  await page.getByRole("radio", { name: "Small", exact: true }).click();
  const sub = stage.locator(".ap-heading.is-subheading");
  await sub.locator("h3").fill("Practical application");
  await page.keyboard.press("Control+s");
  await saved();
  assert.ok(article.pages[0].blocks.some((block) => block.type === "heading" && block.level === "subheading" && block.text === "Practical application"));
  await sub.locator("h3").press("Control+/");
  await page.getByRole("textbox", { name: "Find a block" }).fill("contents");
  await page.getByRole("textbox", { name: "Find a block" }).press("Enter");
  const toc = stage.locator(".ap-toc");
  await toc.waitFor();
  assert.equal(await toc.locator(".ap-toc-sub .ap-toc-name").textContent(), "Practical application");
  await saved();
  await page.reload();
  await toc.waitFor();
  assert.equal(await toc.locator(".ap-toc-sub .ap-toc-name").textContent(), "Practical application");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Add block", exact: true }).first().click();
  await page.getByRole("dialog", { name: "Add block" }).getByRole("button", { name: "Note", exact: true }).click();
  await page.getByRole("radio", { name: "Rule", exact: true }).click();
  const rule = stage.locator('.ap-text[data-callout="rule"]');
  await rule.locator(".ap-text-body").fill("Test principle.");
  await rule.getByRole("textbox", { name: "Callout label" }).fill("First principle");
  await page.keyboard.press("Control+s");
  await saved();
  assert.ok(article.pages[0].blocks.some((block) => block.callout === "rule" && block.calloutLabel === "First principle"));
  if (await page.getByRole("button", { name: "Show pages", exact: true }).count()) await page.getByRole("button", { name: "Show pages", exact: true }).click();
  const rail = page.locator(".ct-rail");
  const railRow = rail.locator("li").first();
  const assertMenuOnRight = async () => {
    const menu = page.getByRole("menu", { name: "Page actions" });
    await menu.waitFor();
    const [rowBounds, menuBounds] = await Promise.all([railRow.boundingBox(), menu.boundingBox()]);
    assert.ok(rowBounds && menuBounds && menuBounds.x >= rowBounds.x + rowBounds.width, "page actions open to the right of the page row");
    assert.ok(menuBounds.x + menuBounds.width <= 1440 && menuBounds.y + menuBounds.height <= 900, "page actions remain within the viewport");
  };
  await railRow.hover();
  await rail.getByRole("button", { name: "Page 1 actions", exact: true }).click();
  await assertMenuOnRight();
  await page.keyboard.press("Escape");
  await rail.getByRole("button", { name: "Page 1", exact: true }).click({ button: "right" });
  await assertMenuOnRight();
  await page.getByRole("menu", { name: "Page actions" }).getByRole("menuitem", { name: "Rename page" }).click();
  await page.getByRole("dialog", { name: "Rename page" }).getByRole("textbox", { name: /Page name/ }).fill("Guide notes");
  await page.getByRole("button", { name: "Save name", exact: true }).click();
  await saved();
  assert.equal(article.pages[0].name, "Guide notes");
  await page.reload();
  await rule.waitFor();
  assert.equal(await rule.locator(".ap-callout-label").textContent(), "First principle");
  if (await page.getByRole("button", { name: "Show pages", exact: true }).count()) await page.getByRole("button", { name: "Show pages", exact: true }).click();
  assert.equal(await rail.locator(".ct-rail-name").first().textContent(), "Guide notes");
  {
    const pageRail = page.getByRole("complementary", { name: "Pages" });
    const pages = pageRail.locator(".ct-rail-page");
    while (await pages.count() < 3) {
      const expected = await pages.count() + 1;
      await pageRail.getByRole("button", { name: "Add page", exact: true }).click();
      await page.getByRole("dialog", { name: "Add page" }).getByRole("button", { name: "Text", exact: true }).click();
      await page.waitForFunction((count) => document.querySelectorAll(".ct-rail-page").length === count, expected);
    }
    await pages.nth(0).click();
    await pages.nth(2).click({ modifiers: ["Control"] });
    assert.equal(await pageRail.locator(".ct-rail-page[aria-pressed=true]").count(), 2);
    assert.equal(await pages.nth(1).getAttribute("aria-pressed"), "false");
    await pages.nth(2).click({ modifiers: ["Control"] });
    assert.equal(await pageRail.locator(".ct-rail-page[aria-pressed=true]").count(), 1);
    await pages.nth(1).click({ modifiers: ["Control"] });
    await pageRail.getByRole("button", { name: "Clear page selection" }).click();
    assert.equal(await pageRail.locator(".ct-rail-page[aria-pressed=true]").count(), 0);
    await pages.nth(0).click();
    await pages.nth(2).click({ modifiers: ["Control"] });
    await pages.nth(1).click();
    assert.equal(await pageRail.locator(".ct-rail-page[aria-pressed=true]").count(), 1);
    assert.equal(await pages.nth(1).getAttribute("aria-pressed"), "true");
  }
  // Quick insertion preserves existing text and opens the new block for typing.
  {
    const lastPage = stage.locator(".ap-page").last();
    const text = lastPage.locator(".ap-text-body.ap-editable").last();
    await text.fill("Keep this paragraph.");
    await text.press("Control+Enter");
    const fresh = lastPage.locator(".ap-text-body.ap-editable").last();
    await fresh.waitFor();
    await fresh.fill("Second paragraph.");
    await fresh.press("Control+/");
    const quick = page.getByRole("dialog", { name: "Quick add block" });
    await quick.getByRole("textbox", { name: "Find a block" }).fill("example");
    await quick.getByRole("textbox", { name: "Find a block" }).press("Enter");
    const example = lastPage.locator('.ap-text[data-callout="example"] .ap-text-body').last();
    await example.fill("A new example.");
    await example.press("Control+/");
    await quick.getByRole("textbox", { name: "Find a block" }).fill("space");
    await quick.getByRole("textbox", { name: "Find a block" }).press("Enter");
    await lastPage.locator(".ap-divider.style-space").last().waitFor();
    await page.keyboard.press("Control+s");
    await saved();
    assert.ok(article.pages.flatMap(p => p.blocks).some(b => b.content === "Keep this paragraph."));
    assert.ok(article.pages.flatMap(p => p.blocks).some(b => b.callout === "example" && b.content === "A new example."));
    assert.ok(article.pages.flatMap(p => p.blocks).some(b => b.type === "divider" && b.style === "space"));
  }
  console.log("Catalogue editor checks passed in Chromium.");
} finally {
  await browser?.close();
  await server.close();
  rmSync(folder, { recursive: true, force: true });
}
