import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import type { EntryPatch, KnowledgeEntry, MistakeAccent } from "../../lib/knowledgeWorkspace";
import { NOTE_SYMBOLS, NoteSymbol, noteSymbolKey, noteSymbolLabel } from "./NoteSymbol";
import { usePopover } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const ACCENTS: Array<{ id: MistakeAccent | null; label: string }> = [
  { id: null, label: "No colour" },
  { id: "red", label: "Red" },
  { id: "amber", label: "Amber" },
  { id: "green", label: "Green" },
  { id: "blue", label: "Blue" },
  { id: "violet", label: "Violet" },
];

/** Edits a note's saved appearance without changing its title or body. */
export function NoteIdentityPicker({ entry }: { entry: KnowledgeEntry }) {
  const workspace = useWorkspace();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    if (panel.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  }, []);
  const ref = usePopover(open, close);
  const currentSymbol = noteSymbolKey(entry.icon);
  const currentAccent = entry.accent_color ?? null;

  useLayoutEffect(() => {
    const anchor = trigger.current;
    const picker = panel.current;
    if (!open || !anchor || !picker) return;
    const placePicker = () => {
      const view = document.documentElement;
      const bounds = anchor.getBoundingClientRect();
      const workspaceBounds = anchor.closest("main")?.getBoundingClientRect();
      const leftEdge = Math.max(0, workspaceBounds?.left ?? 0) + 12;
      const rightEdge = Math.min(view.clientWidth, workspaceBounds?.right ?? view.clientWidth) - 12;
      picker.style.setProperty("--nb-picker-width", `${rightEdge - leftEdge}px`);
      const left = Math.max(leftEdge, Math.min(bounds.left, rightEdge - picker.offsetWidth));
      const above = bounds.top - Math.max(0, workspaceBounds?.top ?? 0) - 16;
      const below = view.clientHeight - bounds.bottom - 16;
      const opensUp = below < Math.min(picker.scrollHeight + 2, 440) && above > below;
      picker.dataset.side = opensUp ? "above" : "below";
      picker.style.setProperty("--nb-picker-offset", `${left - bounds.left}px`);
      picker.style.setProperty("--nb-picker-height", `${Math.max(0, opensUp ? above : below)}px`);
    };
    placePicker();
    window.addEventListener("resize", placePicker);
    return () => window.removeEventListener("resize", placePicker);
  }, [open]);

  async function save(patch: EntryPatch) {
    if (busy || !workspace.writable) return;
    setBusy(true);
    try { await workspace.patchEntry(entry.id, patch); }
    catch (error) { workspace.toast(error instanceof Error ? error.message : "Could not save note appearance.", { tone: "error" }); }
    finally { setBusy(false); }
  }
  return <div className="nb-identity" ref={ref}>
    <button type="button" className="nb-identity-trigger" ref={trigger}
      onClick={() => setOpen((value) => !value)} title={`${noteSymbolLabel(currentSymbol)} · Change symbol and colour`}
      aria-label={`Choose symbol and colour for ${entry.title || "note"}`}
      aria-expanded={open} aria-haspopup="dialog">
      <NoteSymbol entry={entry}/>
    </button>
    {open ? <div className="nb-identity-popover" ref={panel} role="dialog" aria-label="Note symbol and colour">
      <div className="nb-identity-head"><strong>Note symbol</strong>
        <button type="button" onClick={close} className="ws-icon-button" aria-label="Close symbol picker"><X size={15}/></button>
      </div>
      <div className="nb-identity-grid" role="group" aria-label="Symbols">
        <button type="button" disabled={busy} aria-pressed={!currentSymbol} onClick={() => void save({ icon: null })}>
          <NoteSymbol entry={{ ...entry, icon: null }}/> Default
        </button>
        {NOTE_SYMBOLS.map(({ id, label, Icon }) => <button key={id} type="button" disabled={busy}
          aria-pressed={currentSymbol === id} onClick={() => void save({ icon: id })}>
          <Icon size={15} strokeWidth={1.6} aria-hidden="true"/> {label}
        </button>)}
      </div>
      <div className="nb-identity-section">
        <span className="nb-identity-caption">Colour</span>
        <div className="nb-identity-colours">
          {ACCENTS.map((accent) => <button key={accent.id ?? "none"} type="button" disabled={busy}
            title={accent.label} aria-label={accent.label} aria-pressed={currentAccent === accent.id}
            className={`nb-swatch nb-swatch-${accent.id ?? "none"}`}
            onClick={() => void save({ accent_color: accent.id })}>
            {currentAccent === accent.id ? <Check size={13} aria-hidden="true"/> : null}
          </button>)}
        </div>
      </div>
    </div> : null}
  </div>;
}
