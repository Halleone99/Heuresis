# Restoring a Heuresis backup

`restore/` is a small command-line tool for the day something is lost. It reads either kind of backup:

- **PC backup**: a folder `Documents/Heuresis/Backups/<account id>/Heuresis-YYYY-MM-DD`
- **Account export**: the JSON file from Account → Data & backup → Export all Heuresis data

It is not part of the app, needs the project's secret keys, and is run on a computer by the owner of the database.

## What it does, and never does

- It **adds what is missing**: rows with their original ids, dates, statistics and history; pictures; documents with their names and folders.
- It **never changes or deletes** anything. A row or file that is already there with other contents is kept and reported, so newer work is safe.
- Everything in the database happens in one transaction. Any problem undoes all of it.
- It refuses a backup that is truncated, incomplete, damaged or mixed with another account.
- While it writes (seconds), the triggers of the restored tables are paused, so statistics are not counted twice. Other writes to those tables wait until it is done.

Not restored: offline changes that had not been uploaded when the backup was made, and unfinished drafts. They stay readable in the backup (`offline_recovery`, `device_recovery`); the tool says how many there are. Documents and pictures get the day of the restore as their upload date.

## Prepare

1. Install Node 22 and get this repository. In a terminal: `cd restore`, then `npm install`.
2. Verify the backup. This needs no connection and no keys:

   ```
   node restore.mjs check "C:\Users\…\Documents\Heuresis\Backups\<account id>\Heuresis-2026-12-21"
   ```

3. From the Supabase project, take the *session* connection string (Connect → Session pooler), the project URL and the secret (service role) key. Set them for this terminal only, and never put them in a file or a message:

   PowerShell:

   ```
   $env:RESTORE_DATABASE_URL = "postgresql://postgres.<project>:<password>@<host>:5432/postgres"
   $env:RESTORE_API_URL = "https://<project>.supabase.co"
   $env:RESTORE_SERVICE_KEY = "<secret key>"
   ```

   If the certificate cannot be verified, download it (Database settings → SSL configuration) and set `$env:RESTORE_DATABASE_CA` to that file.

## Something was deleted by accident

The rest of the library is intact, so only the missing rows come back. Close Heuresis on all devices, then:

```
node restore.mjs rehearse "<backup>" --live
node restore.mjs apply "<backup>" --live
```

`rehearse` does everything in the database and undoes it; read its table first (*added*, *same*, *kept*). It does not check the file storage. `--live` is required for the shared personal-os project, so that it cannot be reached by mistake.

Everything that has been deleted since the backup comes back, including what was deleted on purpose. A deleted item may be refused if something newer uses its unique name: rename the newer one and run it again.

## The whole project is lost

1. If Supabase still offers a backup of the project itself, restore that first: it also covers the other Personal OS applications, which a Heuresis backup does not.
2. Otherwise create a project and rebuild its structure: Personal OS's migrations (it owns the Reading tables, `page_backgrounds` and `knowledge_entries`), then `supabase/migrations/` of this repository, in order of file name. The tool refuses to start when a table or column is missing.
3. Authentication → Add user. The new account has a new id; pass it on. File paths inside cards and articles are adapted to it.

   ```
   node restore.mjs rehearse "<backup>" --user <new account id>
   node restore.mjs apply "<backup>" --user <new account id>
   ```

4. Point the app at the new project (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`).

## Afterwards

Run the same `apply` once more: it must say `0 rows added`. Open Heuresis, press *Sync now*, and look at a note, a card with its statistics, a picture and a document. Close the terminal, so that the keys are forgotten.

## How it is tested

`verification/tests/backup-restore.mjs` (in CI) builds a library of about 1,000 cards with rows in every backed-up table, makes both kinds of backup with the real app, the PC one through the real `local_backup.rs`, restores them into empty databases (same account, and another one), and compares every row and every byte. It also covers damaged backups, conflicts, repeated restores and a single deleted card. It uses plain PostgreSQL and a stand-in for Supabase Storage. A restore into a hosted Supabase project has not been exercised yet: rehearse one on a separate project before relying on it.
