/** What moves on the Documents page: from one view to the next in one movement, and a paper carried by the mouse to a folder. */
import { useCallback, useEffect, useRef, type PointerEvent as Press } from "react";
import { flushSync } from "react-dom";

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The papers that stand out of a folder come out of it, or go back in. `lift` names what is seen in both views, and is
 * called again with false at the end. A browser without view transitions simply shows the next view. What it gives back
 * is settled once the next view is there.
 */
export function glide(change: () => void, lift: (on: boolean) => void): Promise<void> {
  if (!document.startViewTransition || document.hidden || calm()) { flushSync(change); return Promise.resolve(); }
  flushSync(() => lift(true));
  const way = document.startViewTransition(() => flushSync(change));
  way.ready.catch(() => undefined); // cut short: the next view is there all the same
  way.finished.catch(() => undefined).then(() => lift(false));
  return way.updateCallbackDone.catch(() => undefined);
}

/** The folder under a point, and the one that opens for what is held over it. */
export const folderOver = (target: EventTarget | null) => target instanceof Element ? target.closest<HTMLElement>("[data-folder]") : null;
export function openFor(folder: HTMLElement | null) {
  document.querySelectorAll("[data-folder][data-over]").forEach((node) => { if (node !== folder) node.removeAttribute("data-over"); });
  folder?.setAttribute("data-over", "");
}

/** A hand is never quite still: only a real move picks a paper up. */
const PICKED_PX = 7, WIDTH = 112, EDGE = 80;

/**
 * With the mouse or a pen. A finger scrolls the page; there, and with the keyboard, a paper changes folder in its window.
 * `moved` is true for the click that ends a carry, so that it does not open the paper. `onCarry` tells when one is carried.
 */
export function useCarry(onPut: (path: string, folder: string) => void, onCarry: (on: boolean) => void) {
  const calls = useRef({ onPut, onCarry }), moved = useRef(false), stop = useRef<(() => void) | null>(null);
  calls.current = { onPut, onCarry };
  useEffect(() => () => stop.current?.(), []);
  const pick = useCallback((event: Press<HTMLElement>, path: string) => {
    moved.current = false;
    if (event.button || event.pointerType === "touch") return;
    const from = event.currentTarget, sheet = from.querySelector<HTMLElement>(".dcs-sheet"), at = { x: event.clientX, y: event.clientY }, start = { ...at };
    if (!sheet) return;
    const width = Math.min(sheet.offsetWidth, WIDTH);
    let hand: HTMLElement | null = null, over: HTMLElement | null = null, tilt = -3, frame = 0;
    const follow = () => {
      if (at.y < EDGE) window.scrollBy(0, -9); else if (at.y > window.innerHeight - EDGE / 4) window.scrollBy(0, 9);
      hand!.style.transform = `translate(${at.x - width / 2}px,${at.y - width}px) rotate(${tilt}deg)`;
      openFor(over = folderOver(document.elementFromPoint(at.x, at.y)));
      frame = requestAnimationFrame(follow);
    };
    const move = (next: PointerEvent) => {
      at.x = next.clientX; at.y = next.clientY;
      if (hand) { tilt += (Math.max(-9, Math.min(9, next.movementX - 3)) - tilt) * 0.25; return; }
      if (Math.hypot(at.x - start.x, at.y - start.y) < PICKED_PX) return;
      moved.current = true;
      hand = document.createElement("div");
      hand.className = "dcs-hand";
      hand.style.width = `${width}px`;
      hand.append(sheet.cloneNode(true));
      document.body.append(hand);
      from.dataset.held = "";
      calls.current.onCarry(true);
      follow();
    };
    const leave = () => {
      cancelAnimationFrame(frame); stop.current = null;
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", cancel); window.removeEventListener("keydown", escape, true);
    };
    const end = () => { hand?.remove(); openFor(null); delete from.dataset.held; if (hand) calls.current.onCarry(false); };
    const cancel = () => { leave(); end(); };
    const escape = (key: KeyboardEvent) => { if (key.key === "Escape" && hand) { key.preventDefault(); key.stopPropagation(); cancel(); } };
    const drop = () => {
      leave();
      window.setTimeout(() => { moved.current = false; });
      if (!hand) return;
      const to = over?.dataset.folder;
      if (to === undefined) return end();
      const done = () => { end(); calls.current.onPut(path, to); };
      if (calm()) return done();
      const box = over!.getBoundingClientRect();
      hand.animate([{ transform: hand.style.transform, opacity: 1 },
        { transform: `translate(${box.left + box.width / 2 - width / 2}px,${box.top + box.height * 0.2}px) scale(.55)`, opacity: 0 }],
      { duration: 220, easing: "cubic-bezier(.4,0,.6,1)", fill: "forwards" }).finished.then(done, done);
    };
    stop.current = cancel;
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", cancel); window.addEventListener("keydown", escape, true);
  }, []);
  return { pick, moved };
}
