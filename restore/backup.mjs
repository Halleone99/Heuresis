// Reads and checks a Heuresis backup. Nothing here touches a database.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const EXPORT_FORMAT = "heuresis-account-export-v1";      // Account → Export all Heuresis data (one JSON file)
const FOLDER_FORMAT = "heuresis-complete-local-v2";      // Documents/Heuresis/Backups/<account>/Heuresis-YYYY-MM-DD
const BUCKETS = new Set(["heuresis-card-media", "page-background-media", "heuresis-catalogue-media", "heuresis-reading-media", "heuresis-catalogue-files"]);
/** Built-in card types and study directions belong to no account. */
const SHARED_TABLES = new Set(["heuresis_card_types", "heuresis_study_templates"]);
/** Without these a file is not a Heuresis library, whatever it says. */
const ESSENTIAL_TABLES = ["heuresis_collections", "heuresis_packs", "heuresis_cards", "heuresis_card_types", "heuresis_card_stats", "heuresis_card_events",
  "knowledge_subjects", "knowledge_topics", "knowledge_records", "capital_reading_items", "capital_reading_quotes"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class BackupError extends Error {}
const fail = (message) => { throw new BackupError(message); };

function readJson(file) {
  try { return JSON.parse(readFileSync(file, "utf8")); }
  catch (error) { return fail(`${path.basename(file)} is damaged or incomplete: ${error.message}`); }
}

/** The PC backup keeps only the bytes; the storage buckets accept images and documents by type. */
export function mediaType(bytes, name = "") {
  const head = bytes.subarray(0, 16);
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (/^GIF8[79]a/.test(head.toString("latin1"))) return "image/gif";
  if (head.subarray(4, 12).toString("latin1") === "ftypavif") return "image/avif";
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  const extension = path.extname(name).toLowerCase();
  return { ".svg": "image/svg+xml", ".pdf": "application/pdf", ".txt": "text/plain", ".md": "text/markdown", ".csv": "text/csv",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation" }[extension] ?? "application/octet-stream";
}

export function loadBackup(source) {
  if (!existsSync(source)) fail(`There is no backup at ${source}.`);
  const folder = statSync(source).isDirectory();
  const raw = readJson(folder ? path.join(source, "snapshot.json") : source);
  if (raw?.format !== (folder ? FOLDER_FORMAT : EXPORT_FORMAT)) fail(`This is not a Heuresis backup this tool can read (format: ${raw?.format ?? "none"}).`);
  const userId = raw.user_id;
  if (!UUID.test(userId ?? "")) fail("The backup does not say which account it belongs to.");
  if (!raw.tables || typeof raw.tables !== "object") fail("The backup contains no tables.");
  for (const name of ESSENTIAL_TABLES) if (!Array.isArray(raw.tables[name])) fail(`The backup is incomplete: ${name} is missing.`);

  const manifest = folder ? readJson(path.join(source, "manifest.json")) : null;
  if (folder && (manifest.complete !== true || manifest.user_id !== userId)) fail("The backup folder was never completed. Use an earlier day.");
  const counts = folder ? manifest.tables : raw.counts;
  if (!counts || typeof counts !== "object") fail("The backup does not state how many rows it should hold.");
  for (const name of new Set([...Object.keys(counts), ...Object.keys(raw.tables)])) {
    const rows = raw.tables[name];
    if (!/^[a-z][a-z0-9_]*$/.test(name) || !Array.isArray(rows)) fail(`The table ${name} cannot be read.`);
    if (rows.length !== counts[name]) fail(`${name} holds ${rows.length} rows, but the backup recorded ${counts[name] ?? "none"}. The file is damaged.`);
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) fail(`${name} contains a damaged row.`);
      if (row.user_id !== userId && !(row.user_id === null && SHARED_TABLES.has(name))) fail(`${name} contains a row of another account.`);
    }
  }

  const savedFiles = Array.isArray(raw.catalogue_saved_files) ? raw.catalogue_saved_files : [];
  const filenames = new Map(savedFiles.map((file) => [`heuresis-catalogue-files/${file.path}`, file]));
  const listed = folder ? raw.media_paths : raw.media;
  if (!Array.isArray(listed)) fail("The backup has no list of pictures and files.");
  if (listed.length !== (folder ? manifest.media_count : raw.media_count)) fail("Some pictures or files are missing from the backup.");
  const seen = new Set();
  const media = listed.map((entry) => {
    const objectPath = folder ? entry : entry?.path;
    const parts = String(objectPath ?? "").split("/");
    if (parts.length < 3 || !BUCKETS.has(parts[0]) || parts[1] !== userId || parts.some((part) => !part || part === "." || part === "..")) fail(`Unsafe file path in the backup: ${objectPath}`);
    if (seen.has(objectPath)) fail(`The file ${objectPath} is listed twice.`);
    seen.add(objectPath);
    let bytes;
    if (folder) {
      const file = path.join(source, "media", ...parts);
      if (!existsSync(file)) fail(`The file ${objectPath} is missing from the backup.`);
      bytes = readFileSync(file);
    } else {
      bytes = Buffer.from(String(entry.base64 ?? ""), "base64");
      if (bytes.length !== entry.size) fail(`The file ${objectPath} is damaged in the backup.`);
    }
    if (!bytes.length) fail(`The file ${objectPath} is empty in the backup.`);
    const saved = filenames.get(objectPath);
    const type = !folder && entry.mime && entry.mime !== "application/octet-stream" ? entry.mime.split(";")[0] : mediaType(bytes, saved?.filename ?? objectPath);
    return { bucket: parts[0], path: parts.slice(1).join("/"), bytes, type,
      metadata: saved ? { filename: saved.filename, ...(saved.folder ? { folder: saved.folder } : {}) } : null };
  });
  for (const key of filenames.keys()) if (!seen.has(key)) fail(`The saved document ${filenames.get(key).filename} is missing from the backup.`);

  const device = raw.device_recovery ?? {};
  return {
    kind: folder ? "PC backup" : "account export", userId, createdAt: raw.created_at, tables: raw.tables, media,
    absent: raw.absent_optional_tables ?? [],
    // Kept in the backup, never replayed: they had not reached the server when it was made.
    waiting: {
      "unsent offline changes": raw.offline_recovery?.entries?.length ?? 0,
      "unsent review results": device.pending_review_events?.length ?? 0,
      "unsent review corrections": device.pending_review_corrections?.length ?? 0,
      "unfinished drafts and device data": Object.keys(device.account_drafts ?? {}).length,
    },
  };
}

/** The same library for another account id (a new project gives the same person a new id). */
export function forAccount(backup, userId) {
  if (!UUID.test(userId)) fail("The new account id is not valid.");
  if (userId.toLowerCase() === backup.userId.toLowerCase()) return backup;
  // The id also appears in file paths inside cards, articles, authors and documents.
  const move = (value) => JSON.parse(JSON.stringify(value).split(backup.userId).join(userId.toLowerCase()));
  return { ...backup, userId: userId.toLowerCase(), tables: move(backup.tables),
    media: backup.media.map((file) => ({ ...file, path: file.path.split(backup.userId).join(userId.toLowerCase()) })) };
}
