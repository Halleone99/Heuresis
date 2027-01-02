// The Documents page in Chromium, against a storage and a Google Drive kept in memory (src/components/documents).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { chromium } from "playwright";
import { createServer } from "vite";

const userId = randomUUID();
const folder = mkdtempSync("documents-test-");
const origin = "https://documents.test";
const storage = "/storage/v1/object/";
const bucket = "heuresis-catalogue-files";
const stored = new Map(), made = [], edits = [], attempts = new Map();
let drive = "ok", refuseEdits = 0;

async function pdfOf(...lines) {
  const doc = await PDFDocument.create();
  for (const line of lines) doc.addPage([595, 842]).drawText(line, { x: 60, y: 740, size: 30 });
  return Buffer.from(await doc.save());
}
const pdf = await pdfOf("Reference", "Second page"), text = Buffer.from("A separate document");

process.env.VITE_SUPABASE_URL = origin;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "test-key";
writeFileSync(`${folder}/index.html`, '<!doctype html><html data-theme="light" data-palette="slate" data-design="classic"><body><div id="root"></div><script type="module" src="./fixture.tsx"></script></body></html>');
writeFileSync(`${folder}/fixture.tsx`, `
  import React from "react";
  import { createRoot } from "react-dom/client";
  import ArchiveSection from "../src/components/catalogue/ArchiveSection";
  import { Toaster } from "../src/components/workspace/ui";
  import { WorkspaceProvider } from "../src/components/workspace/WorkspaceContext";
  import "../src/components/workspace/workspace.css";
  import "../src/theme/palettes.css";
  const userId = ${JSON.stringify(userId)};
  const collections = [["Chinese", "漢", "cinnabar"], ["Russian", "Ж", "indigo"], ["German", "ß", "burgundy"], ["Language mix", "Æ", "sage"]]
    .map(([title, glyph, accent], index) => ({ id: title, title, glyph, accent, description: null, sort_order: index, study_mode: "languages" }));
  createRoot(document.getElementById("root")).render(
    <WorkspaceProvider userId={userId} section="archive" onSection={() => {}}>
      <ArchiveSection userId={userId} collections={collections} ready />
      <Toaster />
    </WorkspaceProvider>
  );
`);

const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route(`${origin}/**`, async (route) => {
    const request = route.request(), { pathname, searchParams } = new URL(request.url());
    if (pathname === "/rest/v1/rpc/heuresis_catalogue_saved_files") return route.fulfill({ json: [...stored.values()].map(({ file }) => file).reverse() });
    if (pathname === "/rest/v1/rpc/heuresis_edit_saved_file") {
      const { file_path, file_title, file_folder } = request.postDataJSON();
      if (refuseEdits) { refuseEdits -= 1; return route.fulfill({ status: 400, json: { code: "XX000", message: "refused" } }); }
      assert(stored.has(file_path) && file_title.trim(), "a change names a document and keeps a title");
      edits.push([file_title, file_folder]);
      Object.assign(stored.get(file_path).file, { title: file_title, folder: file_folder });
      return route.fulfill({ status: 204 });
    }
    if (pathname === "/rest/v1/heuresis_document_folders") {
      if (request.method() === "POST") { for (const row of [request.postDataJSON()].flat()) if (!made.includes(row.name)) made.push(row.name); return route.fulfill({ status: 201, json: [] }); }
      if (request.method() === "PATCH") {
        const at = made.indexOf(searchParams.get("name").slice(3));
        assert.equal(searchParams.get("user_id"), `eq.${userId}`);
        if (at >= 0) made[at] = request.postDataJSON().name;
        return route.fulfill({ json: at >= 0 ? [{ name: made[at] }] : [] });
      }
      return route.fulfill({ json: made.map((name) => ({ name })) });
    }
    if (pathname === "/functions/v1/heuresis-drive-backup") {
      const { path } = request.postDataJSON();
      assert(stored.has(path), "a copy is asked for only after the upload");
      attempts.set(path, (attempts.get(path) ?? 0) + 1);
      const { file } = stored.get(path);
      if (drive !== "ok" || (file.filename === "Notes.txt" && attempts.get(path) === 1)) return route.fulfill({ json: { status: drive === "ok" ? "failed" : drive } });
      file.backed_up_at = new Date().toISOString();
      return route.fulfill({ json: { status: "backed_up", backed_up_at: file.backed_up_at } });
    }
    if (pathname.startsWith(`${storage}${bucket}/`) && request.method() === "POST") {
      const path = pathname.slice(`${storage}${bucket}/`.length);
      assert.match(path, new RegExp(`^${userId}/[0-9a-f-]{36}$`));
      const body = request.postDataBuffer(), { filename, folder: to = "" } = JSON.parse(body.toString().match(/\{"filename":"[^"]+"(?:,"folder":"[^"]+")?\}/)[0]);
      const bytes = filename.endsWith(".pdf") ? pdf : text;
      assert(body.includes(bytes), "the file's original bytes are uploaded");
      stored.set(path, { file: { path, filename, folder: to, created_at: new Date().toISOString() }, bytes });
      return route.fulfill({ json: { Key: `${bucket}/${path}`, Id: randomUUID() } });
    }
    if (pathname.startsWith(`${storage}sign/${bucket}/`)) {
      const path = pathname.slice(`${storage}sign/${bucket}/`.length);
      assert(stored.has(path));
      if (request.method() === "POST") return route.fulfill({ json: { signedURL: `/object/sign/${bucket}/${path}?token=test` } });
      return route.fulfill({ body: stored.get(path).bytes, contentType: "application/octet-stream" });
    }
    if (pathname === `${storage}${bucket}` && request.method() === "DELETE") for (const path of request.postDataJSON().prefixes) assert(stored.delete(path));
    return route.fulfill({ json: [] });
  });

  const page = await context.newPage(), failures = [];
  page.on("pageerror", (error) => failures.push(error.message));
  const file = (name, buffer = name.endsWith(".pdf") ? pdf : text) => ({ name, mimeType: name.endsWith(".pdf") ? "application/pdf" : "text/plain", buffer });
  const find = (name) => [...stored.values()].find((item) => item.file.filename === name)?.file;
  const docs = page.locator("section.dcs"), input = docs.locator('input[type="file"]'), dialog = page.locator(".dcs-window"), toasts = page.locator(".ws-toasts");
  const folderButton = (name) => docs.locator(`.dcs-folder[data-folder="${name}"]`), paper = (name) => docs.locator(".dcs-papers").getByRole("button", { name });
  /** A change is on screen before it is saved. */
  const until = async (test, message) => { for (let turn = 0; turn < 60; turn += 1) { if (test()) return; await page.waitForTimeout(50); } assert.fail(message); };
  const visit = async () => { await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/${folder}/`); await docs.waitFor(); };

  // The collections of Study are there from the first day, with nothing written in the database.
  await visit();
  await folderButton("German").waitFor();
  assert.deepEqual(await docs.locator(".dcs-folder").evaluateAll((all) => all.map((item) => item.dataset.folder)), ["Chinese", "Russian", "German"]);
  assert.deepEqual(made, []);

  // A folder made by hand, and files added inside it.
  await docs.getByRole("button", { name: "New folder" }).click();
  await docs.getByLabel("Name of the new folder").fill("Legitimacy");
  await page.keyboard.press("Enter");
  await folderButton("Legitimacy").click();
  await docs.getByText("Nothing in it yet").waitFor();
  assert.deepEqual(made, ["Legitimacy"]);
  const picker = page.waitForEvent("filechooser");
  await docs.getByRole("button", { name: "Add", exact: true }).click();
  await (await picker).setFiles([file("Référence.pdf"), file("Notes.txt"), file("Empty.txt", Buffer.alloc(0))]);
  await docs.getByRole("alert").filter({ hasText: "Empty.txt" }).waitFor();
  await paper("Référence").waitFor();
  assert.equal(stored.size, 2);
  assert.ok([...stored.values()].every((item) => item.file.folder === "Legitimacy"), "files go to the folder that is open");
  await paper("Référence").locator("img").waitFor();

  // Google Drive: what did not work is said, and tried again.
  await docs.getByText("One document is not in Google Drive yet.").waitFor();
  await docs.getByRole("button", { name: "Try again" }).click();
  await docs.getByText("All 2 are in Google Drive").waitFor();

  // In front of the folders a name decides, and is asked about when it says nothing.
  await docs.getByRole("button", { name: "Back to the folders" }).click();
  await folderButton("German").waitFor();
  await input.setInputFiles([file("Lektion_3.pdf")]);
  await toasts.getByText("Added to German.").waitFor();
  assert.equal(find("Lektion_3.pdf").folder, "German");
  await input.setInputFiles([file("scan_0412.pdf")]);
  const question = docs.getByRole("group", { name: "Where it goes" });
  await question.getByText("scan 0412").waitFor();
  await question.getByRole("button", { name: "Chinese" }).click();
  await question.waitFor({ state: "detached" });
  await until(() => find("scan_0412.pdf").folder === "Chinese" && find("scan_0412.pdf").title === "scan 0412", "the answer is saved");
  await input.setInputFiles([file("Loose.pdf")]);
  await question.getByRole("button", { name: "Later" }).click();

  // A paper carried to a folder, and taken back.
  const from = await paper("Loose").boundingBox(), to = await folderButton("Russian").boundingBox();
  await page.mouse.move(from.x + 40, from.y + 60);
  await page.mouse.down();
  await page.mouse.move(from.x + 70, from.y + 40, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height * 0.7, { steps: 10 });
  await page.locator('.dcs-folder[data-folder="Russian"][data-over]').waitFor();
  await page.mouse.up();
  await toasts.getByText("Moved to Russian.").waitFor();
  assert.equal(find("Loose.pdf").folder, "Russian");
  assert.equal(await dialog.count(), 0, "the click that ends a carry does not open the paper");
  await toasts.locator(".ws-toast", { hasText: "Moved to Russian." }).getByRole("button", { name: "Undo" }).click();
  await paper("Loose").waitFor();
  await until(() => find("Loose.pdf").folder === "", "the move is undone");

  // After a reload everything is where it was, and the first pages come from this device.
  await visit();
  await docs.getByText("All 5 are in Google Drive").waitFor();
  await page.waitForFunction(() => document.querySelectorAll(".dcs-sheet img").length === 4);
  await docs.getByRole("button", { name: "Find a document" }).click();
  await docs.getByRole("searchbox").fill("reference");
  await paper("Référence").waitFor();
  assert.equal(await docs.locator(".dcs-papers li").count(), 1);

  // One document: its pages, its title, its folder, the reader, the download.
  await paper("Référence").click();
  await dialog.locator(".dcs-page canvas").first().waitFor();
  assert.equal(await dialog.locator(".dcs-page").count(), 2);
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download" }).click();
  const saved = await download;
  assert.equal(saved.suggestedFilename(), "Référence.pdf");
  assert.deepEqual(readFileSync(await saved.path()), pdf);
  await dialog.getByLabel("Title").fill("Reference letter");
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "German" }).click();
  await toasts.getByText("Moved to German.").waitFor();
  await until(() => find("Référence.pdf").title === "Reference letter" && find("Référence.pdf").folder === "German", "title and folder are saved");
  await dialog.getByRole("button", { name: "Read" }).click();
  await page.locator(".dcs-veil[data-reading]").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".dcs-veil:not([data-reading])").waitFor();

  // A change that is refused is taken back, and said.
  refuseEdits = 1;
  await dialog.getByRole("button", { name: "Russian" }).click();
  await docs.getByRole("alert").filter({ hasText: "could not be changed" }).waitFor();
  assert.equal(await dialog.getByRole("button", { name: "German" }).getAttribute("aria-pressed"), "true");

  // Deleted after a question; the copy in Google Drive is not touched.
  await dialog.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByText("The copy in Google Drive is kept.").waitFor();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await dialog.waitFor({ state: "detached" });
  await docs.getByText("No document with that name").waitFor();
  assert.equal(stored.size, 4);

  // A folder made by hand has a name that can be written over; its documents follow.
  await docs.getByRole("button", { name: "Close the search" }).click();
  await folderButton("Legitimacy").click();
  await docs.getByLabel("Name of the folder").fill("Work");
  await page.keyboard.press("Enter");
  await until(() => made.join() === "Work" && find("Notes.txt").folder === "Work" && find("Notes.txt").title === "Notes", "the folder is renamed and its documents follow");
  await page.keyboard.press("Escape");
  await folderButton("German").click();
  assert.equal(await docs.getByLabel("Name of the folder").count(), 0, "a collection of Study is named in Study");

  // The copy comes within minutes: that is no failure. Back on the page, it has arrived, and so has a file put in Google Drive.
  drive = "on_its_way";
  await input.setInputFiles([file("Wortschatz.pdf")]);
  await docs.getByText("On the way to Google Drive, within a few minutes").waitFor();
  const asks = [...attempts.values()].reduce((sum, count) => sum + count, 0), fromDrive = `${userId}/${randomUUID()}`;
  find("Wortschatz.pdf").backed_up_at = new Date().toISOString();
  stored.set(fromDrive, { file: { path: fromDrive, filename: "Heuresis_German_B1-B2 (3).pdf", folder: "German", created_at: new Date().toISOString(), backed_up_at: new Date().toISOString() }, bytes: pdf });
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 21_000; window.dispatchEvent(new Event("focus")); Date.now = now; });
  await docs.getByText(`All ${stored.size} are in Google Drive`).waitFor();
  await paper("Heuresis German B1-B2 (3)").click();
  const window_ = page.getByRole("dialog", { name: "Heuresis German B1-B2 (3)" });
  await window_.getByText("In Google Drive").waitFor();
  assert.deepEqual(await window_.locator(".dcs-drive-mark path").evaluateAll((parts) => parts.map((part) => part.getAttribute("fill"))), ["#34A853", "#FBBC04", "#4285F4"], "the Drive icon is in its colours");
  await window_.locator("canvas").first().waitFor();
  await page.waitForTimeout(400);
  mkdirSync("test-output/appearance", { recursive: true });
  await page.screenshot({ path: "test-output/appearance/documents-from-drive.png" });
  await window_.getByRole("button", { name: "Close", exact: true }).click();
  assert.equal([...attempts.values()].reduce((sum, count) => sum + count, 0), asks, "nothing is asked for again");

  // Google Drive not connected: said once, and the document is safe.
  drive = "not_configured";
  await input.setInputFiles([file("Grammatik.pdf")]);
  await docs.getByText("Google Drive is not connected to Documents yet.", { exact: false }).waitFor();

  // A phone: nothing wider than the screen, and the document fills it.
  await page.setViewportSize({ width: 390, height: 844 });
  await visit();
  await folderButton("German").waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
  mkdirSync("test-output/appearance", { recursive: true });
  await page.waitForTimeout(600);
  await page.screenshot({ path: "test-output/appearance/documents-phone.png" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "test-output/appearance/documents.png" });

  assert.deepEqual(failures, [], "no error on the page");
  console.log(`Documents: folders, sorting, carrying, first pages, search, reading, renaming, refusals, deleting and Google Drive passed (${edits.length} changes).`);
} finally {
  await browser?.close();
  await server.close();
  rmSync(folder, { recursive: true, force: true });
}
