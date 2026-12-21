import { useUnsavedGuard } from "../../hooks/useUnsavedGuard";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { MoreHorizontal, X } from "lucide-react";
import { Portal, usePopover } from "../workspace/ui";

/** The application's dialog (ws-dialog), unchanged; Escape and the backdrop close it, and ask first when typed text is unsaved. */
export function PolyDialog({ title, onClose, children, actions }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const guard = useUnsavedGuard(onClose);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.querySelector<HTMLElement>("[autofocus], input, select, textarea")?.focus({ preventScroll: true });
    return () => { if (previous && document.contains(previous)) previous.focus({ preventScroll: true }); };
  }, []);
  return <Portal><div className="ws-dialog-backdrop" role="presentation" ref={guard.ref} onMouseDown={guard.onBackdropMouseDown}>{guard.element}
    <div ref={ref} className="ws-dialog" role="dialog" aria-modal="true" aria-label={title}
      onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); guard.requestClose(); } }}>
      <div className="ws-dialog-head"><h2>{title}</h2>
        <button type="button" className="ws-icon-button" aria-label="Close" onClick={guard.requestClose}><X size={16} /></button></div>
      {children}
      {actions ? <div className="ws-dialog-actions">{actions}</div> : null}
    </div>
  </div></Portal>;
}

/**
 * A floating panel anchored to its trigger. It is placed with fixed coordinates,
 * so a scrolling table or a narrow window never clips it.
 */
export function useAnchoredPanel(open: boolean, onClose: () => void) {
  const ref = usePopover(open, onClose);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trigger = ref.current?.querySelector<HTMLElement>("[aria-haspopup]");
    const menu = panel.current;
    if (!open || !trigger || !menu) return;
    const place = () => {
      const anchor = trigger.getBoundingClientRect();
      Object.assign(menu.style, { position: "fixed", left: "0px", top: "0px", right: "auto", bottom: "auto", maxHeight: "calc(100dvh - 16px)", overflowY: "auto" });
      const { width, height } = menu.getBoundingClientRect();
      const left = Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8));
      const below = anchor.bottom + 6;
      menu.style.left = `${left}px`;
      // Never under the application's 48px header.
      menu.style.top = `${below + height > window.innerHeight - 8 ? Math.max(56, anchor.top - height - 6) : below}px`;
    };
    place();
    const onScroll = (event: Event) => { if (!menu.contains(event.target as Node)) onClose(); };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", onScroll, true); };
  }, [open, onClose, ref]);
  return { ref, panel };
}

export type PolyMenuItem = { label: string; icon?: ReactNode; run: () => void; danger?: boolean; disabled?: boolean } | { heading: string } | "divider";

/**
 * The application's menu (ws-menu-list) for Polysemy's rows and collections. It opens by click or,
 * from the keyboard, Enter / the context-menu key; arrow keys move between its items and Escape
 * returns to the trigger.
 */
export function PolyMenu({ label, items, className = "", tabbable = true }: { label: string; items: PolyMenuItem[] | (() => PolyMenuItem[]); className?: string; tabbable?: boolean }) {
  const [open, setOpen] = useState(false);
  // Closing while focus is inside the menu (Escape, Tab) returns focus to the trigger.
  const parts = useRef<{ ref: { current: HTMLDivElement | null }; panel: { current: HTMLDivElement | null } } | null>(null);
  const close = useCallback(() => {
    const inside = parts.current?.panel.current?.contains(document.activeElement);
    setOpen(false);
    if (inside) parts.current?.ref.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus({ preventScroll: true });
  }, []);
  const { ref, panel } = useAnchoredPanel(open, close);
  parts.current = { ref, panel };
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => panel.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [open, panel]);
  const onMenuKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      buttons[(at + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    } else if (event.key === "Tab") {
      close();
    }
  };
  return <div className={`py-menu ${className}`} ref={ref}>
    <button type="button" className="ws-icon-button py-menu-trigger" aria-label={label} aria-haspopup="menu" aria-expanded={open} tabIndex={tabbable ? undefined : -1}
      onClick={(event) => { event.stopPropagation(); setOpen((value) => !value); }}><MoreHorizontal size={16} /></button>
    {open ? <div ref={panel} className="ws-menu-list py-menu-list" role="menu" onKeyDown={onMenuKey}>
      {(typeof items === "function" ? items() : items).map((item, index) => item === "divider" ? <hr key={`d${index}`} />
        : "heading" in item ? <span key={`h${index}`} className="py-menu-heading">{item.heading}</span>
          : <button type="button" role="menuitem" key={`${index}-${item.label}`} disabled={item.disabled} className={item.danger ? "is-danger" : ""}
            onClick={() => { setOpen(false); item.run(); }}>{item.icon}{item.label}</button>)}
    </div> : null}
  </div>;
}
