import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import { removeEntryFromNotes, saveEntryToNotes, type JournalDraft } from "./readingJournal";
import { notesWithFinishedYear, parseFinishedDate } from "./readingCompletion";

/** Same rows as Personal OS Reading. There is no second book or quotation store. */
export type ReadingStatus = "To read" | "Reading" | "Read" | "Abandoned";
export type ReadingBook = {
  id: string; title: string; author: string; status: ReadingStatus; type: string;
  importance: number; notes: string; keyIdeas: string;
  startDate: string; finishDate: string; createdAt: string;
};
export type SavedQuote = {
  id: string; text: string; readingId: string | null; attribution: string;
  page: string; createdAt: string;
};
type BookRow = {
  id: string; title: string; author: string | null; status: ReadingStatus; type: string | null;
  importance: number | null; notes: string | null; key_ideas: string | null;
  start_date: string | null; finish_date: string | null; created_at: string;
};
type QuoteRow = {
  id: string; text: string; reading_id: string | null; attribution: string | null;
  page: string | null; created_at: string;
};
export type BookDraft = {
  title: string; author: string; status: ReadingStatus; importance: number;
  /** Optional historical completion year or exact date; empty means unknown. */
  finishDate?: string;
};
export type QuoteDraft = {
  text: string; readingId: string | null; attribution: string; page: string;
};

function client() {
  if (!supabase) throw new Error("The shared database is not configured.");
  return supabase;
}

/** Database errors arrive as plain objects: turn them into a sentence instead of "[object Object]". */
export function readingProblem(cause: unknown, fallback = "Your reading library could not be loaded.") {
  if (cause instanceof Error) return cause;
  const { code, message = "" } = (cause ?? {}) as { code?: string; message?: string };
  if (/Failed to fetch|NetworkError|network timeout|offline/i.test(message)) return new Error("Heuresis could not reach the server. Try again when you are online.");
  if (code === "42501") return new Error("You do not have permission to change this item.");
  return new Error(fallback);
}
const SAVE_PROBLEM = "This change could not be saved. Please try again.";
function bookFromRow(row: BookRow): ReadingBook {
  return {
    id: row.id, title: row.title, author: row.author ?? "", status: row.status,
    type: row.type ?? "Book", importance: row.importance ?? 2,
    notes: row.notes ?? "", keyIdeas: row.key_ideas ?? "",
    startDate: row.start_date ?? "", finishDate: row.finish_date ?? "", createdAt: row.created_at,
  };
}
function quoteFromRow(row: QuoteRow): SavedQuote {
  return {
    id: row.id, text: row.text, readingId: row.reading_id,
    attribution: row.attribution ?? "", page: row.page ?? "", createdAt: row.created_at,
  };
}
const META = /<!--reading-meta:([\s\S]*?)-->/i;
const TIME = /<!--reading-time:([\s\S]*?)-->/i;
const PROGRESS = /<!--reading-progress:(\d+)\/(\d+)-->/i;
function decodeMarker(notes: string, expression: RegExp): unknown {
  const match = notes.match(expression);
  if (!match) return null;
  try { return JSON.parse(decodeURIComponent(match[1])); } catch { return null; }
}
function replaceMarker(notes: string, expression: RegExp, name: string, value: unknown) {
  const marker = `<!--${name}:${encodeURIComponent(JSON.stringify(value))}-->`;
  return expression.test(notes) ? notes.replace(expression, marker) : [marker, notes].filter(Boolean).join("\n");
}
export function bookShelf(book: ReadingBook): "next" | "idea" | "library" {
  const meta = decodeMarker(book.notes, META);
  if (meta && typeof meta === "object" && "shelf" in meta) {
    const shelf = (meta as { shelf?: unknown }).shelf;
    if (shelf === "next" || shelf === "idea") return shelf;
  }
  return "library";
}
export function notesWithShelf(book: ReadingBook, shelf: "next" | "library") {
  const previous = decodeMarker(book.notes, META);
  const meta = previous && typeof previous === "object" && !Array.isArray(previous)
    ? previous as Record<string, unknown> : {};
  return replaceMarker(book.notes, META, "reading-meta", { ...meta, shelf });
}
export function bookDomain(book: ReadingBook): string {
  const meta = decodeMarker(book.notes, META);
  return meta && typeof meta === "object" && "domain" in meta && typeof (meta as { domain?: unknown }).domain === "string"
    ? (meta as { domain: string }).domain : "";
}
export function bookMinutes(book: ReadingBook): number {
  const rows = decodeMarker(book.notes, TIME);
  if (!Array.isArray(rows)) return 0;
  return rows.reduce<number>((sum, row: unknown) => {
    if (!row || typeof row !== "object" || !("minutes" in row)) return sum;
    const minutes = (row as { minutes: unknown }).minutes;
    return sum + (typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0 ? minutes : 0);
  }, 0);
}
/** Daily reading time already stored by Reading's logMinutes action.
 * Pages completed on a particular day are not recorded in this schema. */
export function bookReadingDays(book: ReadingBook): Array<{ date: string; minutes: number }> {
  const rows = decodeMarker(book.notes, TIME);
  if (!Array.isArray(rows)) return [];
  const days: Array<{ date: string; minutes: number }> = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as { date?: unknown; minutes?: unknown };
    if (typeof record.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(record.date)) continue;
    if (typeof record.minutes !== "number" || !Number.isFinite(record.minutes) || record.minutes <= 0) continue;
    days.push({ date: record.date, minutes: record.minutes });
  }
  return days;
}

export function bookProgress(book: ReadingBook): { page: number; pages: number } | null {
  const match = book.notes.match(PROGRESS);
  if (!match) return null;
  const page = Number(match[1]); const pages = Number(match[2]);
  return Number.isInteger(page) && Number.isInteger(pages) && pages > 0 && page >= 0
    ? { page: Math.min(page, pages), pages } : null;
}
function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
function required(value: string, label: string) {
  if (!value.trim()) throw new Error(`${label} cannot be empty.`);
  return value.trim();
}

/** Queries and writes are scoped to the signed-in account, using the Personal OS tables. */
export function useReadingLibrary(userId: string) {
  const [books, setBooks] = useState<ReadingBook[]>([]);
  const [quotes, setQuotes] = useState<SavedQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    if (!userId) return;
    setError("");
    const db = client();
    const [bookResponse, quoteResponse] = await Promise.all([
      db.from("capital_reading_items").select("id,title,author,status,type,importance,notes,key_ideas,start_date,finish_date,created_at")
        .eq("user_id", userId).order("created_at", { ascending: false }).limit(3000),
      db.from("capital_reading_quotes").select("id,text,reading_id,attribution,page,created_at")
        .eq("user_id", userId).order("created_at", { ascending: false }).limit(3000),
    ]);
    if (bookResponse.error) throw readingProblem(bookResponse.error);
    if (quoteResponse.error) throw readingProblem(quoteResponse.error);
    setBooks(((bookResponse.data ?? []) as BookRow[]).map(bookFromRow));
    setQuotes(((quoteResponse.data ?? []) as QuoteRow[]).map(quoteFromRow));
  }, [userId]);
  useEffect(() => {
    let mounted = true;
    setLoading(true);
    void reload().catch((cause) => { if (mounted) setError(readingProblem(cause).message); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [reload]);

  const addBook = async (draft: BookDraft) => {
    const completion = draft.status === "Read" ? parseFinishedDate(draft.finishDate ?? "") : { exactDate: null, yearOnly: null };
    const { data, error: writeError } = await client().from("capital_reading_items").insert({
      user_id: userId, title: required(draft.title, "Title"), author: draft.author.trim() || null,
      type: "Book", status: draft.status, importance: draft.importance,
      start_date: draft.status === "Reading" ? localToday() : null,
      finish_date: completion.exactDate,
      notes: notesWithFinishedYear("", completion.yearOnly),
    }).select("*").single();
    if (writeError) throw readingProblem(writeError, SAVE_PROBLEM);
    const book = bookFromRow(data as BookRow);
    setBooks((current) => [book, ...current]);
    return book;
  };
  const updateBook = async (id: string, patch: Partial<BookDraft> & { notes?: string; startDate?: string }) => {
    const completionChanged = patch.finishDate !== undefined || (patch.status !== undefined && patch.status !== "Read");
    const completion = completionChanged
      ? parseFinishedDate(patch.status && patch.status !== "Read" ? "" : (patch.finishDate ?? ""))
      : null;
    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.title !== undefined) update.title = required(patch.title, "Title");
    if (patch.author !== undefined) update.author = patch.author.trim() || null;
    if (patch.status !== undefined) update.status = patch.status;
    if (patch.importance !== undefined) update.importance = patch.importance;
    if (patch.notes !== undefined) update.notes = patch.notes;
    if (patch.startDate !== undefined) update.start_date = patch.startDate || null;

    const db = client();
    // Completion metadata lives inside the same book row. Check updated_at when
    // modifying it so new journal notes from another device are never overwritten.
    if (completion) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const { data: latest, error: readError } = await db.from("capital_reading_items")
          .select("notes,updated_at").eq("user_id", userId).eq("id", id).single();
        if (readError) throw readingProblem(readError, SAVE_PROBLEM);
        const row = latest as { notes: string | null; updated_at: string | null };
        const change = {
          ...update,
          finish_date: completion.exactDate,
          notes: notesWithFinishedYear(row.notes ?? "", completion.yearOnly),
        };
        let write = db.from("capital_reading_items").update(change).eq("user_id", userId).eq("id", id);
        write = row.updated_at ? write.eq("updated_at", row.updated_at) : write.is("updated_at", null);
        const { data, error: writeError } = await write.select("*").maybeSingle();
        if (writeError) throw readingProblem(writeError, SAVE_PROBLEM);
        if (data) {
          const book = bookFromRow(data as BookRow);
          setBooks((current) => current.map((item) => item.id === id ? book : item));
          return book;
        }
      }
      throw new Error("This book changed elsewhere. Please try saving its completion date again.");
    }

    const { data, error: writeError } = await db.from("capital_reading_items").update(update)
      .eq("user_id", userId).eq("id", id).select("*").single();
    if (writeError) throw readingProblem(writeError, SAVE_PROBLEM);
    const book = bookFromRow(data as BookRow);
    setBooks((current) => current.map((item) => item.id === id ? book : item));
    return book;
  };
  const logMinutes = async (book: ReadingBook, minutes: number) => {
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720) throw new Error("Enter 1–720 whole minutes.");
    // Read the latest book before writing: stale UI state must never erase notes.
    return patchJournal(book.id, (notes) => {
      const previous = decodeMarker(notes, TIME);
      const rows = Array.isArray(previous) ? previous : [];
      return replaceMarker(notes, TIME, "reading-time", [...rows, { date: localToday(), minutes }].slice(-500));
    });
  };
  const setProgress = async (book: ReadingBook, page: number, pages: number) => {
    if (!Number.isInteger(page) || !Number.isInteger(pages) || pages < 1 || page < 0 || page > pages)
      throw new Error("Enter a valid page and total, such as 45/240.");
    const marker = `<!--reading-progress:${page}/${pages}-->`;
    return patchJournal(book.id, (notes) => PROGRESS.test(notes)
      ? notes.replace(PROGRESS, marker)
      : [marker, notes].filter(Boolean).join("\n"));
  };
  const addQuote = async (draft: QuoteDraft) => {
    const { data, error: writeError } = await client().from("capital_reading_quotes").insert({
      user_id: userId, text: required(draft.text, "Quotation"), reading_id: draft.readingId,
      attribution: draft.attribution.trim() || null, page: draft.page.trim() || null,
    }).select("*").single();
    if (writeError) throw readingProblem(writeError, SAVE_PROBLEM);
    const quote = quoteFromRow(data as QuoteRow);
    setQuotes((current) => [quote, ...current]);
    return quote;
  };
  const updateQuote = async (id: string, draft: QuoteDraft) => {
    const { data, error: writeError } = await client().from("capital_reading_quotes").update({
      text: required(draft.text, "Quotation"), reading_id: draft.readingId,
      attribution: draft.attribution.trim() || null, page: draft.page.trim() || null, updated_at: new Date().toISOString(),
    }).eq("user_id", userId).eq("id", id).select("*").single();
    if (writeError) throw readingProblem(writeError, SAVE_PROBLEM);
    const quote = quoteFromRow(data as QuoteRow);
    setQuotes((current) => current.map((item) => item.id === id ? quote : item));
    return quote;
  };
  const removeQuote = async (id: string) => {
    const { error: writeError } = await client().from("capital_reading_quotes")
      .delete().eq("user_id", userId).eq("id", id);
    if (writeError) throw readingProblem(writeError, SAVE_PROBLEM);
    setQuotes((current) => current.filter((item) => item.id !== id));
  };
  // Journal entries share the existing book record rather than requiring another table.
  // Compare updated_at on each write to avoid silently overwriting concurrent edits.
  const patchJournal = async (bookId: string, change: (notes: string) => string) => {
    const db = client();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const { data: latest, error: readError } = await db.from("capital_reading_items")
        .select("notes,updated_at").eq("user_id", userId).eq("id", bookId).single();
      if (readError) throw readingProblem(readError, SAVE_PROBLEM);
      const row = latest as { notes: string | null; updated_at: string | null };
      const updatedNotes = change(row.notes ?? "");
      let write = db.from("capital_reading_items").update({
        notes: updatedNotes, updated_at: new Date().toISOString(),
      }).eq("user_id", userId).eq("id", bookId);
      write = row.updated_at ? write.eq("updated_at", row.updated_at) : write.is("updated_at", null);
      const { data, error: writeError } = await write.select("*").maybeSingle();
      if (writeError) throw readingProblem(writeError, SAVE_PROBLEM);
      if (data) {
        const book = bookFromRow(data as BookRow);
        setBooks((current) => current.map((item) => item.id === bookId ? book : item));
        return book;
      }
    }
    throw new Error("This book was changed elsewhere. Please try saving your entry again.");
  };
  const saveJournalEntry = (bookId: string, draft: JournalDraft, entryId?: string) => {
    // Allocate the ID once so a retry cannot create duplicate entries.
    const newId = crypto.randomUUID();
    return patchJournal(bookId, (notes) => saveEntryToNotes(notes, draft, entryId, newId));
  };
  const removeJournalEntry = (bookId: string, entryId: string) =>
    patchJournal(bookId, (notes) => removeEntryFromNotes(notes, entryId));
  const retry = useCallback(() => {
    setLoading(true);
    return reload().catch((cause) => setError(readingProblem(cause).message)).finally(() => setLoading(false));
  }, [reload]);
  return { books, quotes, loading, error, reload, retry, addBook, updateBook, logMinutes, setProgress, addQuote, updateQuote, removeQuote, saveJournalEntry, removeJournalEntry };
}
