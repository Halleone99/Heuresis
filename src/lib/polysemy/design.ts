import { useSyncExternalStore } from "react";

/**
 * Polysemy's own designs. Each one sets its paper, ink, rules, accent and typefaces,
 * independently of the application's colour palette. A device preference, like the
 * other appearance choices in Settings.
 */
export const POLYSEMY_DESIGNS = [
  { id: "manuscript", label: "Manuscript", detail: "Ivory paper, iron-gall ink and an oxblood margin, like a commonplace book." },
  { id: "lexicon", label: "Lexicon", detail: "A printed dictionary: white paper, black type, column rules and bottle green." },
  { id: "nocturne", label: "Nocturne", detail: "Lacquer black with warm ivory type and brass. Always dark." },
] as const;

export type PolysemyDesign = (typeof POLYSEMY_DESIGNS)[number]["id"];
const KEY = "heuresis.polysemy.design.v1";
const EVENT = "heuresis-polysemy-design-changed";
const DEFAULT: PolysemyDesign = "manuscript";

export function readPolysemyDesign(): PolysemyDesign {
  try {
    const saved = localStorage.getItem(KEY);
    return POLYSEMY_DESIGNS.find((design) => design.id === saved)?.id ?? DEFAULT;
  } catch { return DEFAULT; }
}

export function writePolysemyDesign(design: PolysemyDesign): void {
  try { localStorage.setItem(KEY, design); } catch { /* device preference only */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function usePolysemyDesign(): PolysemyDesign {
  return useSyncExternalStore(subscribe, readPolysemyDesign, () => DEFAULT);
}
