import { useEffect, useRef } from "react";

/**
 * Browser and Android Back for Heuresis's own pages.
 *
 * Sections, Study pages and Notebook locations live in React state, so without help
 * Back left the app. Like the Catalogue (CatalogueData) and the Android study overlays
 * (androidStudySession), this keeps a marker in history.state: one guard entry,
 * `heuresisBack`, sits on top while any page can go back. Back pops it, the deepest
 * registered step runs (Notebook up a level, Study page to Study home, a section to
 * Overview), and the guard is put back while another step remains. At Overview with
 * nothing open, there is no guard and Back leaves as before.
 */
type Step = { level: number; order: number; run: () => void };
type BackState = { heuresisBack?: boolean; heuresisCatalogue?: unknown; heuresisOverlay?: unknown } | null;

const steps = new Set<Step>();
/** history.state keys whose owner is on screen and handles its own pops (the Catalogue). */
const owners = new Set<string>();
let order = 0;
let ignoreNextPop = false;
let listening = false;
let pendingSync: number | null = null;

function state(): Record<string, unknown> {
  return (window.history.state as Record<string, unknown> | null) ?? {};
}

function sync() {
  const current = state() as NonNullable<BackState>;
  if (steps.size && !current.heuresisBack) {
    window.history.pushState({ ...current, heuresisBack: true }, "");
  } else if (!steps.size && current.heuresisBack && !current.heuresisCatalogue && !current.heuresisOverlay) {
    // Nothing left to go back to: drop our own guard so the next Back leaves at once.
    ignoreNextPop = true;
    window.history.back();
  }
}

function scheduleSync() {
  // Steps register in effects after React has committed the page Back just changed.
  if (pendingSync !== null) window.clearTimeout(pendingSync);
  pendingSync = window.setTimeout(() => { pendingSync = null; sync(); }, 120);
}

function onPop(event: PopStateEvent) {
  if (ignoreNextPop) { ignoreNextPop = false; return; }
  const popped = event.state as BackState;
  if (popped?.heuresisBack) {
    // Back on the plain guard (an overlay above it closed), or on an entry whose owner is
    // on screen and handles the pop itself (an Android study overlay, the Catalogue).
    const plainGuard = !popped.heuresisCatalogue && !popped.heuresisOverlay;
    const catalogueHandles = Boolean(popped.heuresisCatalogue) && owners.has("heuresisCatalogue");
    if (plainGuard || popped.heuresisOverlay || catalogueHandles) return;
  }
  // An open dialog closes first, the way Escape closes it.
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"]')).filter((element) => element.getClientRects().length);
  const dialog = dialogs[dialogs.length - 1];
  if (dialog) {
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
    scheduleSync();
    return;
  }
  const deepest = [...steps].sort((a, b) => b.level - a.level || b.order - a.order)[0];
  deepest?.run();
  scheduleSync();
}

/**
 * Registers a Back step while `active`. Higher levels go first: 2 for a page inside a
 * section (Notebook location, Study page), 1 for leaving a section for Overview.
 */
export function useBackStep(level: number, active: boolean, run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (!active || typeof window === "undefined") return;
    if (!listening) { window.addEventListener("popstate", onPop); listening = true; }
    const step: Step = { level, order: ++order, run: () => latest.current() };
    steps.add(step);
    scheduleSync();
    return () => { steps.delete(step); scheduleSync(); };
  }, [active, level]);
}

/** Marks a history.state key as handled by a mounted owner, so its pops are left to it. */
export function useHistoryOwner(key: string) {
  useEffect(() => {
    owners.add(key);
    return () => { owners.delete(key); };
  }, [key]);
}
