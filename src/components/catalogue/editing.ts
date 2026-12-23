import { editorToMarkdown, markdownToEditorHtml } from "../../lib/noteFormat";
import type { TextPlace } from "../../lib/catalogue/textFlow";

/**
 * Small caret and clipboard helpers for the Article Designer's text fields, so that
 * moving, inserting and pasting behave as they do in an ordinary document editor.
 * None of them changes how an article is stored.
 */

/** The editable fields of the designer's pages, in reading order. */
export function liveFields(root: ParentNode | null | undefined): HTMLElement[] {
  return root ? Array.from(root.querySelectorAll<HTMLElement>(".ct-live-page .ap-editable")) : [];
}

/**
 * A rich field holding nothing at all: no text, no more than one empty line, and no
 * structure (a fresh list item, for instance, is not empty: Backspace there belongs to
 * the list, not to the block).
 */
export function isBlankField(field: HTMLElement) {
  return !(field.textContent ?? "").length && !field.querySelector("ul, ol, li, h2, h3, h4, blockquote, hr, table")
    && field.querySelectorAll("p, div").length <= 1;
}

/** The caret's rectangle on screen, also on an empty line. */
export function caretRect(): DOMRect | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const rects = range.getClientRects();
  if (rects.length) return rects[rects.length - 1];
  const node = range.startContainer;
  const child = node instanceof Element ? node.childNodes[range.startOffset] : null;
  const element = child instanceof Element ? child : node instanceof Element ? node : node.parentElement;
  const rect = element?.getBoundingClientRect();
  return rect && rect.height ? rect : null;
}

/** True when the caret is on the field's first line (direction -1) or last line (direction 1). */
export function caretOnEdgeLine(field: HTMLElement, direction: -1 | 1) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed || !field.contains(selection.anchorNode)) return false;
  const caret = caretRect();
  if (!caret) return true;
  const box = field.getBoundingClientRect();
  const tolerance = caret.height * 0.9;
  return direction < 0 ? caret.top - box.top < tolerance : box.bottom - caret.bottom < tolerance;
}

function edgeLeaf(field: HTMLElement, atEnd: boolean): Element | null {
  let element = atEnd ? field.lastElementChild : field.firstElementChild;
  while (element && /^(UL|OL|BLOCKQUOTE)$/.test(element.tagName)) element = atEnd ? element.lastElementChild : element.firstElementChild;
  if (element?.tagName === "LI") {
    const nested = Array.from(element.children).filter((child) => /^(UL|OL)$/.test(child.tagName));
    if (atEnd && nested.length) return edgeLeaf(nested[nested.length - 1] as HTMLElement, true) ?? element;
  }
  return element;
}

/** True when the caret stands before the first (-1) or after the last (1) character of the field. */
export function caretAtEdge(field: HTMLElement, direction: -1 | 1) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed || !field.contains(selection.anchorNode)) return false;
  const caret = selection.getRangeAt(0);
  const rest = document.createRange();
  rest.selectNodeContents(field);
  if (direction < 0) rest.setEnd(caret.startContainer, caret.startOffset); else rest.setStart(caret.endContainer, caret.endOffset);
  // Empty lines hold no characters, so the lines between are counted as well.
  const held = rest.cloneContents();
  return !rest.toString().length && !held.querySelector("img, table, hr") && Array.from(held.childNodes).filter((node) => node instanceof Element && /^(P|DIV|UL|OL|H[2-4]|BLOCKQUOTE)$/.test(node.tagName)).length <= 1;
}

function setCaret(node: Node, offset: number) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Puts the caret at the very start or end of a field (an empty last line counts as its end). */
export function placeCaret(field: HTMLElement, atEnd: boolean) {
  const leaf = edgeLeaf(field, atEnd);
  if (leaf && !(leaf.textContent ?? "").length) { setCaret(leaf, 0); return; }
  const walker = document.createTreeWalker(leaf ?? field, NodeFilter.SHOW_TEXT);
  let target: Node | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) { target = node; if (!atEnd) break; }
  if (target) setCaret(target, atEnd ? target.textContent?.length ?? 0 : 0);
  else setCaret(leaf ?? field, 0);
}

/** Number of characters before the caret inside the field (block boundaries count nothing). */
export function caretOffset(field: HTMLElement): number | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!field.contains(range.endContainer)) return null;
  const before = document.createRange();
  before.selectNodeContents(field);
  before.setEnd(range.endContainer, range.endOffset);
  return before.toString().length;
}

export function placeCaretAtOffset(field: HTMLElement, offset: number) {
  const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (remaining <= length) { setCaret(node, remaining); return; }
    remaining -= length;
  }
  placeCaret(field, true);
}

/**
 * Focuses a neighbouring field when the caret leaves a field with the arrow keys.
 * The caret keeps its horizontal position where it can, as in a text editor.
 */
export function enterField(field: HTMLElement, direction: -1 | 1, x: number | null) {
  field.focus();
  if (x !== null) {
    const box = field.getBoundingClientRect();
    const y = direction > 0 ? box.top + Math.min(6, box.height / 2) : box.bottom - Math.min(6, box.height / 2);
    const doc = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    const position = doc.caretPositionFromPoint?.(x, y);
    if (position && field.contains(position.offsetNode)) { setCaret(position.offsetNode, position.offset); return; }
    const range = !position ? doc.caretRangeFromPoint?.(x, y) : null;
    if (range && field.contains(range.startContainer)) { setCaret(range.startContainer, range.startOffset); return; }
  }
  placeCaret(field, direction < 0);
}

/**
 * Keys inside a table, as in a list: Tab goes to the next cell and, after the last one,
 * starts a new row; Enter starts a new row below, or leaves the table from an empty last
 * row; Backspace removes an empty row. In a vocabulary table (the "study" tables of lesson
 * documents) Tab skips the heading row. Returns true when the key was used.
 */
export function tableKey(event: KeyboardEvent, field: HTMLElement): boolean {
  if (!["Tab", "Enter", "Backspace"].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey) return false;
  const selection = window.getSelection();
  const anchor = selection?.anchorNode;
  const cell = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest<HTMLTableCellElement>("td, th");
  const row = cell?.closest("tr");
  const table = cell?.closest<HTMLTableElement>("table");
  const body = table?.tBodies[0];
  if (!selection || !cell || !row || !table || !body || !field.contains(table)) return false;
  const blank = (item: HTMLTableRowElement) => !(item.textContent ?? "").trim();
  const enter = (target: HTMLElement | null | undefined) => { if (target) placeCaret(target, true); };
  const addRow = (after: HTMLTableRowElement | null) => {
    const made = document.createElement("tr");
    for (let index = 0; index < row.cells.length; index += 1) made.append(document.createElement("td"));
    for (const item of Array.from(made.cells)) item.append(document.createElement("br"));
    if (after) after.after(made); else body.prepend(made);
    return made;
  };
  if (event.key === "Tab") {
    const cells = Array.from((table.dataset.tableStyle === "study" ? body : table).querySelectorAll<HTMLElement>("th, td"));
    const at = cells.indexOf(cell) + (event.shiftKey ? -1 : 1);
    if (at < 0) return false;
    if (at < cells.length) { enter(cells[at]); return true; }
    if (blank(row)) return false;
    enter(addRow(row).cells[0]);
    return true;
  }
  if (event.shiftKey || !selection.isCollapsed) return false;
  if (event.key === "Enter") {
    const last = row === body.rows[body.rows.length - 1];
    if (blank(row) && last) {
      let next = table.nextElementSibling;
      if (!next) { next = document.createElement("p"); next.append(document.createElement("br")); table.after(next); }
      if (body.rows.length > 1) row.remove();
      enter(next as HTMLElement);
      return true;
    }
    enter(addRow(row.parentElement === body ? row : null).cells[0]);
    return true;
  }
  if (!blank(row) || row.parentElement !== body || body.rows.length < 2) return false;
  const neighbour = (row.previousElementSibling ?? row.nextElementSibling) as HTMLTableRowElement;
  const target = row.previousElementSibling ? neighbour.cells[neighbour.cells.length - 1] : neighbour.cells[0];
  row.remove();
  enter(target);
  return true;
}

/**
 * Where a block chosen at the caret goes in a text field. The text is divided between
 * whole lines (a sentence is never cut): "at" puts the new block where the caret's line
 * is (the slash menu is opened at the start of a line), "below" just under that line.
 * The caret's line is dropped when it is empty: it was only made to hold the new block.
 */
/** `fresh`: the caret was on an empty line, made to hold the new block. */
export type CaretSplit = { blockId: string; before: string; after: string; fresh?: boolean };
export function splitAtCaret(field: HTMLElement, blockId: string, mode: "at" | "below"): CaretSplit | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!field.contains(range.startContainer)) return null;
  const children = Array.from(field.childNodes);
  let line: Node | null = range.startContainer === field ? children[Math.min(range.startOffset, children.length - 1)] ?? null : range.startContainer;
  while (line && line.parentNode !== field) line = line.parentNode;
  const markdown = (nodes: ChildNode[]) => {
    const holder = document.createElement("div");
    for (const node of nodes) holder.append(node.cloneNode(true));
    return editorToMarkdown(holder, true);
  };
  if (!line) return { blockId, before: markdown(children), after: "" };
  const index = children.indexOf(line as ChildNode);
  const empty = !(line.textContent ?? "").trim() && !(line instanceof Element && line.querySelector("hr, table, img"));
  const prefix = document.createRange();
  prefix.selectNodeContents(line);
  prefix.setEnd(range.startContainer, range.startOffset);
  let cutBefore = index + 1;
  let cutAfter = index + 1;
  if (empty) { cutBefore = index; cutAfter = index + 1; }
  else if (mode === "at" && !prefix.toString().trim()) { cutBefore = index; cutAfter = index; }
  return { blockId, before: markdown(children.slice(0, cutBefore)), after: markdown(children.slice(cutAfter)), ...(empty ? { fresh: true } : {}) };
}

/**
 * The paragraphs that hold the caret or the selection, with the text before and after them.
 * A list, a table or a quotation inside the text counts as one paragraph per line of it.
 */
export function splitAroundSelection(field: HTMLElement): { before: string; lines: string; after: string } | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!field.contains(range.startContainer) || !field.contains(range.endContainer)) return null;
  const mark = (node: Node, offset: number) => {
    const line = (node instanceof Element ? (node.childNodes[offset] instanceof Element ? node.childNodes[offset] as Element : node) : node.parentElement)?.closest("p, li, h2, h3, h4, td, th");
    return line && field.contains(line) ? line : null;
  };
  const copy = field.cloneNode(true) as HTMLElement;
  const all = Array.from(field.querySelectorAll("p, li, h2, h3, h4, td, th"));
  const twins = Array.from(copy.querySelectorAll("p, li, h2, h3, h4, td, th"));
  const from = mark(range.startContainer, range.startOffset);
  const to = mark(range.endContainer, range.endOffset) ?? from;
  if (!from || !to || from.closest("table") || to.closest("table")) return null;
  const sign = "\uE002";
  twins[all.indexOf(from)].prepend(sign);
  const lines = editorToMarkdown(copy, true).split("\n");
  const first = lines.findIndex((line) => line.includes(sign));
  if (first < 0) return null;
  twins[all.indexOf(from)].firstChild?.remove();
  twins[all.indexOf(to)].prepend(sign);
  const last = editorToMarkdown(copy, true).split("\n").findIndex((line) => line.includes(sign));
  const plain = lines.map((line) => line.replace(sign, ""));
  return { before: plain.slice(0, first).join("\n"), lines: plain.slice(first, Math.max(first, last) + 1).join("\n"), after: plain.slice(Math.max(first, last) + 1).join("\n") };
}

// ---------------------------------------------------------------------------
// Undo steps while typing
// ---------------------------------------------------------------------------
/** Longest stretch of typing taken back by one Undo; it then ends at the next word. */
const STEP_MS = 5000;
const PAUSE_MS = 1600;
const SENTENCE_END = /(?:[.!?…:;]["'”“»«)\]]*\s+|[。！？；]["”」』）]*)$/u;

/** The last characters before the caret on its own line ("" at the start of a line). */
function beforeCaret(field: HTMLElement) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !field.contains(selection.anchorNode)) return "";
  const range = selection.getRangeAt(0);
  const start = range.startContainer;
  if (start instanceof Text && range.startOffset > 6) return start.data.slice(range.startOffset - 6, range.startOffset);
  const line = (start instanceof Element ? start : start.parentElement)?.closest("p, li, h2, h3, h4, td, th, blockquote, div") ?? field;
  const prefix = range.cloneRange();
  prefix.selectNodeContents(field.contains(line) ? line : field);
  prefix.setEnd(range.startContainer, range.startOffset);
  return prefix.toString().slice(-6);
}

/**
 * Divides typing into undo steps the way a document editor does: a step ends with a
 * sentence, with a line, when typing turns into deleting, after a pause, when the caret
 * is moved, and otherwise after a few seconds, always between two words.
 */
export class TypingSteps {
  private started = 0;
  private last = 0;
  private kind = "";
  /** Asked just before the field changes: does this change begin a new step? */
  begins(inputType: string, data: string | null, field: HTMLElement): boolean {
    const now = Date.now();
    const kind = inputType.startsWith("delete") ? "delete" : "insert";
    const before = beforeCaret(field);
    const fresh = !this.started || kind !== this.kind || now - this.last > PAUSE_MS
      || (kind === "insert" ? !before || (SENTENCE_END.test(before) && !/^\s/.test(data ?? "")) || (now - this.started > STEP_MS && /\s$/.test(before))
        : now - this.started > STEP_MS);
    if (fresh) this.started = now;
    this.last = now;
    this.kind = kind;
    return fresh;
  }
  /** The caret moved, or something else than typing changed the field. */
  end() { this.started = 0; }
}

/** Where the caret belongs after a text was replaced by an earlier or later version of itself. */
export function caretAfterChange(before: string, after: string, offset: number): number {
  if (before === after) return offset;
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return after.length - end;
}

// ---------------------------------------------------------------------------
// Pasting formatted text
// ---------------------------------------------------------------------------
const CONTAINERS = /^(SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|NAV|FIGURE|FIGCAPTION|DL|DT|DD|ADDRESS|CENTER|FORM|FIELDSET|DETAILS|SUMMARY)$/;
const BLOCKISH = /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|THEAD|TBODY|TFOOT|TR|TD|TH|HR|BR)$/;

/**
 * Converts the HTML flavour of the clipboard (a web page, Word, Google Docs, another
 * article) into the article's own text format: paragraphs, headings, lists, quotations,
 * tables, bold and italic. Everything else is left behind; nothing is inserted as HTML
 * from the clipboard. The document is parsed inertly (no scripts, no image loads).
 */
export function pastedHtmlToMarkdown(html: string): string | null {
  if (!html.trim()) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const body = doc.body;
  if (!body) return null;
  body.querySelectorAll("script, style, meta, link, title, template, iframe, object, embed, svg, math, img, video, audio, picture, source, canvas, noscript, button, input, select, textarea").forEach((node) => node.remove());
  for (const element of Array.from(body.querySelectorAll<HTMLElement>("[style]"))) {
    const style = element.getAttribute("style") ?? "";
    // A copy from a rendered page repeats the computed style of every run (inherited italics
    // of an introduction, the weight of a heading font): only explicit emphasis counts.
    if (/orphans\s*:|-webkit-text-stroke|font-variant-ligatures\s*:/i.test(style)) { element.style.fontWeight = ""; element.style.fontStyle = ""; }
    element.style.textDecoration = ""; element.style.textDecorationLine = "";
  }
  // Google Docs wraps a whole copy in <b style="font-weight:normal">; that is not bold.
  for (const element of Array.from(body.querySelectorAll<HTMLElement>("b, strong"))) {
    const weight = element.style.fontWeight;
    if (weight && (weight === "normal" || Number(weight) < 600)) element.replaceWith(...Array.from(element.childNodes));
  }
  for (const element of Array.from(body.querySelectorAll("u, ins, font, a, abbr"))) element.replaceWith(...Array.from(element.childNodes));
  for (const element of Array.from(body.querySelectorAll("h5, h6"))) {
    const heading = doc.createElement("h4");
    heading.append(...Array.from(element.childNodes));
    element.replaceWith(heading);
  }
  for (const element of Array.from(body.querySelectorAll("*")).reverse()) {
    if (!CONTAINERS.test(element.tagName)) continue;
    const div = doc.createElement("div");
    div.append(...Array.from(element.childNodes));
    element.replaceWith(div);
  }
  // Collapse source formatting whitespace the way the page displayed it.
  const texts: Text[] = [];
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node as Text);
  for (const node of texts) {
    if (node.parentElement?.closest("pre")) continue;
    node.data = node.data.replace(/[\t\n\r\f ]+/g, " ");
    const blockNeighbour = (sibling: Node | null) => !sibling || (sibling instanceof Element && BLOCKISH.test(sibling.tagName));
    if (node.data === " " && (blockNeighbour(node.previousSibling) || blockNeighbour(node.nextSibling))) node.remove();
  }
  for (const block of Array.from(body.querySelectorAll("p, div, h1, h2, h3, h4, li, blockquote, td, th"))) {
    const inner = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const first = inner.nextNode() as Text | null;
    if (first && !first.parentElement?.closest("pre")) first.data = first.data.replace(/^ +/, "");
    let last: Text | null = first;
    for (let node = inner.nextNode(); node; node = inner.nextNode()) last = node as Text;
    if (last && !last.parentElement?.closest("pre")) last.data = last.data.replace(/ +$/, "");
  }
  const markdown = editorToMarkdown(body, true).replace(/^\n+|\n+$/g, "");
  return markdown.trim() ? markdown : null;
}

/** Keeps a field's content and selection as they are now; the returned function puts them back. */
export function rememberField(field: HTMLElement): () => void {
  const path = (node: Node) => {
    const steps: number[] = [];
    for (let current: Node = node; current !== field && current.parentNode; current = current.parentNode) {
      steps.unshift(Array.prototype.indexOf.call(current.parentNode.childNodes, current));
    }
    return steps;
  };
  const selection = window.getSelection();
  const range = selection?.rangeCount && field.contains(selection.getRangeAt(0).commonAncestorContainer) ? selection.getRangeAt(0) : null;
  const start = range ? { path: path(range.startContainer), offset: range.startOffset } : null;
  const end = range ? { path: path(range.endContainer), offset: range.endOffset } : null;
  const nodes = Array.from(field.childNodes).map((node) => node.cloneNode(true));
  return () => {
    field.replaceChildren(...nodes);
    if (!start || !end) return;
    const find = (steps: number[]) => steps.reduce<Node | null>((node, index) => node?.childNodes[index] ?? null, field);
    const from = find(start.path);
    const to = find(end.path);
    if (!from || !to) return;
    const back = document.createRange();
    back.setStart(from, start.offset);
    back.setEnd(to, end.offset);
    const current = window.getSelection();
    current?.removeAllRanges();
    current?.addRange(back);
  };
}

// ---------------------------------------------------------------------------
// The caret while pages are laid out again
// ---------------------------------------------------------------------------
const MARK = "\uE000";
const LINES = "p, li, h2, h3, h4, td, th";
type LinePlace = { line: number; offset: number };
export type CaretState = {
  blockId: string; label: string; field: HTMLElement; rich: boolean;
  /** The selection, start and end, as line and character on the screen… */
  lines: [LinePlace, LinePlace];
  /** …and, for the text of a text block, as positions in the stored text. */
  places: [TextPlace, TextPlace] | null;
};

function linePlace(field: HTMLElement, node: Node, offset: number): LinePlace {
  const lines = Array.from(field.querySelectorAll(LINES));
  // Behind the last line of the field, as after "select all".
  if (node === field && lines.length && offset >= field.childNodes.length) return { line: lines.length - 1, offset: (lines[lines.length - 1].textContent ?? "").length };
  const child = node instanceof Element ? node.childNodes[Math.min(offset, node.childNodes.length - 1)] : null;
  const from = child instanceof Element ? child : node instanceof Element ? node : node.parentElement;
  const own = from?.closest(LINES);
  const element = own && field.contains(own) ? own : null;
  const before = document.createRange();
  before.selectNodeContents(element ?? field);
  try { before.setEnd(node, offset); } catch { before.collapse(true); }
  return { line: element ? lines.indexOf(element) : -1, offset: element && !element.contains(node) ? 0 : before.toString().length };
}
function resolvePlace(field: HTMLElement, place: LinePlace): { node: Node; offset: number } {
  const element = field.querySelectorAll(LINES)[place.line] ?? field;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let left = place.offset;
  let last: Text | null = null;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (left <= node.data.length) return { node, offset: left };
    left -= node.data.length;
    last = node;
  }
  return last ? { node: last, offset: last.data.length } : { node: element, offset: 0 };
}

/** The position in the stored text of a place in a rich field that shows exactly this text. */
function storedOffset(field: HTMLElement, place: LinePlace, content: string): number {
  const copy = field.cloneNode(true) as HTMLElement;
  const { node, offset } = resolvePlace(copy, place);
  if (node instanceof Text) node.insertData(offset, MARK); else node.insertBefore(document.createTextNode(MARK), node.firstChild);
  const marked = editorToMarkdown(copy, true);
  const before = marked.slice(0, Math.max(0, marked.indexOf(MARK)));
  let same = 0;
  while (same < before.length && before[same] === content[same]) same += 1;
  // At the edge of a bold or coloured run the signs stand a little differently: count the letters.
  let at = same;
  for (const char of before.slice(same)) {
    const found = content.indexOf(char, at);
    if (found >= 0 && found - at < 12) at = found + 1;
  }
  return at;
}
export function offsetInText(field: HTMLElement, node: Node, offset: number, content: string): number {
  return storedOffset(field, linePlace(field, node, offset), content);
}
/** The opposite: where on the screen a position in the stored text is. */
function shownPlace(content: string, offset: number): LinePlace {
  const holder = document.createElement("div");
  holder.innerHTML = markdownToEditorHtml(content.slice(0, offset) + MARK + content.slice(offset), true);
  const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const at = node.data.indexOf(MARK);
    if (at >= 0) return linePlace(holder, node, at);
  }
  return { line: -1, offset: 0 };
}

/** The caret (or selection) in the designer's pages; null when it is elsewhere. */
export function captureCaret(root: HTMLElement | null, contentOf: (blockId: string) => string | null): CaretState | null {
  const field = document.activeElement;
  const selection = window.getSelection();
  if (!root || !(field instanceof HTMLElement) || !root.contains(field) || !field.matches(".ct-live-page .ap-editable") || !selection?.rangeCount) return null;
  const blockId = field.closest<HTMLElement>("[data-block-id]")?.dataset.blockId;
  const range = selection.getRangeAt(0);
  if (!blockId || !field.contains(range.startContainer) || !field.contains(range.endContainer)) return null;
  const start = linePlace(field, range.startContainer, range.startOffset);
  const end = range.collapsed ? { ...start } : linePlace(field, range.endContainer, range.endOffset);
  const content = field.matches(".ap-text > .ap-text-body") ? contentOf(blockId) : null;
  const places: CaretState["places"] = content === null ? null
    : [{ blockId, offset: storedOffset(field, start, content) }, { blockId, offset: range.collapsed ? storedOffset(field, start, content) : storedOffset(field, end, content) }];
  return { blockId, label: field.getAttribute("aria-label") ?? "", field, rich: field.getAttribute("contenteditable") === "true", lines: [start, end], places };
}

/** Puts the caret back after the pages were laid out again, wherever its words are now. */
export function restoreCaret(root: HTMLElement | null, caret: CaretState, contentOf: (blockId: string) => string | null): HTMLElement | null {
  const [start, end] = caret.places ?? [null, null];
  const blockId = end?.blockId ?? caret.blockId;
  const moved = caret.places !== null;
  if (!moved && caret.field.isConnected && document.activeElement === caret.field) return caret.field;
  const field = Array.from(root?.querySelectorAll<HTMLElement>(`.ct-live-page [data-block-id="${blockId}"] .ap-editable`) ?? [])
    .find((item) => (item.getAttribute("aria-label") ?? "") === caret.label);
  if (!field) return null;
  const content = moved ? contentOf(blockId) ?? "" : "";
  const to = end ? shownPlace(content, end.offset) : caret.lines[1];
  // A selection that is now on two pages keeps only its end.
  const from = start && start.blockId === blockId ? shownPlace(content, start.offset) : end ? to : caret.lines[0];
  if (document.activeElement !== field) field.focus({ preventScroll: true });
  const a = resolvePlace(field, from);
  const b = resolvePlace(field, to);
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return field;
}

/** Inserts article text (Markdown) at the caret of a rich field, as one paste. */
export function insertMarkdown(markdown: string) {
  const holder = document.createElement("div");
  holder.innerHTML = markdownToEditorHtml(markdown, true);
  const only = holder.firstElementChild;
  // A single paragraph goes into the current line rather than starting a new one.
  const html = holder.children.length === 1 && only?.tagName === "P" ? only.innerHTML : holder.innerHTML;
  document.execCommand("insertHTML", false, html);
}
