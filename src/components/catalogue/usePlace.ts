import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { PAGE_HEIGHT_PX, sheetLook, type ArticlePage, type CatalogueArticle } from "../../lib/catalogue/model";
import { articlePlaces, rememberPlace, type PlaceMode, type Zoom } from "../../lib/catalogue/places";

/** Reading happens a little above the middle of the window: that line decides which page one is on. */
const LINE = 0.35;
export type Spot = { pageId: string; page: number; offset: number };

/**
 * Keeps the place in an article: opens it where it was left, stays there when the zoom or the
 * window changes, and remembers page and zoom on this device. Every page stands in an element
 * with `data-slot` (its page id) inside the scrolling element.
 */
export function usePlace({ scroller, article, mode, userId, scale, start = null, keep = true }: {
  scroller: RefObject<HTMLElement | null>; article: CatalogueArticle | null; mode: PlaceMode; userId: string; scale: number;
  /** Where to begin instead of the remembered place (a preview, a search result). */
  start?: Spot | null;
  /** Whether this place is remembered (a preview is not). */
  keep?: boolean;
}) {
  const id = article?.id ?? "";
  const [saved] = useState(() => (id ? articlePlaces(userId)[id] ?? null : null));
  const spot = useRef<Spot | null>(start ?? saved);
  const timer = useRef<number | null>(null);
  const pages = useRef<ArticlePage[]>(article?.pages ?? []);
  pages.current = article?.pages ?? [];

  const slotOf = useCallback((pageId: string, index: number) => {
    const slots = Array.from(scroller.current?.querySelectorAll<HTMLElement>("[data-slot]") ?? []);
    return slots.find((slot) => slot.dataset.slot === pageId) ?? (index > 0 ? slots[Math.min(index, slots.length - 1)] : undefined);
  }, [scroller]);

  const go = useCallback(() => {
    const element = scroller.current;
    const wanted = spot.current;
    const slot = wanted && slotOf(wanted.pageId, wanted.page);
    if (!element || !wanted || !slot) return;
    const top = slot.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop;
    element.scrollTo({ top: Math.max(0, top + wanted.offset * slot.offsetHeight - element.clientHeight * LINE), behavior: "instant" as ScrollBehavior });
  }, [scroller, slotOf]);

  // At the start, and whenever the pages change their size on screen.
  useLayoutEffect(() => { go(); }, [go, scale]);

  const store = useCallback(() => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    if (!keep || !id || !spot.current) return;
    rememberPlace(userId, id, { ...spot.current, mode, at: Date.now() });
  }, [id, keep, mode, userId]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const look = () => {
      const box = element.getBoundingClientRect();
      const line = box.top + element.clientHeight * LINE;
      const slots = Array.from(element.querySelectorAll<HTMLElement>("[data-slot]"));
      const at = slots.findIndex((slot) => slot.getBoundingClientRect().bottom >= line);
      const slot = slots[at < 0 ? slots.length - 1 : at];
      if (!slot) return;
      const rect = slot.getBoundingClientRect();
      spot.current = { pageId: slot.dataset.slot ?? "", page: at < 0 ? slots.length - 1 : at, offset: Math.min(1, Math.max(-0.1, (line - rect.top) / Math.max(1, rect.height))) };
      if (!timer.current) timer.current = window.setTimeout(store, 500);
    };
    element.addEventListener("scroll", look, { passive: true });
    return () => element.removeEventListener("scroll", look);
  }, [scroller, store, article !== null]);

  // Opened now: it moves to the front of the articles worked with last.
  useEffect(() => {
    if (keep && id) rememberPlace(userId, id, { mode, at: Date.now(), ...(spot.current ?? {}) });
    return () => store();
  }, [id, keep, mode, store, userId]);

  return { spot, saved };
}

/** How large the pages are shown: the full width, the whole page, or a percentage; remembered per article. */
export function useZoom({ scroller, article, mode, userId, fit, keep = true }: {
  scroller: RefObject<HTMLElement | null>; article: CatalogueArticle | null; mode: PlaceMode; userId: string; fit: number; keep?: boolean;
}) {
  const id = article?.id ?? "";
  const [zoom, setZoomState] = useState<Zoom>(() => (id ? articlePlaces(userId)[id]?.zoom?.[mode] : undefined)
    // A one-page sheet is made to be seen whole.
    ?? (article && sheetLook(article) && article.pages.length === 1 && window.innerWidth >= 700 ? "page" : "fit"));
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => setHeight(element.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [scroller, article !== null]);
  const setZoom = useCallback((next: Zoom) => {
    setZoomState(next);
    if (keep && id) rememberPlace(userId, id, { zoom: { [mode]: next } });
  }, [id, keep, mode, userId]);
  const whole = Math.max(0.25, Math.min(fit, (height - 44) / PAGE_HEIGHT_PX));
  const scale = zoom === "fit" ? fit : zoom === "page" ? (height ? whole : fit) : zoom;
  return { zoom, setZoom, scale };
}

/** The element of a heading that the table of contents names. */
function headingElement(root: ParentNode | null, entryKey: string, title: string): HTMLElement | null {
  if (!root) return null;
  const block = (id: string) => root.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`);
  const own = block(entryKey);
  if (own) return own;
  const parent = block(entryKey.slice(0, entryKey.lastIndexOf("-")));
  return Array.from(parent?.querySelectorAll<HTMLElement>("h2, h3, h4, p") ?? []).find((element) => (element.textContent ?? "").trim() === title) ?? parent;
}

/** Brings a heading to the upper part of the window. */
export function showHeading(scroller: HTMLElement | null, entry: { key: string; title: string }) {
  const element = headingElement(scroller, entry.key, entry.title);
  if (!scroller || !element) return;
  const top = scroller.scrollTop + element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight * 0.14;
  // A short way is shown; a long one through many pages would only take time.
  const far = Math.abs(top - scroller.scrollTop) > scroller.clientHeight * 2.5;
  scroller.scrollTo({ top: Math.max(0, top), behavior: far ? "instant" as ScrollBehavior : "smooth" });
}
