import { useCallback, useEffect, useRef, type RefObject } from "react";
import { continuesPage, findBlock, isStudyArticle, sheetLook, type ArticlePage, type CatalogueArticle } from "../../lib/catalogue/model";
import { captureCaret, caretRect, restoreCaret, type CaretState } from "./editing";
import { PageStage, arrangePages, compactNotesTail, pageOverflowPx, type StageLabels } from "./stage";

/** Longest time spent on pages at once; the rest follows a moment later. */
const SLICE_MS = 45;
/** While someone is writing only the page at hand and the next one are laid out; the others follow in the next pause. */
const WRITING_MS = 10;
const PAUSE_MS = 650;

/**
 * Measures the pages as they will be printed: empty fields that only the designer
 * shows (placeholders such as "Attribution (optional)" on a selected block) are left
 * out, so selecting a block never makes a page look too full.
 */
export function measuringAsPrinted<T>(element: HTMLElement, measure: () => T): T {
  element.classList.add("is-measuring");
  try { return measure(); } finally { element.classList.remove("is-measuring"); }
}

/** Commits what is being typed, leaving the caret where it is. */
export function commitTyping(root: HTMLElement | null) {
  const active = document.activeElement;
  if (root && active instanceof HTMLElement && root.contains(active)) active.dispatchEvent(new Event("ap-commit"));
}
export const textOf = (article: CatalogueArticle | null) => (blockId: string) => {
  const block = article ? findBlock(article.pages, blockId)?.block : null;
  return block?.type === "text" ? block.content : null;
};
/** Scrolls just enough to keep the caret comfortably in view. */
export function showCaret(canvas: HTMLElement | null) {
  const caret = caretRect();
  if (!canvas || !caret) return;
  const box = canvas.getBoundingClientRect();
  if (caret.bottom > box.bottom - 56 || caret.top < box.top + 16) canvas.scrollTop += caret.top - (box.top + box.height * 0.4);
}

/** What decides how much fits on every page of an article, apart from the pages themselves. */
function layoutKey(article: CatalogueArticle) {
  const details = article.pages.flatMap((page) => page.blocks).find((block) => block.type === "details");
  return [article.typography_preset, details?.type === "details" ? details.density ?? "" : ""].join("|");
}

/**
 * Keeps the pages of the article in the designer in order while it is written: what no
 * longer fits moves to the next page, and comes back when there is room again. Only pages
 * that were changed are looked at, so opening an article never changes it.
 */
export function usePageFlow({ canvasRef, articleRef, labels, paused, amend }: {
  canvasRef: RefObject<HTMLDivElement | null>;
  articleRef: RefObject<CatalogueArticle | null>;
  labels: StageLabels;
  /** While a preview or another layout job is running. */
  paused: () => boolean;
  /** Takes over the new pages, drawing them at once. `record` makes it a step of its own for Undo. */
  amend: (pages: ArticlePage[], record: boolean) => void;
}) {
  const stage = useRef<PageStage | null>(null);
  const settled = useRef<{ pages: ArticlePage[]; key: string } | null>(null);
  const waiting = useRef(new Set<string>());
  /** Pages that are too full and stay so: they were when the article was opened, or hold a block taller than the page. */
  const leftAlone = useRef(new Map<string, ArticlePage>());
  const edited = useRef(false);
  const composing = useRef(false);
  const later = useRef<number | null>(null);
  const lastInput = useRef(-PAUSE_MS);
  const latest = useRef({ labels, paused, amend });
  latest.current = { labels, paused, amend };
  settled.current ??= articleRef.current ? { pages: articleRef.current.pages, key: layoutKey(articleRef.current) } : null;

  /** The article was replaced from outside (another device): it is as it should be. */
  const accept = useCallback(() => {
    const article = articleRef.current;
    settled.current = article ? { pages: article.pages, key: layoutKey(article) } : null;
    waiting.current.clear();
    leftAlone.current.clear();
    edited.current = false;
  }, [articleRef]);

  const collect = useCallback((article: CatalogueArticle) => {
    const key = layoutKey(article);
    if (!settled.current) settled.current = { pages: article.pages, key };
    const known = new Map(settled.current.pages.map((page) => [page.id, page]));
    const order = new Map(settled.current.pages.map((page, index) => [page.id, settled.current!.pages[index + 1]?.id]));
    article.pages.forEach((page, index) => {
      const changed = settled.current!.key !== key || known.get(page.id) !== page
        || (order.get(page.id) !== article.pages[index + 1]?.id && continuesPage(article.pages, index + 1));
      if (!changed) return;
      waiting.current.add(page.id);
      // What stands at the top of a continuing page may fit on the page before it now.
      if (continuesPage(article.pages, index)) waiting.current.add(article.pages[index - 1].id);
    });
    settled.current = { pages: article.pages, key };
  }, []);

  const settle = useCallback((options: { from?: number; whole?: boolean; record?: boolean } = {}): { ok: boolean; changed: boolean; unresolved: number[] } => {
    const idle = { ok: true, changed: false, unresolved: [] };
    const canvas = canvasRef.current;
    const asked = options.from !== undefined;
    if (!canvas || composing.current || (!asked && latest.current.paused())) return idle;
    commitTyping(canvas);
    const article = articleRef.current;
    if (!article) return idle;
    collect(article);
    // A one-page sheet is made to stay on one page: it is tightened when asked, never divided by itself.
    if (sheetLook(article) && !asked) { waiting.current.clear(); return idle; }
    if (asked) for (const page of article.pages.slice(options.from)) waiting.current.add(page.id);
    if (!waiting.current.size) return idle;
    stage.current ??= new PageStage({ placeholders: true });
    const caret = captureCaret(canvas, textOf(article));
    const result = arrangePages(stage.current, article, {
      pages: waiting.current, labels: latest.current.labels, places: caret?.places ?? [], budget: options.whole || asked ? undefined : writing() ? WRITING_MS : SLICE_MS,
    });
    if (asked && isStudyArticle(article) && compactNotesTail(article, result.pages, stage.current, latest.current.labels)) result.changed = true;
    waiting.current = new Set(result.pending);
    for (const index of result.unresolved) if (result.pages[index]) leftAlone.current.set(result.pages[index].id, result.pages[index]);
    settled.current = { pages: result.pages, key: layoutKey(article) };
    if (result.changed) {
      latest.current.amend(result.pages, options.record ?? false);
      if (caret) returnCaret(caret);
    }
    if (waiting.current.size) goOn(writing() ? PAUSE_MS : 90);
    return { ok: !result.unresolved.length, changed: result.changed, unresolved: result.unresolved };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articleRef, canvasRef, collect]);

  const writing = () => performance.now() - lastInput.current < PAUSE_MS;
  /** The pages further on follow a moment later, and wait while someone is typing. */
  const goOn = (wait: number) => {
    if (later.current) window.clearTimeout(later.current);
    later.current = window.setTimeout(() => { later.current = null; settle(); }, wait);
  };

  const returnCaret = useCallback((caret: CaretState) => {
    const field = restoreCaret(canvasRef.current, caret, textOf(articleRef.current));
    if (field) showCaret(canvasRef.current);
  }, [articleRef, canvasRef]);

  /** Of the pages that are too full, those that stay so; the others are laid out right away. */
  const sort = useCallback((ids: string[]): Set<string> => {
    const article = articleRef.current;
    const stay = new Set<string>();
    if (!article) return stay;
    for (const id of ids) {
      const page = article.pages.find((item) => item.id === id);
      if (!page) continue;
      if (!edited.current) leftAlone.current.set(id, page);
      if (leftAlone.current.get(id) === page || sheetLook(article)) stay.add(id);
      else waiting.current.add(id);
    }
    return stay;
  }, [articleRef]);

  // Writing past the foot of a page moves on at once, not only at the next pause.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const field = document.activeElement;
      const page = field instanceof HTMLElement && canvas.contains(field) ? field.closest<HTMLElement>(".ap-page") : null;
      const content = page?.querySelector<HTMLElement>(".ap-content");
      if (!page || !content || composing.current) return;
      const caret = field?.matches(".ap-text > .ap-text-body") ? caretRect() : null;
      const over = measuringAsPrinted(page, () => pageOverflowPx(page) > 1) || (caret && caret.bottom > content.getBoundingClientRect().bottom + caret.height * 0.4);
      if (over) { edited.current = true; settle(); }
    };
    const onInput = () => { edited.current = true; lastInput.current = performance.now(); if (later.current) goOn(PAUSE_MS); if (!frame) frame = window.requestAnimationFrame(look); };
    // An empty line that began a page only because the caret stood there goes back behind it.
    const onLeave = (event: FocusEvent) => {
      const field = event.target instanceof HTMLElement ? event.target : null;
      const article = articleRef.current;
      const id = field?.matches(".ap-text > .ap-text-body") ? field.closest<HTMLElement>("[data-block-id]")?.dataset.blockId : null;
      const place = article && id ? findBlock(article.pages, id) : null;
      if (!article || !place || !field?.isConnected || (field.firstElementChild?.textContent ?? "").trim() || place.index > 0 || !continuesPage(article.pages, place.pageIndex)) return;
      waiting.current.add(article.pages[place.pageIndex - 1].id);
      window.setTimeout(() => settle(), 0);
    };
    const onStart = () => { composing.current = true; };
    const onEnd = () => { composing.current = false; onInput(); };
    canvas.addEventListener("input", onInput);
    canvas.addEventListener("focusout", onLeave);
    canvas.addEventListener("compositionstart", onStart);
    canvas.addEventListener("compositionend", onEnd);
    return () => {
      window.cancelAnimationFrame(frame);
      canvas.removeEventListener("input", onInput);
      canvas.removeEventListener("focusout", onLeave);
      canvas.removeEventListener("compositionstart", onStart);
      canvas.removeEventListener("compositionend", onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articleRef, canvasRef, settle]);

  useEffect(() => () => {
    if (later.current) window.clearTimeout(later.current);
    // Not while React is still taking down the designer itself.
    const done = stage.current;
    stage.current = null;
    if (done) window.setTimeout(() => done.destroy(), 0);
  }, []);

  /** The caret stays with its words through any change made to the whole article. */
  const keepingCaret = useCallback((change: () => void) => {
    commitTyping(canvasRef.current);
    const caret = captureCaret(canvasRef.current, textOf(articleRef.current));
    change();
    if (caret) returnCaret(caret);
  }, [articleRef, canvasRef, returnCaret]);

  return { settle, sort, accept, keepingCaret, returnCaret, noteEdit: useCallback(() => { edited.current = true; }, []) };
}
