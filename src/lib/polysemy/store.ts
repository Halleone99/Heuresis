import { supabase } from "../supabase";
import {
  cleanTitle, LIMITS, normaliseCollection, normaliseColumn, normaliseEntry, normaliseMembership,
  type LayoutItem, type PolyCollection, type PolyColumn, type PolyEntry, type PolyMembership,
} from "./model";

/**
 * Persistence for Polysemy. Rows are built on the client (id + timestamps), so a write
 * queued while offline is already complete on this device and replays through the
 * shared offline layer. Entry saves are revision-guarded (updated_at compare-and-swap):
 * a save never silently replaces a newer edit made on another device.
 * No other Heuresis table is read or written here.
 */

export type PolysemySchema = "ready" | "missing";
export type PolysemySnapshot = { collections: PolyCollection[]; entries: PolyEntry[]; memberships: PolyMembership[]; columns: PolyColumn[] };
const PAGE_SIZE = 500;

function db() {
  if (!supabase) throw new Error("Sign in to use Polysemy.");
  return supabase;
}

type PgError = { code?: string; message?: string; details?: string | null };
function isMissingTable(error: PgError | null | undefined) {
  return Boolean(error && (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST200"
    || /relation .* does not exist|Could not find the table/i.test(error.message ?? "")));
}

export function polysemyError(error: unknown): string {
  const e = (error ?? {}) as PgError;
  const text = `${e.message ?? ""} ${e.details ?? ""}`;
  if (e.code === "23505" && /polysemy_collections/.test(text)) return "You already have a collection with that name.";
  if (e.code === "23514") return "Some of the text is too long to save.";
  if (e.code === "42501") return "You do not have permission to change this item.";
  if (isMissingTable(e)) return "The Polysemy database update has not been applied yet.";
  if ((e.code === "PGRST202" || e.code === "42883") && /polysemy_create_entry/.test(text)) {
    return "New rows cannot be saved: the database is missing polysemy_create_entry. Apply the latest Polysemy migration.";
  }
  if (/Failed to fetch|NetworkError|network timeout|offline/i.test(text)) return "Heuresis could not reach the server. Try again when you are online.";
  if (error instanceof Error) return error.message;
  return e.message || "Something went wrong.";
}

async function allRows(table: string, userId: string, live: boolean) {
  const rows: Record<string, unknown>[] = [];
  for (let page = 0; page < 200; page += 1) {
    let query = db().from(table).select("*").eq("user_id", userId);
    if (live) query = query.is("deleted_at", null);
    const { data, error } = await query.order("created_at", { ascending: true }).order("id", { ascending: true })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as Record<string, unknown>[]));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

export async function loadPolysemy(userId: string): Promise<{ schema: PolysemySchema; snapshot: PolysemySnapshot }> {
  const empty = { collections: [], entries: [], memberships: [], columns: [] };
  if (!userId) throw new Error("A signed-in account is required.");
  try {
    const [collections, entries, memberships, columns] = await Promise.all([
      allRows("polysemy_collections", userId, true), allRows("polysemy_entries", userId, true),
      allRows("polysemy_memberships", userId, false), allRows("polysemy_columns", userId, false),
    ]);
    return {
      schema: "ready",
      snapshot: {
        collections: collections.map(normaliseCollection).filter((row) => row.id).sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title)),
        entries: entries.map(normaliseEntry).filter((row) => row.id),
        memberships: memberships.map(normaliseMembership).filter((row) => row.id),
        columns: columns.map(normaliseColumn).filter((row) => row.id).sort((a, b) => a.sort_order - b.sort_order),
      },
    };
  } catch (error) {
    if (isMissingTable(error as PgError)) return { schema: "missing", snapshot: empty };
    throw error;
  }
}

// ---------------------------------------------------------------------------- collections
export function newCollection(userId: string, input: { title: string; description: string; layout: LayoutItem[]; show_sense?: boolean }, sortOrder: number): PolyCollection {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(), user_id: userId, title: cleanTitle(input.title) || "Untitled collection",
    description: input.description.trim().slice(0, LIMITS.description), layout: input.layout,
    show_sense: input.show_sense ?? false, sort_order: sortOrder, created_at: now, updated_at: now,
  };
}
export async function insertCollection(collection: PolyCollection) {
  const { error } = await db().from("polysemy_collections").insert(collection);
  if (error) throw error;
}
export type CollectionPatch = Partial<Pick<PolyCollection, "title" | "description" | "layout" | "show_sense" | "sort_order">> & { deleted_at?: string | null };
export async function updateCollection(collection: Pick<PolyCollection, "id" | "user_id">, patch: CollectionPatch) {
  const clean: CollectionPatch = { ...patch };
  if (patch.title !== undefined) clean.title = cleanTitle(patch.title);
  if (patch.description !== undefined) clean.description = patch.description.trim().slice(0, LIMITS.description);
  const { error } = await db().from("polysemy_collections").update(clean).eq("id", collection.id).eq("user_id", collection.user_id);
  if (error) throw error;
}

// ---------------------------------------------------------------------------- entries
export function newEntry(userId: string, partial: Partial<PolyEntry> = {}): PolyEntry {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), user_id: userId, words: {}, fields: {}, sense: "", note: "", source: "", created_at: now, updated_at: now, ...partial };
}
export async function insertEntry(entry: PolyEntry, membership: PolyMembership) {
  const { data, error } = await db().rpc("polysemy_create_entry", { p_entry: entry, p_membership: membership });
  if (error) throw error;
  return data === false ? "existing" : "created";
}

export type SaveResult = { status: "saved"; revision: string } | { status: "queued" } | { status: "conflict" };
/** Saves the editable content of an entry if the server still holds `revision`. */
export async function saveEntry(entry: PolyEntry, revision: string): Promise<SaveResult> {
  const { data, error } = await db().from("polysemy_entries")
    .update({ words: entry.words, fields: entry.fields, sense: entry.sense })
    .eq("id", entry.id).eq("user_id", entry.user_id).eq("updated_at", revision).select("id,updated_at");
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] as { id?: string; updated_at?: string } | undefined : undefined;
  if (!row) return { status: "conflict" };
  // Offline, the shared layer answers with the id only; it re-bases later edits when it replays.
  return typeof row.updated_at === "string" ? { status: "saved", revision: row.updated_at } : { status: "queued" };
}
export async function fetchEntry(id: string): Promise<PolyEntry | null> {
  const { data, error } = await db().from("polysemy_entries").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? normaliseEntry(data as Record<string, unknown>) : null;
}
export async function setEntriesDeleted(userId: string, ids: string[], deletedAt: string | null) {
  if (!ids.length) return;
  const { error } = await db().from("polysemy_entries").update({ deleted_at: deletedAt }).eq("user_id", userId).in("id", ids);
  if (error) throw error;
}

// ---------------------------------------------------------------------------- memberships
export function newMembership(userId: string, collectionId: string, entryId: string, position: number): PolyMembership {
  return { id: crypto.randomUUID(), user_id: userId, collection_id: collectionId, entry_id: entryId, position };
}
export async function insertMemberships(memberships: PolyMembership[]) {
  if (!memberships.length) return;
  const { error } = await db().from("polysemy_memberships").insert(memberships);
  if (error) throw error;
}
export async function updateMembership(membership: Pick<PolyMembership, "id" | "user_id">, patch: Partial<Pick<PolyMembership, "collection_id" | "position">>) {
  const { error } = await db().from("polysemy_memberships").update(patch).eq("id", membership.id).eq("user_id", membership.user_id);
  if (error) throw error;
}
export async function deleteMemberships(userId: string, ids: string[]) {
  if (!ids.length) return;
  const { error } = await db().from("polysemy_memberships").delete().eq("user_id", userId).in("id", ids);
  if (error) throw error;
}

// ---------------------------------------------------------------------------- columns
export function newColumn(userId: string, name: string, sortOrder: number): PolyColumn {
  return { id: crypto.randomUUID(), user_id: userId, name: name.replace(/\s+/g, " ").trim().slice(0, LIMITS.column), sort_order: sortOrder };
}
export async function insertColumn(column: PolyColumn) {
  const now = new Date().toISOString();
  const { error } = await db().from("polysemy_columns").insert({ ...column, created_at: now, updated_at: now });
  if (error) throw error;
}
export async function renameColumn(column: PolyColumn, name: string) {
  const { error } = await db().from("polysemy_columns").update({ name: name.replace(/\s+/g, " ").trim().slice(0, LIMITS.column) })
    .eq("id", column.id).eq("user_id", column.user_id);
  if (error) throw error;
}
