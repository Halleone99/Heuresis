#!/usr/bin/env node
// Restores a Heuresis backup. Instructions: docs/RESTORE.md
//   node restore.mjs check    <backup>                 read and verify the backup, nothing else
//   node restore.mjs rehearse <backup> [--user <id>]   do everything in the database, then undo it
//   node restore.mjs apply    <backup> [--user <id>]   restore
// The connection is read from the environment, never from the command line:
//   RESTORE_DATABASE_URL, RESTORE_API_URL, RESTORE_SERVICE_KEY (and RESTORE_DATABASE_CA, a certificate file)
import { readFileSync } from "node:fs";
import { BackupError, forAccount, loadBackup } from "./backup.mjs";

const LIVE_PROJECT = "qbxyiamrbqmdaubzcxpk";
const [command, source, ...options] = process.argv.slice(2);
const option = (name) => { const index = options.indexOf(name); return index < 0 ? null : options[index + 1] ?? ""; };

async function main() {
  if (!["check", "rehearse", "apply"].includes(command) || !source) throw new BackupError("Usage: node restore.mjs check|rehearse|apply <backup file or folder> [--user <account id>] [--live]");
  let backup = loadBackup(source);
  const rows = Object.values(backup.tables).reduce((sum, table) => sum + table.length, 0);
  console.log(`${backup.kind} of ${backup.createdAt}: ${rows} rows in ${Object.keys(backup.tables).length} tables, ${backup.media.length} pictures and documents. The backup is complete.`);
  for (const [what, count] of Object.entries(backup.waiting)) if (count) console.log(`  Note: it also holds ${count} ${what}. They stay in the backup file and are not restored.`);
  if (command === "check") return;

  const { RESTORE_DATABASE_URL: databaseUrl, RESTORE_API_URL: apiUrl, RESTORE_SERVICE_KEY: serviceKey, RESTORE_DATABASE_CA: ca } = process.env;
  if (!databaseUrl) throw new BackupError("Set RESTORE_DATABASE_URL first (docs/RESTORE.md).");
  if (command === "apply" && backup.media.length && (!apiUrl || !serviceKey)) throw new BackupError("Set RESTORE_API_URL and RESTORE_SERVICE_KEY as well: the backup contains pictures or documents.");
  if (`${databaseUrl} ${apiUrl ?? ""}`.includes(LIVE_PROJECT) && !options.includes("--live")) throw new BackupError("This is the live personal-os project. Rehearse on a separate project first. To continue here, add --live: it only adds what is missing and never replaces or deletes anything.");
  const user = option("--user");
  if (user !== null) backup = forAccount(backup, user);

  const { default: pg } = await import("pg");
  const { restoreRows } = await import("./database.mjs");
  const local = /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(databaseUrl);
  const client = new pg.Client({ connectionString: databaseUrl, ...(local ? {} : { ssl: ca ? { ca: readFileSync(ca, "utf8") } : true }) });
  await client.connect();
  try {
    if (command === "apply") {
      // The database first tries everything and undoes it, so a refused backup leaves no files behind.
      await restoreRows(client, backup, { commit: false });
      if (backup.media.length) {
        const { restoreFiles } = await import("./storage.mjs");
        const files = await restoreFiles({ apiUrl, serviceKey, media: backup.media });
        console.log(`Pictures and documents: ${files.added} added, ${files.same} already there.`);
        for (const target of files.kept) console.log(`  Kept the existing, different file ${target}.`);
      }
    }
    const { report, notes } = await restoreRows(client, backup, { commit: command === "apply" });
    console.table(report.filter((row) => row.rows));
    for (const note of notes) console.log(`Note: ${note}`);
    const total = (key) => report.reduce((sum, row) => sum + row[key], 0);
    console.log(`${total("added")} rows added, ${total("same")} already identical, ${total("kept")} already there with other contents and kept.`);
    console.log(command === "apply" ? "RESTORED." : "REHEARSAL ONLY: everything was undone, nothing changed.");
  } finally { await client.end(); }
}

main().catch((error) => {
  if (/SELF_SIGNED|UNABLE_TO_(GET|VERIFY)/.test(error.code ?? "")) error = new BackupError("The database's certificate could not be verified. Download it from the project's Database settings (SSL configuration) and set RESTORE_DATABASE_CA to that file.");
  console.error(error instanceof BackupError ? `Not restored. ${error.message}` : `Not restored, nothing was changed in the database. ${error.message}`);
  process.exitCode = 1;
});
