import { useSyncExternalStore } from "react";

/**
 * Polysemy's presentation preferences. They live on this device, like the other appearance choices:
 * - the design sets Polysemy's type, rules and marks. "Heuresis" is the app's own look; the next three
 *   are named after, and drawn in the manner of, the sidebar styles (Settings → Appearance → Sidebar).
 *   Every surface still comes from the palette, so each follows light and dark and the interface design;
 *   a design adds only its own marks (ivory, brass, bordeaux and gilt) — designs.css.
 *   Codex, Broadsheet and Atelier are to try (polysemy-styles.css). Codex and Broadsheet lay Polysemy on
 *   paper of their own (darker with a dark theme); Atelier keeps the palette and adds each language's colour.
 *   They are built around filling a collection, so they always show the fill-in aids;
 * - the fill-in aids (how much of each language is written, Fill the gaps, empty words named in their
 *   language, articles set lighter) can be switched on for the other designs too;
 * - the home layout decides how collections are laid out (for review: one will be kept);
 * - Atelier's view: cards, table, or one entry at a time.
 */
export const POLYSEMY_DESIGNS = [
  { id: "standard", label: "Heuresis", detail: "The app's own look, in your palette." },
  { id: "library", label: "The Scholarly Library", detail: "Caslon titles, serif words, ivory marks and quiet rules." },
  { id: "instrument", label: "The Intellectual Instrument", detail: "Hairlines, a scale down the margin, figures in DM Mono." },
  { id: "athenaeum", label: "The Private Athenaeum", detail: "Bound in bordeaux, ruled in gilt, set in Garamond." },
  { id: "codex", label: "Codex", detail: "Garamond on warm paper, red row numbers, dotted lines where a word is missing.", trial: true },
  { id: "broadsheet", label: "Broadsheet", detail: "Salmon paper, coverage set like market figures, the next entry to fill.", trial: true },
  { id: "atelier", label: "Atelier", detail: "Your theme with each language's colour: cards, table, or one entry at a time.", trial: true },
] as const;

/** The designs built around filling a collection: they always show the fill-in aids. */
export const FILLING_DESIGNS = ["codex", "broadsheet", "atelier"] as const;
export type FillingDesign = (typeof FILLING_DESIGNS)[number];
export const isFillingDesign = (design: string): design is FillingDesign => (FILLING_DESIGNS as readonly string[]).includes(design);

export const POLYSEMY_VIEWS = [
  { id: "cards", label: "Cards" },
  { id: "table", label: "Table" },
  { id: "focus", label: "Focus" },
] as const;

export const POLYSEMY_HOME_LAYOUTS = [
  { id: "library", label: "Library", detail: "Collections as cards, like the Catalogue." },
  { id: "index", label: "Index", detail: "A compact list of collections, like Docs." },
  { id: "workspace", label: "Workspace", detail: "Collections on the left, the open table beside them." },
] as const;

export type PolysemyDesign = (typeof POLYSEMY_DESIGNS)[number]["id"];
export type PolysemyHomeLayout = (typeof POLYSEMY_HOME_LAYOUTS)[number]["id"];
export type PolysemyView = (typeof POLYSEMY_VIEWS)[number]["id"];

// The key keeps its original name so earlier choices survive: the former table styles become the
// nearest design (Manuscript → Athenaeum, Lexicon → Scholarly Library); anything else → Heuresis.
const DESIGN_KEY = "heuresis.polysemy.design.v1";
const FORMER: Record<string, PolysemyDesign> = { manuscript: "athenaeum", lexicon: "library" };
const LAYOUT_KEY = "heuresis.polysemy.layout.v1";
const AIDS_KEY = "heuresis.polysemy.fill.v1";
const VIEW_KEY = "heuresis.polysemy.view.v1";
const EVENT = "heuresis-polysemy-design-changed";

function read<T extends string>(key: string, options: readonly { id: T }[], fallback: T, former: Record<string, T> = {}): T {
  try {
    const saved = localStorage.getItem(key) ?? "";
    return options.find((option) => option.id === saved)?.id ?? former[saved] ?? fallback;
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

export const readPolysemyDesign = () => read<PolysemyDesign>(DESIGN_KEY, POLYSEMY_DESIGNS, "standard", FORMER);
export const readPolysemyHomeLayout = () => read<PolysemyHomeLayout>(LAYOUT_KEY, POLYSEMY_HOME_LAYOUTS, "library");
export const writePolysemyDesign = (design: PolysemyDesign) => write(DESIGN_KEY, design);
export const writePolysemyHomeLayout = (layout: PolysemyHomeLayout) => write(LAYOUT_KEY, layout);
export const usePolysemyDesign = () => useSyncExternalStore(subscribe, readPolysemyDesign, () => "standard" as const);
export const usePolysemyHomeLayout = () => useSyncExternalStore(subscribe, readPolysemyHomeLayout, () => "library" as const);

/** The fill-in aids for the designs that do not always show them. Off unless switched on. */
export const readPolysemyFillAids = () => { try { return localStorage.getItem(AIDS_KEY) === "on"; } catch { return false; } };
export const writePolysemyFillAids = (on: boolean) => write(AIDS_KEY, on ? "on" : "off");
export const usePolysemyFillAids = () => useSyncExternalStore(subscribe, readPolysemyFillAids, () => false);
/** Whether a design shows the aids: always for Codex, Broadsheet and Atelier, otherwise when switched on. */
export const showsFillAids = (design: PolysemyDesign, aids: boolean) => aids || isFillingDesign(design);

export const readPolysemyView = () => read<PolysemyView>(VIEW_KEY, POLYSEMY_VIEWS, "cards");
export const writePolysemyView = (view: PolysemyView) => write(VIEW_KEY, view);
export const usePolysemyView = () => useSyncExternalStore(subscribe, readPolysemyView, () => "cards" as const);
