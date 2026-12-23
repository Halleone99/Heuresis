// The real Catalogue in Chromium against a small in-memory server: no database, no account.
// Shared by the check-catalogue-*-browser scripts.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { createServer } from "vite";

export const text = (id, content = "", more = {}) => ({ id, type: "text", content, align: "justify", columns: 1, dropCap: false, ...more });
export const heading = (id, value = "", level = "section") => ({ id, type: "heading", level, kicker: "", text: value, intro: "", align: "left" });

export async function catalogueBrowser(name, { viewport = { width: 1440, height: 900 }, subjects = [], volumes = [], folders = [] } = {}) {
  const userId = randomUUID();
  const date = new Date(Date.now() - 86400000).toISOString();
  const tables = { catalogue_articles: new Map(), catalogue_subjects: new Map(subjects.map((row) => [row.id, { user_id: userId, created_at: date, updated_at: date, ...row }])),
    catalogue_volumes: new Map(volumes.map((row) => [row.id, { user_id: userId, created_at: date, updated_at: date, ...row }])),
    catalogue_folders: new Map(folders.map((row) => [row.id, { user_id: userId, created_at: date, ...row }])) };
  const articles = tables.catalogue_articles;
  let revision = 0;
  const seed = (pages, more = {}) => {
    const id = more.id ?? randomUUID();
    const list = Array.isArray(pages[0]) ? pages.map((blocks) => ({ id: randomUUID(), blocks })) : pages[0]?.blocks ? pages : [{ id: randomUUID(), blocks: pages }];
    articles.set(id, { id, user_id: userId, title: "Check", subtitle: "", author: "", status: "draft", source_kind: "blank", source_label: "", subject_id: null, volume_id: null, folder_id: null,
      typography_preset: "classical", colour_preset: "warm", updated_at: new Date(Date.parse(date) + ++revision).toISOString(), created_at: date, deleted_at: null, pages: list, ...more });
    return id;
  };

  const host = `https://${name}.test`;
  const folder = mkdtempSync(`${name}-test-`);
  process.env.VITE_SUPABASE_URL = host;
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "test-key";
  writeFileSync(`${folder}/index.html`, '<!doctype html><html><body><div id="root"></div><script type="module" src="./fixture.tsx"></script></body></html>');
  writeFileSync(`${folder}/fixture.tsx`, `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import CatalogueSection from "../src/components/catalogue/CatalogueSection";
    import { WorkspaceProvider } from "../src/components/workspace/WorkspaceContext";
    import { Toaster } from "../src/components/workspace/ui";
    import "../src/styles.css";
    import "../src/components/workspace/workspace.css";
    const userId = ${JSON.stringify(userId)};
    createRoot(document.getElementById("root")!).render(
      <WorkspaceProvider userId={userId} section="catalogue" onSection={() => {}}>
        <CatalogueSection userId={userId} /><Toaster />
      </WorkspaceProvider>
    );
  `);
  const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false } });
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/${folder}/`;
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const context = await browser.newContext({ viewport, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
  const network = { failWrites: 0, writes: 0, objects: new Map() };
  await context.route(`${host}/**`, async (route) => {
    const request = route.request();
    const target = new URL(request.url());
    const method = request.method();
    if (target.pathname.startsWith("/storage/")) {
      if (method === "POST" || method === "PUT") { network.objects.set(target.pathname, request.postDataBuffer()); return route.fulfill({ json: { Key: target.pathname } }); }
      return route.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
    }
    const table = tables[target.pathname.split("/").pop()];
    if (!table) return route.fulfill({ json: [] });
    const id = target.searchParams.get("id")?.replace(/^eq\./, "");
    const single = (request.headers().accept ?? "").includes("vnd.pgrst.object");
    const answer = (rows) => single
      ? rows.length === 1 ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: "PGRST116", message: "no rows" } })
      : route.fulfill({ json: rows });
    if (method !== "GET" && method !== "HEAD") {
      network.writes += 1;
      if (network.failWrites > 0) { network.failWrites -= 1; return route.fulfill({ status: 500, json: { message: "server fault" } }); }
    }
    if (method === "POST") {
      const rows = [request.postDataJSON()].flat().map((row) => ({ deleted_at: null, ...row, updated_at: new Date(Date.parse(date) + ++revision).toISOString() }));
      for (const row of rows) table.set(row.id, row);
      return answer(rows);
    }
    if (method === "PATCH") {
      const current = table.get(id);
      const base = target.searchParams.get("updated_at")?.replace(/^eq\./, "");
      if (!current || (base && base !== current.updated_at)) return answer([]);
      table.set(id, { ...current, ...request.postDataJSON(), updated_at: new Date(Date.parse(date) + ++revision).toISOString() });
      return answer([table.get(id)]);
    }
    return answer(id ? [table.get(id)].filter(Boolean) : [...table.values()]);
  });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(String(error)));
  const canvas = page.locator(".ct-canvas");
  const go = async (route) => {
    await page.goto("about:blank");
    await page.goto(url);
    await page.evaluate(({ userId, route }) => sessionStorage.setItem(`heuresis.catalogue.route.v1:${userId}`, JSON.stringify(route)), { userId, route });
    await page.reload();
  };
  const body = (id) => canvas.locator(`[data-block-id="${id}"] .ap-text-body.ap-editable`);
  return {
    page, context, canvas, articles, tables, network, seed, body, userId, url, problems,
    go,
    async open(id) { await go({ view: "design", id }); await canvas.locator(".ap-page").first().waitFor(); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150); },
    async library(route = { view: "library" }) { await go(route); await page.locator(".ct-library").waitFor(); },
    blocks: (id) => articles.get(id).pages.flatMap((item) => item.blocks),
    texts: (id) => articles.get(id).pages.map((item) => item.blocks.filter((block) => block.type === "text").map((block) => block.content)),
    lines: (id) => body(id).evaluate((field) => Array.from(field.children, (line) => `${line.tagName}:${line.textContent}`)),
    async saved() { await page.keyboard.press("Control+s"); await page.waitForFunction(() => document.querySelector(".ct-save")?.textContent === "Saved", null, { timeout: 8000 }); },
    focus: () => page.evaluate(() => { const active = document.activeElement; return { block: active?.closest("[data-block-id]")?.dataset.blockId ?? null, label: active?.getAttribute("aria-label") ?? "", behind: Boolean(active?.closest("#root")), tag: active?.className ?? "" }; }),
    caret: () => page.evaluate(() => { const selection = getSelection(); const field = document.activeElement?.closest(".ap-editable"); if (!field || !selection.rangeCount) return null; const range = selection.getRangeAt(0).cloneRange(); const before = document.createRange(); before.selectNodeContents(field); before.setEnd(range.startContainer, range.startOffset); return { before: before.toString().slice(-20), page: [...document.querySelectorAll(".ct-page-slot")].indexOf(field.closest(".ct-page-slot")) + 1 }; }),
    async close() { await browser.close(); await server.close(); rmSync(folder, { recursive: true, force: true }); },
  };
}

/** Runs named checks one after another and reports every failure, not only the first. */
export async function runChecks(title, bench, checks) {
  const failures = [];
  const only = process.argv[2];
  try {
    for (const [name, check] of checks) {
      if (only && !name.includes(only)) continue;
      try { await check(); console.log(`  ok    ${name}`); }
      catch (error) { failures.push(name); console.log(`  FAIL  ${name}\n        ${String(error?.message ?? error).split("\n").slice(0, 14).join("\n        ")}`); }
    }
    if (bench.problems.length) { failures.push("errors in the page"); console.log(`  FAIL  errors in the page: ${bench.problems.slice(0, 3).join(" | ")}`); }
  } finally { await bench.close(); }
  if (failures.length) { console.error(`${title}: ${failures.length} failed.`); process.exit(1); }
  console.log(`${title} passed.`);
}
