// Documents and Google Drive, both ways: the server function heuresis-drive-backup whole, with the database, the
// storage and a Google Drive kept in memory. Only a real file proves the live connection (docs/DOCUMENTS_DRIVE.md).
import assert from "node:assert/strict";
import { loadTs } from "./lib/load-ts.mjs";

const USER = "11111111-1111-4111-8111-111111111111", OTHER = "99999999-9999-4999-8999-999999999999";
const OWN = `${USER}/44444444-4444-4444-8444-444444444441`, THEIRS = `${OTHER}/44444444-4444-4444-8444-444444444442`;
const minutes = (n) => new Date(Date.now() - n * 60_000).toISOString();
const FOLDER = "application/vnd.google-apps.folder";

function server({ secrets = {}, link = { account: "me", seen_at: minutes(3) }, own = true, broken = [] } = {}) {
  const t = {
    heuresis_catalogue_drive_receipts: [], heuresis_document_folders: [], heuresis_document_details: [],
    heuresis_collections: [["Chinese"], ["Russian"], ["German"], ["Philosophy", minutes(9)]].map(([title, archived_at = null]) => ({ user_id: USER, title, archived_at })),
    ordo_drive_links: link ? [{ user_id: USER, key: "good", ...link }] : [],
  };
  const files = new Map([[THEIRS, { bytes: "%PDF-theirs", meta: { filename: "Theirs.pdf" } }]]);
  if (own) files.set(OWN, { bytes: "%PDF-notebook", type: "application/pdf", meta: { filename: "Notebook (1).pdf" } });
  const drive = new Map(), google = [], writes = [];
  let upload, handler, lost = false;
  const query = (name) => {
    const rows = t[name], tests = [];
    let act = null, error = null;
    const pick = () => rows.filter((row) => tests.every((test) => test(row)));
    const q = {
      select: () => q, order: () => q,
      eq: (k, v) => (tests.push((row) => row[k] === v), q), is: (k, v) => (tests.push((row) => row[k] === v), q),
      range: (a, b) => (act = () => pick().slice(a, b + 1), q),
      maybeSingle: () => (act = () => pick()[0] ?? null, q),
      update: (v) => (act = () => { if (lost) error = { message: "line lost" }; else pick().forEach((row) => Object.assign(row, v)); return null; }, q),
      upsert: (v, { onConflict }) => (act = () => {
        const keys = onConflict.split(",");
        if (rows.some((row) => keys.every((k) => row[k] === v[k]))) return null;
        if (v.drive_id && rows.some((row) => row.drive_id === v.drive_id)) { error = { message: "duplicate drive_id" }; return null; }
        rows.push(v.drive_id ? { backed_up_at: null, ...v } : v); return null;
      }, q),
      then: (ok) => { const data = structuredClone((act ?? pick)()); return ok({ data: error ? null : data, error }); },
    };
    return q;
  };
  const storage = { from: (bucket) => (assert.equal(bucket, "heuresis-catalogue-files"), {
    list: async (prefix, { limit, offset }) => ({ error: null, data: [...files].filter(([path]) => path.startsWith(`${prefix}/`)).map(([path, { bytes }]) => ({ name: path.split("/")[1], metadata: { size: Buffer.byteLength(bytes) } })).slice(offset, offset + limit) }),
    info: async (path) => ({ data: { metadata: files.get(path).meta }, error: null }),
    download: async (path) => ({ data: files.has(path) ? new Blob([files.get(path).bytes], { type: files.get(path).type }) : null }),
    upload: async (path, blob, { metadata, upsert }) => {
      if (files.has(path) && !upsert) return { data: null, error: { message: "exists" } };
      writes.push(path); files.set(path, { bytes: await blob.text(), type: blob.type, meta: metadata }); return { data: { path }, error: null };
    },
  }) };
  const db = {
    from: query, storage,
    auth: { getUser: async (token) => ({ data: { user: token === "session" ? { id: USER } : null }, error: null }) },
    rpc: (name, args) => {
      if (name === "ordo_drive_script") return Promise.resolve({ error: null, data: t.ordo_drive_links.filter(({ key }) => key === args.given).map(({ user_id, account }) => ({ user_id, account })) });
      assert.equal(name, "heuresis_catalogue_saved_files");
      let wanted; const q = { eq: (_k, v) => (wanted = v, q), maybeSingle: async () => ({ error: null, data: wanted.startsWith(USER) && files.has(wanted) ? { path: wanted, filename: files.get(wanted).meta.filename } : null }) };
      return q;
    },
  };
  const json = (v, status = 200, headers = {}) => new Response(JSON.stringify(v), { status, headers });
  const net = async (address, init = {}) => {
    const u = new URL(address), m = init.method ?? "GET"; google.push(`${m} ${u.pathname}`);
    if (u.hostname === "oauth2.googleapis.com") return json({ access_token: "true pass" });
    if (init.headers?.Authorization !== "Bearer true pass") return json({}, 401);
    if (u.pathname.endsWith("/about")) return json({ user: { permissionId: "me" } });
    if (u.pathname === "/drive/v3/files" && m === "GET") { const parent = /'([^']+)' in parents/.exec(u.searchParams.get("q"))[1]; return json({ files: [...drive.values()].filter((f) => f.parents?.includes(parent) && !f.trashed).map(({ bytes, appProperties, ...f }) => f) }); }
    if (u.searchParams.get("alt") === "media") { const f = drive.get(u.pathname.split("/").at(-1)); return broken.includes(f.id) ? json({}, 500) : new Response(f.bytes); }
    if (u.pathname.endsWith("/generateIds")) return json({ ids: [`made${google.length}`] });
    if (u.pathname === "/session") { const bytes = await init.body.text(); drive.set(upload.id, { ...upload, bytes, size: String(bytes.length), trashed: false }); return json({}); }
    if (u.pathname.startsWith("/upload/")) { upload = JSON.parse(init.body); return json({}, 200, { location: "https://www.googleapis.com/session" }); }
    if (m === "POST") { const f = JSON.parse(init.body); drive.set(f.id, { ...f, trashed: false }); return json(f); }
    assert.equal(m, "GET", "nothing in Drive is renamed, moved or deleted");
    const f = drive.get(u.pathname.split("/").at(-1)); return f ? json(f) : json({}, 404);
  };
  const before = { Deno: globalThis.Deno, fetch: globalThis.fetch };
  globalThis.Deno = { serve: (h) => { handler = h; }, env: { get: (name) => secrets[name] ?? "" } };
  loadTs("supabase/functions/heuresis-drive-backup/index.ts", { "npm:@supabase/supabase-js@2.57.4": { createClient: () => db } });
  globalThis.Deno = before.Deno;
  const ask = async (headers, body) => {
    globalThis.fetch = net; globalThis.Deno = { env: { get: (name) => secrets[name] ?? "" } };
    try { const answer = await handler(new Request("https://x/", { method: "POST", headers, body: JSON.stringify(body) })); return { code: answer.status, ...(await answer.json()) }; }
    finally { Object.assign(globalThis, before); }
  };
  const receipt = (path) => t.heuresis_catalogue_drive_receipts.find((row) => row.path === path);
  const folder = () => receipt(`${USER}/drive-folder`)?.drive_id;
  return {
    t, files, drive, google, writes, ask, receipt, folder,
    lose: (value) => { lost = value; },
    visit: (key = "good", token = "true pass") => ask({ authorization: "Bearer public", "x-ordo-script": key }, { token }),
    page: (path) => ask({ authorization: "Bearer session" }, { path }),
    put: (id, name, into, more = {}) => { const bytes = more.bytes ?? `%PDF-${id}`; drive.set(id, { id, name, mimeType: "application/pdf", size: String(Buffer.byteLength(bytes)), trashed: false, parents: [folder()], ...(into === undefined ? {} : { properties: { heuresisFolder: into } }), ...more, bytes }); },
    // What the page lists: path, name, folder and whether the Drive icon is coloured.
    listed: () => [...files].filter(([path]) => path.startsWith(USER)).map(([path, { meta }]) => ({ path, filename: meta.filename, folder: t.heuresis_document_details.find((row) => row.path === path)?.folder ?? meta.folder ?? "", coloured: Boolean(receipt(path)?.backed_up_at) })),
  };
}
const quiet = { code: 200, status: "ok", taken: 0, duplicates: 0, copied: 0, left: 0 };
const last = (s) => s.listed().at(-1);

{ // The folder is made at the first visit, even with nothing to copy, so that an assistant has somewhere to put files.
  const s = server({ own: false });
  assert.deepEqual(await s.visit(), quiet);
  assert.deepEqual([...s.drive.values()].map(({ name, mimeType }) => [name, mimeType]), [["Heuresis Documents", FOLDER]]);
  assert.deepEqual(await s.visit(), quiet); assert.equal(s.drive.size, 1);
}
{ // Out, as before: one copy, under the original name, with its bytes; nobody else's; the pass is kept nowhere.
  const s = server();
  assert.deepEqual(await s.page(OWN), { code: 200, status: "on_its_way" }); assert.equal(s.google.length, 0);
  assert.deepEqual(await s.visit(), { ...quiet, copied: 1 });
  const copy = [...s.drive.values()].at(-1);
  assert.deepEqual([copy.name, copy.bytes, copy.mimeType, copy.parents], ["Notebook (1).pdf", "%PDF-notebook", "application/pdf", [s.folder()]]);
  assert.equal((await s.page(OWN)).status, "backed_up"); assert.ok(s.listed()[0].coloured);
  for (let n = 0; n < 3; n++) assert.deepEqual(await s.visit(), quiet, "a copy never comes back in as a document");
  assert.equal(s.drive.size, 2); assert.equal(s.listed().length, 1); assert.doesNotMatch(JSON.stringify(s.t), /true pass/);
}
{ // In: the named folder, the exact name and bytes, a coloured icon, the same file as its copy, and only once.
  const s = server(); await s.visit();
  s.put("lesson", "Heuresis_German_B1-B2_Recommendations (3).pdf", "Deutsch"); const inDrive = s.drive.size;
  assert.deepEqual(await s.visit(), { ...quiet, taken: 1 });
  const { path, ...shown } = last(s);
  assert.deepEqual(shown, { filename: "Heuresis_German_B1-B2_Recommendations (3).pdf", folder: "German", coloured: true });
  assert.match(path, /^[0-9a-f-]{36}\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual([s.files.get(path).bytes, s.files.get(path).type], ["%PDF-lesson", "application/pdf"]);
  assert.equal(s.receipt(path).drive_id, "lesson"); assert.deepEqual(s.t.heuresis_document_folders, [], "a collection of Study is a folder already: none is made");
  for (let n = 0; n < 3; n++) assert.deepEqual(await s.visit(), quiet);
  assert.equal(s.listed().length, 2); assert.equal(s.drive.size, inDrive); assert.equal((await s.page(path)).status, "backed_up");
}
{ // A folder that exists is used as it is spelled, a collection of Study too; a new one is made; without the property the document is to file.
  const s = server({ own: false }); await s.visit();
  s.t.heuresis_document_folders.push({ user_id: USER, name: "Notes" }); s.t.heuresis_document_details.push({ path: OWN, user_id: USER, title: "x", folder: "Français" });
  for (const [id, into] of [["a", " notes "], ["b", "FRANÇAIS"], ["c", "Templates"], ["d", "templates"], ["e"], ["f", "__unfiled__"], ["g", "deutsch"], ["h", "中文"], ["i", "german"], ["j", "Philosophy"]]) s.put(id, `${id}.pdf`, into);
  assert.equal((await s.visit()).taken, 10);
  assert.deepEqual(s.listed().map(({ folder }) => folder), ["Notes", "Français", "Templates", "Templates", "", "", "German", "Chinese", "German", "Philosophy"]);
  assert.deepEqual(s.t.heuresis_document_folders.map(({ name }) => name), ["Notes", "Templates", "Philosophy"]);
}
{ // A folder of that very name, made by hand, comes before the collection.
  const s = server({ own: false }); await s.visit(); s.t.heuresis_document_folders.push({ user_id: USER, name: "Deutsch" }); s.put("a", "A.pdf", "Deutsch"); await s.visit(); assert.equal(last(s).folder, "Deutsch");
}
{ // The same file put in Drive twice, or already saved here, is one document.
  const s = server(); await s.visit();
  s.put("one", "Guide.pdf", "Templates", { bytes: "%PDF-same" }); s.put("two", "Guide - copy.pdf", "Deutsch", { bytes: "%PDF-same" }); s.put("old", "Notebook again.pdf", "Deutsch", { bytes: "%PDF-notebook" });
  s.put("near", "Other.pdf", "Templates", { bytes: "%PDF-s4me" });   // same length, other content: another document
  const inDrive = s.drive.size;
  assert.deepEqual(await s.visit(), { ...quiet, taken: 2, duplicates: 2 });
  assert.deepEqual(s.listed().map(({ filename }) => filename), ["Notebook (1).pdf", "Guide.pdf", "Other.pdf"]);
  assert.deepEqual(await s.visit(), quiet); assert.equal(s.drive.size, inDrive);
}
{ // Saved here but not copied yet, and the same file is put in Drive: it becomes the copy, and no second one is sent.
  const s = server({ own: false }); await s.visit();
  s.files.set(OWN, { bytes: "%PDF-notebook", type: "application/pdf", meta: { filename: "Notebook (1).pdf", folder: "Mine" } }); s.put("same", "Notebook.pdf", "Deutsch", { bytes: "%PDF-notebook" });
  assert.deepEqual(await s.visit(), { ...quiet, duplicates: 1 });
  assert.equal(s.receipt(OWN).drive_id, "same"); assert.deepEqual(s.listed(), [{ path: OWN, filename: "Notebook (1).pdf", folder: "Mine", coloured: true }]); assert.equal(s.drive.size, 2); assert.equal(s.writes.length, 0);
}
{ // Interrupted before its receipt is confirmed: finished at the next visit, without writing over what was saved.
  for (const twin of [false, true]) {
    const s = server({ own: false }); await s.visit();
    if (twin) s.files.set(OWN, { bytes: "%PDF-x", type: "application/pdf", meta: { filename: "Mine.pdf", folder: "Mine" } });
    s.put("x", "X.pdf", "Deutsch", { bytes: "%PDF-x" });
    s.lose(true); const cut = await s.visit(); assert.equal(cut.taken + cut.duplicates + cut.copied, 0); assert.equal(last(s).coloured, false);
    s.lose(false); const files = JSON.stringify([...s.files]); assert.equal((await s.visit()).taken, 1);
    assert.equal(JSON.stringify([...s.files]), files); assert.equal(s.listed().length, 1); assert.ok(last(s).coloured); assert.equal(s.drive.size, 2); assert.deepEqual(await s.visit(), quiet);
  }
}
{ // Deleted in Heuresis, it stays out; moved or renamed there, it stays as it was put; deleted in Drive, it stays here.
  const s = server({ own: false }); await s.visit(); s.put("a", "A.pdf", "Deutsch"); s.put("b", "B.pdf", "Deutsch"); await s.visit();
  const [a, b] = s.listed(); s.files.delete(a.path); s.t.heuresis_document_details.push({ path: b.path, user_id: USER, title: "Mine", folder: "Elsewhere" }); s.drive.delete("b");
  assert.deepEqual(await s.visit(), quiet); assert.deepEqual(s.listed().map(({ path, folder }) => [path, folder]), [[b.path, "Elsewhere"]]);
}
{ // Only real files of that folder; one that does not arrive waits without holding back the others.
  const s = server({ own: false, broken: ["bad"] }); await s.visit();
  s.put("g", "Notes", "Deutsch", { mimeType: "application/vnd.google-apps.document" }); s.put("z", "Empty.pdf", "Deutsch", { size: "0" }); s.put("big", "Film.mp4", "Deutsch", { size: String(26 * 1024 * 1024) });
  s.put("bin", "Old.pdf", "Deutsch", { trashed: true }); s.put("else", "Elsewhere.pdf", "Deutsch", { parents: ["other"] }); s.put("half", "Half.pdf", undefined, { properties: { heuresisSource: "x" } });
  s.put("bad", "Bad.pdf", "Deutsch"); s.put("good", "Good.pdf", "Deutsch");
  assert.equal((await s.visit()).taken, 1); assert.deepEqual(s.listed().map(({ filename }) => filename), ["Good.pdf"]); assert.equal(s.t.heuresis_catalogue_drive_receipts.some(({ drive_id }) => drive_id === "bad"), false);
}
{ // The folder put in the bin is left so: nothing is sent, taken or made again.
  const s = server(); await s.visit(); s.drive.get(s.folder()).trashed = true; s.files.set(`${USER}/44444444-4444-4444-8444-444444444449`, { bytes: "%PDF-n", meta: { filename: "N.pdf" } });
  const inDrive = s.drive.size; assert.equal((await s.visit()).status, "failed"); assert.equal(s.drive.size, inDrive);
}
{ // An unknown key, a refused pass or another Google account: nothing happens.
  const s = server(); assert.equal((await s.visit("old")).code, 401); assert.equal(s.google.length, 0);
  assert.equal((await s.visit("good", "false pass")).status, "authorization_failed");
  const other = server({ link: { account: "someone", seen_at: minutes(3) } }); assert.equal((await other.visit()).status, "authorization_failed"); assert.equal(s.drive.size + other.drive.size, 0);
}
{ // The page: a stranger or someone else's file gets nothing; the truth about the connection.
  const s = server(); assert.equal((await s.ask({ authorization: "Bearer nobody" }, { path: OWN })).code, 401); assert.equal((await s.page(THEIRS)).code, 400); assert.equal((await s.page(`${USER}/drive-folder`)).code, 400);
  assert.equal((await server({ link: null }).page(OWN)).status, "not_configured"); assert.equal((await server({ link: { account: "me", seen_at: minutes(2000) } }).page(OWN)).status, "authorization_failed");
}
{ // The backup with a connection of its own, kept as it was: copied at once into the folder set, and not twice.
  const own = { OWNER: USER, CLIENT_ID: "a", CLIENT_SECRET: "b", REFRESH_TOKEN: "c", FOLDER_ID: "chosen" };
  const s = server({ secrets: Object.fromEntries(Object.entries(own).map(([k, v]) => [`HEURESIS_DRIVE_${k}`, v])) });
  const answer = await s.page(OWN); assert.equal(answer.status, "backed_up"); assert.ok(answer.backed_up_at);
  assert.deepEqual([...s.drive.values()].map(({ name, parents, appProperties }) => [name, parents, appProperties]), [["Notebook (1).pdf", ["chosen"], { heuresisSource: OWN.split("/")[1] }]]);
  assert.equal((await s.page(OWN)).status, "backed_up"); assert.equal(s.drive.size, 1); assert.deepEqual(await s.visit(), quiet);
}
console.log("Documents and Google Drive, both ways: checks passed.");
