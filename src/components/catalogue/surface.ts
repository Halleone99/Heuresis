import { useEffect, useRef } from "react";

let open = 0;

/**
 * A full-screen surface (the Article Designer, the reader) owns the keyboard while it is
 * open: the page behind it is inert, so no key press or Tab can reach a button that is not
 * visible, and the focus starts where the person will type or scroll. When the surface
 * closes, the focus goes back to where it was.
 */
export function useFullScreenSurface(ready: boolean, start: () => void) {
  const begin = useRef(start);
  begin.current = start;
  useEffect(() => {
    if (!ready) return;
    const root = document.getElementById("root");
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    open += 1;
    root?.setAttribute("inert", "");
    begin.current();
    return () => {
      open -= 1;
      if (open === 0) root?.removeAttribute("inert");
      window.requestAnimationFrame(() => {
        if (opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true });
      });
    };
  }, [ready]);
}
