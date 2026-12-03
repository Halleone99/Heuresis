/**
 * Polysemy: a permanent multilingual vocabulary library.
 *
 * One entry is one meaning, written in as many languages as the person knows.
 * Collections arrange entries (through memberships) and choose which columns
 * they show; hiding a column never deletes a word. Pure functions only, so the
 * rules can be checked without a browser (scripts/check-polysemy.mjs).
 */
import { LANGUAGES, languageTone, type LanguageKey } from "../languages";

export type PolyLang = LanguageKey;
export const POLY_LANGUAGES = Object.keys(LANGUAGES) as PolyLang[];

export type PolyWord = { text: string; grammar?: string; reading?: string; manual?: boolean };
export type LayoutItem = { lang: PolyLang } | { column: string };

export type PolyCollection = {
  id: string; user_id: string; title: string; description: string;
  layout: LayoutItem[]; show_sense: boolean; sort_order: number;
  created_at: string; updated_at: string;
};
export type PolyEntry = {
  id: string; user_id: string;
  words: Partial<Record<PolyLang, PolyWord>>;
  fields: Record<string, string>;
  sense: string; note: string; source: string;
  created_at: string; updated_at: string;
};
export type PolyMembership = { id: string; user_id: string; collection_id: string; entry_id: string; position: number };
export type PolyColumn = { id: string; user_id: string; name: string; sort_order: number };

export const LIMITS = { title: 120, description: 300, sense: 120, column: 60, text: 400, grammar: 160 } as const;
export const POSITION_STEP = 1024;

/** A cell of the table: a word, its grammar note or reading, one of the person's columns, or the sense. */
export type CellKey = `w:${PolyLang}` | `g:${PolyLang}` | `r:${PolyLang}` | `f:${string}` | "sense";

export const isLang = (value: unknown): value is PolyLang => typeof value === "string" && value in LANGUAGES;
export const languageLabel = (lang: PolyLang) => LANGUAGES[lang].name;
export const languageGlyph = (lang: PolyLang) => LANGUAGES[lang].glyph;
export const languageColour = (lang: PolyLang) => `var(--c-${languageTone(lang) ?? "slate"})`;
export const layoutId = (item: LayoutItem) => "lang" in item ? `lang:${item.lang}` : `col:${item.column}`;
export const cellOf = (item: LayoutItem): CellKey => "lang" in item ? `w:${item.lang}` : `f:${item.column}`;

const text = (value: unknown, max: number) => typeof value === "string" ? value.slice(0, max) : "";
const isoOr = (value: unknown) => typeof value === "string" && value ? value : new Date(0).toISOString();
const numberOr = (value: unknown, fallback: number) => typeof value === "number" && Number.isFinite(value) ? value : Number(value) || fallback;

export function cleanTitle(value: string) {
  return value.replace(/\s+/g, " ").trim().slice(0, LIMITS.title);
}

export function normaliseLayout(value: unknown): LayoutItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: LayoutItem[] = [];
  for (const item of value) {
    const raw = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const next: LayoutItem | null = isLang(raw.lang) ? { lang: raw.lang } : typeof raw.column === "string" && raw.column ? { column: raw.column } : null;
    if (!next || seen.has(layoutId(next))) continue;
    seen.add(layoutId(next));
    out.push(next);
  }
  return out.slice(0, 40);
}

export function normaliseCollection(row: Record<string, unknown>): PolyCollection {
  return {
    id: String(row.id ?? ""), user_id: String(row.user_id ?? ""),
    title: text(row.title, LIMITS.title) || "Untitled collection", description: text(row.description, LIMITS.description),
    layout: normaliseLayout(row.layout), show_sense: row.show_sense === true,
    sort_order: numberOr(row.sort_order, 0), created_at: isoOr(row.created_at), updated_at: isoOr(row.updated_at),
  };
}

export function normaliseWords(value: unknown): PolyEntry["words"] {
  const out: PolyEntry["words"] = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [lang, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!isLang(lang) || !raw || typeof raw !== "object") continue;
    const word = raw as Record<string, unknown>;
    const next: PolyWord = { text: text(word.text, LIMITS.text) };
    if (text(word.grammar, LIMITS.grammar)) next.grammar = text(word.grammar, LIMITS.grammar);
    if (text(word.reading, LIMITS.text)) next.reading = text(word.reading, LIMITS.text);
    if (word.manual === true) next.manual = true;
    if (next.text || next.grammar || next.reading) out[lang] = next;
  }
  return out;
}

export function normaliseEntry(row: Record<string, unknown>): PolyEntry {
  const fields: Record<string, string> = {};
  if (row.fields && typeof row.fields === "object" && !Array.isArray(row.fields)) {
    for (const [key, value] of Object.entries(row.fields as Record<string, unknown>)) {
      const clean = text(value, LIMITS.text);
      if (clean) fields[key] = clean;
    }
  }
  return {
    id: String(row.id ?? ""), user_id: String(row.user_id ?? ""), words: normaliseWords(row.words), fields,
    sense: text(row.sense, LIMITS.sense), note: text(row.note, 4000), source: text(row.source, 300),
    created_at: isoOr(row.created_at), updated_at: isoOr(row.updated_at),
  };
}

export function normaliseMembership(row: Record<string, unknown>): PolyMembership {
  return {
    id: String(row.id ?? ""), user_id: String(row.user_id ?? ""), collection_id: String(row.collection_id ?? ""),
    entry_id: String(row.entry_id ?? ""), position: numberOr(row.position, 0),
  };
}

export function normaliseColumn(row: Record<string, unknown>): PolyColumn {
  return { id: String(row.id ?? ""), user_id: String(row.user_id ?? ""), name: text(row.name, LIMITS.column) || "Column", sort_order: numberOr(row.sort_order, 0) };
}

export function readCell(entry: PolyEntry, key: CellKey): string {
  if (key === "sense") return entry.sense;
  const [kind, id] = key.split(":") as ["w" | "g" | "r" | "f", string];
  if (kind === "f") return entry.fields[id] ?? "";
  const word = entry.words[id as PolyLang];
  return (kind === "w" ? word?.text : kind === "g" ? word?.grammar : word?.reading) ?? "";
}

/**
 * Writes one cell and returns a new entry. A Chinese word gets its reading from
 * `suggestReading` until the person types a reading of their own.
 */
export function writeCell(entry: PolyEntry, key: CellKey, value: string, suggestReading?: (text: string) => string): PolyEntry {
  if (key === "sense") return { ...entry, sense: value.slice(0, LIMITS.sense) };
  const [kind, id] = key.split(":") as ["w" | "g" | "r" | "f", string];
  if (kind === "f") {
    const fields = { ...entry.fields };
    if (value.trim()) fields[id] = value.slice(0, LIMITS.text); else delete fields[id];
    return { ...entry, fields };
  }
  const lang = id as PolyLang;
  const word: PolyWord = { text: "", ...entry.words[lang] };
  if (kind === "w") {
    word.text = value.slice(0, LIMITS.text);
    if (!word.manual && suggestReading) {
      const reading = word.text.trim() ? suggestReading(word.text.trim()) : "";
      if (reading) word.reading = reading; else delete word.reading;
    }
  } else if (kind === "g") {
    if (value.trim()) word.grammar = value.slice(0, LIMITS.grammar); else delete word.grammar;
  } else {
    if (value.trim()) { word.reading = value.slice(0, LIMITS.text); word.manual = true; }
    else { delete word.reading; delete word.manual; }
  }
  const words = { ...entry.words };
  if (word.text || word.grammar || (word.reading && word.manual)) words[lang] = word; else delete words[lang];
  return { ...entry, words };
}

export function isBlank(entry: PolyEntry) {
  return !Object.values(entry.words).some((word) => word?.text || word?.grammar) && !entry.sense.trim()
    && !Object.values(entry.fields).some((value) => value.trim()) && !entry.note.trim();
}

/** Headword for messages: the first language of the collection that has a word, then any. */
export function entryLabel(entry: PolyEntry, preferred: PolyLang[] = []) {
  for (const lang of [...preferred, ...POLY_LANGUAGES]) {
    const word = entry.words[lang]?.text.trim();
    if (word) return word;
  }
  return "this entry";
}

/** A position between two neighbours; doubles leave room for many insertions. */
export function positionBetween(before?: number | null, after?: number | null) {
  if (before == null && after == null) return POSITION_STEP;
  if (before == null) return (after as number) - POSITION_STEP;
  if (after == null) return before + POSITION_STEP;
  return before + (after - before) / 2;
}

/** Splits pasted spreadsheet text into rows of cells (tab-separated; quotes as Excel writes them). */
export function parsePastedRows(textValue: string): string[][] {
  const clean = textValue.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!clean) return [];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index];
    if (quoted) {
      if (char === '"' && clean[index + 1] === '"') { cell += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === "\t") { row.push(cell); cell = ""; }
    else if (char === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += char;
  }
  row.push(cell);
  rows.push(row);
  return rows.map((cells) => cells.map((value) => value.trim())).filter((cells) => cells.some(Boolean));
}

/** Entries of a collection, in their arranged order. */
export function collectionEntries(collectionId: string, memberships: PolyMembership[], entries: Map<string, PolyEntry>) {
  return memberships.filter((membership) => membership.collection_id === collectionId && entries.has(membership.entry_id))
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
    .map((membership) => ({ membership, entry: entries.get(membership.entry_id)! }));
}

export function collectionLanguages(collection: PolyCollection) {
  return collection.layout.flatMap((item) => "lang" in item ? [item.lang] : []);
}
