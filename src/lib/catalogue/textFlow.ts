import { LIST_SEPARATOR, isDateLine, inlineEdges, inlineRuns, parseInline, protectLine, unprotectLine, type Inline } from "../noteFormat";
import {
  LIMITS, continuesPage, continuesText, findBlock, insertBlock, insertPage, removeBlock, withPageFlow, type ArticlePage, type Block, type TextBlock,
} from "./model";

/**
 * Dividing one text over two pages, and joining it again. The two are exact opposites:
 * joining what was divided gives back the same text, character for character. That is what
 * lets text move forward and back between pages without losing or doubling anything.
 *
 * A place in a text is its position in the stored text (`offset`), so the caret can be
 * followed through every step.
 */
export type TextPlace = { blockId: string; offset: number };

const LIST_ITEM = /^[ \t]*(?:[-*•]|\d+[.)])[ \t]/;
/** What stands before a line's own words: quotation marks, the number or dot of a list item, a heading's signs. */
export function linePrefix(line: string): { kind: "text" | "list" | "quote" | "heading" | "table"; length: number } {
  if (/^\s*\|/.test(line)) return { kind: "table", length: 0 };
  const quote = /^(?:>[ \t]?)+/.exec(line);
  if (quote) return { kind: "quote", length: quote[0].length + (LIST_ITEM.exec(line.slice(quote[0].length))?.[0].length ?? 0) };
  const item = isDateLine(line) ? null : LIST_ITEM.exec(line);
  if (item) return { kind: "list", length: item[0].length };
  const heading = /^#{1,3}[ \t]+/.exec(line);
  return heading ? { kind: "heading", length: heading[0].length } : { kind: "text", length: 0 };
}

/** Joins two pieces of one line; formatting that was closed and opened again at the division is one again. */
export function joinInline(left: string, between: string, right: string): string {
  if (!left || !right) return left + between + right;
  const last = parseInline(left).pop();
  const first = parseInline(right)[0];
  const a = last && inlineEdges(last);
  const b = first && inlineEdges(first);
  if (a && b && a.open === b.open && left.endsWith(a.source) && right.startsWith(b.source)) {
    return `${left.slice(0, -a.source.length)}${a.open}${joinInline(innerOf(last), between, innerOf(first))}${a.close}${right.slice(b.source.length)}`;
  }
  return left + between + right;
}
const innerOf = (part: Inline) => (part.type === "link" ? "" : part.text);

/** Divides a line at a position; formatting that is open there is closed and opened again. */
export function divideInline(source: string, at: number): [string, string] {
  let left = "";
  let right = "";
  let seen = 0;
  for (const { part, raw } of inlineRuns(source)) {
    const inside = at - seen;
    seen += raw.length;
    if (inside >= raw.length) { left += raw; continue; }
    if (inside <= 0) { right += raw; continue; }
    if (part.type === "text") { left += raw.slice(0, inside); right += raw.slice(inside); continue; }
    const edges = inlineEdges(part);
    const open = edges?.open.length ?? 0;
    // A link is never divided.
    if (!edges || inside <= open) { right += raw; continue; }
    const [a, b] = divideInline(innerOf(part), inside - open);
    const words = a.trimEnd();
    left += `${words ? `${edges.open}${words}${edges.close}` : ""}${a.slice(words.length)}`;
    right += b ? `${edges.open}${b}${edges.close}` : "";
  }
  return [left, right];
}

export const TABLE_ROW = /^\s*\|/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-{3,}/;
export const TABLE_STYLE = /^\{table:(plain|striped|study)\}\s*$/;
/**
 * How many lines at the start of `next` only repeat the heading of the table that `previous`
 * ends with. `known`: the text was divided inside that table, so its heading was repeated.
 */
function repeatedHeader(previous: string[], next: string[], known: boolean): number {
  if (!TABLE_ROW.test(previous[previous.length - 1] ?? "")) return 0;
  const start = TABLE_STYLE.test(next[0] ?? "") ? 1 : 0;
  if (!TABLE_ROW.test(next[start] ?? "") || !TABLE_DIVIDER.test(next[start + 1] ?? "")) return 0;
  if (known) return start + 2;
  for (let index = previous.length - 2; index >= 0 && TABLE_ROW.test(previous[index]); index -= 1) {
    if (TABLE_DIVIDER.test(previous[index + 1])) return previous[index].trim() === next[start].trim() ? start + 2 : 0;
  }
  return 0;
}

type Continuation = Pick<TextBlock, "content" | "continued" | "seam">;
/** The text and its continuation as one text again. */
export function joinContent(previous: string, next: Continuation): string {
  // Divided by an earlier version, which did not keep what stood at the division.
  const kept = next.seam !== undefined;
  const before = kept ? previous : previous.trimEnd();
  const after = kept ? next.content : next.content.trimStart();
  if (next.continued === true) {
    const lines = after.split("\n");
    const cut = before.lastIndexOf("\n") + 1;
    const last = before.slice(cut);
    const a = linePrefix(last);
    const b = linePrefix(lines[0]);
    const words = b.length ? lines[0].slice(b.length) : unprotectLine(lines[0]);
    // The line it continued is no longer a line of the same kind: nothing is glued together.
    if (a.kind === b.kind && a.kind !== "table") {
      const body = last.slice(a.length);
      const between = body.trim() && words ? next.seam ?? " " : "";
      const joined = last.slice(0, a.length) + joinInline(a.length ? body : unprotectLine(body), between, words);
      return [before.slice(0, cut) + (a.length ? joined : protectLine(joined)), ...lines.slice(1)].join("\n");
    }
    return `${before}\n${after}`;
  }
  const lines = after.split("\n");
  const seam = next.seam && next.seam.includes("\n") ? next.seam : "\n";
  const above = before.split("\n");
  // An empty seam says that a table goes on; without a seam (an earlier version) its heading tells.
  const own = next.seam ? lines : lines.slice(repeatedHeader(above, lines, kept));
  // Two numbered lists that met at the division stay two lists.
  const end = /^(\d+)[.)][ \t]/.exec(above[above.length - 1]);
  const start = /^(\d+)[.)][ \t]/.exec(own[0] ?? "");
  const apart = end && start && seam === "\n" && Number(start[1]) !== Number(end[1]) + 1 ? `${LIST_SEPARATOR}\n` : "";
  return `${before}${seam}${apart}${own.join("\n")}`;
}

/** Joins a text block and its continuation, and carries the places in them along. */
export function joinText(previous: TextBlock, next: TextBlock, places: TextPlace[] = []): TextBlock {
  const content = joinContent(previous.content, next);
  for (const place of places) {
    if (place.blockId === next.id) {
      place.blockId = previous.id;
      place.offset = Math.max(0, content.length - (next.content.length - place.offset));
    }
  }
  return { ...previous, content };
}

/** Joins neighbouring parts of a divided text within one page. `parts` notes the ids that were joined in. */
export function mergeFragments(blocks: Block[], places: TextPlace[] = [], parts?: Map<string, string[]>): Block[] {
  const merged: Block[] = [];
  for (const block of blocks) {
    const previous = merged[merged.length - 1];
    if (continuesText(previous, block) && (previous as TextBlock).content.length + block.content.length < LIMITS.text) {
      merged[merged.length - 1] = joinText(previous as TextBlock, block, places);
      parts?.set(previous!.id, [...(parts.get(previous!.id) ?? []), block.id, ...(parts.get(block.id) ?? [])]);
    } else merged.push(block);
  }
  return merged;
}

const blank = (line: string) => !line.trim();
const seamOf = (hidden: string[]) => `\n${hidden.map((line) => `${line}\n`).join("")}`;
/** Stands in a text for the place where it is divided. */
export const DIVISION = "\uE001";
/**
 * Divides a text at the DIVISION sign in it; `inside` tells whether that is within a
 * paragraph. The empty lines and spaces at the division go into the seam and are not
 * printed. An empty line that holds the caret (`keep.line`) is never hidden there: it stays
 * on this page when it `fits`, and otherwise begins the next one.
 */
export function divideContent(marked: string, inside: boolean, keep?: { line: number; fits: (line: number) => boolean }): (Continuation & { first: string }) | null {
  const lines = marked.split("\n");
  let at = lines.findIndex((line) => line.includes(DIVISION));
  if (at < 0) return null;
  if (inside) {
    const { kind, length } = linePrefix(lines[at].replace(DIVISION, ""));
    if (kind === "table" || kind === "heading") return null;
    const own = length ? lines[at].slice(length) : unprotectLine(lines[at]);
    const [left, right] = divideInline(own.replace(DIVISION, ""), own.indexOf(DIVISION));
    const end = left.trimEnd();
    if (!end || !right.trim()) return null;
    const line = (words: string) => (length ? lines[at].slice(0, length) + words : protectLine(words));
    return { first: [...lines.slice(0, at), line(end)].join("\n"), content: [line(right), ...lines.slice(at + 1)].join("\n"), continued: true, seam: left.slice(end.length) };
  }
  lines[at] = lines[at].replace(DIVISION, "");
  // A table goes on with its heading repeated; at its heading it moves whole, with its style.
  let repeated: string[] = [];
  if (TABLE_ROW.test(lines[at])) {
    let top = at;
    while (top > 0 && TABLE_ROW.test(lines[top - 1])) top -= 1;
    const styled = TABLE_STYLE.test(lines[top - 1] ?? "") ? top - 1 : top;
    if (at > top) repeated = lines.slice(styled, top + 2); else at = styled;
  }
  if (repeated.length) return { first: lines.slice(0, at).join("\n"), content: [...repeated, ...lines.slice(at)].join("\n"), continued: "paragraph", seam: "" };
  let from = at;
  while (from > 1 && blank(lines[from - 1])) from -= 1;
  const to = at;
  if (from < 1) return null;
  const words = lines.slice(to);
  if (keep && keep.line >= from && keep.line < to) {
    const cut = keep.fits(keep.line) ? { above: keep.line + 1, below: to } : { above: from, below: keep.line };
    return { first: lines.slice(0, cut.above).join("\n"), content: [...lines.slice(cut.below, to), ...words].join("\n"), continued: "paragraph", seam: seamOf(lines.slice(cut.above, cut.below)) };
  }
  return { first: lines.slice(0, from).join("\n"), content: words.join("\n"), continued: "paragraph", seam: seamOf(lines.slice(from, to)) };
}

/** Where a place in the whole text is after the text was divided. */
export function placeAfterDivision(offset: number, whole: string, part: Continuation & { first: string }): { rest: boolean; offset: number } {
  // Where a bold or coloured run was divided, the first part ends with signs of its own.
  let same = 0;
  while (same < part.first.length && part.first[same] === whole[same]) same += 1;
  if (offset <= same) return { rest: false, offset };
  const lines = part.content.split("\n");
  const start = part.continued === true ? linePrefix(lines[0]).length : 0;
  return { rest: true, offset: Math.max(start, part.content.length - (whole.length - offset)) };
}

// ---------------------------------------------------------------------------
// Joining and dividing by hand
// ---------------------------------------------------------------------------
/** The part of a divided text that goes on at the top of the next page, if there is one. */
export function continuationOf(pages: ArticlePage[], blockId: string): { page: ArticlePage; block: TextBlock } | null {
  const index = pages.findIndex((page) => page.blocks[page.blocks.length - 1]?.id === blockId);
  const next = pages[index + 1];
  return index >= 0 && next && continuesText(pages[index].blocks[pages[index].blocks.length - 1], next.blocks[0]) ? { page: next, block: next.blocks[0] } : null;
}
/** A text divided at the caret, together with its continuation on the next page. */
export function withContinuation(split: { before: string; after: string; fresh?: boolean }, next: TextBlock): { before: string; after: string } {
  if (split.after) return { before: split.before, after: joinContent(split.after, next) };
  // The caret's paragraph goes on on the next page: all of it stays above the new block.
  if (next.continued === true && split.before && !split.fresh) {
    const [line, ...others] = next.content.split("\n");
    return { before: joinContent(split.before, { ...next, content: line }), after: others.join("\n") };
  }
  return { before: split.before, after: next.content };
}

/** Two paragraphs become one, as Backspace does between two paragraphs. */
export function joinParagraphs(previous: string, next: string): string {
  const cut = previous.lastIndexOf("\n") + 1;
  const last = previous.slice(cut);
  if (!last.trim()) return previous.slice(0, cut) + next;
  const [line, ...others] = next.split("\n");
  const a = linePrefix(last);
  if (linePrefix(line).kind !== "text" || a.kind === "table") return `${previous}\n${next}`;
  const body = last.slice(a.length);
  const joined = joinInline(a.length ? body : unprotectLine(body), "", unprotectLine(line));
  return [previous.slice(0, cut) + (a.length ? last.slice(0, a.length) + joined : protectLine(joined)), ...others].join("\n");
}
/**
 * Backspace at the start of a text block: it joins the text above it, also across a page the
 * app added. Null when what stands above is not a text of the same kind.
 */
export function joinWithPrevious(pages: ArticlePage[], blockId: string): { pages: ArticlePage[]; place: TextPlace } | null {
  const pageIndex = pages.findIndex((page) => page.blocks.some((block) => block.id === blockId));
  const page = pages[pageIndex];
  const at = page?.blocks.findIndex((block) => block.id === blockId) ?? -1;
  const block = page?.blocks[at];
  if (!page || block?.type !== "text") return null;
  const sourceIndex = at > 0 ? pageIndex : continuesPage(pages, pageIndex) ? pageIndex - 1 : -1;
  const source = pages[sourceIndex];
  const previous = at > 0 ? page.blocks[at - 1] : source?.blocks[source.blocks.length - 1];
  if (!source || previous?.type !== "text" || previous.callout !== block.callout) return null;
  let content: string;
  const divided: boolean = continuesText(previous, block);
  if (divided) {
    const seam = block.seam ?? (block.continued === true ? " " : "\n");
    if (block.continued === true) {
      content = seam ? joinContent(previous.content, { ...block, seam: seam.slice(0, -1) })
        : joinContent(previous.content.replace(/[^*~={}\s](?=[*~=]*$)/u, ""), { ...block, seam: "" });
    } else content = seam.split("\n").length > 2 ? joinContent(previous.content, { ...block, seam: seam.replace("\n", "") }) : joinParagraphs(previous.content, block.content);
  } else content = joinParagraphs(previous.content, block.content);
  if (content.length > LIMITS.text) return null;
  let same = 0;
  while (same < block.content.length && content[content.length - 1 - same] === block.content[block.content.length - 1 - same]) same += 1;
  return {
    pages: pages.map((item, index) => {
      if (index !== pageIndex && index !== sourceIndex) return item;
      return { ...item, blocks: item.blocks.filter((other) => other.id !== block.id).map((other) => (other.id === previous.id ? { ...previous, content } : other)) };
    }),
    place: { blockId: previous.id, offset: content.length - same },
  };
}

// ---------------------------------------------------------------------------
// Blocks and pages that change places
// ---------------------------------------------------------------------------
const standsAlone = ({ continued: _continued, seam: _seam, ...text }: TextBlock): TextBlock => text;
/** A text that is divided over pages, put together again where it begins. */
export function gatherText(pages: ArticlePage[], blockId: string): { pages: ArticlePage[]; id: string } {
  let id = blockId;
  for (;;) {
    const at = findBlock(pages, id);
    const above = at && (at.index > 0 ? at.page.blocks[at.index - 1] : pages[at.pageIndex - 1]?.blocks.slice(-1)[0]);
    if (!at || !continuesText(above ?? undefined, at.block)) break;
    id = above!.id;
  }
  let next = pages;
  for (let further = continuationOf(next, id); further; further = continuationOf(next, id)) {
    const first = findBlock(next, id)!;
    const text = joinText(first.block as TextBlock, further.block);
    if (text.content.length > LIMITS.text) break;
    const from = further.page.id;
    next = next.map((page) => page.id === first.page.id ? { ...page, blocks: page.blocks.map((block) => (block.id === id ? text : block)) }
      : page.id === from ? { ...page, blocks: page.blocks.slice(1) } : page);
    // The part after it now follows this text, as long as nothing else stands on that page.
    if (!next.find((page) => page.id === from)!.blocks.length) next = next.filter((page) => page.id !== from || !page.flow);
  }
  return { pages: next, id };
}

/** The block above (-1) or below (1) in reading order; pages the app added are no border. */
function blockBeside(pages: ArticlePage[], blockId: string, delta: -1 | 1): Block | null {
  const at = findBlock(pages, blockId);
  if (!at) return null;
  const own = at.page.blocks[at.index + delta];
  if (own) return own;
  if (delta < 0) return continuesPage(pages, at.pageIndex) ? pages[at.pageIndex - 1].blocks.slice(-1)[0] ?? null : null;
  return continuesPage(pages, at.pageIndex + 1) ? pages[at.pageIndex + 1].blocks[0] ?? null : null;
}
/** Whether a block (a divided text counts as one) can change places with its neighbour. */
export function canMoveBlock(pages: ArticlePage[], blockId: string, delta: -1 | 1): boolean {
  let id = blockId;
  for (let beside = blockBeside(pages, id, delta); beside; beside = blockBeside(pages, id, delta)) {
    const at = findBlock(pages, id)!.block;
    if (delta < 0 ? continuesText(beside, at) : continuesText(at, beside)) { id = beside.id; continue; }
    return true;
  }
  return false;
}
/** A block changes places with the one above or below it; a divided text is passed or moved whole. */
export function moveBlock(pages: ArticlePage[], blockId: string, delta: -1 | 1): ArticlePage[] {
  if (!canMoveBlock(pages, blockId, delta)) return pages;
  let { pages: next, id } = gatherText(pages, blockId);
  const beside = blockBeside(next, id, delta);
  if (!beside) return pages;
  const neighbour = gatherText(next, beside.id);
  next = neighbour.pages;
  const block = findBlock(next, id)?.block;
  if (!block) return pages;
  next = removeBlock(next, id);
  const target = findBlock(next, neighbour.id)!;
  return insertBlock(next, target.page.id, target.index + (delta < 0 ? 0 : 1), block);
}
/** Moves a block to the start (moving forward) or the end (moving back) of the neighbouring page. */
export function moveBlockToPage(pages: ArticlePage[], blockId: string, direction: -1 | 1): ArticlePage[] {
  const gathered = gatherText(pages, blockId);
  const from = findBlock(gathered.pages, gathered.id);
  if (!from) return pages;
  let targetIndex = from.pageIndex + direction;
  if (targetIndex < 0) return pages;
  let next = removeBlock(gathered.pages, gathered.id);
  if (targetIndex >= next.length) { next = insertPage(next, next.length); targetIndex = next.length - 1; }
  const target = next[targetIndex];
  if (direction === -1) return insertBlock(next, target.id, target.blocks.length, from.block);
  // Below the rest of a text that goes on from this page; otherwise the block opens the next
  // page, which from now on starts there on purpose.
  const continues = continuesText(next[targetIndex - 1].blocks.slice(-1)[0], target.blocks[0]);
  if (!continues) next = withPageFlow(next, target.id, false);
  return insertBlock(next, target.id, continues ? 1 : 0, from.block);
}

/**
 * After blocks or pages were added, removed or moved: a page goes on continuing the one before
 * it, and a text the text before it, only while the two still follow each other. When something
 * was put between the two parts of a text, the text stays whole above it. Otherwise two
 * unrelated texts would be joined, or a page would fill a page it never belonged to.
 */
export function keepContinuations(before: ArticlePage[], after: ArticlePage[]): ArticlePage[] {
  if (before === after || !after.some((page) => page.flow || page.blocks.some((block) => block.type === "text" && block.continued))) return after;
  const pageBefore = new Map(before.map((page, index) => [page.id, before[index - 1]] as const));
  const blockBefore = new Map<string, string | undefined>();
  let last: string | undefined;
  for (const page of before) for (const block of page.blocks) { blockBefore.set(block.id, last); last = block.id; }
  let changed = false;
  const next = after.map((page, index) => {
    if (!page.flow || !pageBefore.has(page.id)) return page;
    const was = pageBefore.get(page.id);
    const now = after[index - 1];
    if (was && now && (was.id === now.id || now.blocks.some((block) => was.blocks.some((item) => item.id === block.id)))) return page;
    changed = true;
    const { flow: _flow, ...own } = page;
    return own as ArticlePage;
  });
  const seen = new Map<string, [number, number]>();
  let previous: string | undefined;
  for (let index = 0; index < next.length; index += 1) {
    for (let at = 0; at < next[index].blocks.length; at += 1) {
      const block = next[index].blocks[at];
      const source = blockBefore.get(block.id);
      if (block.type === "text" && block.continued && blockBefore.has(block.id) && source !== previous) {
        const place = source === undefined ? undefined : seen.get(source);
        const first = place && next[place[0]].blocks[place[1]];
        changed = true;
        if (place && first && continuesText(first, block)) {
          next[place[0]] = { ...next[place[0]], blocks: next[place[0]].blocks.map((item) => (item.id === source ? joinText(first as TextBlock, block) : item)) };
          next[index] = { ...next[index], blocks: next[index].blocks.filter((item) => item.id !== block.id) };
          seen.set(block.id, place);
          at -= 1;
          continue;
        }
        next[index] = { ...next[index], blocks: next[index].blocks.map((item) => (item.id === block.id ? standsAlone(block) : item)) };
      }
      seen.set(block.id, [index, at]);
      previous = block.id;
    }
  }
  return changed ? next : after;
}
