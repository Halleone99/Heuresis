/**
 * One-page lesson sheets: which part of the lesson each block is, and where the chosen
 * look puts it on the page. The blocks themselves are ordinary Catalogue blocks in their
 * normal order; this plan only adds classes and a place in the page's grid (sheets.css),
 * so a sheet can be edited like any article and change its look without changing its content.
 *
 * Parts are recognised by their heading and, where a lesson has its own heading
 * ("Warum Serien?"), by their form: a list of bold words is the key points, a table with
 * two columns is the vocabulary.
 */
import type { Block, HeadingBlock, SheetLook } from "../catalogue/model";
import { ONE_PAGE_TEMPLATE, knownSection } from "./templates";

export type SheetPart = "lead" | "points" | "words" | "phrase" | "later" | "text";
export type BlockPlace = {
  className: string;
  /** Row in the page's grid, from 1. */
  row: number;
  column: "full" | "left" | "right" | "aside";
  part: SheetPart | null;
  /** A heading this look does not print (the part is clear without it). It stays in the document. */
  hidden: boolean;
  /** Number of key points. */
  count: number;
};
export type SheetPlan = { places: Map<string, BlockPlace>; rows: number; /** The last row takes the rest of the page. */ open: boolean };

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const BOLD_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+\*\*[^*]+\*\*/;

/** A list in which most items start with a bold word: the key points of a lesson. */
export function isPointList(content: string) {
  const lines = content.split("\n").filter((line) => line.trim());
  const items = lines.filter((line) => /^(?:[-*+]|\d+[.)])\s+/.test(line));
  return items.length >= 2 && lines.every((line) => LIST_ITEM.test(line)) && items.filter((line) => BOLD_ITEM.test(line)).length * 2 >= items.length;
}
const pointCount = (content: string) => content.split("\n").filter((line) => /^(?:[-*+]|\d+[.)])\s+/.test(line)).length;

/** A table with exactly two columns (word and translation). */
export function hasWordTable(content: string) {
  const header = content.split("\n").find((line) => line.trim().startsWith("|"));
  return header ? header.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).length === 2 : false;
}

/** Nothing written yet: no text, or a table whose rows are all empty. */
export function isBlankText(content: string) {
  const rows = content.split("\n").filter((line) => line.trim() && !/^\{table:\w+\}\s*$/.test(line.trim()));
  const header = rows.findIndex((line) => /^\s*\|?\s*:?-{3,}/.test(line));
  return rows.every((line, index) => index === header || index === header - 1 || !line.replace(/[|\s]/g, ""));
}

const isSectionStart = (block: Block): block is HeadingBlock => block.type === "heading" && block.level === "section";
const HIDDEN_HEADINGS: Record<SheetLook, readonly SheetPart[]> = {
  clear: [], professional: ["lead", "points", "phrase"], literature: ["lead", "points", "phrase"],
};

function partOf(heading: HeadingBlock, body: Block[], isLast: boolean): SheetPart {
  const key = knownSection(heading.text, ONE_PAGE_TEMPLATE)?.key;
  if (key === "summary" || key === "synthesis") return "lead";
  if (key === "points" || key === "phrase") return key;
  if (key === "later") return isLast ? "later" : body.some((block) => block.type === "text" && hasWordTable(block.content)) ? "words" : "text";
  if (body.some((block) => block.type === "text" && !block.callout && isPointList(block.content))) return "points";
  if (body.some((block) => block.type === "text" && hasWordTable(block.content))) return "words";
  return "text";
}

export function planSheet(blocks: Block[], look: SheetLook, options: { last: boolean }): SheetPlan {
  const places = new Map<string, BlockPlace>();
  const head: Block[] = [];
  const sections: Array<{ heading: HeadingBlock; body: Block[] }> = [];
  for (const block of blocks) {
    if (isSectionStart(block)) sections.push({ heading: block, body: [] });
    else if (sections.length) sections[sections.length - 1].body.push(block);
    else head.push(block);
  }
  let row = 0;
  const place = (block: Block, at: number, classes: string[], extra: Partial<BlockPlace> = {}) => {
    places.set(block.id, { className: [...classes, extra.column === "left" ? "dsh-left" : ""].filter(Boolean).join(" "), row: at, column: "full", part: null, hidden: false, count: 0, ...extra });
  };

  // The title and the details line: side by side (Clear) or the details above the title.
  const opening = head.find((block) => block.type === "heading" && block.level === "opening");
  const details = head.find((block) => block.type === "details");
  if (look === "clear") {
    if (opening) { row += 1; place(opening, row, []); }
    if (details) { if (!opening) row += 1; place(details, row, [], opening ? { column: "aside" } : {}); }
  } else {
    if (details) { row += 1; place(details, row, []); }
    if (opening) { row += 1; place(opening, row, []); }
  }
  let preamble = !sections.some(({ heading, body }, index) => partOf(heading, body, options.last && index === sections.length - 1) === "lead");
  for (const block of head) {
    if (block === opening || block === details) continue;
    row += 1;
    const lead = preamble && block.type === "text" && !block.callout;
    if (lead) preamble = false;
    place(block, row, lead ? ["dsh-part", "dsh-lead", "dsh-start", look === "literature" ? "has-dropcap" : ""] : ["dsh-part", "dsh-text", "dsh-start"], { part: lead ? "lead" : "text" });
  }

  const parts = sections.map(({ heading, body }, index) => partOf(heading, body, options.last && index === sections.length - 1));
  const placeSection = (index: number, from: number, column: BlockPlace["column"]) => {
    const { heading, body } = sections[index];
    const part = parts[index];
    const hidden = HIDDEN_HEADINGS[look].includes(part) && !heading.kicker.trim() && !heading.intro.trim() && body.length > 0;
    const panel = look === "literature" && (part === "words" || part === "later");
    const idioms = knownSection(heading.text, ONE_PAGE_TEMPLATE)?.key === "idioms";
    let at = from;
    place(heading, at, ["dsh-head", `dsh-head-${part}`, hidden ? "dsh-hidden" : "dsh-start", panel ? "dsh-panel dsh-panel-top" : "", panel && !body.length ? "dsh-panel-end" : ""], { column, part, hidden });
    let first = true;
    body.forEach((block, position) => {
      at += 1;
      const text = block.type === "text" && !block.callout ? block.content : null;
      place(block, at, [
        "dsh-part", `dsh-${part}`, hidden && first ? "dsh-start" : "", text !== null && hasWordTable(text) ? `dsh-words${idioms ? " dsh-idioms" : ""}` : "",
        part === "lead" && first && look === "literature" && text !== null ? "has-dropcap" : "",
        panel ? `dsh-panel ${position === body.length - 1 ? "dsh-panel-end" : "dsh-panel-mid"}` : "",
      ], { column, part, count: text !== null && part === "points" ? pointCount(text) : 0 });
      first = false;
    });
    return at;
  };
  for (let index = 0; index < sections.length; index += 1) {
    if (look === "clear" && parts[index] === "lead" && parts[index + 1] === "points") {
      row = Math.max(placeSection(index, row + 1, "left"), placeSection(index + 1, row + 1, "right"));
      index += 1;
    } else row = placeSection(index, row + 1, "full");
  }
  return { places, rows: row, open: parts.length > 0 && parts[parts.length - 1] === "later" };
}

const END_OF_WORDS = /[.,;:!?…]$/;
/** How many characters at the start of a paragraph are set in small capitals: up to four words. */
export function leadCapitals(text: string) {
  const words = text.match(/^\S+(?:\s+\S+){0,3}/)?.[0] ?? "";
  let end = 0;
  for (const match of words.matchAll(/\S+/g)) {
    const to = match.index + match[0].length;
    if (end && to > 34) break;
    if (END_OF_WORDS.test(match[0])) { end = to - 1; break; }
    end = to;
  }
  return end;
}
