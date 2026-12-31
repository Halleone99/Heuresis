import { useSyncExternalStore } from "react";
import { APPEARANCE_EVENT, readLook } from "./theme";

export type OverviewStyle = "serif" | "panel";
const KEY = "heuresis.overview.style.v1";
const EVENT = "heuresis:overview-style";

/** The New look has one Overview layout, Serif. The Before look keeps the chosen one. */
export function readOverviewStyle(): OverviewStyle {
  if (readLook() === "finished") return "serif";
  try { return localStorage.getItem(KEY) === "panel" ? "panel" : "serif"; }
  catch { return "serif"; }
}
export function saveOverviewStyle(style: OverviewStyle) {
  try { localStorage.setItem(KEY, style); } catch { /* device storage may be unavailable */ }
  window.dispatchEvent(new Event(EVENT));
}
function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  window.addEventListener(APPEARANCE_EVENT, onChange);
  return () => {
    window.removeEventListener(EVENT, onChange); window.removeEventListener("storage", onChange);
    window.removeEventListener(APPEARANCE_EVENT, onChange);
  };
}
export function useOverviewStyle() {
  const style = useSyncExternalStore<OverviewStyle>(subscribe, readOverviewStyle, () => "serif");
  return { style, chooseStyle: saveOverviewStyle } as const;
}
