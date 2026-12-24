import { CALLOUTS, CALLOUT_VARIANTS, type CalloutVariant } from "../noteFormat";
import { PAGE_KINDS, compositionBlocks, type CompositionId } from "./compositions";
import {
  LINES_RANGE, newBlock, pageHasContent,
  type ArticlePage, type Block, type BlockType, type ContentsStyle, type CoverBlock, type DividerBlock,
} from "./model";

/**
 * Adding to an article, in two small steps: first the thing itself (seven blocks, four
 * pages), then, on the page, which version of it. The menus and the versions are read from
 * here, so what can be added is described in one place.
 */
export type AddableBlock = BlockType | "table" | "subheading" | "space" | "lines" | `callout-${CalloutVariant}`;

/** What the Add block menu offers. The versions of each are chosen once it stands on the page. */
export const BLOCK_KINDS: ReadonlyArray<{ type: AddableBlock; label: string }> = [
  { type: "text", label: "Text" },
  { type: "heading", label: "Heading" },
  { type: "image", label: "Picture" },
  { type: "table", label: "Table" },
  { type: "quote", label: "Quotation" },
  { type: "callout-example", label: "Note" },
  { type: "divider", label: "Divider" },
];

/** Everything "/" finds by name, with other words one might reach for (English, French, German). */
const FINDABLE: ReadonlyArray<{ type: AddableBlock; label: string; also: string }> = [
  { type: "text", label: "Text", also: "paragraph texte absatz" },
  { type: "heading", label: "Heading", also: "title titre titel überschrift" },
  { type: "subheading", label: "Subheading", also: "heading sous-titre untertitel zwischentitel" },
  { type: "image", label: "Picture", also: "image photo bild foto" },
  { type: "image-text", label: "Picture beside text", also: "image photo bild foto" },
  { type: "table", label: "Table", also: "tableau tabelle grid" },
  { type: "quote", label: "Quotation", also: "quote citation zitat" },
  { type: "callout-example", label: CALLOUTS.example, also: "note callout exemple beispiel" },
  { type: "callout-rule", label: CALLOUTS.rule, also: "note callout règle regel" },
  { type: "callout-comment", label: CALLOUTS.comment, also: "note callout commentaire kommentar" },
  { type: "callout-correction", label: CALLOUTS.correction, also: "note callout mistake korrektur" },
  { type: "callout-tip", label: CALLOUTS.tip, also: "note callout astuce tipp" },
  { type: "divider", label: "Divider", also: "line ligne linie trennlinie" },
  { type: "space", label: "Space", also: "gap espace abstand" },
  { type: "lines", label: "Writing lines", also: "lignes linien" },
  { type: "caption", label: "Caption and source", also: "légende quelle" },
  { type: "details", label: "Details", also: "level date détails angaben" },
  { type: "contents", label: "Table of contents", also: "sommaire inhalt inhaltsverzeichnis" },
  { type: "cover", label: "Cover page", also: "couverture titelseite deckblatt" },
];
const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** The blocks for what was typed after "/": the seven of the menu for nothing yet, otherwise the best names first. */
export function findBlocks(query: string): ReadonlyArray<{ type: AddableBlock; label: string }> {
  const wanted = plain(query);
  if (!wanted) return BLOCK_KINDS;
  const rank = (label: string, also: string) => {
    const name = plain(label);
    if (name.startsWith(wanted)) return 0;
    if (` ${name} ${plain(also)}`.includes(` ${wanted}`)) return 1;
    return name.includes(wanted) ? 2 : 3;
  };
  return FINDABLE.map((item) => ({ item, rank: rank(item.label, item.also) })).filter((found) => found.rank < 3)
    .sort((a, b) => a.rank - b.rank).map((found) => found.item);
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------
export type Versions = { label: string; value: string; options: ReadonlyArray<{ value: string; label: string }> };

export const CONTENTS_STYLES: ReadonlyArray<{ value: ContentsStyle; label: string }> = [
  { value: "classical", label: "Classical" }, { value: "editorial", label: "Editorial" }, { value: "minimal", label: "Minimal" }];
export const COVER_STYLES: ReadonlyArray<{ value: CoverBlock["style"]; label: string }> = [
  { value: "framed", label: "Framed" }, { value: "full-bleed", label: "Full picture" }, { value: "plain", label: "Type only" }];

/** The versions a block can have, or null when there is only one. */
export function blockVersions(block: Block): Versions | null {
  switch (block.type) {
    case "heading": return block.level === "opening" ? null
      : { label: "Heading", value: block.level, options: [{ value: "section", label: "Large" }, { value: "subheading", label: "Small" }] };
    case "image": case "image-text":
      return { label: "Picture", value: block.type, options: [{ value: "image", label: "Full width" }, { value: "image-text", label: "Beside text" }] };
    case "text": return block.callout
      ? { label: "Note", value: block.callout, options: CALLOUT_VARIANTS.map((value) => ({ value, label: CALLOUTS[value] })) } : null;
    case "divider": return { label: "Divider", value: block.style, options: [
      { value: "ornament", label: "Ornament" }, { value: "rule", label: "Line" }, { value: "space", label: "Space" }, { value: "lines", label: "Writing lines" }] };
    default: return null;
  }
}

/** The block in another version: the same block, and nothing in it is lost. */
export function blockInVersion(block: Block, value: string): Block[] {
  if (block.type === "heading" && (value === "section" || value === "subheading")) return [{ ...block, level: value }];
  if (block.type === "text" && block.callout) {
    const { calloutLabel: _label, ...rest } = block;
    return [{ ...rest, callout: value as CalloutVariant }];
  }
  if (block.type === "divider") {
    const { lines, ...rest } = block;
    return [value === "lines" ? { ...rest, style: "lines", lines: lines ?? LINES_RANGE.default } : { ...rest, style: value as DividerBlock["style"] }];
  }
  if (block.type === "image" && value === "image-text") {
    const { id, image, caption, showCredit, spaceBefore } = block;
    return [{ ...newBlock("image-text"), id, image, caption, showCredit, ...(spaceBefore ? { spaceBefore } : {}) } as Block];
  }
  if (block.type === "image-text" && value === "image") {
    const { id, image, caption, showCredit, spaceBefore, content } = block;
    // Words that stood beside the picture go on below it.
    return [{ ...newBlock("image"), id, image, caption, showCredit, ...(spaceBefore ? { spaceBefore } : {}) } as Block,
      ...(content.trim() ? [{ ...newBlock("text"), content } as Block] : [])];
  }
  return [block];
}

/** The versions of a page that was just added. Once something is written on it, its layout is left alone. */
export function pageVersions(page: ArticlePage, layout: CompositionId): Versions | null {
  const first = page.blocks[0];
  if (page.blocks.length === 1 && first.type === "contents") return { label: "Contents", value: first.style, options: CONTENTS_STYLES };
  if (page.blocks.length === 1 && first.type === "cover") return { label: "Cover", value: first.style, options: COVER_STYLES };
  if (pageHasContent(page)) return null;
  const kind = PAGE_KINDS.find((item) => item.layouts.some((option) => option.id === layout));
  return kind && kind.layouts.length > 1 ? { label: kind.label, value: layout, options: kind.layouts.map(({ id, label }) => ({ value: id, label })) } : null;
}

export function pageInVersion(page: ArticlePage, value: string): ArticlePage {
  const first = page.blocks[0];
  if (first?.type === "contents" || first?.type === "cover") return { ...page, blocks: [{ ...first, style: value } as Block] };
  return { ...page, blocks: compositionBlocks(value as CompositionId) };
}
