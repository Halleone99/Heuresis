import { useCallback, useMemo, useRef, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useConfirm } from "../components/workspace/ui";

const NOT_TYPED = new Set(["search", "checkbox", "radio", "file", "range", "color", "button", "submit", "reset", "hidden", "image"]);
type TextField = HTMLInputElement | HTMLTextAreaElement;
function textFields(root: ParentNode): TextField[] {
  return Array.from(root.querySelectorAll<TextField>("input, textarea"))
    .filter((field) => !(field instanceof HTMLInputElement && NOT_TYPED.has(field.type)) && !field.closest("[data-unsaved-ignore]"));
}

export type UnsavedGuard = {
  /** On the dialog's backdrop or outermost element: notices what its text fields first contained. */
  ref: (node: HTMLElement | null) => void;
  /** Closes at once, or asks first when something typed has not been saved. */
  requestClose: () => void;
  /** Asks the same question before any other step that would drop the typed text. */
  confirmDiscard: () => Promise<boolean>;
  onBackdropMouseDown: (event: ReactMouseEvent<HTMLElement>) => void;
  /** What is typed now has been saved; later changes count again. */
  settle: () => void;
  /** Render once, inside the backdrop. */
  element: ReactNode;
};

/**
 * One rule for every dialog that holds typed text: a click beside it, Escape and the close
 * button never discard that text without asking. Cancel is an explicit choice and closes at
 * once. `dirty` adds choices that are not text, such as tags or a card's direction;
 * `trackText: false` is for screens where most fields save themselves.
 */
export function useUnsavedGuard(onClose: () => void, { dirty = false, disabled = false, trackText = true }: { dirty?: boolean; disabled?: boolean; trackText?: boolean } = {}): UnsavedGuard {
  const [element, confirm] = useConfirm();
  const root = useRef<HTMLElement | null>(null);
  const observer = useRef<MutationObserver | null>(null);
  const initial = useRef(new WeakMap<Element, string>());
  const asking = useRef(false);
  const latest = useRef({ onClose, dirty, disabled, trackText });
  latest.current = { onClose, dirty, disabled, trackText };

  const notice = useCallback(() => {
    if (!root.current) return;
    for (const field of textFields(root.current)) if (!initial.current.has(field)) initial.current.set(field, field.value);
  }, []);
  const ref = useCallback((node: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    root.current = node;
    if (!node) return;
    initial.current = new WeakMap();
    notice();
    // Steps and rows that appear later start with the text they appear with.
    observer.current = new MutationObserver(notice);
    observer.current.observe(node, { childList: true, subtree: true });
  }, [notice]);
  const settle = useCallback(() => { initial.current = new WeakMap(); notice(); }, [notice]);

  const confirmDiscard = useCallback(async () => {
    const typed = latest.current.trackText && root.current ? textFields(root.current).some((field) => initial.current.has(field) && initial.current.get(field) !== field.value) : false;
    if (!typed && !latest.current.dirty) return true;
    if (asking.current) return false;
    asking.current = true;
    try {
      return await confirm({ title: "Discard what you entered?", body: "It has not been saved.", confirmLabel: "Discard", cancelLabel: "Keep editing", danger: true, focusCancel: true });
    } finally { asking.current = false; }
  }, [confirm]);
  const requestClose = useCallback(() => {
    if (latest.current.disabled) return;
    void confirmDiscard().then((discard) => { if (discard) latest.current.onClose(); });
  }, [confirmDiscard]);
  const onBackdropMouseDown = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    // The press must not take the focus out of the field that is being written in.
    event.preventDefault();
    requestClose();
  }, [requestClose]);
  return useMemo(() => ({ ref, requestClose, confirmDiscard, onBackdropMouseDown, settle, element }), [ref, requestClose, confirmDiscard, onBackdropMouseDown, settle, element]);
}
