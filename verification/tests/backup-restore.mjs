// Backup → restore → compare, on databases of its own (never the real Supabase project).
//   node tests/backup-restore.mjs            needs setup.sh, a PostgREST binary and `npm install` in restore/
//   HEURESIS_BACKUP_NATIVE=<program>         write the PC backup with the real Windows writer instead of its stand-in
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { USER, buildDatabase, check, databaseUrl, here, openApp, runScenarios, serviceKey, startHeuresis, upload } from "./backend.mjs";

const NEW_USER = "22222222-2222-4222-8222-222222222222";
const work = `${here}storage-backups`;
rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
/** Tables of other Personal OS applications: not Heuresis's to back up. */
const NOT_HEURESIS = ["language_notebooks", "language_lessons", "capture_sets"];

const PNG = Buffer.from("89504e470d0a1a0a", "hex"), JPG = Buffer.from("ffd8ffe0", "hex"), WEBP = Buffer.concat([Buffer.from("RIFF0000WEBP")]);
const FILES = [
  ...Array.from({ length: 11 }, (_, n) => ["heuresis-card-media", `card-${n + 1}.png`, PNG, "image/png", 4000 + n]),
  ["heuresis-reading-media", "kafka.jpg", JPG, "image/jpeg", 9000], ["page-background-media", "wall.webp", WEBP, "image/webp", 1_400_000],
  ["page-background-media", "study/wall.png", PNG, "image/png", 300_000], ["heuresis-catalogue-media", "subject.png", PNG, "image/png", 52_000],
  ["heuresis-catalogue-files", "doc-1", Buffer.from("%PDF-1.7\n"), "application/pdf", 80_000, { filename: "Lingoda B1 – Wohnen.pdf", folder: "Lessons" }],
];
let source, exported, pcFolder;
const day = () => { const now = new Date(); return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-"); };

function restore(command, backup, target, ...options) {
  const run = spawnSync(process.execPath, [`${here}../restore/restore.mjs`, command, backup, ...options], { encoding: "utf8", maxBuffer: 1 << 28,
    env: { ...process.env, ...(target ? { RESTORE_DATABASE_URL: databaseUrl(target.database), RESTORE_API_URL: target.apiUrl, RESTORE_SERVICE_KEY: serviceKey() } : {}) } });
  return { ok: run.status === 0, text: `${run.stdout}${run.stderr}` };
}
function tableNames(sql) {
  return sql("select table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name) where table_schema = 'public' and column_name = 'user_id' and table_type = 'BASE TABLE' order by 1").split("\n");
}
/** Every row of every table as text, exactly as the database holds it. */
function contents(sql, tables) {
  return Object.fromEntries(tables.map((table) => [table, sql(`select to_jsonb(t) from public.${table} t`).split("\n").filter(Boolean).sort()]));
}
function files(folder) {
  const found = {};
  const walk = (at) => { for (const item of readdirSync(at, { withFileTypes: true })) {
    const full = path.join(at, item.name);
    if (item.isDirectory()) walk(full);
    else if (!item.name.endsWith(".meta.json")) found[path.relative(folder, full)] = `${createHash("sha256").update(readFileSync(full)).digest("hex")} ${JSON.parse(readFileSync(`${full}.meta.json`, "utf8")).type}`;
  } };
  walk(folder);
  return found;
}
/** The expected result of a restore: what the source holds, apart from what cannot be the same. */
function expected(rows, user = USER) {
  return Object.fromEntries(Object.entries(rows).map(([table, lines]) => [table, lines
    .map((line) => line.split(USER).join(user))
    .map((line) => table === "knowledge_entries" ? line.replace(/"lesson_id": "[^"]+"/, '"lesson_id": null').replace(/"capture_set_id": "[^"]+"/, '"capture_set_id": null') : line)
    .filter((line) => !line.includes('"user_id": null')).sort()]));
}
const own = (rows) => Object.fromEntries(Object.entries(rows).map(([table, lines]) => [table, lines.filter((line) => !line.includes('"user_id": null'))]));
function differences(wanted, found) {
  return Object.keys(wanted).filter((table) => JSON.stringify(wanted[table]) !== JSON.stringify(found[table]))
    .map((table) => `${table}: ${wanted[table].length} expected, ${found[table]?.length ?? 0} found; first difference ${wanted[table].find((line) => !found[table]?.includes(line))?.slice(0, 260)} | ${found[table]?.find((line) => !wanted[table].includes(line))?.slice(0, 260)}`);
}

/** Stands in for the Windows commands of src-tauri/src/local_backup.rs: same checks, same files. */
function nativeCommand(root) {
  const folder = (user) => path.join(root, "Heuresis", "Backups", user);
  if (process.env.HEURESIS_BACKUP_NATIVE) return async (command, args) => {
    const run = spawnSync(process.env.HEURESIS_BACKUP_NATIVE, [root, command], { input: JSON.stringify(args), encoding: "utf8", maxBuffer: 1 << 28 });
    if (run.status !== 0) throw new Error(run.stderr);
    return JSON.parse(run.stdout || "null");
  };
  return async (command, args) => {
    const stage = path.join(folder(args.userId), `.Heuresis-${args.day}.incomplete`), final = path.join(folder(args.userId), `Heuresis-${args.day}`);
    if (command === "local_backup_status") return { directory: folder(args.userId), today_exists: existsSync(final), latest_day: existsSync(final) ? args.day : null, backup_count: existsSync(final) ? 1 : 0 };
    if (command === "local_backup_begin") { rmSync(stage, { recursive: true, force: true }); mkdirSync(stage, { recursive: true }); writeFileSync(path.join(stage, "snapshot.json"), JSON.stringify(args.snapshot)); return null; }
    if (command === "local_backup_media_chunk") {
      const file = path.join(stage, "media", args.mediaPath); mkdirSync(path.dirname(file), { recursive: true });
      if ((existsSync(file) ? statSync(file).size : 0) !== args.offset) throw new Error("Media chunk offset mismatch");
      writeFileSync(file, Buffer.from(args.bytes), { flag: "a" }); return null;
    }
    const snapshot = JSON.parse(readFileSync(path.join(stage, "snapshot.json"), "utf8"));
    writeFileSync(path.join(stage, "manifest.json"), JSON.stringify({ format: snapshot.format, complete: true, user_id: args.userId, day: args.day, created_at: snapshot.created_at,
      tables: Object.fromEntries(Object.entries(snapshot.tables).map(([name, rows]) => [name, rows.length])), media_count: snapshot.media_paths.length, pending_offline_writes: snapshot.offline_recovery.entries.length }));
    execFileSync("mv", [stage, final]); return final;
  };
}
function tauriWindows() {
  let next = 0;
  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } }, plugins: {},
    transformCallback: () => ++next, unregisterCallback() {}, convertFileSrc: (file) => file,
    async invoke(command, args) { return command.startsWith("local_backup_") ? window.heuresisBackup(command, args) : command === "plugin:event|listen" ? ++next : null; },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
}

await runScenarios([
  ["a library of about 1,000 cards is exported and backed up", async () => {
    buildDatabase("library", "backup_source");
    source = await startHeuresis("backup_source", { index: 1 });
    for (const [bucket, name, head, type, size, metadata] of FILES) {
      await upload(source, bucket, name, Buffer.concat([head, randomBytes(size)]), type, metadata);
    }
    check(Number(source.sql("select count(*) from heuresis_cards")) > 950, "the library holds about 1,000 cards");

    const { browser, page } = await openApp(source);
    await page.evaluate((user) => localStorage.setItem(`heuresis.quotes2.v1.${user}`, '{"version":1,"notebook":[]}'), USER);
    await page.waitForFunction(() => /Synced/.test(document.querySelector(".hw-sync-indicator")?.getAttribute("aria-label") ?? ""), null, { timeout: 60000 });
    await page.click(".desktop-account-menu summary");
    await page.click(".desktop-account-data > summary");
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), page.click("button:has-text('Export all Heuresis data')")]);
    exported = `${work}/${download.suggestedFilename()}`;
    await download.saveAs(exported);
    await browser.close();
    const data = JSON.parse(readFileSync(exported, "utf8"));
    const covered = new Set([...Object.keys(data.tables), ...NOT_HEURESIS]);
    const forgotten = tableNames(source.sql).filter((table) => !covered.has(table));
    check(!forgotten.length, "every table that holds an account's Heuresis data is in the backup", forgotten);
    check(Object.values(data.tables).every((rows) => rows.length), "the test library has rows in every backed-up table", Object.entries(data.tables).filter(([, rows]) => !rows.length).map(([name]) => name));
    check(data.media.length === FILES.length, `all ${FILES.length} pictures and documents are in the export`, data.media.length);
    check(Boolean(data.device_recovery.account_drafts[`heuresis.quotes2.v1.${USER}`]), "Quotes 2.0 work of this device is kept in the export");

    const pc = await openApp(source, { signIn: false, init: tauriWindows, context: { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0" } });
    const failed = [];
    const native = nativeCommand(work);
    await pc.context.exposeFunction("heuresisBackup", async (command, args) => { try { return await native(command, args); } catch (error) { failed.push(`${command}: ${error.message}`); throw error; } });
    await pc.page.goto(source.appUrl);
    await pc.page.fill("input[type=email]", "thomas@example.test"); await pc.page.fill("input[type=password]", "heuresis"); await pc.page.click("button[type=submit]");
    pcFolder = path.join(work, "Heuresis", "Backups", USER, `Heuresis-${day()}`);
    for (let n = 0; n < 240 && !existsSync(path.join(pcFolder, "manifest.json")); n += 1) await new Promise((resolve) => setTimeout(resolve, 500));
    await pc.browser.close();
    check(existsSync(path.join(pcFolder, "manifest.json")), `the daily PC backup completes by itself${process.env.HEURESIS_BACKUP_NATIVE ? " (real Windows writer)" : ""}`, failed.slice(0, 3));
  }],

  ["round trip: export → empty database", async () => {
    buildDatabase("empty", "restore_export");
    const target = await startHeuresis("restore_export", { index: 2 });
    const tables = Object.keys(JSON.parse(readFileSync(exported, "utf8")).tables);
    const before = contents(source.sql, tables), empty = contents(target.sql, tables);
    let run = restore("check", exported);
    check(run.ok && /The backup is complete/.test(run.text), "the export is verified before use", run.text);
    run = restore("rehearse", exported, target);
    check(run.ok && /nothing changed/.test(run.text), "a rehearsal succeeds", run.text.slice(-900));
    check(!differences(empty, contents(target.sql, tables)).length && !Object.keys(files(target.storage)).length, "a rehearsal leaves the database and the files as they were");
    run = restore("apply", exported, target);
    check(run.ok && /RESTORED/.test(run.text), "the restore succeeds", run.text.slice(-900));
    const wanted = expected(before), after = contents(target.sql, tables);
    const wrong = differences(wanted, own(after));
    check(!wrong.length, `all ${Object.values(wanted).flat().length} rows of ${tables.length} tables are identical to the original, statistics and dates included`, wrong);
    check(JSON.stringify(files(source.storage)) === JSON.stringify(files(target.storage)), "all pictures and documents are identical, byte for byte");
    check(target.sql("select user_metadata->>'filename' from storage.objects where name like '%/doc-1'") === "Lingoda B1 – Wohnen.pdf", "a document keeps its file name");
    check(target.sql("select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and t.tgenabled <> 'O' and c.relnamespace = 'public'::regnamespace") === "0", "all triggers are active again");
    check(!differences(before, contents(source.sql, tables)).length, "the original database was not touched");
    run = restore("apply", exported, target);
    check(run.ok && /\n0 rows added/.test(run.text) && !differences(own(after), own(contents(target.sql, tables))).length, "restoring twice adds and changes nothing", run.text.slice(-400));

    const { browser, page, errors } = await openApp(target);
    await page.keyboard.press("Alt+Digit2");
    await page.locator(".study-desk-topic-open", { hasText: "Topic 10" }).waitFor({ timeout: 30000 });
    await page.locator(".desktop-nav-item:has-text('All cards')").click();
    const shown = Number(source.sql("select count(*) from heuresis_cards c join heuresis_packs p on p.id = c.pack_id where c.role = 'main' and p.archived_at is null and c.data->>'_discarded_at' is null"));
    await page.waitForFunction((count) => document.body.innerText.toLowerCase().includes(`${count} cards · `), shown, { timeout: 60000 }).catch(() => undefined);
    check((await page.locator("main").innerText()).toLowerCase().includes(`${shown} cards · `), `the restored app shows all ${shown} cards`);
    await page.keyboard.press("Alt+Digit8");
    await page.locator('.dcs-folder[data-folder="Lingoda"]').click({ timeout: 20000 });
    await page.getByText("Lingoda B1.2 — Wohnen").waitFor({ timeout: 20000 });
    check(true, "the restored app lists the document under its own title");
    await page.keyboard.press("Alt+Digit4"); await page.locator(".hc-grid article").first().waitFor({ timeout: 20000 });
    check(await page.locator(".hc-grid article").count() >= 4, "the restored app shows the mistakes");
    check(!errors.length, "no page errors", errors);
    await browser.close();

    // A real restored library must keep working: the paused triggers count again.
    const stats = "select study_count||'/'||good_count from heuresis_card_stats where card_id = 'b0000000-0000-4000-8000-000000002001'";
    const earlier = target.sql(stats).split("/").map(Number);
    target.sql("insert into heuresis_card_events(client_event_id,user_id,card_id,pack_id,session_id,event_type) select gen_random_uuid(),user_id,card_id,pack_id,session_id,'good' from heuresis_card_events where card_id = 'b0000000-0000-4000-8000-000000002001' limit 1");
    check(target.sql(stats) === `${earlier[0]}/${earlier[1] + 1}`, "a new review after the restore is counted once");

    // Something deleted by accident comes back, and newer work is left alone.
    const card = "b0000000-0000-4000-8000-000000004010";
    const lost = contents(target.sql, ["heuresis_cards", "heuresis_card_tags", "heuresis_card_stats"]);
    const kept = target.sql(`select to_jsonb(c) from heuresis_cards c where id = '${card}'`);
    target.sql(`delete from heuresis_cards where id = '${card}'`);
    target.sql("update knowledge_records set body = 'newer text' where id = 'e0000000-0000-4000-8000-0000000000a2'");
    run = restore("apply", exported, target);
    check(run.ok && target.sql(`select to_jsonb(c) from heuresis_cards c where id = '${card}'`) === kept, "a card deleted by accident comes back unchanged", run.text.slice(-500));
    check(!differences({ heuresis_card_tags: lost.heuresis_card_tags }, contents(target.sql, ["heuresis_card_tags"])).length, "with its tags");
    check(target.sql("select body from knowledge_records where id = 'e0000000-0000-4000-8000-0000000000a2'") === "newer text", "a note edited since the backup keeps its newer text");
    check(/[1-9]\d* already there with other contents and kept/.test(run.text), "and the report says so", run.text.slice(-300));
    target.stop();
  }],

  ["round trip: PC backup → another account", async () => {
    buildDatabase("empty", "restore_folder", NEW_USER);
    const target = await startHeuresis("restore_folder", { index: 3, user: NEW_USER, app: false });
    let run = restore("apply", pcFolder, target);
    check(!run.ok && /does not exist in this database/.test(run.text) && !Object.keys(files(target.storage)).length, "an unknown account is refused before anything is written", run.text);
    run = restore("apply", pcFolder, target, "--user", NEW_USER);
    check(run.ok, "the restore into the new account succeeds", run.text.slice(-900));
    const tables = Object.keys(JSON.parse(readFileSync(path.join(pcFolder, "snapshot.json"), "utf8")).tables);
    const wrong = differences(expected(contents(source.sql, tables), NEW_USER), own(contents(target.sql, tables)));
    check(!wrong.length, `all rows of ${tables.length} tables are identical, now owned by the new account`, wrong);
    const moved = Object.fromEntries(Object.entries(files(source.storage)).map(([name, hash]) => [name.replace(USER, NEW_USER), hash]));
    check(JSON.stringify(moved) === JSON.stringify(files(target.storage)), "all files are identical, with their types recognised", Object.entries(moved).filter(([name, hash]) => files(target.storage)[name] !== hash));
    target.stop();
  }],

  ["damaged backups and conflicts change nothing", async () => {
    const original = JSON.parse(readFileSync(exported, "utf8"));
    let copies = 0;
    const altered = (change) => { const copy = structuredClone(original); change(copy); const file = `${work}/altered-${copies += 1}.json`; writeFileSync(file, JSON.stringify(copy)); return file; };
    writeFileSync(`${work}/cut.json`, readFileSync(exported).subarray(0, 200_000));
    for (const [what, file, reason] of [
      ["a truncated file", `${work}/cut.json`, /damaged or incomplete/],
      ["a file with missing rows", altered((data) => data.tables.heuresis_cards.pop()), /The file is damaged/],
      ["a missing table", altered((data) => { delete data.tables.knowledge_records; }), /incomplete/],
      ["a damaged picture", altered((data) => { data.media[0].base64 = data.media[0].base64.slice(0, 400); }), /damaged/],
      ["a missing document", altered((data) => { data.media.pop(); }), /missing/],
      ["a row of another account", altered((data) => { data.tables.heuresis_cards[0].user_id = NEW_USER; }), /another account/],
      ["a path outside the account", altered((data) => { data.media[0].path = "heuresis-card-media/../secret"; }), /Unsafe/],
      ["some other file", altered((data) => { data.format = "x"; }), /not a Heuresis backup/],
    ]) { const run = restore("check", file); check(!run.ok && reason.test(run.text), `${what} is refused`, run.text); }
    const half = `${work}/half`; cpSync(pcFolder, half, { recursive: true }); rmSync(path.join(half, "media", "heuresis-card-media", USER, "card-3.png"));
    check(/missing from the backup/.test(restore("check", half).text), "a PC backup with a missing picture is refused");
    rmSync(path.join(half, "manifest.json")); check(!restore("check", half).ok, "an unfinished PC backup is refused");

    buildDatabase("empty", "restore_conflict");
    const target = await startHeuresis("restore_conflict", { index: 4, app: false });
    target.sql(`insert into heuresis_tags(user_id, name) values ('${USER}', 'Spoken')`);
    const tables = Object.keys(original.tables), before = contents(target.sql, tables);
    let run = restore("apply", exported, target);
    check(!run.ok && /heuresis_tags.*same unique name/.test(run.text), "a conflict is explained", run.text);
    check(!differences(before, contents(target.sql, tables)).length && !Object.keys(files(target.storage)).length, "and leaves no rows, no files and no paused triggers",
      differences(before, contents(target.sql, tables)));
    check(target.sql("select count(*) from pg_trigger where not tgisinternal and tgenabled <> 'O'") === "0", "all triggers are active");
    const live = spawnSync(process.execPath, [`${here}../restore/restore.mjs`, "apply", exported], { encoding: "utf8", env: { ...process.env, RESTORE_DATABASE_URL: "postgres://x@db.qbxyiamrbqmdaubzcxpk.supabase.co/postgres", RESTORE_API_URL: "https://qbxyiamrbqmdaubzcxpk.supabase.co", RESTORE_SERVICE_KEY: "x" } });
    check(live.status === 1 && /live personal-os project/.test(live.stderr), "the live project is refused unless it is asked for by name");
    target.stop(); source.stop();
  }],
]);
