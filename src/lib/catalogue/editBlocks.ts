import { plainToMarkdown, protectLine, unprotectLine } from "../noteFormat";
import {
  LIMITS, continuesText, findBlock, newBlock, newPage, normaliseBlock, plainText, uid, type ArticlePage, type Block, type HeadingBlock, type QuoteBlock, type TextBlock,
} from "./model";
import { TABLE_ROW, TABLE_STYLE, divideInline, joinContent, joinParagraphs, linePrefix, mergeFragments } from "./textFlow";

/**
 * Changes that reach over several blocks: copying and deleting a stretch of an article, and
 * turning a paragraph into a heading or a quotation and back. All of them are plain functions
 * from pages to pages.
 */
/** An end of a stretch: a position in a text or a heading, or (null) the whole block. */
export type SpanEdge = { blockId: string; offset: number | null };
/** Where writing goes on: a position in a text block or a heading. */
export type WritingPlace = { blockId: string; offset: number };

const isPlain = (block: Block | undefined): block is TextBlock => block?.type === "text" && !block.callout;
/** The title and the cover belong to the article itself: they are never removed with a stretch of text. */
export const isFixed = (block: Block) => block.type === "cover" || block.type === "unknown" || (block.type === "heading" && block.level === "opening");

/** A stored text divided at a position; a list item keeps its number or dot only when it is whole. */
export function divideText(content: string, offset: number): [string, string] {
  const lines = content.split("\n");
  let at = 0;
  let col = offset;
  while (at < lines.length - 1 && col > lines[at].length) { col -= lines[at].length + 1; at += 1; }
  const line = lines[at];
  const { kind, length } = linePrefix(line);
  if (kind === "table" || TABLE_STYLE.test(line)) {
    // A table is divided between two rows; the rows below keep the heading.
    let top = at;
    while (top > 0 && TABLE_ROW.test(lines[top - 1])) top -= 1;
    const start = TABLE_STYLE.test(lines[top - 1] ?? "") ? top - 1 : top;
    if (at <= top + 1) return [lines.slice(0, start).join("\n"), lines.slice(start).join("\n")];
    return [lines.slice(0, at).join("\n"), [...lines.slice(start, top + 2), ...lines.slice(at)].join("\n")];
  }
  const own = length ? line.slice(length) : unprotectLine(line);
  const from = Math.max(0, col - (length || line.length - own.length));
  const [left, right] = divideInline(own, from);
  const prefix = line.slice(0, length);
  return [
    [...lines.slice(0, at), length ? (left ? prefix + left : "") : protectLine(left)].join("\n"),
    [length ? (from === 0 ? prefix : "") + right : protectLine(right), ...lines.slice(at + 1)].join("\n"),
  ];
}

type Order = { ids: string[]; blocks: Map<string, Block> };
function order(pages: ArticlePage[]): Order {
  const blocks = pages.flatMap((page) => page.blocks);
  return { ids: blocks.map((block) => block.id), blocks: new Map(blocks.map((block) => [block.id, block])) };
}
function partsOf(block: Block, offset: number | null): [string, string] | null {
  if (offset === null) return null;
  if (block.type === "text") return divideText(block.content, offset);
  return block.type === "heading" ? [block.text.slice(0, offset), block.text.slice(offset)] : null;
}
const withText = (block: Block, text: string): Block => (block.type === "text" ? { ...block, content: text } : { ...(block as HeadingBlock), text });

/** The blocks of a stretch as copies of their own, the first and last only as far as they belong to it. */
export function copySpan(pages: ArticlePage[], start: SpanEdge, end: SpanEdge): Block[] {
  const { ids, blocks } = order(pages);
  const from = ids.indexOf(start.blockId);
  const to = ids.indexOf(end.blockId);
  if (from < 0 || to < from) return [];
  const out: Block[] = [];
  for (let index = from; index <= to; index += 1) {
    let block = blocks.get(ids[index])!;
    if (isFixed(block)) continue;
    if (index === to) { const parts = partsOf(block, end.offset); if (parts) block = withText(block, parts[0]); }
    if (index === from) {
      const parts = partsOf(block, start.offset);
      if (parts) block = withText(block, parts[1]);
      if (parts && block.type === "text") { const { continued: _continued, seam: _seam, ...own } = block; block = own; }
    }
    if ((index === from || index === to) && ((block.type === "text" && !block.content.trim()) || (block.type === "heading" && !block.text.trim()))) continue;
    out.push(block);
  }
  return withNewIds(mergeFragments(out));
}
export function withNewIds(blocks: Block[]): Block[] {
  return blocks.map((block) => {
    const copy = { ...structuredClone(block), id: uid() };
    if (copy.type === "text") { delete copy.continued; delete copy.seam; }
    return copy;
  });
}

/** Removes a stretch; what is left before and after it is joined as in any text. */
export function deleteSpan(pages: ArticlePage[], start: SpanEdge, end: SpanEdge): { pages: ArticlePage[]; place: WritingPlace | null } {
  const { ids, blocks } = order(pages);
  const from = ids.indexOf(start.blockId);
  const to = ids.indexOf(end.blockId);
  if (from < 0 || to < from) return { pages, place: null };
  const first = blocks.get(ids[from])!;
  const last = blocks.get(ids[to])!;
  const before = isFixed(first) ? null : partsOf(first, start.offset)?.[0] ?? null;
  const after = isFixed(last) ? null : partsOf(last, end.offset)?.[1] ?? null;
  const change = new Map<string, Block | null>();
  for (let index = from; index <= to; index += 1) { const block = blocks.get(ids[index])!; if (!isFixed(block)) change.set(block.id, null); }
  let place: WritingPlace | null = null;
  const sameKind = first.type === "text" && last.type === "text" && first.callout === last.callout;
  if (before !== null && after !== null && (first === last || sameKind)) {
    // Within a heading, or between two texts of the same kind, the two ends become one.
    let joined = first.type === "text" ? joinParagraphs(before, after) : before + after;
    let same = 0;
    while (same < after.length && joined[joined.length - 1 - same] === after[after.length - 1 - same]) same += 1;
    place = { blockId: first.id, offset: joined.length - same };
    // The last text goes on on the next page: its rest belongs to the joined text now.
    let part: Block = last;
    for (let index = to + 1; index < ids.length; index += 1) {
      const rest = blocks.get(ids[index])!;
      if (first === last || !continuesText(part, rest)) break;
      joined = joinContent(joined, rest);
      change.set(rest.id, null);
      part = rest;
    }
    change.set(first.id, withText(first, joined));
  } else {
    if (before?.trim()) { change.set(first.id, withText(first, before)); place = { blockId: first.id, offset: before.length }; }
    if (after?.trim()) { change.set(last.id, withText(last, after)); place = place && first.type === "text" ? place : { blockId: last.id, offset: 0 }; }
  }
  const next: ArticlePage[] = [];
  for (const page of pages) {
    const kept = page.blocks.flatMap((block) => { const item = change.has(block.id) ? change.get(block.id) : block; return item ? [item] : []; });
    // A page that held nothing else goes with it.
    if (kept.length || !page.blocks.some((block) => change.has(block.id))) next.push(kept.length === page.blocks.length && kept.every((block, index) => block === page.blocks[index]) ? page : { ...page, blocks: kept });
  }
  if (!place) {
    // Nothing is left to write in: an empty text takes the place.
    const text = { ...newBlock("text") } as TextBlock;
    const home = pages.find((page) => page.blocks.some((block) => block.id === first.id));
    const index = next.findIndex((page) => page.id === home?.id);
    const at = home ? home.blocks.slice(0, home.blocks.findIndex((item) => item.id === first.id) + 1).filter((block) => !change.has(block.id)).length : 0;
    if (index >= 0 && !next[index].blocks.some((block) => block.type === "cover")) next[index] = { ...next[index], blocks: [...next[index].blocks.slice(0, at), text, ...next[index].blocks.slice(at)] };
    else {
      const fixed = next.findIndex((page) => page.blocks.some((block) => block.type === "heading" && block.level === "opening"));
      if (fixed >= 0) next[fixed] = { ...next[fixed], blocks: [...next[fixed].blocks, text] };
      else next.push(newPage([text]));
    }
    place = { blockId: text.id, offset: 0 };
  }
  return { pages: next.length ? next : [newPage()], place };
}

// ---------------------------------------------------------------------------
// The clipboard
// ---------------------------------------------------------------------------
/** Blocks as article text (Markdown), for other programs and for text fields. */
export function blocksToText(blocks: Block[]): string {
  return blocks.flatMap((block): string[] => {
    switch (block.type) {
      case "text": case "image-text": return [block.content];
      case "heading": return [`${block.level === "subheading" ? "##" : "#"} ${plainToMarkdown(block.text)}`, ...(block.intro.trim() ? [block.intro] : [])];
      case "quote": return [...plainToMarkdown(block.text).split("\n").map((line) => `> ${line}`), ...(block.attribution.trim() ? [`> — ${plainToMarkdown(block.attribution)}`] : [])];
      case "caption": return [plainToMarkdown([block.text, block.source].filter(Boolean).join(" — "))];
      case "image": return block.caption.trim() ? [plainToMarkdown(block.caption)] : [];
      case "divider": return block.style === "rule" || block.style === "ornament" ? ["---"] : [];
      case "details": return [plainToMarkdown(block.items.filter((item) => item.value.trim()).map((item) => [item.label, item.value].filter(Boolean).join(": ")).join(" · "))];
      default: return [];
    }
  }).join("\n");
}
const BLOCKS = "data-heuresis-blocks";
export function blocksToClipboard(blocks: Block[], html: string): string {
  const bytes = new TextEncoder().encode(JSON.stringify(blocks));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `<div ${BLOCKS}="${btoa(binary)}">${html}</div>`;
}
/** The blocks of a copy made in Heuresis; null for anything else. Read as cautiously as stored pages. */
export function blocksFromClipboard(html: string): Block[] | null {
  const match = new RegExp(`${BLOCKS}="([A-Za-z0-9+/=]+)"`).exec(html);
  if (!match) return null;
  try {
    const bytes = Uint8Array.from(atob(match[1]), (char) => char.charCodeAt(0));
    const raw = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    const blocks = (Array.isArray(raw) ? raw : []).slice(0, LIMITS.blocksPerPage * 40).map(normaliseBlock).filter((block): block is Block => block !== null && !isFixed(block));
    return blocks.length ? withNewIds(blocks) : null;
  } catch { return null; }
}
/** Puts copied blocks into a text that is divided at the caret; texts that meet become one again. */
export function pasteBlocks(pages: ArticlePage[], blockId: string, split: { before: string; after: string }, blocks: Block[]): { pages: ArticlePage[]; place: WritingPlace | null } {
  const at = findBlock(pages, blockId);
  if (at?.block.type !== "text" || !blocks.length) return { pages, place: null };
  const source = at.block;
  const middle = [...blocks];
  let before = split.before;
  let after = split.after;
  const fits = (block: Block | undefined): block is TextBlock => block?.type === "text" && block.callout === source.callout;
  let place: WritingPlace | null = null;
  const first = middle[0];
  if (before.trim() && fits(first)) { before = joinParagraphs(before, first.content); middle.shift(); }
  else before = before.replace(/[ \t]+$/, "");
  const last = middle[middle.length - 1];
  const tail: TextBlock = { ...source, id: before.trim() ? uid() : source.id };
  if (after.trim() && fits(last)) { place = { blockId: tail.id, offset: last.content.length }; after = joinParagraphs(last.content, after); middle.pop(); }
  else after = after.replace(/^[ \t]+(?=\S)/, "");
  const placed: Block[] = [...(before.trim() ? [{ ...source, content: before }] : []), ...middle, ...(after.trim() ? [{ ...tail, content: after }] : [])];
  if (!placed.length) return { pages, place: null };
  if (!place) {
    const end = [...placed].reverse().find((block) => block.type === "text" || block.type === "heading");
    place = after.trim() ? { blockId: tail.id, offset: 0 } : end ? { blockId: end.id, offset: end.type === "text" ? end.content.length : (end as HeadingBlock).text.length } : null;
  }
  return { pages: pages.map((page) => page.id !== at.page.id ? page : { ...page, blocks: [...page.blocks.slice(0, at.index), ...placed, ...page.blocks.slice(at.index + 1)] }), place };
}

// ---------------------------------------------------------------------------
// Turning one kind of block into another
// ---------------------------------------------------------------------------
export type BlockKind = "text" | "heading" | "subheading" | "quote";
export function kindOf(block: Block): BlockKind | null {
  if (block.type === "text") return "text";
  if (block.type === "quote") return "quote";
  return block.type === "heading" && block.level !== "opening" ? (block.level === "subheading" ? "subheading" : "heading") : null;
}
function made(kind: Exclude<BlockKind, "text">, words: string, attribution = ""): Block {
  return kind === "quote" ? { ...(newBlock("quote") as QuoteBlock), text: words.slice(0, LIMITS.quote), attribution }
    : { ...(newBlock("heading") as HeadingBlock), level: kind === "subheading" ? "subheading" : "section", text: words.replace(/\s*\n\s*/g, " ").trim().slice(0, LIMITS.title) };
}
/**
 * The paragraph at the caret (or the selected ones) becomes a heading or a quotation, with the
 * text before and after it in blocks of their own. A heading or a quotation becomes text again
 * and joins the text around it.
 */
export function turnInto(pages: ArticlePage[], blockId: string, kind: BlockKind, split?: { before: string; lines: string; after: string }): { pages: ArticlePage[]; place: WritingPlace } | null {
  const at = findBlock(pages, blockId);
  if (!at) return null;
  const { block } = at;
  const from = kindOf(block);
  if (!from || (from === kind && !(block.type === "text" && block.callout))) return null;
  const replace = (start: number, end: number, blocks: Block[]) => pages.map((page) => page.id !== at.page.id ? page : { ...page, blocks: [...page.blocks.slice(0, start), ...blocks, ...page.blocks.slice(end)] });
  if (block.type === "text") {
    if (kind === "text") { const { callout: _callout, calloutLabel: _label, ...own } = block; return { pages: replace(at.index, at.index + 1, [own]), place: { blockId, offset: 0 } }; }
    const parts = split ?? { before: "", lines: block.content, after: "" };
    const words = parts.lines.split("\n").map((line) => plainText(line.slice(linePrefix(line).length))).join("\n").trim();
    const next = made(kind, words);
    const blocks: Block[] = [
      ...(parts.before.trim() ? [{ ...block, content: parts.before.replace(/\n+$/, "") }] : []), next,
      ...(parts.after.trim() ? [{ ...block, id: parts.before.trim() ? uid() : block.id, content: parts.after.replace(/^\n+/, ""), dropCap: false }] : []),
    ];
    return { pages: replace(at.index, at.index + 1, blocks), place: { blockId: next.id, offset: words.length } };
  }
  const words = block.type === "heading" ? block.text : (block as QuoteBlock).text;
  if (kind !== "text") {
    const next = made(kind, words, "");
    return { pages: replace(at.index, at.index + 1, [{ ...next, id: block.id }]), place: { blockId: block.id, offset: words.length } };
  }
  const content = [plainToMarkdown(words), ...(block.type === "heading" && block.intro.trim() ? [block.intro] : []),
    ...(block.type === "quote" && block.attribution.trim() ? [plainToMarkdown(`— ${block.attribution}`)] : [])].join("\n");
  const above = at.page.blocks[at.index - 1];
  const below = at.page.blocks[at.index + 1];
  const joinsAbove = isPlain(above);
  const joinsBelow = isPlain(below) && (!joinsAbove || below.columns === above.columns) && !below.continued;
  const base = joinsAbove ? above : joinsBelow ? { ...below, id: block.id } : { ...(newBlock("text") as TextBlock), id: block.id };
  const text: TextBlock = { ...base, content: [...(joinsAbove ? [above.content] : []), content, ...(joinsBelow ? [below.content] : [])].join("\n") };
  const lead = joinsAbove ? above.content.length + 1 : 0;
  return { pages: replace(at.index - (joinsAbove ? 1 : 0), at.index + (joinsBelow ? 2 : 1), [text]), place: { blockId: text.id, offset: lead + content.length } };
}
