import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { editorToMarkdown } from "../../lib/noteFormat";
import { ensureArticleFonts } from "../../lib/catalogue/fonts";
import { prefetchCatalogueImages } from "../../lib/catalogue/media";
import { DIVISION, divideContent, mergeFragments, placeAfterDivision, type TextPlace } from "../../lib/catalogue/textFlow";
import {
  LIMITS, articleImages, continuesPage, isCoverPage, newPage, uid, type ArticlePage, type Block, type CatalogueArticle, type CatalogueVolume, type TextBlock,
} from "../../lib/catalogue/model";
import { ArticlePageView, LayoutPlaceholders } from "./ArticlePage";
import { VolumeContentsPage, volumeTitleArticle, type ContentsEntry, type VolumeLook } from "./VolumeFrontMatter";
import { LINES_RANGE, isStudyArticle, sheetLook, type DividerBlock, type SheetDensity } from "../../lib/catalogue/model";
import { isBlankText } from "../../lib/didactica/sheet";

/**
 * An off-screen place where pages are laid out at their true size (100 %, no
 * transforms) for measuring overflow, flowing text onto following pages and
 * painting the PDF. It uses the very same page component as the designer.
 */
export class PageStage {
  readonly host: HTMLDivElement;
  private root: Root;
  /** Keep the space of empty picture frames (true for the overflow flow, as in the designer). */
  private placeholders: boolean;
  constructor(options: { placeholders?: boolean } = {}) {
    this.placeholders = options.placeholders ?? false;
    this.host = document.createElement("div");
    this.host.className = "ap-stage";
    this.host.setAttribute("aria-hidden", "true");
    this.host.style.cssText = "position:fixed;left:-40000px;top:0;display:flex;flex-direction:column;gap:20px;pointer-events:none;contain:layout style;";
    document.body.appendChild(this.host);
    this.root = createRoot(this.host);
  }
  render(article: CatalogueArticle, pages: ArticlePage[], startIndex: number, labels: StageLabels = {}) {
    return this.renderNodes(<>{pages.map((page, offset) => <ArticlePageView key={page.id} article={article} page={page}
      pageIndex={startIndex + offset} pageCount={article.pages.length} kicker={labels.kicker} runningTitle={labels.runningTitle}
      folioOffset={labels.folioOffset} mode="read" />)}</>);
  }
  /** Any set of `.ap-page` elements (for example a volume's title and contents pages). */
  renderNodes(nodes: ReactNode) {
    flushSync(() => this.root.render(<LayoutPlaceholders.Provider value={this.placeholders}>{nodes}</LayoutPlaceholders.Provider>));
    return Array.from(this.host.querySelectorAll<HTMLElement>(".ap-page"));
  }
  destroy() {
    try { this.root.unmount(); } catch { /* already gone */ }
    this.host.remove();
  }
}
export type StageLabels = { kicker?: string; runningTitle?: string; folioOffset?: number };

const isEmptyLine = (element: Element | null | undefined) => element?.tagName === "P" && !(element.textContent ?? "").trim() && !element.querySelector("img, table, hr");
/**
 * The height of the empty lines that end a text (never of a callout, which has a visible
 * frame): they print nothing, so they never make a page too full.
 */
function emptyLinesPx(block: HTMLElement): number {
  if (!block.classList.contains("ap-text") || block.dataset.callout || block.classList.contains("cols-2")) return 0;
  const body = block.querySelector<HTMLElement>(".ap-text-body");
  if (!body || !isEmptyLine(body.lastElementChild)) return 0;
  let last: Element | null = body.lastElementChild;
  while (isEmptyLine(last)) last = last?.previousElementSibling ?? null;
  const end = last instanceof HTMLElement ? last.offsetTop + last.offsetHeight : (body.firstElementChild as HTMLElement).offsetTop;
  const foot = body.lastElementChild as HTMLElement;
  return Math.max(0, foot.offsetTop + foot.offsetHeight - end);
}

/** How far (CSS px) a laid-out page's content runs past its bottom margin. */
export function pageOverflowPx(pageElement: HTMLElement): number {
  const content = pageElement.querySelector<HTMLElement>(".ap-content");
  if (!content) return 0;
  const limit = content.clientHeight;
  // Layout sizes (offset*) ignore the designer's zoom; measured rectangles are divided by it.
  const zoom = pageElement.getBoundingClientRect().width / Math.max(1, pageElement.offsetWidth) || 1;
  const contentTop = content.getBoundingClientRect().top;
  let bottom = 0;
  for (const child of Array.from(content.children) as HTMLElement[]) {
    const style = getComputedStyle(child);
    if (style.position === "absolute" || style.display === "none") continue;
    bottom = Math.max(bottom, child.offsetTop + child.offsetHeight + (parseFloat(style.marginBottom) || 0) - emptyLinesPx(child));
    // Absolutely placed parts of a block (a cover's text) must stay inside too.
    for (const inner of Array.from(child.querySelectorAll<HTMLElement>(".ap-cover-text"))) {
      bottom = Math.max(bottom, (inner.getBoundingClientRect().bottom - contentTop) / zoom);
    }
  }
  return Math.max(0, bottom - limit);
}

async function waitForImages(root: HTMLElement) {
  const images = Array.from(root.querySelectorAll("img"));
  await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
}

export async function prepareArticle(article: CatalogueArticle) {
  await ensureArticleFonts(article);
  const failed = await prefetchCatalogueImages(articleImages(article).map((image) => image.path));
  return { failedImages: failed };
}

/** Lay out every page off-screen for export; returns the page elements and a cleanup function. */
export async function layoutForExport(article: CatalogueArticle, labels: StageLabels = {}) {
  const prepared = await prepareArticle(article);
  const stage = new PageStage();
  const pages = stage.render(article, article.pages, 0, labels);
  await waitForImages(stage.host);
  await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const overflowing = pages.map((page, index) => ({ index, overflow: pageOverflowPx(page) })).filter((item) => item.overflow > 1);
  const missingImages = prepared.failedImages + stage.host.querySelectorAll(".ap-frame-wait").length;
  return { stage, pages, overflowing: overflowing.map((item) => item.index), missingImages };
}

/**
 * A volume's title page and contents pages, laid out off-screen for the volume PDF.
 * The contents are divided over as many pages as they need (never clipped), and the
 * page numbers listed are those of the finished PDF, whose folios run on through it.
 */
export async function layoutVolumeFrontMatter(volume: CatalogueVolume, articles: CatalogueArticle[], look: VolumeLook,
  userId: string, labels: { kicker: string; date: string }) {
  const titleArticle = volumeTitleArticle(volume, look, userId, labels.date);
  const prepared = await prepareArticle(titleArticle);
  const stage = new PageStage();
  try {
    // 1. Divide the contents into pages: as many rows per page as fit.
    const provisional = (from: number) => articles.map((article, index) => ({ article, number: index + 1, start: from + index }));
    const groups: ContentsEntry[][] = [];
    let rest = provisional(1);
    while (rest.length) {
      let count = rest.length;
      for (;;) {
        const [page] = stage.renderNodes(<VolumeContentsPage volume={volume} entries={rest.slice(0, count)} look={look} first={!groups.length} />);
        if (pageOverflowPx(page) <= 1 || count === 1) break;
        count -= 1;
      }
      groups.push(rest.slice(0, count));
      rest = rest.slice(count);
    }
    // 2. Real page numbers: the title page, the contents pages, then each article in order.
    let next = 1 + Math.max(1, groups.length) + 1;
    const starts = new Map<string, number>();
    for (const article of articles) { starts.set(article.id, next); next += article.pages.length; }
    const finalGroups = groups.map((group) => group.map((entry) => ({ ...entry, start: starts.get(entry.article.id) ?? entry.start })));
    const pages = stage.renderNodes(<>
      <ArticlePageView article={titleArticle} page={titleArticle.pages[0]} pageIndex={0} pageCount={1} kicker={labels.kicker} mode="read" />
      {(finalGroups.length ? finalGroups : [[]]).map((group, index) => <VolumeContentsPage key={index} volume={volume} entries={group} look={look} first={index === 0} />)}
    </>);
    await waitForImages(stage.host);
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const overflowing = pages.some((page) => pageOverflowPx(page) > 1);
    const missingImages = prepared.failedImages + stage.host.querySelectorAll(".ap-frame-wait").length;
    return { stage, pages, overflowing, missingImages, starts };
  } catch (error) {
    stage.destroy();
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Flowing overflowing content onto the following page
// ---------------------------------------------------------------------------
function pathTo(node: Node, root: Node): number[] {
  const path: number[] = [];
  let current: Node | null = node;
  while (current && current !== root) {
    const parent: Node | null = current.parentNode;
    if (!parent) break;
    path.unshift(Array.prototype.indexOf.call(parent.childNodes, current));
    current = parent;
  }
  return path;
}
function resolvePath(root: Node, path: number[]): Node | null {
  let current: Node | null = root;
  for (const index of path) { current = current?.childNodes[index] ?? null; if (!current) return null; }
  return current;
}

type Cut = { path: number[]; offset: number; midParagraph: boolean };

/** Word starts (and every CJK character) in document order: the places text may be divided. */
function cutPoints(body: HTMLElement): Cut[] {
  const cuts: Cut[] = [];
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let firstInBlock = new WeakSet<Element>();
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    // A table row is one unit: it is divided neither inside a cell nor between its cells.
    const row = node.parentElement?.closest("tr");
    const block = row ?? node.parentElement?.closest("p, li, h2, h3, h4, td, th, blockquote") ?? body;
    const path = pathTo(node, body);
    const text = node.data;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      const previous = index > 0 ? text[index - 1] : " ";
      const wordStart = /\S/.test(char) && (/\s/.test(previous) || /[　-鿿＀-￯]/.test(char));
      if (!wordStart) continue;
      const atBlockStart = !firstInBlock.has(block);
      firstInBlock.add(block);
      // Never divide inside a table row or a heading.
      if (!atBlockStart && block.closest("table, h2, h3, h4")) continue;
      // A table moves whole, or divides between rows with its header and at least two rows
      // on this page and two on the next (where the header is repeated, see partAt).
      if (row) {
        const rows = Array.from(row.closest("table")?.rows ?? []);
        const at = rows.indexOf(row as HTMLTableRowElement);
        if (at > 0 && (at < 3 || at > rows.length - 2)) continue;
      }
      cuts.push({ path, offset: index, midParagraph: !atBlockStart });
    }
  }
  firstInBlock = new WeakSet();
  return cuts;
}

function partAt(body: HTMLElement, cut: Cut, keep: "before" | "after"): HTMLElement | null {
  const clone = body.cloneNode(true) as HTMLElement;
  const node = resolvePath(clone, cut.path);
  if (!node) return null;
  const range = document.createRange();
  const item = node.parentElement?.closest("li");
  // A cut between top-level items should leave neither page with an empty item.
  const betweenItems = item && !cut.midParagraph && item.parentElement?.parentElement === clone;
  // A cut at the start of a paragraph or subheading falls before the whole element, so
  // neither part keeps an empty one (an empty "##" line would be printed literally).
  const leading = !cut.midParagraph && !item ? node.parentElement?.closest("p, h2, h3, h4, blockquote") : null;
  const wholeBlock = leading && leading.parentElement === clone ? leading : null;
  // A cut in a table falls before a whole row; at the header row, before the whole table.
  const row = node.parentElement?.closest("tr");
  const table = row?.closest("table") ?? null;
  const rowIndex = row && table ? Array.from(table.rows).indexOf(row as HTMLTableRowElement) : -1;
  const boundary: Element | null = !row || !table ? null : rowIndex === 0 ? (table.closest(".nb-table-scroll") ?? table) : row;
  if (keep === "before") {
    if (boundary) range.setStartBefore(boundary);
    else if (wholeBlock) range.setStartBefore(wholeBlock);
    else if (betweenItems) range.setStartBefore(item);
    else range.setStart(node, cut.offset);
    range.setEnd(clone, clone.childNodes.length);
  } else {
    range.setStart(clone, 0);
    if (boundary) range.setEndBefore(boundary);
    else if (wholeBlock) range.setEndBefore(wholeBlock);
    else if (betweenItems) range.setEndBefore(item);
    else range.setEnd(node, cut.offset);
  }
  // Continue an ordered list with the right number on the next page.
  if (keep === "after") {
    const list = item?.parentElement;
    if (item && list?.tagName === "OL") {
      const position = Array.from(list.children).filter((child) => child.tagName === "LI").indexOf(item);
      const start = Number(list.getAttribute("start")) || 1;
      if (position > 0) list.setAttribute("start", String(start + position));
    }
  }
  // The continuation of a divided table repeats its header row.
  const header = keep === "after" && table && rowIndex > 0 ? table.rows[0]?.cloneNode(true) : null;
  range.deleteContents();
  if (header && row?.parentElement) row.parentElement.insertBefore(header, row);
  return clone;
}

/** Removes the empty lines that end a part: they are not printed at the foot of a page. */
function withoutEmptyEnd(part: HTMLElement) {
  while (part.children.length > 1 && isEmptyLine(part.lastElementChild)) part.lastElementChild?.remove();
  return part;
}

type TextDivision = { first: TextBlock; rest: TextBlock };
type TextFollowing = {
  /** Places in the text (the caret) to carry along. */
  places: TextPlace[];
  /** The id the second part gets: that of the part that was there before, so its field stays the same. */
  restId: (blockId: string) => string;
};

/**
 * Divide a text block so that its first part fits in `available` px. "fits" means that only
 * empty lines run over; null that no part of it fits.
 */
function splitText(block: TextBlock, blockElement: HTMLElement, available: number, following: TextFollowing): TextDivision | "fits" | null {
  const body = blockElement.querySelector<HTMLElement>(".ap-text-body");
  if (!body) return null;
  const top = blockElement.getBoundingClientRect().top;
  const single = block.columns === 1 && !block.callout;
  const place = following.places.find((item) => item.blockId === block.id);
  const caretLine = place ? block.content.slice(0, place.offset).split("\n").length - 1 : -1;
  const lines = block.content.split("\n");
  const emptyElements = Array.from(body.children).filter(isEmptyLine);
  const lineFits = (line: number) => {
    const element = emptyElements[lines.slice(0, line + 1).filter((item) => !item.trim()).length - 1];
    return !element || element.getBoundingClientRect().bottom - top <= available + 0.5;
  };
  const divided = (part: NonNullable<ReturnType<typeof divideContent>>): TextDivision => {
    const { dropCap: _dropCap, spaceBefore: _space, ...own } = block;
    const rest: TextBlock = { ...own, id: following.restId(block.id), content: part.content, dropCap: false, continued: part.continued, seam: part.seam };
    for (const item of following.places) {
      if (item.blockId !== block.id) continue;
      const after = placeAfterDivision(item.offset, block.content, part);
      item.offset = after.offset;
      if (after.rest) item.blockId = rest.id;
    }
    return { first: { ...block, content: part.first }, rest };
  };
  const height = (part: HTMLElement) => {
    body.replaceWith(part);
    const value = blockElement.offsetHeight;
    part.replaceWith(body);
    return value;
  };
  // Only the empty lines at its end run over: nothing to move, unless the caret is on one of them.
  let end = lines.length;
  while (end > 0 && !lines[end - 1].trim()) end -= 1;
  if (single && end < lines.length && (end === 0 || height(withoutEmptyEnd(body.cloneNode(true) as HTMLElement)) <= available)) {
    if (caretLine < end || lineFits(caretLine)) return "fits";
    let at = caretLine;
    while (at > end && !lineFits(at - 1)) at -= 1;
    return at === 0 ? null : divided({ first: lines.slice(0, at).join("\n"), content: lines.slice(at).join("\n"), continued: "paragraph", seam: "\n" });
  }
  const cuts = cutPoints(body);
  if (cuts.length < 2) return null;
  const fits = (index: number) => {
    const part = partAt(body, cuts[index], "before");
    return part !== null && height(cuts[index].midParagraph ? part : withoutEmptyEnd(part)) <= available;
  };
  // Largest number of words (cut index) whose first part still fits.
  let low = 1; let high = cuts.length - 1; let best = 0;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (fits(middle)) { best = middle; low = middle + 1; } else high = middle - 1;
  }
  if (best <= 0) return null;
  // No single line of a paragraph alone at the foot of the page or the top of the next.
  if (block.columns === 1 && cuts[best].midParagraph) {
    const lineHeight = parseFloat(getComputedStyle(body).lineHeight) || 20;
    let start = best;
    while (start > 0 && cuts[start].midParagraph) start -= 1;
    const linesOf = (part: HTMLElement | null, which: "first" | "last") => {
      if (!part) return 0;
      body.replaceWith(part);
      const items = Array.from(part.querySelectorAll<HTMLElement>("p, li, blockquote")).filter((item) => (item.textContent ?? "").trim());
      const item = which === "first" ? items[0] : items[items.length - 1];
      const height = item ? item.getBoundingClientRect().height : 0;
      part.replaceWith(body);
      return height / lineHeight;
    };
    // Widow: pull words back until the next page starts with at least two lines.
    // (Never back to the very start of the block: something must stay on this page.)
    const floor = Math.max(start, 1);
    for (let guard = 0; best > floor && guard < 40 && linesOf(partAt(body, cuts[best], "after"), "first") < 1.6; guard += 1) best -= 1;
    // Orphan: if only one line would stay here, the whole paragraph moves on.
    if (start > 0 && best > start && linesOf(partAt(body, cuts[best], "before"), "last") < 1.6) best = start;
  }
  // Keep a subheading with the text that follows it.
  const before = partAt(body, cuts[best], "before");
  if (!before) return null;
  const last = Array.from(before.children).filter((child) => (child.textContent ?? "").trim()).pop();
  if (last && /^H[2-4]$/.test(last.tagName)) {
    const heading = resolvePath(body, pathTo(last, before));
    const headingStart = heading ? cuts.findIndex((cut) => heading.contains(resolvePath(body, cut.path))) : -1;
    if (headingStart > 0) best = headingStart;
  }
  // The text itself is divided where the page showed it must be.
  const marked = body.cloneNode(true) as HTMLElement;
  const at = resolvePath(marked, cuts[best].path);
  if (!(at instanceof Text)) return null;
  at.insertData(cuts[best].offset, DIVISION);
  const part = divideContent(editorToMarkdown(marked, true), cuts[best].midParagraph, single && caretLine >= 0 ? { line: caretLine, fits: lineFits } : undefined);
  return part && part.first.trim() ? divided(part) : null;
}

function isSectionHeading(block: Block | undefined) {
  return block?.type === "heading" && block.level !== "opening";
}

/**
 * Which blocks stay on a page and which continue on the next one. "fits" means that only
 * empty lines run over; null that nothing can be moved.
 */
function divide(page: ArticlePage, element: HTMLElement, following: TextFollowing): { keep: Block[]; carry: Block[] } | "fits" | null {
  const content = element.querySelector<HTMLElement>(".ap-content");
  if (!content) return null;
  const limit = content.clientHeight;
  // Blocks that print nothing (an empty opening after a cover) have no element, so
  // elements are matched to blocks by id, never by position.
  for (const blockElement of Array.from(content.querySelectorAll<HTMLElement>(":scope > .ap-block"))) {
    if (blockElement.offsetTop + blockElement.offsetHeight <= limit + 0.5) continue;
    const index = page.blocks.findIndex((item) => item.id === blockElement.dataset.blockId);
    if (index < 0) return null;
    const block = page.blocks[index];
    const available = limit - blockElement.offsetTop;
    const lineHeight = parseFloat(getComputedStyle(blockElement).lineHeight) || 20;
    const alone = index === 0 || page.blocks.slice(0, index).every(isSectionHeading);
    let split: ReturnType<typeof splitText> = null;
    if (block.type === "text" && (!block.callout || blockElement.offsetHeight > limit || alone) && (available >= lineHeight * (alone ? 1 : 1.6) || !block.content.trim())) {
      split = splitText(block, blockElement, available, following);
      if (split === "fits") continue;
      if (split) return { keep: [...page.blocks.slice(0, index), split.first], carry: [split.rest, ...page.blocks.slice(index + 1)] };
    }
    let cut = index;
    while (cut > 0 && isSectionHeading(page.blocks[cut - 1])) cut -= 1;
    if (cut === 0) {
      if (index > 0) cut = index; // a page of headings: move only the overflowing block
      else return null;
    }
    return { keep: page.blocks.slice(0, cut), carry: page.blocks.slice(cut) };
  }
  return "fits";
}

/**
 * An empty picture frame (placed by a layout, not yet filled) that does not fit at
 * the foot of a page floats past the next text, as figures do in a typeset book, so
 * the page is not left a fifth empty. A frame never floats past a picture or a
 * quotation, never more than three times, and the text keeps its own order.
 */
function floatEmptyFrame(page: ArticlePage, element: HTMLElement, floated: Map<string, number>): ArticlePage | null {
  const content = element.querySelector<HTMLElement>(".ap-content");
  if (!content) return null;
  const limit = content.clientHeight;
  const frameElement = Array.from(content.querySelectorAll<HTMLElement>(":scope > .ap-block"))
    .find((item) => item.offsetTop + item.offsetHeight > limit + 0.5);
  const index = frameElement ? page.blocks.findIndex((item) => item.id === frameElement.dataset.blockId) : -1;
  const frame = page.blocks[index];
  if (!frameElement || frame?.type !== "image" || frame.image || (floated.get(frame.id) ?? 0) >= 3) return null;
  if (limit - frameElement.offsetTop < limit * 0.2) return null;
  let after = index + 1;
  if (isSectionHeading(page.blocks[after])) after += 1;
  if (page.blocks[after]?.type !== "text") return null;
  const blocks = [...page.blocks];
  blocks.splice(index, 1);
  blocks.splice(after, 0, frame);
  floated.set(frame.id, (floated.get(frame.id) ?? 0) + 1);
  return { ...page, blocks };
}

export type FlowResult = { pages: ArticlePage[]; changed: boolean; unresolved: number[] };
export type ArrangeOptions = {
  /** Pages to look at (by id). Pages that receive or lose content are added on the way. */
  pages: Iterable<string>;
  labels?: StageLabels;
  /** Places in texts (the caret), moved along with the words around them. */
  places?: TextPlace[];
  /** Let an empty picture frame pass the text after it (only while an article is being made). */
  floatFrames?: boolean;
  /** Stop after so many milliseconds; `pending` then names the pages still to be looked at. */
  budget?: number;
};
export type ArrangeResult = FlowResult & { pending: string[] };

const sameBlock = (a: Block, b: Block) => {
  if (a === b) return true;
  const values = (block: Block) => JSON.stringify(Object.entries(block).filter(([, value]) => value !== undefined).sort(([x], [y]) => (x < y ? -1 : 1)));
  return values(a) === values(b);
};
const sameBlocks = (a: Block[], b: Block[]) => a.length === b.length && a.every((block, index) => sameBlock(block, b[index]));

/**
 * Lays out pages one after another: what does not fit goes on to the next page, and a page
 * that continues this one gives back what fits here again. A page is added when the next one
 * starts on its own, and removed when nothing is left on it. Pages made on purpose keep their
 * beginning, whatever happens before them. Nothing changes when everything is in its place.
 */
export function arrangePages(stage: PageStage, article: CatalogueArticle, options: ArrangeOptions): ArrangeResult {
  const started = performance.now();
  const pages = [...article.pages];
  const todo = new Set(options.pages);
  const places = options.places ?? [];
  const unresolved: number[] = [];
  const floated = new Map<string, number>();
  let changed = false;
  let index = 0;
  for (let guard = 0; index < pages.length && guard < 4000; guard += 1) {
    const page = pages[index];
    if (!todo.has(page.id)) { index += 1; continue; }
    if (options.budget !== undefined && guard && performance.now() - started > options.budget) break;
    const next = pages[index + 1];
    const follows = continuesPage(pages, index + 1);
    const remembered = places.map((place) => ({ ...place }));
    const giveBackPlaces = () => places.forEach((place, at) => Object.assign(place, remembered[at]));
    const parts = new Map<string, string[]>();
    // This page together with what may come back to it: a page the app added gives everything,
    // any other page only the end of the text that began here.
    const blocks = mergeFragments([...page.blocks, ...(follows ? (next.flow ? next.blocks : next.blocks.slice(0, 1)) : [])], places, parts);
    const whole = { ...page, blocks };
    const view = [...pages.slice(0, index), whole, ...pages.slice(index + (follows && next.flow ? 2 : 1))];
    const [element] = stage.render({ ...article, pages: view }, [whole], index, options.labels);
    if (!element) { giveBackPlaces(); todo.delete(page.id); index += 1; continue; }
    const caret = places.find((place) => blocks.some((block) => block.id === place.blockId));
    const overflows = pageOverflowPx(element) > 1 || (caret !== undefined && runsOver(element));
    const tooMany = blocks.length > LIMITS.blocksPerPage;
    if (overflows && options.floatFrames) {
      const passed = floatEmptyFrame(whole, element, floated);
      if (passed && !follows) { pages[index] = passed; changed = true; continue; }
    }
    const following: TextFollowing = { places, restId: (blockId) => parts.get(blockId)?.shift() ?? uid() };
    let division = overflows ? divide(whole, element, following) : "fits";
    if (tooMany && (division === "fits" || (division && division.keep.length > LIMITS.blocksPerPage))) {
      division = { keep: blocks.slice(0, LIMITS.blocksPerPage), carry: blocks.slice(LIMITS.blocksPerPage) };
    }
    // A block taller than the page stays alone on it; what follows it goes on.
    if (!division && blocks.length > 1) { unresolved.push(index); division = { keep: blocks.slice(0, 1), carry: blocks.slice(1) }; }
    if (!division) { unresolved.push(index); giveBackPlaces(); todo.delete(page.id); index += 1; continue; }

    if (division === "fits") {
      if (!sameBlocks(blocks, page.blocks)) { pages[index] = whole; changed = true; }
      if (!follows) { todo.delete(page.id); index += 1; continue; }
      const left = next.flow ? [] : next.blocks.slice(1);
      if (left.length) { pages[index + 1] = { ...next, blocks: left }; todo.add(next.id); } else { pages.splice(index + 1, 1); todo.delete(next.id); }
      changed = true;
      if (left.length || !continuesPage(pages, index + 1)) { todo.delete(page.id); index += 1; }
      continue;
    }
    const { keep, carry } = division;
    todo.delete(page.id);
    if (follows) {
      const after = next.flow ? carry : [...carry, ...next.blocks.slice(1)];
      const stays = sameBlocks(keep, page.blocks);
      const nextStays = sameBlocks(after, next.blocks);
      if (!stays) { pages[index] = { ...page, blocks: keep }; changed = true; }
      if (!nextStays) { pages[index + 1] = { ...next, blocks: after }; todo.add(next.id); changed = true; }
    } else if (pages.length >= LIMITS.pages) {
      unresolved.push(index);
      giveBackPlaces();
    } else {
      const added: ArticlePage = { ...newPage(carry), flow: true, ...(page.indent ? { indent: true as const } : {}) };
      pages[index] = { ...page, blocks: keep };
      pages.splice(index + 1, 0, added);
      todo.add(added.id);
      changed = true;
    }
    index += 1;
  }
  return { pages, changed, unresolved: [...new Set(unresolved)], pending: pages.slice(index).filter((page) => todo.has(page.id)).map((page) => page.id) };
}
/** Whether anything, an empty line included, runs past the bottom margin. */
function runsOver(element: HTMLElement) {
  const content = element.querySelector<HTMLElement>(".ap-content");
  return Boolean(content) && Array.from(content!.querySelectorAll<HTMLElement>(":scope > .ap-block")).some((block) => block.offsetTop + block.offsetHeight > content!.clientHeight + 0.5);
}

/** Lays out an article from `startPage` onwards (see arrangePages), once its fonts and pictures are there. */
export async function flowOverflow(article: CatalogueArticle, options: { startPage?: number; labels?: StageLabels; places?: TextPlace[]; floatFrames?: boolean } = {}): Promise<FlowResult> {
  await prepareArticle(article);
  const stage = new PageStage({ placeholders: true });
  try {
    const start = Math.max(0, options.startPage ?? 0);
    const result = arrangePages(stage, article, { ...options, pages: article.pages.slice(start).map((page) => page.id) });
    const tailed = isStudyArticle(article) && compactNotesTail(article, result.pages, stage, options.labels);
    return { pages: result.pages, changed: result.changed || tailed, unresolved: result.unresolved };
  } finally {
    stage.destroy();
  }
}

/**
 * One page is the preferred format of a lesson document: when it would need a second page,
 * try the Compact setting (and, for a sheet in one of the looks, the tightest one) and
 * keep it only if everything then fits on one page.
 */
export async function fitOnePage(article: CatalogueArticle): Promise<{ article: CatalogueArticle; compacted: boolean }> {
  const withDensity = (density: SheetDensity | undefined): CatalogueArticle => ({ ...article, pages: article.pages.map((page) => ({
    ...page, blocks: page.blocks.map((block) => {
      if (block.type !== "details" || block.density === density) return block;
      const { density: _previous, ...rest } = block;
      return density ? { ...rest, density } : rest;
    }),
  })) });
  const lay = async (candidate: CatalogueArticle) => {
    const result = await flowOverflow(candidate, { floatFrames: true }).catch(() => null);
    return { ...candidate, pages: result?.changed ? result.pages : candidate.pages };
  };
  const normal = await lay(withDensity(undefined));
  const hasDetails = article.pages.some((page) => page.blocks.some((block) => block.type === "details"));
  if (normal.pages.length <= 1 || !hasDetails) return { article: normal, compacted: false };
  for (const density of sheetLook(article) ? ["compact", "tight"] as const : ["compact"] as const) {
    const denser = await lay(withDensity(density));
    if (denser.pages.length === 1) return { article: denser, compacted: true };
  }
  return { article: normal, compacted: false };
}

// ---------------------------------------------------------------------------
// Study documents (Didactica): no last page holding only a few ruled lines
// ---------------------------------------------------------------------------
const MIN_NOTE_LINES = 3;
/** A last page made only of writing space: section headings, ruled lines, spaces and empty text. */
function isNotesTail(page: ArticlePage) {
  return page.blocks.some((block) => block.type === "divider" && block.style === "lines")
    && page.blocks.every((block) => (block.type === "heading" && block.level !== "opening")
      || (block.type === "divider" && (block.style === "lines" || block.style === "space"))
      || (block.type === "text" && !block.content.trim()));
}
function withLines(blocks: Block[], lines: number): Block[] {
  return blocks.map((block) => (block.type === "divider" && block.style === "lines" ? { ...block, lines } as DividerBlock : block));
}
/**
 * One page is the preferred format of a study sheet. When the last page holds only the
 * notes space, it goes back onto the page before with as many lines as fit there (at
 * least three). On the last page the notes then extend to the foot of the page (CSS),
 * so they never leave a page almost empty. Returns whether the pages changed.
 */
export function compactNotesTail(article: CatalogueArticle, pages: ArticlePage[], stage: PageStage, labels?: StageLabels): boolean {
  const last = pages.length - 1;
  if (last < 1 || isCoverPage(pages[last - 1])) return false;
  const tail = pages[last].blocks;
  // A one-page sheet: space for later that is still empty never makes a page of its own.
  const emptySpace = sheetLook(article) !== null && tail.every((block) => (block.type === "heading" && block.level === "section")
    || (block.type === "text" && !block.callout && isBlankText(block.content)));
  if (!emptySpace && !isNotesTail(pages[last])) return false;
  const fits = (index: number, blocks: Block[]) => {
    const page = { ...pages[index], blocks };
    // Rendered as the last page, which it becomes.
    const [element] = stage.render({ ...article, pages: [...pages.slice(0, index), page] }, [page], index, labels);
    return Boolean(element) && pageOverflowPx(element) <= 1;
  };
  if (emptySpace) {
    const merged = [...pages[last - 1].blocks, ...tail];
    if (merged.length > LIMITS.blocksPerPage || !fits(last - 1, merged)) return false;
    pages[last - 1] = { ...pages[last - 1], blocks: merged };
    pages.splice(last, 1);
    return true;
  }
  const current = Math.max(...tail.map((block) => (block.type === "divider" && block.style === "lines" ? block.lines ?? LINES_RANGE.default : 0)));
  for (let lines = current; lines >= MIN_NOTE_LINES; lines -= 1) {
    const merged = [...pages[last - 1].blocks, ...withLines(tail, lines)];
    if (merged.length <= LIMITS.blocksPerPage && fits(last - 1, merged)) {
      pages[last - 1] = { ...pages[last - 1], blocks: merged };
      pages.splice(last, 1);
      return true;
    }
  }
  return false;
}
