import { useSyncExternalStore } from "react";

/**
 * Polysemy's presentation preferences. Both live on this device, like the other appearance choices:
 * - the design sets Polysemy's type, rules and marks. "Heuresis" is the app's own look; the other three
 *   are named after, and drawn in the manner of, the sidebar styles (Settings → Appearance → Sidebar).
 *   Every surface still comes from the palette, so each follows light and dark and the interface design;
 *   a design adds only its own marks (ivory, brass, bordeaux and gilt);
 * - the home layout decides how collections are laid out (for review: one will be kept).
 */
export const POLYSEMY_DESIGNS = [
  { id: "standard", label: "Heuresis", detail: "The app's own look, in your palette." },
  { id: "library", label: "The Scholarly Library", detail: "Caslon titles, serif words, ivory marks and quiet rules." },
  { id: "instrument", label: "The Intellectual Instrument", detail: "Hairlines, a scale down the margin, figures in DM Mono." },
  { id: "athenaeum", label: "The Private Athenaeum", detail: "Bound in bordeaux, ruled in gilt, set in Garamond." },
] as const;

export const POLYSEMY_HOME_LAYOUTS = [
  { id: "library", label: "Library", detail: "Collections as cards, like the Catalogue." },
  { id: "index", label: "Index", detail: "A compact list of collections, like Docs." },
  { id: "workspace", label: "Workspace", detail: "Collections on the left, the open table beside them." },
] as const;

export type PolysemyDesign = (typeof POLYSEMY_DESIGNS)[number]["id"];
export type PolysemyHomeLayout = (typeof POLYSEMY_HOME_LAYOUTS)[number]["id"];

// The key keeps its original name so earlier choices survive: the former table styles become the
// nearest design (Manuscript → Athenaeum, Lexicon → Scholarly Library); anything else → Heuresis.
const DESIGN_KEY = "heuresis.polysemy.design.v1";
const FORMER: Record<string, PolysemyDesign> = { manuscript: "athenaeum", lexicon: "library" };
const LAYOUT_KEY = "heuresis.polysemy.layout.v1";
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
