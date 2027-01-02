/**
 * Catalogue: designed publications, independent of the Notebook.
 *
 *   Notebook  = working knowledge (knowledge_records, edited while thinking)
 *   Catalogue = designed publications (catalogue_articles, laid out on A4 pages)
 *
 * The two are connected only by an explicit conversion, which COPIES a note's
 * text into a new article. An article never reads its source note again, so
 * editing or deleting that note cannot change or destroy the article.
 *
 * Tables (see supabase/migrations/20261030090000_catalogue_publications.sql):
 *   catalogue_subjects → catalogue_volumes → catalogue_articles
 * Articles may belong to a subject without a volume, or to neither.
 * Pages are stored inside the article row as ordered JSON (position = index).
 */

import { CALLOUT_VARIANTS, LIST_SEPARATOR, inlinePlain, isDateLine, unprotectLine, type CalloutVariant } from "../noteFormat";

export const A4 = { widthMm: 210, heightMm: 297 } as const;
/** CSS pixels at 96 dpi; the browser lays the page out at exactly this size. */
export const MM_TO_PX = 96 / 25.4;
export const PAGE_WIDTH_PX = A4.widthMm * MM_TO_PX;
export const PAGE_HEIGHT_PX = A4.heightMm * MM_TO_PX;
/** PDF points. */
export const PAGE_WIDTH_PT = (A4.widthMm / 25.4) * 72;
export const PAGE_HEIGHT_PT = (A4.heightMm / 25.4) * 72;

export const LIMITS = {
  name: 120, title: 200, subtitle: 300, author: 120, edition: 80,
  caption: 600, credit: 600, quote: 4000, text: 60000, pages: 400, blocksPerPage: 60,
  /** Size of the stored page JSON, mirrored by a database check. */
  pagesBytes: 2_000_000,
} as const;

export type ArticleStatus = "draft" | "published";
export type TypographyPreset = "classical" | "literary" | "archive";
export type ColourPreset = "warm" | "white" | "dark";
export type SourceKind = "blank" | "notebook" | "docx";

export const TYPOGRAPHY_PRESETS: Array<{ id: TypographyPreset; label: string; description: string }> = [
  { id: "classical", label: "Classical", description: "Caslon titles, Garamond text, small capitals" },
  { id: "literary", label: "Literary", description: "Expressive headings, book-like paragraphs" },
  { id: "archive", label: "Modern Archive", description: "Refined serif, contemporary metadata" },
];
export const COLOUR_PRESETS: Array<{ id: ColourPreset; label: string; paper: string; ink: string; accent: string }> = [
  { id: "warm", label: "Warm", paper: "#F5F0E7", ink: "#3B2C24", accent: "#A47D58" },
  { id: "white", label: "White", paper: "#FFFFFF", ink: "#252321", accent: "#D8D6D2" },
  { id: "dark", label: "Dark", paper: "#211D1B", ink: "#F0E8DD", accent: "#B59670" },
];

// ---------------------------------------------------------------------------
// Images: a stored file plus a non-destructive frame (crop) description
// ---------------------------------------------------------------------------
export type AspectChoice = "original" | "3:2" | "4:3" | "1:1" | "4:5" | "2:3" | "16:9";
export const ASPECTS: AspectChoice[] = ["original", "3:2", "4:3", "1:1", "4:5", "2:3", "16:9"];
export type Attribution = {
  provider: "upload" | "wikimedia" | "docx";
  title?: string;
  author?: string;
  licence?: string;
  licenceUrl?: string;
  sourceUrl?: string;
};
export type ImageRef = {
  /** Object path in the private heuresis-catalogue-media bucket. Never changes for a given file. */
  path: string;
  width: number;
  height: number;
  mime: string;
  alt: string;
  /** Frame proportion. "original" keeps the file's own proportion. */
  aspect: AspectChoice;
  /** fill = the frame is covered (cropping by zoom and focal point); fit = the whole image is shown. */
  fit: "fill" | "fit";
  /** 1 … 4: magnification beyond what is needed to cover the frame. */
  zoom: number;
  /** Point of the original (0–1) kept in view when cropping. */
  focalX: number;
  focalY: number;
  attribution: Attribution | null;
};

// ---------------------------------------------------------------------------
// Layout blocks: a small, curated set
// ---------------------------------------------------------------------------
export type Spacing = "none" | "small" | "medium" | "large";
export type BlockBase = { id: string; spaceBefore?: Spacing };
export type CoverBlock = BlockBase & {
  type: "cover";
  /** Title, subtitle and author are the article's own fields; the cover shows them. */
  kicker: string;
  image: ImageRef | null;
  style: "framed" | "full-bleed" | "plain";
};
export type HeadingBlock = BlockBase & {
  type: "heading";
  /** "opening" shows the article title, subtitle and author; "section" has its own text. */
  level: "opening" | "section" | "subheading";
  kicker: string;
  text: string;
  /** Standfirst / section introduction, in the Heuresis note format. */
  intro: string;
  align: "left" | "center";
};
export type TextBlock = BlockBase & {
  type: "text";
  /** Heuresis note format (Markdown subset): paragraphs, ## subheadings, lists, **bold**, *italic*. */
  content: string;
  columns: 1 | 2;
  align: "justify" | "left";
  dropCap: boolean;
  callout?: CalloutVariant;
  calloutLabel?: string;
  /**
   * Set when the overflow flow divided a text block: true when the division fell inside
   * a paragraph, "paragraph" when it fell between paragraphs. Such a part is joined
   * back to the text before it whenever the two meet on one page again.
   */
  continued?: true | "paragraph";
  /** The spaces and empty lines that stood at the division, so joining gives back the same text. */
  seam?: string;
};
export type ImageBlock = BlockBase & {
  type: "image";
  image: ImageRef | null;
  size: "full" | "wide" | "half" | "third";
  placement: "left" | "center" | "right";
  /** Edge-to-edge across the page width (full size only). */
  bleed: boolean;
  caption: string;
  showCredit: boolean;
  /** The proportion proposed for an empty frame (page layouts); used when a picture is placed. */
  frame?: AspectChoice;
};
export type ImageTextBlock = BlockBase & {
  type: "image-text";
  image: ImageRef | null;
  side: "left" | "right";
  /** Share of the width given to the image, in percent. */
  ratio: 33 | 40 | 50;
  content: string;
  caption: string;
  showCredit: boolean;
  frame?: AspectChoice;
};
export type QuoteBlock = BlockBase & {
  type: "quote";
  text: string;
  attribution: string;
  style: "centred" | "pull";
};
export type DividerBlock = BlockBase & {
  type: "divider";
  /** "lines" is ruled writing space for handwritten notes on a printed page. */
  style: "rule" | "ornament" | "space" | "lines";
  /** Number of ruled lines (style "lines" only). */
  lines?: number;
};
export type CaptionBlock = BlockBase & { type: "caption"; text: string; source: string };

/**
 * Discreet document details (level, date, source, reference…) shown as one line,
 * with the optional Heuresis mark. The role lets export preferences leave the date
 * or the source out of a PDF without changing the document.
 */
export type DetailRole = "level" | "date" | "source" | "reference" | "other";
export const DETAIL_ROLES: readonly DetailRole[] = ["level", "date", "source", "reference", "other"];
export type DetailItem = { role: DetailRole; label: string; value: string };
/**
 * The designed looks of a one-page lesson sheet (Didactica). A look decides the fonts,
 * colours, margins and arrangement of the whole document; the content stays the same,
 * so a sheet can change from one look to another at any time.
 */
export type SheetLook = "clear" | "professional" | "literature";
export const SHEET_LOOKS: ReadonlyArray<{ id: SheetLook; label: string; description: string }> = [
  { id: "clear", label: "Clear", description: "White, with a blue-green heading for every part" },
  { id: "professional", label: "Professional", description: "White and navy, the summary first, words in three columns" },
  { id: "literature", label: "Literature", description: "Cream and burgundy, like a page from a novel" },
];
/** The look of a new sheet until another one is chosen on this device. */
export const DEFAULT_SHEET_LOOK: SheetLook = "literature";
const LOOK_IDS: readonly SheetLook[] = ["clear", "professional", "literature"];
export const isSheetLook = (value: unknown): value is SheetLook => LOOK_IDS.includes(value as SheetLook);
/** Start of the source label of a document made from the one-page template (followed by its look). */
export const ONE_PAGE_LABEL = "Didactica · German · One page";
/** "tight" is the last step for a one-page sheet with a long lesson (looks only). */
export type SheetDensity = "compact" | "tight";
export type DetailsBlock = BlockBase & {
  type: "details"; items: DetailItem[]; mark: boolean;
  /** "mono": the document prints in black and white (no tints, the mark without its colour). */
  tone?: "mono";
  /** "compact": slightly smaller type and tighter spacing, to keep a sheet on one page. */
  density?: SheetDensity;
  /** The look of a one-page lesson sheet (see SHEET_LOOKS). */
  look?: SheetLook;
};
export const DETAIL_LIMITS = { items: 8, label: 40, value: 200 } as const;
export const LINES_RANGE = { min: 2, max: 30, default: 6 } as const;

export type ContentsStyle = "classical" | "editorial" | "minimal";
export type OutlineEntry = { key: string; title: string; level: number };
export type ContentsBlock = BlockBase & { type: "contents"; title: string; style: ContentsStyle; outline?: OutlineEntry[] };

/**
 * A block of a type this version does not know (made by a newer version of Heuresis).
 * It is kept exactly as stored, shown in the designer as a short note, left out when
 * reading and in PDFs, and written back unchanged (see serialisePages).
 */
export type UnknownBlock = BlockBase & { type: "unknown"; original: Record<string, unknown> };

export type Block = ContentsBlock | CoverBlock | HeadingBlock | TextBlock | ImageBlock | ImageTextBlock | QuoteBlock | DividerBlock | CaptionBlock | DetailsBlock | UnknownBlock;
export type BlockType = Block["type"];

export const BLOCK_LABELS: Record<BlockType, string> = {
  contents: "Table of contents", cover: "Cover page", heading: "Heading", text: "Text", image: "Picture",
  "image-text": "Picture beside text", quote: "Quotation", divider: "Divider", caption: "Caption and source",
  details: "Details", unknown: "Block from a newer version",
};

export type ArticlePage = {
  id: string; blocks: Block[]; name?: string;
  /**
   * Added by the app because the page before it was full: its content continues that page and
   * goes back when there is room again. Every page without this mark was made on purpose, and
   * its beginning never moves. An older version that drops the mark therefore joins nothing.
   */
  flow?: true;
  /** Book style (see articleIndents). Kept with the pages, so it needs no column of its own. */
  indent?: true;
};

export type CatalogueSubject = {
  id: string; user_id: string; name: string; sort_order: number; created_at: string; updated_at: string;
  description: string; illustration: ImageRef | null;
};
export type CatalogueVolume = {
  id: string; user_id: string; subject_id: string | null;
  title: string; subtitle: string; edition: string; edition_date: string | null;
  cover: ImageRef | null; sort_order: number; created_at: string; updated_at: string;
};
export type CatalogueFolder = { id: string; user_id: string; subject_id: string; name: string; created_at: string; illustration?: ImageRef | null; symbol?: string | null };
export type CatalogueArticle = {
  id: string; user_id: string;
  title: string; subtitle: string; author: string;
  subject_id: string | null; volume_id: string | null; volume_order: number; folder_id?: string | null;
  source_note_id: string | null; source_kind: SourceKind; source_label: string;
  status: ArticleStatus; published_at: string | null;
  typography_preset: TypographyPreset; colour_preset: ColourPreset;
  page_numbers: boolean; running_header: boolean;
  cover: ImageRef | null;
  pages: ArticlePage[];
  created_at: string; updated_at: string;
};
export type CatalogueSnapshot = { subjects: CatalogueSubject[]; volumes: CatalogueVolume[]; articles: CatalogueArticle[]; folders?: CatalogueFolder[] };
export const EMPTY_CATALOGUE: CatalogueSnapshot = { subjects: [], volumes: [], articles: [] };

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------
export function uid() {
  return crypto.randomUUID();
}

/** "lines" is the Add block menu's Writing lines: a divider with ruled writing space. */
export function newBlock(type: BlockType | "lines"): Block {
  const id = uid();
  switch (type) {
    case "lines": return { id, type: "divider", style: "lines", lines: LINES_RANGE.default };
    case "contents": return { id, type, title: "Contents", style: "classical" };
    case "cover": return { id, type, kicker: "", image: null, style: "framed" };
    case "heading": return { id, type, level: "section", kicker: "", text: "", intro: "", align: "left" };
    case "text": return { id, type, content: "", columns: 1, align: "justify", dropCap: false };
    case "image": return { id, type, image: null, size: "full", placement: "center", bleed: false, caption: "", showCredit: true };
    case "image-text": return { id, type, image: null, side: "left", ratio: 40, content: "", caption: "", showCredit: true };
    case "quote": return { id, type, text: "", attribution: "", style: "centred" };
    case "divider": return { id, type, style: "ornament" };
    case "caption": return { id, type, text: "", source: "" };
    case "unknown": throw new Error("A block from a newer version cannot be created here.");
    case "details": return { id, type, mark: true, items: [
      { role: "level", label: "Level", value: "" }, { role: "date", label: "Date", value: "" },
      { role: "source", label: "Source", value: "" }, { role: "reference", label: "Reference", value: "" },
    ] };
  }
}

export function newPage(blocks: Block[] = []): ArticlePage {
  return { id: uid(), blocks };
}

export function openingBlock(): HeadingBlock {
  return { ...(newBlock("heading") as HeadingBlock), level: "opening" };
}

export function blankArticle(userId: string, input: Partial<Pick<CatalogueArticle, "title" | "subject_id" | "volume_id" | "folder_id" | "typography_preset" | "colour_preset">> = {}): CatalogueArticle {
  const now = new Date().toISOString();
  const text = newBlock("text") as TextBlock;
  return {
    id: uid(), user_id: userId,
    title: (input.title ?? "").trim(), subtitle: "", author: "",
    subject_id: input.subject_id ?? null, volume_id: input.volume_id ?? null, volume_order: 0,
    ...(input.folder_id ? { folder_id: input.folder_id } : {}),
    source_note_id: null, source_kind: "blank", source_label: "",
    status: "draft", published_at: null,
    typography_preset: input.typography_preset ?? "classical", colour_preset: input.colour_preset ?? "warm",
    page_numbers: true, running_header: false, cover: null,
    pages: [newPage([openingBlock(), text])],
    created_at: now, updated_at: now,
  };
}

// ---------------------------------------------------------------------------
// Defensive normalisation of rows read from the database (or a device cache)
// ---------------------------------------------------------------------------
const str = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);
const nullable = (value: unknown) => (typeof value === "string" && value ? value : null);
const num = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  (typeof value === "string" && (allowed as readonly string[]).includes(value) ? value as T : fallback);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const isoTime = (value: unknown) => {
  if (typeof value !== "string" || !value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};
const SPACINGS = ["none", "small", "medium", "large"] as const;

export function normaliseImage(raw: unknown): ImageRef | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const path = str(row.path);
  if (!path) return null;
  const attribution = row.attribution && typeof row.attribution === "object" && !Array.isArray(row.attribution)
    ? row.attribution as Record<string, unknown> : null;
  return {
    path,
    width: Math.max(1, Math.round(num(row.width, 1200))),
    height: Math.max(1, Math.round(num(row.height, 800))),
    mime: str(row.mime, "image/jpeg"),
    alt: str(row.alt).slice(0, 300),
    aspect: oneOf(row.aspect, ASPECTS, "original"),
    fit: oneOf(row.fit, ["fill", "fit"] as const, "fill"),
    zoom: clamp(num(row.zoom, 1), 1, 4),
    focalX: clamp(num(row.focalX, 0.5), 0, 1),
    focalY: clamp(num(row.focalY, 0.5), 0, 1),
    attribution: attribution ? {
      provider: oneOf(attribution.provider, ["upload", "wikimedia", "docx"] as const, "upload"),
      title: str(attribution.title).slice(0, 300) || undefined,
      author: str(attribution.author).slice(0, 300) || undefined,
      licence: str(attribution.licence).slice(0, 120) || undefined,
      licenceUrl: safeUrl(attribution.licenceUrl),
      sourceUrl: safeUrl(attribution.sourceUrl),
    } : null,
  };
}

function safeUrl(value: unknown) {
  const text = str(value);
  return /^https:\/\/[^\s"'<>]+$/i.test(text) ? text.slice(0, 600) : undefined;
}

const frameHint = (value: unknown): { frame?: AspectChoice } =>
  (typeof value === "string" && value !== "original" && (ASPECTS as readonly string[]).includes(value) ? { frame: value as AspectChoice } : {});

/** Width / height of an empty frame: its proposed proportion, or 3:2. */
export function emptyFrameAspect(frame: AspectChoice | undefined) {
  if (!frame || frame === "original") return 1.5;
  const [w, h] = frame.split(":").map(Number);
  return w / h;
}

/** Picture frames still waiting for a picture. They are left out when reading and in PDFs. */
export function emptyPictureFrames(article: Pick<CatalogueArticle, "pages">) {
  let count = 0;
  for (const page of article.pages) for (const block of page.blocks)
    if ((block.type === "image" || block.type === "image-text" || (block.type === "cover" && block.style !== "plain")) && !block.image) count += 1;
  return count;
}

export function normaliseBlock(raw: unknown): Block | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const id = str(row.id) || uid();
  const spaceBefore = row.spaceBefore === undefined ? undefined : oneOf(row.spaceBefore, SPACINGS, "medium");
  const base = spaceBefore ? { id, spaceBefore } : { id };
  switch (row.type) {
    case "contents": {
      const outline = Array.isArray(row.outline) ? row.outline.slice(0, 1000).flatMap((entry): OutlineEntry[] => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
        const item = entry as Record<string, unknown>;
        const title = str(item.title).trim().slice(0, LIMITS.title);
        return title ? [{ key: str(item.key) || uid(), title, level: item.level === 1 ? 1 : 0 }] : [];
      }) : [];
      return { ...base, type: "contents", title: str(row.title, "Contents").slice(0, LIMITS.title), style: oneOf(row.style, ["classical", "editorial", "minimal"] as const, "classical"), ...(outline.length ? { outline } : {}) };
    }
    case "cover": return { ...base, type: "cover", kicker: str(row.kicker).slice(0, LIMITS.subtitle), image: normaliseImage(row.image), style: oneOf(row.style, ["framed", "full-bleed", "plain"] as const, "framed") };
    case "heading": return { ...base, type: "heading", level: oneOf(row.level, ["opening", "section", "subheading"] as const, "section"), kicker: str(row.kicker).slice(0, LIMITS.subtitle), text: str(row.text).slice(0, LIMITS.title), intro: str(row.intro).slice(0, LIMITS.quote), align: oneOf(row.align, ["left", "center"] as const, "left") };
    case "text": {
      const callout = CALLOUT_VARIANTS.find((variant) => variant === row.callout);
      const continued = row.continued === true || row.continued === "paragraph" ? row.continued : undefined;
      const seam = continued && typeof row.seam === "string" && /^\s*$/.test(row.seam) ? row.seam.slice(0, 200) : undefined;
      return {
        ...base, type: "text", content: str(row.content).slice(0, LIMITS.text),
        columns: row.columns === 2 ? 2 : 1, align: oneOf(row.align, ["justify", "left"] as const, "justify"),
        dropCap: row.dropCap === true, ...(callout ? { callout, ...(str(row.calloutLabel).trim() ? { calloutLabel: str(row.calloutLabel).trim().slice(0, LIMITS.name) } : {}) } : {}), ...(continued ? { continued } : {}), ...(seam !== undefined ? { seam } : {}),
      };
    }
    case "image": return { ...base, type: "image", image: normaliseImage(row.image), size: oneOf(row.size, ["full", "wide", "half", "third"] as const, "full"), placement: oneOf(row.placement, ["left", "center", "right"] as const, "center"), bleed: row.bleed === true, caption: str(row.caption).slice(0, LIMITS.caption), showCredit: row.showCredit !== false, ...frameHint(row.frame) };
    case "image-text": return { ...base, type: "image-text", image: normaliseImage(row.image), side: oneOf(row.side, ["left", "right"] as const, "left"), ratio: row.ratio === 33 || row.ratio === 50 ? row.ratio : 40, content: str(row.content).slice(0, LIMITS.text), caption: str(row.caption).slice(0, LIMITS.caption), showCredit: row.showCredit !== false, ...frameHint(row.frame) };
    case "quote": return { ...base, type: "quote", text: str(row.text).slice(0, LIMITS.quote), attribution: str(row.attribution).slice(0, LIMITS.credit), style: oneOf(row.style, ["centred", "pull"] as const, "centred") };
    case "divider": {
      const style = oneOf(row.style, ["rule", "ornament", "space", "lines"] as const, "ornament");
      return style === "lines"
        ? { ...base, type: "divider", style, lines: Math.round(clamp(num(row.lines, LINES_RANGE.default), LINES_RANGE.min, LINES_RANGE.max)) }
        : { ...base, type: "divider", style };
    }
    case "caption": return { ...base, type: "caption", text: str(row.text).slice(0, LIMITS.caption), source: str(row.source).slice(0, LIMITS.credit) };
    case "details": {
      const items = (Array.isArray(row.items) ? row.items : []).slice(0, DETAIL_LIMITS.items).flatMap((entry): DetailItem[] => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
        const item = entry as Record<string, unknown>;
        return [{ role: oneOf(item.role, DETAIL_ROLES, "other"), label: str(item.label).slice(0, DETAIL_LIMITS.label), value: str(item.value).slice(0, DETAIL_LIMITS.value) }];
      });
      return { ...base, type: "details", items, mark: row.mark !== false, ...(row.tone === "mono" ? { tone: "mono" as const } : {}), ...(row.density === "compact" || row.density === "tight" ? { density: row.density } : {}), ...(isSheetLook(row.look) ? { look: row.look } : {}) };
    }
    default:
      // A type from a newer version is kept as it is, never dropped.
      if (typeof row.type !== "string" || !row.type.trim() || row.type === "unknown") return null;
      return { id, type: "unknown", original: { ...row, id } };
  }
}

/**
 * Stored page format. Version 2 adds the Details block and ruled writing lines. Every
 * save by this version marks the first page with the format it needs ("format"); a
 * client older than version 2 drops that key, and the database refuses its save when
 * the stored article contains version-2 blocks (migration 20261213180000), so an old
 * build cannot silently remove blocks it cannot show.
 */
export const PAGES_FORMAT = 2;
/**
 * A study document (Didactica): made from a Didactica template, or carrying a Details
 * block. Its pages use the study-sheet look; removing the Details line does not change that.
 */
export function isStudyArticle(article: Pick<CatalogueArticle, "pages" | "source_label">) {
  return article.source_label.startsWith("Didactica") || article.pages.some((page) => page.blocks.some((block) => block.type === "details"));
}
/**
 * The look of a one-page sheet, or null for every other article. It is kept in the
 * Details block. If that was lost (a version of Heuresis from before the looks saved the
 * document, or the line was deleted), the look it was made with is read from the label.
 */
export function sheetLook(article: Pick<CatalogueArticle, "pages" | "source_label">): SheetLook | null {
  for (const page of article.pages) for (const block of page.blocks) if (block.type === "details" && block.look) return block.look;
  if (!article.source_label.startsWith(ONE_PAGE_LABEL)) return null;
  return SHEET_LOOKS.find((look) => article.source_label.includes(`· ${look.label}`))?.id ?? "clear";
}
/** The same article in another look (the Details block is added back if it was deleted). */
export function withSheetLook<T extends Pick<CatalogueArticle, "pages">>(article: T, look: SheetLook): T {
  let placed = false;
  const pages = article.pages.map((page) => ({ ...page, blocks: page.blocks.map((block) => {
    if (block.type !== "details" || placed) return block;
    placed = true;
    return { ...block, look };
  }) }));
  if (!placed && pages[0]) {
    const details: DetailsBlock = { ...(newBlock("details") as DetailsBlock), items: [], mark: false, look };
    const at = pages[0].blocks.findIndex((block) => block.type === "heading" && block.level === "opening") + 1;
    pages[0] = { ...pages[0], blocks: [...pages[0].blocks.slice(0, at), details, ...pages[0].blocks.slice(at)] };
  }
  return { ...article, pages };
}
export function pagesFormat(pages: ArticlePage[]) {
  return pages.some((page) => page.blocks.some((block) => block.type === "details" || block.type === "unknown"
    || (block.type === "divider" && block.style === "lines"))) ? 2 : 1;
}
/** The pages as stored: blocks from newer versions restored as they were, and the format mark. */
export function serialisePages(pages: ArticlePage[]): ArticlePage[] {
  const format = pagesFormat(pages);
  return pages.map((page, index) => ({
    ...page,
    blocks: page.blocks.map((block) => (block.type === "unknown" ? { ...block.original, id: block.id, ...(block.spaceBefore ? { spaceBefore: block.spaceBefore } : {}) } as unknown as Block : block)),
    ...(index === 0 ? { format } : {}),
  }));
}

export function normalisePages(raw: unknown): ArticlePage[] {
  const list = Array.isArray(raw) ? raw : [];
  const pages = list.slice(0, LIMITS.pages).flatMap((item): ArticlePage[] => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    const blocks = (Array.isArray(row.blocks) ? row.blocks : []).slice(0, LIMITS.blocksPerPage)
      .map(normaliseBlock).filter((block): block is Block => Boolean(block));
    return [{ id: str(row.id) || uid(), blocks, ...(str(row.name).trim() ? { name: str(row.name).trim().slice(0, LIMITS.name) } : {}),
      ...(row.flow === true ? { flow: true as const } : {}), ...(row.indent === true ? { indent: true as const } : {}) }];
  });
  return pages.length ? pages : [newPage()];
}

export function normaliseSubject(row: Record<string, unknown>): CatalogueSubject {
  const created = str(row.created_at, new Date().toISOString());
  return {
    id: str(row.id), user_id: str(row.user_id), name: str(row.name),
    description: str(row.description), illustration: normaliseImage(row.illustration),
    sort_order: num(row.sort_order, 0), created_at: created, updated_at: str(row.updated_at, created),
  };
}
export function normaliseVolume(row: Record<string, unknown>): CatalogueVolume {
  const created = str(row.created_at, new Date().toISOString());
  return {
    id: str(row.id), user_id: str(row.user_id), subject_id: nullable(row.subject_id),
    title: str(row.title), subtitle: str(row.subtitle), edition: str(row.edition),
    edition_date: nullable(row.edition_date), cover: normaliseImage(row.cover),
    sort_order: num(row.sort_order, 0), created_at: created, updated_at: str(row.updated_at, created),
  };
}
export function normaliseArticle(row: Record<string, unknown>): CatalogueArticle {
  const created = str(row.created_at, new Date().toISOString());
  return {
    id: str(row.id), user_id: str(row.user_id),
    title: str(row.title), subtitle: str(row.subtitle), author: str(row.author),
    subject_id: nullable(row.subject_id), volume_id: nullable(row.volume_id), volume_order: num(row.volume_order, 0),
    ...(Object.hasOwn(row, "folder_id") ? { folder_id: nullable(row.folder_id) } : {}),
    source_note_id: nullable(row.source_note_id), source_kind: oneOf(row.source_kind, ["blank", "notebook", "docx"] as const, "blank"),
    source_label: str(row.source_label),
    // The database answers in its own time-zone format; keep one form so a saved value compares equal.
    status: row.status === "published" ? "published" : "draft", published_at: isoTime(row.published_at),
    typography_preset: oneOf(row.typography_preset, ["classical", "literary", "archive"] as const, "classical"),
    colour_preset: oneOf(row.colour_preset, ["warm", "white", "dark"] as const, "warm"),
    page_numbers: row.page_numbers !== false, running_header: row.running_header === true,
    cover: normaliseImage(row.cover),
    pages: normalisePages(row.pages),
    created_at: created, updated_at: str(row.updated_at, created),
  };
}

// ---------------------------------------------------------------------------
// Validation (mirrors the database checks so errors are explained before saving)
// ---------------------------------------------------------------------------
export function cleanName(value: string, max: number = LIMITS.name, label = "The name") {
  const clean = value.trim().replace(/\s+/g, " ");
  if (!clean) throw new Error(`${label} cannot be empty.`);
  if (clean.length > max) throw new Error(`${label} can be at most ${max} characters.`);
  return clean;
}

export function validateArticle(article: CatalogueArticle) {
  if (article.title.length > LIMITS.title) throw new Error(`The title can be at most ${LIMITS.title} characters.`);
  if (article.subtitle.length > LIMITS.subtitle) throw new Error(`The subtitle can be at most ${LIMITS.subtitle} characters.`);
  if (article.author.length > LIMITS.author) throw new Error(`The author can be at most ${LIMITS.author} characters.`);
  if (!article.pages.length) throw new Error("An article needs at least one page.");
  if (article.pages.length > LIMITS.pages) throw new Error(`An article can have at most ${LIMITS.pages} pages.`);
  const bytes = new TextEncoder().encode(JSON.stringify(article.pages)).length;
  if (bytes > LIMITS.pagesBytes) throw new Error("This article is too large to save as one publication. Split it into two articles.");
}

// ---------------------------------------------------------------------------
// Page operations (pure: return a new page list)
// ---------------------------------------------------------------------------
export function clonePageWithNewIds(page: ArticlePage): ArticlePage {
  // A copy stands on its own: it does not continue the page before it.
  const { flow: _flow, ...rest } = page;
  return { ...rest, id: uid(), blocks: page.blocks.map((block, index) => {
    const copy = { ...structuredClone(block), id: uid() };
    if (index === 0 && copy.type === "text") { delete copy.continued; delete copy.seam; }
    return copy;
  }) };
}
/** Parts of one divided text: the second continues the first. */
export function continuesText(previous: Block | undefined, next: Block | undefined): next is TextBlock {
  return previous?.type === "text" && next?.type === "text" && Boolean(next.continued)
    && previous.columns === next.columns && previous.callout === next.callout && previous.calloutLabel === next.calloutLabel;
}
/** Whether a page only continues the one before it, so that content may move between the two. */
export function continuesPage(pages: ArticlePage[], index: number): boolean {
  const page = pages[index];
  const previous = pages[index - 1];
  if (!page || !previous || isCoverPage(page) || isCoverPage(previous)) return false;
  return page.flow === true || continuesText(previous.blocks[previous.blocks.length - 1], page.blocks[0]);
}
/** Makes a page start on its own (a deliberate break) or continue the page before it. */
export function withPageFlow(pages: ArticlePage[], pageId: string, on: boolean): ArticlePage[] {
  return pages.map((page) => {
    if (page.id !== pageId) return page;
    const { flow: _flow, ...own } = page;
    if (on) return { ...own, flow: true as const };
    const [first, ...others] = own.blocks;
    if (first?.type !== "text" || !first.continued) return own;
    const { continued: _continued, seam: _seam, ...text } = first;
    return { ...own, blocks: [text, ...others] };
  });
}
export function insertPage(pages: ArticlePage[], index: number, page: ArticlePage = newPage()): ArticlePage[] {
  const next = [...pages];
  next.splice(clamp(index, 0, pages.length), 0, page);
  return next;
}
export function duplicatePage(pages: ArticlePage[], pageId: string): ArticlePage[] {
  const index = pages.findIndex((page) => page.id === pageId);
  if (index < 0) return pages;
  return insertPage(pages, index + 1, clonePageWithNewIds(pages[index]));
}
export function deletePage(pages: ArticlePage[], pageId: string): ArticlePage[] {
  return deletePagesPreservingContents(pages, new Set([pageId]));
}
/** Page deletion removes the body, but keeps the contents plan. To remove the
 * contents itself, delete its block explicitly. Unplaced headings have no folio. */
export function deletePagesPreservingContents(pages: ArticlePage[], ids: ReadonlySet<string>): ArticlePage[] {
  const contents = pages.flatMap((page) => page.blocks.filter((block): block is ContentsBlock => block.type === "contents"));
  const retained = new Map(contents.map((block) => {
    const outline = contentsEntries(pages, block).map(({ key, title, level }) => ({ key, title, level }));
    // An empty plan is not stored, so it must not count as a change that still has to be saved.
    return [block.id, outline.length ? { ...block, outline } : block];
  }));
  const next = pages.filter((page) => !ids.has(page.id)).map((page) => ({
    ...page, blocks: page.blocks.map((block) => retained.get(block.id) ?? block),
  }));
  const present = new Set(next.flatMap((page) => page.blocks.map((block) => block.id)));
  const missing = [...retained.values()].filter((block) => !present.has(block.id));
  if (missing.length) {
    const index = next[0] && isCoverPage(next[0]) ? 1 : 0;
    next.splice(index, 0, newPage(missing));
  }
  return next.length ? next : [newPage()];
}
export function movePage(pages: ArticlePage[], pageId: string, toIndex: number): ArticlePage[] {
  const from = pages.findIndex((page) => page.id === pageId);
  if (from < 0) return pages;
  const next = [...pages];
  const [page] = next.splice(from, 1);
  next.splice(clamp(toIndex, 0, next.length), 0, page);
  return next;
}

export function updateBlock(pages: ArticlePage[], blockId: string, patch: Partial<Block>): ArticlePage[] {
  return pages.map((page) => page.blocks.some((block) => block.id === blockId)
    ? { ...page, blocks: page.blocks.map((block) => block.id === blockId ? { ...block, ...patch } as Block : block) }
    : page);
}
export function removeBlock(pages: ArticlePage[], blockId: string): ArticlePage[] {
  return pages.map((page) => ({ ...page, blocks: page.blocks.filter((block) => block.id !== blockId) }));
}
export function insertBlock(pages: ArticlePage[], pageId: string, index: number, block: Block): ArticlePage[] {
  return pages.map((page) => {
    if (page.id !== pageId) return page;
    const blocks = [...page.blocks];
    blocks.splice(clamp(index, 0, blocks.length), 0, block);
    return { ...page, blocks };
  });
}
export function findBlock(pages: ArticlePage[], blockId: string): { page: ArticlePage; pageIndex: number; block: Block; index: number } | null {
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    const page = pages[pageIndex];
    const index = page.blocks.findIndex((block) => block.id === blockId);
    if (index >= 0) return { page, pageIndex, block: page.blocks[index], index };
  }
  return null;
}

/** Page navigation labels are independent from printed headings and folios. */
export function pageNavigationName(page: ArticlePage): string {
  if (page.name?.trim()) return page.name.trim();
  if (isCoverPage(page)) return "Cover";
  for (const block of page.blocks) {
    if (block.type === "contents") return block.title.trim() || "Contents";
    if (block.type === "heading" && block.level !== "opening" && block.text.trim()) return block.text.trim();
  }
  return "";
}
/** Whether the article sets its paragraphs in book style, with an indented first line. */
export function articleIndents(article: Pick<CatalogueArticle, "pages">) {
  return article.pages.some((page) => page.indent);
}
export function withParagraphIndent(pages: ArticlePage[], on: boolean): ArticlePage[] {
  return pages.map(({ indent: _previous, ...page }) => (on ? { ...page, indent: true as const } : page));
}
export function isCoverPage(page: ArticlePage) {
  return page.blocks.some((block) => block.type === "cover");
}

// ---------------------------------------------------------------------------
// Reading helpers
// ---------------------------------------------------------------------------
export function articleTitle(article: Pick<CatalogueArticle, "title">) {
  return article.title.trim() || "Untitled article";
}
export function articleImages(article: CatalogueArticle): ImageRef[] {
  const images: ImageRef[] = [];
  if (article.cover) images.push(article.cover);
  for (const page of article.pages) for (const block of page.blocks) {
    if ((block.type === "cover" || block.type === "image" || block.type === "image-text") && block.image) images.push(block.image);
  }
  return images;
}
/** The gallery cover: an explicit cover, else the first illustration. */
export function articleCoverImage(article: CatalogueArticle): ImageRef | null {
  return articleImages(article)[0] ?? null;
}
/** The words of a stored text, without any of the signs that stand for its formatting. */
export function plainText(markdown: string) {
  return markdown.split("\n").map((line) => {
    if (line === LIST_SEPARATOR || /^\{table:\w+\}\s*$/.test(line) || /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line)) return "";
    const own = line.replace(/^\s*(?:>\s?)+(\[![a-z]+\]\s*$)?/i, "").replace(/^\s{0,3}#{1,6}\s+/, "");
    const words = isDateLine(own) ? own : own.replace(/^\s*([-*•]|\d+[.)])\s+/, "");
    const cells = /^\s*\|/.test(words) ? words.replace(/(?<!\\)\|/g, " ").replace(/\\\|/g, "|") : words;
    return inlinePlain(unprotectLine(cells));
  }).join(" ").replace(/\s+/g, " ").trim();
}
/** Derive the contents from the current page order, never from cached page numbers. */
export function articleContents(pages: ArticlePage[], folioOffset = 0) {
  const entries: { key: string; title: string; page: number; level: number; number: number }[] = [];
  let number = 0;
  pages.forEach((page, index) => {
    for (const block of page.blocks) {
      if (block.type === "heading" && block.level !== "opening" && block.text.trim()) {
        const sub = block.level === "subheading";
        entries.push({ key: block.id, title: block.text.trim(), page: index + 1 + folioOffset, level: sub ? 1 : 0, number: sub ? 0 : ++number });
      }
      if (block.type === "text" || block.type === "image-text") {
        block.content.split("\n").forEach((line, lineIndex) => {
          const match = /^ {0,3}(#{2,6})[ \t]+(.+?)\s*$/.exec(line);
          if (!match) return;
          const title = plainText(match[2]).trim();
          if (title) entries.push({ key: block.id + "-" + lineIndex, title, page: index + 1 + folioOffset, level: 1, number: 0 });
        });
      }
    }
  });
  return entries;
}
/** Reconcile a preserved plan against current headings. Never reuse stale folios.
 * A re-created heading with the same title/level reattaches to the plan. */
export function contentsEntries(pages: ArticlePage[], block: ContentsBlock, folioOffset = 0) {
  const live = articleContents(pages, folioOffset);
  if (!block.outline?.length) return live;
  const used = new Set<number>();
  // Everything that has a page stands in page order; a planned entry without one keeps its
  // place behind the entry it followed in the plan.
  const waiting = new Map<number, OutlineEntry[]>();
  let after = -1;
  for (const saved of block.outline) {
    let index = live.findIndex((entry, i) => !used.has(i) && entry.key === saved.key);
    if (index < 0) index = live.findIndex((entry, i) => !used.has(i) && entry.level === saved.level && entry.title === saved.title);
    if (index >= 0) { used.add(index); after = index; }
    else waiting.set(after, [...(waiting.get(after) ?? []), saved]);
  }
  if (!waiting.size) return live;
  const unplaced = (index: number) => (waiting.get(index) ?? []).map((entry) => ({ ...entry, page: null, number: 0 }));
  const entries: (OutlineEntry & { page: number | null; number: number })[] = [...unplaced(-1), ...live.flatMap((entry, index) => [entry, ...unplaced(index)])];
  let number = 0;
  return entries.map((entry) => ({ ...entry, number: entry.level ? 0 : ++number }));
}
export function blockText(block: Block): string {
  switch (block.type) {
    case "text": case "image-text": return plainText(block.content) + (block.type === "image-text" && block.caption ? ` ${block.caption}` : "");
    case "heading": return [block.kicker, block.text, plainText(block.intro)].filter(Boolean).join(" ");
    case "quote": return [block.text, block.attribution].filter(Boolean).join(" ");
    case "caption": return [block.text, block.source].filter(Boolean).join(" ");
    case "image": return block.caption;
    case "cover": return block.kicker;
    case "contents": return block.title || "Contents";
    case "details": return block.items.map((item) => item.value).filter(Boolean).join(" ");
    default: return "";
  }
}
/** Whether deleting the page would remove anything the person wrote or chose (words or pictures). */
export function pageHasContent(page: ArticlePage) {
  return page.blocks.some((block) => blockText(block).trim() || ("image" in block && block.image) || block.type === "cover");
}
export function articleText(article: CatalogueArticle) {
  return [article.title, article.subtitle, article.author,
    ...article.pages.flatMap((page) => page.blocks.map(blockText))].filter(Boolean).join(" ");
}
export function articleExcerpt(article: CatalogueArticle, max = 180) {
  for (const page of article.pages) for (const block of page.blocks) {
    if (block.type === "heading" && block.level === "opening" && block.intro.trim()) return clip(plainText(block.intro), max);
    if (block.type === "text" && block.content.trim()) return clip(plainText(block.content), max);
  }
  return article.subtitle;
}
function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
export function wordCount(article: CatalogueArticle) {
  const text = article.pages.flatMap((page) => page.blocks.map(blockText)).join(" ");
  const latin = text.replace(/[㐀-鿿豈-﫿]/g, " ").split(/\s+/).filter(Boolean).length;
  const cjk = (text.match(/[㐀-鿿豈-﫿]/g) ?? []).length;
  return latin + cjk;
}

const ROMAN: Array<[number, string]> = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
export function roman(value: number) {
  let rest = Math.max(1, Math.min(3999, Math.floor(value)));
  let out = "";
  for (const [amount, glyph] of ROMAN) while (rest >= amount) { out += glyph; rest -= amount; }
  return out;
}

/** JSON with object keys in a fixed order (the database returns jsonb keys re-ordered). */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item as Record<string, unknown>).sort()
      .filter((key) => (item as Record<string, unknown>)[key] !== undefined)
      .map((key) => [key, (item as Record<string, unknown>)[key]]));
  }) ?? "null";
}

export function normaliseSearch(text: string) {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

export function sortArticles(articles: CatalogueArticle[]) {
  return [...articles].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}
export function volumeArticles(articles: CatalogueArticle[], volumeId: string) {
  return articles.filter((article) => article.volume_id === volumeId)
    .sort((a, b) => a.volume_order - b.volume_order || a.created_at.localeCompare(b.created_at));
}
