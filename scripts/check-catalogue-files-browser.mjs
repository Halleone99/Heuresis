import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";

const userId = randomUUID();
const folder = mkdtempSync("catalogue-files-test-");
const origin = "https://catalogue-files.test";
const storage = "/storage/v1/object/";
const bucket = "heuresis-catalogue-files";
const stored = new Map();
const backedUp = new Set();
const attempts = new Map();
const pdf = Buffer.from("%PDF-1.7\nSaved reference");
const text = Buffer.from("A separate document");

process.env.VITE_SUPABASE_URL = origin;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "test-key";
writeFileSync(`${folder}/index.html`, '<!doctype html><html><body><div id="root"></div><script type="module" src="./fixture.tsx"></script></body></html>');
writeFileSync(`${folder}/fixture.tsx`, `
  import React from "react";
  import { createRoot } from "react-dom/client";
  import CatalogueSection from "../src/components/catalogue/CatalogueSection";
  import { WorkspaceProvider } from "../src/components/workspace/WorkspaceContext";
  import "../src/components/workspace/workspace.css";
  const userId = ${JSON.stringify(userId)};
  createRoot(document.getElementById("root")).render(
    <WorkspaceProvider userId={userId} section="catalogue" onSection={() => {}}>
      <CatalogueSection userId={userId} />
    </WorkspaceProvider>
  );
`);

const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? {
    executablePath: process.env.CHROMIUM_PATH,
  } : {});
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route(`${origin}/**`, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === "/rest/v1/rpc/heuresis_catalogue_saved_files") {
      return route.fulfill({ json: [...stored.values()].map(({ file }) => file).reverse() });
    }
    if (pathname === "/functions/v1/heuresis-drive-backup") {
      const { path } = request.postDataJSON();
      assert(stored.has(path), "backup is attempted only after primary upload");
      attempts.set(path, (attempts.get(path) ?? 0) + 1);
      const file = stored.get(path).file;
      if (file.filename === "Notes.txt" && attempts.get(path) === 1) return route.fulfill({ json: { status: "failed" } });
      file.backed_up_at = new Date().toISOString();
      backedUp.add(path);
      return route.fulfill({ json: { status: "backed_up", backed_up_at: file.backed_up_at } });
    }
    if (pathname.startsWith(`${storage}${bucket}/`) && request.method() === "POST") {
      const path = pathname.slice(`${storage}${bucket}/`.length);
      assert.match(path, new RegExp(`^${userId}/[0-9a-f-]{36}$`));
      const body = request.postDataBuffer();
      const metadata = JSON.parse(body.toString().match(/\{"filename":"[^"]+"(?:,"folder":"[^"]+")?\}/)[0]);
      const { filename, folder } = metadata;
      const bytes = filename.endsWith(".pdf") ? pdf : text;
      assert(body.includes(bytes), "the file's original bytes are uploaded");
      stored.set(path, { file: { path, filename, folder, created_at: new Date().toISOString() }, bytes });
      return route.fulfill({ json: { Key: `${bucket}/${path}`, Id: randomUUID() } });
    }
    if (pathname.startsWith(`${storage}sign/${bucket}/`)) {
      const path = pathname.slice(`${storage}sign/${bucket}/`.length);
      assert(stored.has(path));
      if (request.method() === "POST") return route.fulfill({ json: { signedURL: `/object/sign/${bucket}/${path}?token=test` } });
      return route.fulfill({ body: stored.get(path).bytes, contentType: "application/pdf" });
    }
    if (pathname === `${storage}${bucket}` && request.method() === "DELETE") {
      for (const path of request.postDataJSON().prefixes) assert(stored.delete(path));
    }
    return route.fulfill({ json: [] });
  });

  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/${folder}/`);
  const openFiles = page.getByRole("button", { name: "Saved files" });
  await openFiles.click();
  const dialog = page.getByRole("dialog", { name: "Saved files" });
  await dialog.getByText("Add PDFs", { exact: false }).waitFor();
  await dialog.getByPlaceholder("New or existing folder").fill("Legitimacy");
  const picker = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Add files" }).click();
  await (await picker).setFiles([
    { name: "Référence.pdf", mimeType: "application/pdf", buffer: pdf },
    { name: "Notes.txt", mimeType: "text/plain", buffer: text },
    { name: "Empty.txt", mimeType: "text/plain", buffer: Buffer.alloc(0) },
  ]);
  await dialog.getByRole("alert").filter({ hasText: "Empty.txt" }).waitFor();
  await dialog.getByText("Référence.pdf", { exact: true }).waitFor();
  assert.equal(stored.size, 2);
  await dialog.getByRole("button", { name: "Copied to Google Drive" }).waitFor();
  await dialog.getByRole("button", { name: "Retry Google Drive backup" }).click();
  await page.waitForFunction(() => document.querySelectorAll('button[aria-label="Copied to Google Drive"]').length === 2);
  assert.equal(backedUp.size, 2);

  await page.reload();
  await openFiles.click();
  await dialog.getByText("Notes.txt", { exact: true }).waitFor();
  await dialog.getByRole("combobox", { name: "Filter folders" }).selectOption("Legitimacy");
  assert.equal(await dialog.getByRole("button", { name: "Copied to Google Drive" }).count(), 2);
  await dialog.getByRole("searchbox").fill("reference");
  await dialog.getByText("Référence.pdf", { exact: true }).waitFor();
  assert.equal(await dialog.getByText("Notes.txt", { exact: true }).count(), 0);

  await dialog.getByRole("button", { name: "Référence.pdf", exact: true }).click();
  await dialog.locator('iframe[title="Référence.pdf"]').waitFor();
  await dialog.getByRole("button", { name: "Back to files" }).click();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download Référence.pdf" }).click();
  const saved = await download;
  assert.equal(saved.suggestedFilename(), "Référence.pdf");
  assert.deepEqual(readFileSync(await saved.path()), pdf);

  await dialog.getByRole("button", { name: "Delete Référence.pdf" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete file" }).click();
  await dialog.getByText("No files match your search.").waitFor();
  assert.equal(stored.size, 1);
  assert.equal(backedUp.size, 2, "deleting primary never deletes Drive backup");
  console.log("Catalogue saved files: upload, reload, search, download and delete passed.");
} finally {
  await browser?.close();
  await server.close();
  rmSync(folder, { recursive: true, force: true });
}
