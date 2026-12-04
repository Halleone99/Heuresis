import { useSyncExternalStore } from "react";

/**
 * Polysemy's presentation preferences. Both live on this device, like the other appearance
 * choices, and neither touches the application's palette or interface design:
 * - the table style only changes how the vocabulary table is set (type, rules);
 * - the home layout decides how collections are laid out (for review: one will be kept).
 */
export const POLYSEMY_TABLE_STYLES = [
  { id: "standard", label: "Standard", detail: "Heuresis's own table: serif words, sans labels, quiet rules." },
  { id: "manuscript", label: "Manuscript", detail: "Garamond words and a double margin rule, in the theme's colours." },
  { id: "lexicon", label: "Lexicon", detail: "Column rules and the first language set as a headword." },
] as const;

export const POLYSEMY_HOME_LAYOUTS = [
  { id: "library", label: "Library", detail: "Collections as cards, like the Catalogue." },
  { id: "index", label: "Index", detail: "A compact list of collections, like Docs." },
  { id: "workspace", label: "Workspace", detail: "Collections on the left, the open table beside them." },
] as const;

export type PolysemyTableStyle = (typeof POLYSEMY_TABLE_STYLES)[number]["id"];
export type PolysemyHomeLayout = (typeof POLYSEMY_HOME_LAYOUTS)[number]["id"];

// The style key keeps its original name so earlier choices survive: "manuscript" and "lexicon"
// carry over as table styles; "nocturne" (a whole-page dark design) falls back to the standard table.
const STYLE_KEY = "heuresis.polysemy.design.v1";
const LAYOUT_KEY = "heuresis.polysemy.layout.v1";
const EVENT = "heuresis-polysemy-design-changed";

function read<T extends string>(key: string, options: readonly { id: T }[], fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    return options.find((option) => option.id === saved)?.id ?? fallback;
  } catch { return fallback; }
}
function write(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* device preference only */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}
function subscribe(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => { window.removeEventListener(EVENT, callback); window.removeEventListener("storage", callback); };
}

export const readPolysemyTableStyle = () => read<PolysemyTableStyle>(STYLE_KEY, POLYSEMY_TABLE_STYLES, "standard");
export const readPolysemyHomeLayout = () => read<PolysemyHomeLayout>(LAYOUT_KEY, POLYSEMY_HOME_LAYOUTS, "library");
export const writePolysemyTableStyle = (style: PolysemyTableStyle) => write(STYLE_KEY, style);
export const writePolysemyHomeLayout = (layout: PolysemyHomeLayout) => write(LAYOUT_KEY, layout);
export const usePolysemyTableStyle = () => useSyncExternalStore(subscribe, readPolysemyTableStyle, () => "standard" as const);
export const usePolysemyHomeLayout = () => useSyncExternalStore(subscribe, readPolysemyHomeLayout, () => "library" as const);
