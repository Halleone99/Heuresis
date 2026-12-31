import { useEffect, useState, useSyncExternalStore } from "react";
import { readTheme, writeTheme, type ThemePreference } from "./workspaceMemory";

export const PALETTES = [
  { id: "slate", label: "Slate", detail: "Blue grey" },
  { id: "neutral", label: "Neutral", detail: "Graphite with sea-glass accents" },
] as const;

export type PalettePreference = (typeof PALETTES)[number]["id"];
const PALETTE_KEY = "heuresis.palette.v1";
const BLUE_UPGRADE_KEY = "heuresis.appearance.blue.v1";
const EVENT = "heuresis:appearance-changed";
/** Fired in this window whenever a look, design, palette or mode choice changes. */
export const APPEARANCE_EVENT = EVENT;
export const DESIGNS = [
  { id: "classic", label: "Classic", detail: "Dashboard above collections" },
  { id: "refined", label: "Refined", detail: "Collections first, large serif headings" },
  { id: "nocturne", label: "Nocturne", detail: "Dark throughout, soft lit panels" },
  { id: "ledger", label: "Ledger", detail: "Brown paper, ruled and square" },
] as const;

/** The three designs the New look offers in Settings → Appearance. There, Refined is Classic's heading
    variant and sits under Settings → Versions. The Before look offers all four, as it always did. */
export const OFFERED_DESIGNS = DESIGNS.filter((option) => option.id !== "refined");

/** Two looks of the whole app (Settings → Appearance → Look).
    "before": Heuresis as it was until 2026-12-31: every style choice, each page's own title and buttons.
    "finished": the consolidated look: three designs, one title, one main button, one reading column
    (theme/finished.css). Before is the default. */
export type Look = "before" | "finished";
const LOOK_KEY = "heuresis.look.v1";
export function readLook(): Look {
  try { return localStorage.getItem(LOOK_KEY) === "finished" ? "finished" : "before"; }
  catch { return "before"; }
}

/** Designs that bring their own colours: they set the palette and the light or dark mode themselves. */
export const DESIGN_THEMES: Partial<Record<DesignPreference, { palette: string; mode: "light" | "dark" }>> = {
  nocturne: { palette: "nocturne", mode: "dark" },
  ledger: { palette: "ledger", mode: "light" },
};
export function designTheme(design: DesignPreference = readDesign()) {
  return DESIGN_THEMES[design] ?? null;
}

export type DesignPreference = (typeof DESIGNS)[number]["id"];

/** Sidebar treatments from the December 2026 sidebar study; independent of the interface design. */
export const SIDEBAR_STYLES = [
  { id: "library", label: "The Scholarly Library", detail: "Familiar dark column, ivory accents, quiet dividers" },
  { id: "instrument", label: "The Intellectual Instrument", detail: "Glass over your background, geometric symbols, spacing only" },
  { id: "athenaeum", label: "The Private Athenaeum", detail: "Bordeaux and gilt, named groups in Garamond" },
] as const;
export type SidebarStyle = (typeof SIDEBAR_STYLES)[number]["id"];
const SIDEBAR_STYLE_KEY = "heuresis.sidebarStyle.v1";
/** The New look has one sidebar, the Scholarly Library. The Before look keeps the chosen one. */
export function readSidebarStyle(): SidebarStyle {
  if (readLook() === "finished") return "library";
  try {
    const saved = localStorage.getItem(SIDEBAR_STYLE_KEY);
    return SIDEBAR_STYLES.find((option) => option.id === saved)?.id ?? "library";
  } catch { return "library"; }
}
const DESIGN_KEY = "heuresis.design.v1";
export function readDesign(): DesignPreference {
  try {
    const saved = localStorage.getItem(DESIGN_KEY);
    return DESIGNS.find((option) => option.id === saved)?.id ?? "classic";
  }
  catch { return "classic"; }
}

export function readPalette(): PalettePreference {
  try {
    let value = localStorage.getItem(PALETTE_KEY);
    // One-time visual upgrade: replace the old sepia default on existing installs.
    // Later explicit palette choices remain untouched, including Sepia if reselected.
    if (!localStorage.getItem(BLUE_UPGRADE_KEY)) {
      if (!value || value === "sepia") {
        value = "slate";
        localStorage.setItem(PALETTE_KEY, value);
      }
      localStorage.setItem(BLUE_UPGRADE_KEY, "1");
    }
    return PALETTES.find((option) => option.id === value)?.id ?? "slate";
  } catch { /* storage may not be available */ }
  return "slate";
}
export function writePalette(value: PalettePreference) {
  try {
    localStorage.setItem(PALETTE_KEY, value);
    localStorage.setItem(BLUE_UPGRADE_KEY, "1");
  } catch { /* optional */ }
}
/** New look only. Follow the system: Classic (or Ledger) by day, Nocturne at night. It stands in for
    Auto / Light / Dark there: Nocturne is its one dark mode. The Before look keeps Auto / Light / Dark. */
const FOLLOW_KEY = "heuresis.followSystem.v1";
function migrateColourMode() {
  // The first time the New look is used on a device: Auto becomes Follow the system. The chosen design is
  // never rewritten, so going back to the Before look finds every choice as it was left.
  try {
    if (localStorage.getItem(FOLLOW_KEY) !== null) return;
    const mode = readTheme();
    const design = readDesign();
    // Auto only ever changed Classic and Refined; Nocturne and Ledger were the same day and night, and stay so.
    localStorage.setItem(FOLLOW_KEY, mode === "system" && !designTheme(design) ? "1" : "0");
  } catch { /* storage may not be available */ }
}
export function readFollowSystem(): boolean {
  if (readLook() !== "finished") return false;
  migrateColourMode();
  try { return localStorage.getItem(FOLLOW_KEY) === "1"; } catch { return false; }
}
/** The design on screen: the chosen one, or Nocturne while the system is dark and Follow the system is on. */
export function activeDesign(): DesignPreference {
  const chosen = readDesign();
  if (readLook() !== "finished") return chosen;
  if (readFollowSystem()) return media()?.matches ? "nocturne" : chosen === "nocturne" ? "classic" : chosen;
  // Classic has no dark palette in the New look: Classic set to Dark shows as Nocturne.
  return !designTheme(chosen) && readTheme() === "dark" ? "nocturne" : chosen;
}
const media = () => typeof window !== "undefined" && window.matchMedia
  ? window.matchMedia("(prefers-color-scheme: dark)") : null;
export function effectiveTheme(preference: ThemePreference): "light" | "dark" {
  return preference === "system" ? (media()?.matches ? "dark" : "light") : preference;
}

/** One source of truth across main, Capture and Cosmos windows. */
export function applyAppearance(mode: ThemePreference = readTheme(), palette: PalettePreference = readPalette()) {
  if (typeof document === "undefined") return;
  const look = readLook();
  const design = activeDesign();
  const fixed = designTheme(design);
  const resolved = fixed?.mode ?? (look === "finished" ? "light" : effectiveTheme(mode));
  document.documentElement.dataset.look = look;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.palette = fixed?.palette ?? palette;
  document.documentElement.dataset.design = design;
  document.documentElement.dataset.sidebarStyle = readSidebarStyle();
  document.documentElement.style.colorScheme = resolved;
  const hex = getComputedStyle(document.documentElement).getPropertyValue("--ws-page").trim();
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = hex || (resolved === "dark" ? "#1f2733" : "#eef1f4");
  if ("__TAURI_INTERNALS__" in window) {
    void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
      getCurrentWindow().setTheme(resolved).catch(() => undefined)).catch(() => undefined);
  }
}
export const applyTheme = applyAppearance;

export function watchAppearance() {
  const update = () => applyAppearance();
  const q = media();
  const changed = () => { update(); };
  window.addEventListener("storage", changed);
  window.addEventListener("focus", changed);
  window.addEventListener(EVENT, changed);
  q?.addEventListener?.("change", changed);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener("focus", changed);
    window.removeEventListener(EVENT, changed);
    q?.removeEventListener?.("change", changed);
  };
}
function signal() {
  applyAppearance();
  window.dispatchEvent(new Event(EVENT));
}

/** The look alone, for the few components whose markup differs between the two (page titles, sign-in). */
export function useLook(): Look {
  return useSyncExternalStore<Look>((onChange) => {
    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => { window.removeEventListener(EVENT, onChange); window.removeEventListener("storage", onChange); };
  }, readLook, () => "before");
}

export function useAppearance() {
  const [mode, setMode] = useState<ThemePreference>(readTheme);
  const [palette, setPalette] = useState<PalettePreference>(readPalette);
  const [design, setDesign] = useState<DesignPreference>(readDesign);
  const [follow, setFollow] = useState<boolean>(readFollowSystem);
  const [look, setLook] = useState<Look>(readLook);
  const [sidebarStyle, setSidebarStyle] = useState<SidebarStyle>(readSidebarStyle);
  useEffect(() => {
    const refresh = () => { setMode(readTheme()); setPalette(readPalette()); setDesign(readDesign()); setFollow(readFollowSystem()); setSidebarStyle(readSidebarStyle()); setLook(readLook()); };
    window.addEventListener(EVENT, refresh);
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener(EVENT, refresh);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  const chooseMode = (next: ThemePreference) => { writeTheme(next); signal(); setMode(next); };
  const choosePalette = (next: PalettePreference) => { writePalette(next); signal(); setPalette(next); };
  const chooseDesign = (next: DesignPreference) => {
    try {
      localStorage.setItem(DESIGN_KEY, next);
      // Choosing Nocturne by hand means dark all day: Follow the system would undo it at sunrise.
      if (next === "nocturne") localStorage.setItem(FOLLOW_KEY, "0");
    } catch { /* optional */ }
    signal(); setDesign(readDesign()); setFollow(readFollowSystem());
  };
  const chooseFollow = (next: boolean) => {
    try {
      localStorage.setItem(FOLLOW_KEY, next ? "1" : "0");
      if (next && readDesign() === "nocturne") localStorage.setItem(DESIGN_KEY, "classic");
    } catch { /* optional */ }
    signal(); setFollow(readFollowSystem()); setDesign(readDesign());
  };
  const chooseSidebarStyle = (next: SidebarStyle) => {
    try { localStorage.setItem(SIDEBAR_STYLE_KEY, next); } catch { /* optional */ }
    signal(); setSidebarStyle(readSidebarStyle());
  };
  const chooseLook = (next: Look) => {
    try { localStorage.setItem(LOOK_KEY, next); } catch { /* optional */ }
    signal(); setLook(readLook()); setFollow(readFollowSystem()); setSidebarStyle(readSidebarStyle());
  };
  return { mode, palette, design, follow, look, sidebarStyle, chooseMode, choosePalette, chooseDesign, chooseFollow, chooseLook, chooseSidebarStyle } as const;
}

// Retain compatibility for any existing appearance consumers.
export function useThemePreference() {
  const { mode, chooseMode } = useAppearance();
  return [mode, chooseMode] as const;
}
