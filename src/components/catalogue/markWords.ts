import { findWords } from "../../lib/catalogue/search";
import type { ReadAt } from "./CatalogueData";

/** How long found words stay marked. */
const SHOWN_MS = 6000;
type Highlights = { set: (name: string, value: unknown) => void; delete: (name: string) => void };

/**
 * Brings the words of a search result into view and marks them for a moment. The mark is drawn
 * by the browser on top of the text; the page itself is not changed.
 */
export function markWords(root: HTMLElement, at: ReadAt): () => void {
  const block = root.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(at.blockId)}"]`);
  if (!block) return () => undefined;
  // Each line on its own first: that is where the words stand together.
  const lines = Array.from(block.querySelectorAll<HTMLElement>("p, li, h1, h2, h3, h4, td, th, blockquote, .ap-kicker, .ap-caption-text, .ap-quote-text")).filter((line) => !line.querySelector("p, li"));
  let range: Range | null = null;
  const phrase = at.words.join(" ");
  for (const wanted of [[phrase], ...[...at.words].sort((a, b) => b.length - a.length).map((word) => [word])]) {
    for (const line of lines.length ? lines : [block]) {
      const found = findWords(line.textContent ?? "", wanted);
      if (found) { range = rangeIn(line, found.start, found.end); break; }
    }
    if (range) break;
  }
  const rect = (range ?? block).getBoundingClientRect();
  root.scrollTo({ top: Math.max(0, root.scrollTop + rect.top - root.getBoundingClientRect().top - root.clientHeight * 0.35), behavior: "instant" as ScrollBehavior });
  const highlights = (CSS as unknown as { highlights?: Highlights }).highlights;
  const Highlight = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (!range || !highlights || !Highlight) return () => undefined;
  highlights.set("ct-found", new Highlight(range));
  const clear = () => highlights.delete("ct-found");
  const timer = window.setTimeout(clear, SHOWN_MS);
  return () => { window.clearTimeout(timer); clear(); };
}
function rangeIn(element: HTMLElement, start: number, end: number): Range {
  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let at = 0;
  let begun = false;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const length = node.data.length;
    if (!begun && start < at + length) { range.setStart(node, start - at); begun = true; }
    if (begun && end <= at + length) { range.setEnd(node, end - at); return range; }
    at += length;
  }
  range.selectNodeContents(element);
  return range;
}
