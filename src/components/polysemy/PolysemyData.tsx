import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { learningReading } from "../../lib/learningPinyin";
import {
  collectionEntries, isBlank, positionBetween, POSITION_STEP, readCell, writeCell,
  type CellKey, type LayoutItem, type PolyCollection, type PolyColumn, type PolyEntry, type PolyLang, type PolyMembership,
} from "../../lib/polysemy/model";
import * as store from "../../lib/polysemy/store";
import { useWorkspace } from "../workspace/WorkspaceContext";

export type PolysemyRoute = { view: "home" } | { view: "collection"; id: string };
type Data = { collections: PolyCollection[]; columns: PolyColumn[]; entries: Map<string, PolyEntry>; memberships: PolyMembership[] };
type Row = { membership: PolyMembership; entry: PolyEntry };

type PolysemyValue = Data & {
  userId: string; loading: boolean; error: string; schema: store.PolysemySchema | null; saving: boolean;
  route: PolysemyRoute; navigate: (route: PolysemyRoute) => void; reload: () => Promise<void>;
  rowsOf: (collectionId: string) => Row[];
  countOf: (collectionId: string) => number;
  createCollection: (input: { title: string; description: string; languages: PolyLang[]; copyFrom?: PolyCollection | null }) => Promise<PolyCollection>;
  updateCollection: (collection: PolyCollection, patch: store.CollectionPatch) => Promise<void>;
  moveCollection: (collection: PolyCollection, direction: -1 | 1) => void;
  deleteCollection: (collection: PolyCollection) => void;
  addRow: (collectionId: string, afterEntryId?: string | null) => string;
  editCell: (entryId: string, key: CellKey, value: string) => void;
  pasteRows: (collectionId: string, startEntryId: string, keys: CellKey[], rows: string[][]) => string;
  moveRows: (entryIds: string[], fromId: string, toId: string) => void;
  reorderRow: (collectionId: string, entryId: string, targetIndex: number) => void;
  deleteRows: (entryIds: string[], languages: PolyLang[]) => void;
  addColumn: (name: string) => Promise<PolyColumn>;
  renameColumn: (column: PolyColumn, name: string) => void;
};

const PolysemyContext = createContext<PolysemyValue | null>(null);
export function usePolysemy() {
  const value = useContext(PolysemyContext);
  if (!value) throw new Error("usePolysemy must be used inside PolysemyProvider.");
  return value;
}

const EMPTY: Data = { collections: [], columns: [], entries: new Map(), memberships: [] };
const SAVE_DELAY = 600;
const suggestReading = (text: string) => learningReading(text);

export function PolysemyProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const workspace = useWorkspace();
  const toastRef = useRef(workspace.toast);
  toastRef.current = workspace.toast;
  const [data, setDataState] = useState<Data>(EMPTY);
  const dataRef = useRef<Data>(EMPTY);
  // The ref is authoritative and updated synchronously, so saves always send the latest edit.
  const setData = useCallback((update: (current: Data) => Data) => {
    const next = update(dataRef.current);
    dataRef.current = next;
    setDataState(next);
  }, []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [schema, setSchema] = useState<store.PolysemySchema | null>(null);
  const [route, setRoute] = useState<PolysemyRoute>({ view: "home" });
  const [pending, setPending] = useState(0);

  // ------------------------------------------------------------------ saving
  const revisions = useRef(new Map<string, string>());
  const localOnly = useRef(new Set<string>());
  const dirty = useRef(new Map<string, Set<CellKey>>());
  const timers = useRef(new Map<string, number>());
  const chains = useRef(new Map<string, Promise<void>>());
  const busy = useRef(0);
  const track = useCallback((delta: number) => { busy.current = Math.max(0, busy.current + delta); setPending(busy.current); }, []);
  const fail = useCallback((cause: unknown) => { toastRef.current(store.polysemyError(cause), { tone: "error" }); }, []);

  const replaceEntry = useCallback((entry: PolyEntry) => setData((current) => {
    if (!current.entries.has(entry.id)) return current;
    const entries = new Map(current.entries);
    entries.set(entry.id, entry);
    return { ...current, entries };
  }), [setData]);

  const saveNow = useCallback(async (id: string) => {
    const entry = dataRef.current.entries.get(id);
    if (!entry) return;
    const keys = dirty.current.get(id);
    if (!keys?.size) return;
    const membership = localOnly.current.has(id)
      ? dataRef.current.memberships.find((item) => item.entry_id === id) : undefined;
    if (localOnly.current.has(id) && (!membership || isBlank(entry))) return;
    dirty.current.delete(id);
    try {
      if (membership) {
        const inserted = await store.insertEntry(entry, membership);
        localOnly.current.delete(id);
        revisions.current.set(id, entry.updated_at);
        const currentMembership = dataRef.current.memberships.find((item) => item.id === membership.id);
        if (!dataRef.current.entries.has(id)) {
          await store.setEntriesDeleted(entry.user_id, [id], new Date().toISOString());
          return;
        }
        if (currentMembership && (currentMembership.collection_id !== membership.collection_id || currentMembership.position !== membership.position)) {
          await store.updateMembership(currentMembership, { collection_id: currentMembership.collection_id, position: currentMembership.position });
        }
        if (inserted === "created") return;
      }

      const result = await store.saveEntry(entry, revisions.current.get(id) ?? entry.updated_at);
      if (result.status === "saved") { revisions.current.set(id, result.revision); return; }
      if (result.status === "queued") return;
      // Changed on another device: keep its cells and re-apply only the cells edited here.
      const fresh = await store.fetchEntry(id);
      if (!fresh) { toastRef.current("This entry was deleted on another device.", { tone: "error" }); return; }
      const local = dataRef.current.entries.get(id);
      if (!local) return;
      for (const key of dirty.current.get(id) ?? []) keys.add(key);
      dirty.current.delete(id);
      let merged = fresh;
      for (const key of keys) merged = writeCell(merged, key, readCell(local, key));
      replaceEntry(merged);
      const again = await store.saveEntry(merged, fresh.updated_at);
      if (again.status === "saved") revisions.current.set(id, again.revision);
      else if (again.status === "conflict") throw new Error("This entry keeps changing on another device. Try saving again after the other device finishes.");
      toastRef.current("This entry was also changed on another device. Both changes were kept.");
    } catch (cause) {
      if (dataRef.current.entries.has(id)) {
        for (const key of dirty.current.get(id) ?? []) keys.add(key);
        dirty.current.set(id, keys);
      }
      throw cause;
    }
  }, [replaceEntry]);

  const flush = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) { window.clearTimeout(timer); timers.current.delete(id); track(-1); }
    track(1);
    const next = (chains.current.get(id) ?? Promise.resolve()).then(() => saveNow(id)).catch(fail).finally(() => track(-1));
    chains.current.set(id, next);
    return next;
  }, [fail, saveNow, track]);

  const schedule = useCallback((id: string, keys: CellKey[]) => {
    const set = dirty.current.get(id) ?? new Set<CellKey>();
    keys.forEach((key) => set.add(key));
    dirty.current.set(id, set);
    const timer = timers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer); else track(1);
    timers.current.set(id, window.setTimeout(() => { timers.current.delete(id); track(-1); void flush(id); }, SAVE_DELAY));
  }, [flush, track]);

  const flushAll = useCallback(() => { for (const id of [...dirty.current.keys()]) void flush(id); }, [flush]);
  useEffect(() => {
    const onHide = () => flushAll();
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => { window.removeEventListener("pagehide", onHide); document.removeEventListener("visibilitychange", onHide); flushAll(); };
  }, [flushAll]);

  // ------------------------------------------------------------------ loading
  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const loaded = await store.loadPolysemy(userId);
      const entries = new Map(loaded.snapshot.entries.map((entry) => [entry.id, entry]));
      revisions.current = new Map(loaded.snapshot.entries.map((entry) => [entry.id, entry.updated_at]));
      localOnly.current.clear();
      setSchema(loaded.schema);
      setData(() => ({ collections: loaded.snapshot.collections, columns: loaded.snapshot.columns, entries, memberships: loaded.snapshot.memberships }));
    } catch (cause) { setError(store.polysemyError(cause)); }
    finally { setLoading(false); }
  }, [setData, userId]);
  useEffect(() => { void reload(); }, [reload]);

  // ------------------------------------------------------------------ helpers
  const rowsOf = useCallback((collectionId: string) => collectionEntries(collectionId, data.memberships, data.entries), [data.entries, data.memberships]);
  const countOf = useCallback((collectionId: string) => data.memberships.filter((membership) =>
    membership.collection_id === collectionId && data.entries.has(membership.entry_id) && !localOnly.current.has(membership.entry_id)).length, [data.entries, data.memberships]);
  const lastPosition = (collectionId: string) => dataRef.current.memberships
    .filter((membership) => membership.collection_id === collectionId).reduce((max, membership) => Math.max(max, membership.position), 0);

  /** Blank rows that were never typed in disappear when another row is started. */
  const dropBlankLocal = useCallback((keep: string | null) => {
    const drop = [...localOnly.current].filter((id) => id !== keep && (() => { const entry = dataRef.current.entries.get(id); return !entry || isBlank(entry); })());
    if (!drop.length) return;
    drop.forEach((id) => { localOnly.current.delete(id); dirty.current.delete(id); });
    setData((current) => {
      const entries = new Map(current.entries);
      drop.forEach((id) => entries.delete(id));
      return { ...current, entries, memberships: current.memberships.filter((membership) => !drop.includes(membership.entry_id)) };
    });
  }, [setData]);

  const navigate = useCallback((next: PolysemyRoute) => { flushAll(); dropBlankLocal(null); setRoute(next); }, [dropBlankLocal, flushAll]);

  // ------------------------------------------------------------------ collections
  const createCollection = useCallback(async (input: { title: string; description: string; languages: PolyLang[]; copyFrom?: PolyCollection | null }) => {
    const layout: LayoutItem[] = input.copyFrom ? input.copyFrom.layout.map((item) => ({ ...item })) : input.languages.map((lang) => ({ lang }));
    const sortOrder = dataRef.current.collections.reduce((max, collection) => Math.max(max, collection.sort_order), 0) + POSITION_STEP;
    const collection = store.newCollection(userId, { title: input.title, description: input.description, layout, show_sense: input.copyFrom?.show_sense }, sortOrder);
    await store.insertCollection(collection);
    setData((current) => ({ ...current, collections: [...current.collections, collection] }));
    return collection;
  }, [setData, userId]);

  const updateCollection = useCallback(async (collection: PolyCollection, patch: store.CollectionPatch) => {
    const before = dataRef.current.collections.find((item) => item.id === collection.id) ?? collection;
    const next = { ...before, ...patch } as PolyCollection;
    setData((current) => ({ ...current, collections: current.collections.map((item) => item.id === collection.id ? next : item) }));
    try { await store.updateCollection(collection, patch); }
    catch (cause) {
      setData((current) => ({ ...current, collections: current.collections.map((item) => item.id === collection.id ? before : item) }));
      throw cause;
    }
  }, [setData]);

  const moveCollection = useCallback((collection: PolyCollection, direction: -1 | 1) => {
    const list = dataRef.current.collections;
    const index = list.findIndex((item) => item.id === collection.id);
    const other = list[index + direction];
    if (index < 0 || !other) return;
    const a = { ...collection, sort_order: other.sort_order }, b = { ...other, sort_order: collection.sort_order };
    setData((current) => ({ ...current, collections: current.collections.map((item) => item.id === a.id ? a : item.id === b.id ? b : item).sort((x, y) => x.sort_order - y.sort_order) }));
    void Promise.all([store.updateCollection(a, { sort_order: a.sort_order }), store.updateCollection(b, { sort_order: b.sort_order })]).catch(fail);
  }, [fail, setData]);

  const deleteCollection = useCallback((collection: PolyCollection) => {
    const current = dataRef.current;
    const own = current.memberships.filter((membership) => membership.collection_id === collection.id).map((membership) => membership.entry_id);
    // Entries kept in another collection stay; entries only here are deleted with it (and restored by Undo).
    const orphans = own.filter((id) => !current.memberships.some((membership) => membership.entry_id === id && membership.collection_id !== collection.id));
    const saved = orphans.filter((id) => !localOnly.current.has(id));
    const stash = orphans.map((id) => current.entries.get(id)).filter((entry): entry is PolyEntry => Boolean(entry));
    orphans.forEach((id) => localOnly.current.delete(id));
    setData((data) => {
      const entries = new Map(data.entries);
      orphans.forEach((id) => entries.delete(id));
      return { ...data, entries, collections: data.collections.filter((item) => item.id !== collection.id) };
    });
    const at = new Date().toISOString();
    void Promise.all([store.updateCollection(collection, { deleted_at: at }), store.setEntriesDeleted(userId, saved, at)]).catch(fail);
    if (route.view === "collection" && route.id === collection.id) setRoute({ view: "home" });
    toastRef.current(`“${collection.title}” deleted.`, { action: { label: "Undo", run: () => {
      setData((data) => {
        const entries = new Map(data.entries);
        stash.filter((entry) => saved.includes(entry.id)).forEach((entry) => entries.set(entry.id, entry));
        return { ...data, entries, collections: [...data.collections, collection].sort((x, y) => x.sort_order - y.sort_order) };
      });
      void Promise.all([store.updateCollection(collection, { deleted_at: null }), store.setEntriesDeleted(userId, saved, null)]).catch(fail);
    } } });
  }, [fail, route, setData, userId]);

  // ------------------------------------------------------------------ rows
  const addRow = useCallback((collectionId: string, afterEntryId?: string | null) => {
    const entry = store.newEntry(userId);
    dropBlankLocal(null);
    const rows = collectionEntries(collectionId, dataRef.current.memberships, dataRef.current.entries);
    const index = afterEntryId ? rows.findIndex((row) => row.entry.id === afterEntryId) : rows.length - 1;
    const position = positionBetween(rows[index]?.membership.position ?? null, rows[index + 1]?.membership.position ?? null);
    const membership = store.newMembership(userId, collectionId, entry.id, rows.length ? position : POSITION_STEP);
    localOnly.current.add(entry.id);
    setData((current) => {
      const entries = new Map(current.entries);
      entries.set(entry.id, entry);
      return { ...current, entries, memberships: [...current.memberships, membership] };
    });
    return entry.id;
  }, [dropBlankLocal, setData, userId]);

  const editCell = useCallback((entryId: string, key: CellKey, value: string) => {
    const entry = dataRef.current.entries.get(entryId);
    if (!entry || readCell(entry, key) === value) return;
    replaceEntry(writeCell(entry, key, value, suggestReading));
    schedule(entryId, key.startsWith("w:") ? [key, `r:${key.slice(2)}` as CellKey] : [key]);
  }, [replaceEntry, schedule]);

  const pasteRows = useCallback((collectionId: string, startEntryId: string, keys: CellKey[], pasted: string[][]) => {
    let rows = collectionEntries(collectionId, dataRef.current.memberships, dataRef.current.entries);
    let index = rows.findIndex((row) => row.entry.id === startEntryId);
    if (index < 0 || !keys.length) return startEntryId;
    let lastId = startEntryId;
    pasted.forEach((cells, offset) => {
      if (offset > 0 || !isBlank(rows[index].entry)) {
        const next = rows[index + 1]?.entry;
        if (next && isBlank(next)) lastId = next.id;
        else lastId = addRow(collectionId, lastId);
        rows = collectionEntries(collectionId, dataRef.current.memberships, dataRef.current.entries);
        index = rows.findIndex((row) => row.entry.id === lastId);
      }
      let entry = dataRef.current.entries.get(lastId);
      if (!entry) return;
      const written: CellKey[] = [];
      cells.forEach((value, column) => {
        const key = keys[column];
        if (!key) return;
        entry = writeCell(entry!, key, value, suggestReading);
        written.push(key);
      });
      replaceEntry(entry);
      schedule(lastId, written);
    });
    return lastId;
  }, [addRow, replaceEntry, schedule]);

  const moveRows = useCallback((entryIds: string[], fromId: string, toId: string) => {
    if (fromId === toId || !entryIds.length) return;
    const before = dataRef.current.memberships;
    const target = dataRef.current.collections.find((collection) => collection.id === toId);
    let end = lastPosition(toId);
    const removed: PolyMembership[] = [];
    const moved: PolyMembership[] = [];
    const next = before.flatMap((membership) => {
      if (membership.collection_id !== fromId || !entryIds.includes(membership.entry_id)) return [membership];
      if (before.some((other) => other.collection_id === toId && other.entry_id === membership.entry_id)) { removed.push(membership); return []; }
      end += POSITION_STEP;
      const changed = { ...membership, collection_id: toId, position: end };
      moved.push(changed);
      return [changed];
    });
    setData((current) => ({ ...current, memberships: next }));
    const persist = async (updates: PolyMembership[], deletions: PolyMembership[], inserts: PolyMembership[]) => {
      const saved = (membership: PolyMembership) => !localOnly.current.has(membership.entry_id);
      await Promise.all(updates.filter(saved).map((membership) => store.updateMembership(membership, { collection_id: membership.collection_id, position: membership.position })));
      await store.deleteMemberships(userId, deletions.filter(saved).map((membership) => membership.id));
      await store.insertMemberships(inserts.filter(saved));
    };
    void persist(moved, removed, []).catch(fail);
    const count = entryIds.length;
    toastRef.current(`${count === 1 ? "Entry" : `${count} entries`} moved to “${target?.title ?? "the collection"}”.`, { action: { label: "Undo", run: () => {
      const originals = before.filter((membership) => membership.collection_id === fromId && entryIds.includes(membership.entry_id));
      setData((current) => ({ ...current, memberships: [...current.memberships.filter((membership) => !originals.some((original) => original.id === membership.id)), ...originals] }));
      void persist(originals.filter((original) => moved.some((membership) => membership.id === original.id)), [], removed).catch(fail);
    } } });
  }, [fail, setData, userId]);

  const reorderRow = useCallback((collectionId: string, entryId: string, targetIndex: number) => {
    const rows = collectionEntries(collectionId, dataRef.current.memberships, dataRef.current.entries);
    const from = rows.findIndex((row) => row.entry.id === entryId);
    if (from < 0) return;
    const others = rows.filter((row) => row.entry.id !== entryId);
    const to = Math.max(0, Math.min(targetIndex, others.length));
    if (to === from) return;
    const membership = { ...rows[from].membership, position: positionBetween(others[to - 1]?.membership.position ?? null, others[to]?.membership.position ?? null) };
    setData((current) => ({ ...current, memberships: current.memberships.map((item) => item.id === membership.id ? membership : item) }));
    if (!localOnly.current.has(entryId)) void store.updateMembership(membership, { position: membership.position }).catch(fail);
  }, [fail, setData]);

  const deleteRows = useCallback((entryIds: string[], languages: PolyLang[]) => {
    const current = dataRef.current;
    const stash = entryIds.map((id) => current.entries.get(id)).filter((entry): entry is PolyEntry => Boolean(entry));
    const saved = stash.filter((entry) => !localOnly.current.has(entry.id)).map((entry) => entry.id);
    stash.forEach((entry) => { localOnly.current.delete(entry.id); dirty.current.delete(entry.id); });
    setData((data) => {
      const entries = new Map(data.entries);
      entryIds.forEach((id) => entries.delete(id));
      return { ...data, entries, memberships: data.memberships.filter((membership) => saved.includes(membership.entry_id) || !entryIds.includes(membership.entry_id)) };
    });
    if (!saved.length) return;
    void store.setEntriesDeleted(userId, saved, new Date().toISOString()).catch(fail);
    const label = saved.length === 1 ? `“${entryLabelOf(stash.find((entry) => entry.id === saved[0])!, languages)}” deleted.` : `${saved.length} entries deleted.`;
    toastRef.current(label, { action: { label: "Undo", run: () => {
      setData((data) => {
        const entries = new Map(data.entries);
        stash.filter((entry) => saved.includes(entry.id)).forEach((entry) => entries.set(entry.id, entry));
        return { ...data, entries };
      });
      void store.setEntriesDeleted(userId, saved, null).catch(fail);
    } } });
  }, [fail, setData, userId]);

  // ------------------------------------------------------------------ columns
  const addColumn = useCallback(async (name: string) => {
    const sortOrder = dataRef.current.columns.reduce((max, column) => Math.max(max, column.sort_order), 0) + POSITION_STEP;
    const column = store.newColumn(userId, name, sortOrder);
    await store.insertColumn(column);
    setData((current) => ({ ...current, columns: [...current.columns, column] }));
    return column;
  }, [setData, userId]);

  const renameColumn = useCallback((column: PolyColumn, name: string) => {
    const clean = name.replace(/\s+/g, " ").trim();
    if (!clean || clean === column.name) return;
    setData((current) => ({ ...current, columns: current.columns.map((item) => item.id === column.id ? { ...item, name: clean } : item) }));
    void store.renameColumn(column, clean).catch(fail);
  }, [fail, setData]);

  const value = useMemo<PolysemyValue>(() => ({
    ...data, userId, loading, error, schema, saving: pending > 0, route, navigate, reload, rowsOf, countOf,
    createCollection, updateCollection, moveCollection, deleteCollection, addRow, editCell, pasteRows, moveRows, reorderRow, deleteRows, addColumn, renameColumn,
  }), [data, userId, loading, error, schema, pending, route, navigate, reload, rowsOf, countOf, createCollection, updateCollection, moveCollection,
    deleteCollection, addRow, editCell, pasteRows, moveRows, reorderRow, deleteRows, addColumn, renameColumn]);

  return <PolysemyContext.Provider value={value}>{children}</PolysemyContext.Provider>;
}

function entryLabelOf(entry: PolyEntry, languages: PolyLang[]) {
  for (const lang of [...languages, ...Object.keys(entry.words) as PolyLang[]]) {
    const word = entry.words[lang]?.text.trim();
    if (word) return word;
  }
  return "Entry";
}
