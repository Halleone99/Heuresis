/**
 * Builds Catalogue articles from Didactica templates and structured content.
 *
 * One pipeline for both kinds of template:
 *   built-in template  → skeleton(template)      ┐
 *   saved template     → copy of that article    ┴→ fill(skeleton, details, content)
 *
 * The result is an ordinary Catalogue article (opening, Details, section headings,
 * text with tables, ruled writing space): every block stays editable in the designer.
 */
import {
  SHEET_LOOKS, blankArticle, clonePageWithNewIds, isStudyArticle, newBlock, newPage, openingBlock, sheetLook, uid, withSheetLook,
  type Block, type CatalogueArticle, type DetailItem, type DetailsBlock, type DividerBlock, type HeadingBlock, type SheetLook, type TextBlock,
} from "../catalogue/model";
import { ADDED_LABEL, type ParsedDidactica, type ParsedSection } from "./format";
import { DIDACTICA_TEMPLATES, ONE_PAGE_TEMPLATE, SOURCE_PREFIX, headingKey, knownSection, templateById, type DidacticaTemplate, type SectionKind, type TemplateSection } from "./templates";
import { isPointList } from "./sheet";

export type LessonDetails = { title: string; subtitle: string; level: string; date: string; source: string; reference: string };
export const EMPTY_DETAILS: LessonDetails = { title: "", subtitle: "", level: "", date: "", source: "", reference: "" };

/** A template as Didactica uses it: built in, or one of the person's own articles. */
export type TemplateChoice =
  | { kind: "builtin"; template: DidacticaTemplate }
  | { kind: "saved"; article: CatalogueArticle };

export type BuildResult = { article: CatalogueArticle; notices: string[] };

const isSection = (block: Block): block is HeadingBlock => block.type === "heading" && block.level === "section";
const STUDY_TABLE = "{table:study}";

function emptyTable(columns: string[], rows = 4) {
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [STUDY_TABLE, line(columns), line(columns.map(() => "---")), ...Array.from({ length: rows }, () => line(columns.map(() => " ")))].join("\n");
}

/**
 * The open space of a one-page sheet: one empty pair of words to start with (Tab goes to
 * the translation, Enter adds another pair) and a line below it for anything else.
 */
const OPEN_SPACE = `${emptyTable(["Deutsch", "English"], 1)}\n`;

function textBlock(content: string, extra: Partial<TextBlock> = {}): TextBlock {
  return { ...(newBlock("text") as TextBlock), content, align: "left", ...extra };
}
function linesBlock(lines: number): DividerBlock {
  return { ...(newBlock("divider") as DividerBlock), style: "lines", lines };
}
function sectionHeading(text: string): HeadingBlock {
  return { ...(newBlock("heading") as HeadingBlock), level: "section", text };
}

function sectionBody(section: TemplateSection): Block[] {
  switch (section.kind) {
    case "table": return [textBlock(emptyTable(section.columns ?? ["", ""]))];
    case "personal": return [section.open ? textBlock(OPEN_SPACE) : linesBlock(section.lines ?? 6)];
    default: return [textBlock("")];
  }
}

/** The empty document of a built-in template: what "Start from the template" opens. */
export function skeleton(template: DidacticaTemplate, content: ParsedDidactica | null = null): Block[] {
  const opening: HeadingBlock = { ...openingBlock(), kicker: template.kicker };
  const details: DetailsBlock = { ...(newBlock("details") as DetailsBlock), items: template.details.map((item) => ({ ...item, value: "" })) };
  const wanted = template.sections.filter((section) => !section.optional || content?.sections.some((item) => knownSection(item.heading, template)?.key === section.key));
  return [opening, details, ...wanted.flatMap((section) => [sectionHeading(section.heading), ...sectionBody(section)])];
}

/** Every block of a saved template, with new ids (so the template itself is never shared). */
function savedSkeleton(article: CatalogueArticle): Block[] {
  return article.pages.flatMap((page) => clonePageWithNewIds(page).blocks).map((block) => {
    // A continued part of a divided text is joined again when the pages are laid out.
    if (block.type === "text" && block.continued) return { ...block, continued: undefined, seam: undefined } as TextBlock;
    return block;
  });
}

/** Template a section of a saved article corresponds to, inferred from its blocks. */
function inferKind(body: Block[], known?: TemplateSection | null): { kind: SectionKind; columns?: string[]; lines?: number } {
  // The open space of a one-page sheet holds a table, but it is the person's own section.
  if (known?.open) return { kind: "personal" };
  const lines = body.find((block): block is DividerBlock => block.type === "divider" && block.style === "lines");
  const text = body.filter((block): block is TextBlock => block.type === "text").map((block) => block.content).join("\n");
  const header = text.split("\n").find((line) => line.trim().startsWith("|"));
  if (header) return { kind: "table", columns: header.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()) };
  if (lines && !text.trim()) return { kind: "personal", lines: lines.lines };
  return { kind: "text" };
}

/** Sections of an article: each section heading with the blocks that follow it. */
function sectionsOf(blocks: Block[]) {
  const head: Block[] = [];
  const sections: Array<{ heading: HeadingBlock; body: Block[] }> = [];
  for (const block of blocks) {
    if (isSection(block)) sections.push({ heading: block, body: [] });
    else if (sections.length) sections[sections.length - 1].body.push(block);
    else head.push(block);
  }
  return { head, sections };
}

/** The structure of a saved template as a template description (for the AI prompt). */
export function describeSaved(article: CatalogueArticle): DidacticaTemplate {
  const blocks = savedSkeleton(article);
  const { head, sections } = sectionsOf(blocks);
  const opening = head.find((block): block is HeadingBlock => block.type === "heading" && block.level === "opening");
  const details = head.find((block): block is DetailsBlock => block.type === "details");
  const look = sheetLook(article);
  const base = look ? ONE_PAGE_TEMPLATE : DIDACTICA_TEMPLATES.find((template) => template.kicker && template.kicker === opening?.kicker) ?? null;
  return {
    id: `saved:${article.id}`, language: base?.language ?? (/chinese|中文/i.test(opening?.kicker ?? "") ? "Chinese" : "German"),
    purpose: base?.purpose ?? "preparation", name: article.title || "My template", kicker: opening?.kicker ?? "",
    description: "Your template", defaultSource: details?.items.find((item) => item.role === "source")?.value ?? base?.defaultSource ?? "",
    typography: article.typography_preset, colour: article.colour_preset,
    details: (details?.items ?? []).map(({ role, label }) => ({ role, label })), rules: base?.rules ?? [],
    ...(look ? { looks: true, hints: ONE_PAGE_TEMPLATE.hints } : {}),
    sections: sections.map(({ heading, body }) => {
      const known = knownSection(heading.text, base);
      const shape = inferKind(body, known);
      return {
        key: known?.key ?? headingKey(heading.text), heading: heading.text, ...shape,
        guidance: known?.guidance ?? "The material for this section.", example: shape.kind === "table" && known?.columns?.length === shape.columns?.length ? known?.example : undefined,
        ...(look && known?.titled ? { titled: true, aliases: known.aliases } : {}), ...(look && known?.open ? { open: true } : {}),
      };
    }),
  };
}

export function templateOf(choice: TemplateChoice): DidacticaTemplate {
  return choice.kind === "builtin" ? choice.template : describeSaved(choice.article);
}

function contentFor(section: ParsedSection, kind: SectionKind | undefined): Block[] {
  const blocks: Block[] = [];
  for (const part of section.parts) {
    // Tables in a table section use the study style (shaded header, first column set off).
    const markdown = kind === "table" || /^\|/m.test(part.markdown)
      ? part.markdown.replace(/(^|\n)(?=\|[^\n]*\|\n\|\s*:?-{3,})/g, (_match, start: string) => `${start}${STUDY_TABLE}\n`).replace(new RegExp(`\\{table:study\\}\\n\\{table:study\\}`, "g"), STUDY_TABLE)
      : part.markdown;
    if (part.added) blocks.push(textBlock(markdown, { callout: "comment", calloutLabel: part.label === ADDED_LABEL ? ADDED_LABEL : part.label }));
    else blocks.push(textBlock(markdown));
  }
  return blocks;
}

/**
 * The key points and the idiom of a one-page sheet in the one form its looks are made for,
 * whichever way an assistant punctuates them. Only marks are changed, never words:
 *   "**Label:** sentence" or "* **Label** – sentence"  →  "- **Label** sentence"
 *   "**idiom** – meaning"                              →  the idiom on its own line
 */
export function tidySheetPart(key: string, markdown: string): string {
  if (key === "points") return markdown.split("\n").map((line) => {
    const match = line.match(/^\s*(?:[-*+]\s+|\d+[.)]\s+)?\*\*(.+?)\s*[:：.]?\*\*\s*(?:[:：]|[–—-](?=\s))?\s*(.*)$/);
    return match ? `- **${match[1]}**${match[2] ? ` ${match[2]}` : ""}` : line;
  }).join("\n");
  if (key === "phrase") {
    const lines = markdown.split("\n").map((line) => line.replace(/^\s*[-*+]\s+(?=\*\*)/, "")).flatMap((line) => {
      const match = line.match(/^\*\*(.+?)\s*[:：]?\*\*\s*(?:[:：]|[–—-](?=\s))?\s*(.+)$/);
      return match ? [`**${match[1]}**`, match[2]] : [line];
    });
    if (lines[0] && !lines[0].includes("**") && lines.length > 1 && lines[0].length <= 80) lines[0] = `**${lines[0].trim()}**`;
    return lines.join("\n");
  }
  return markdown;
}

/** The lesson's own heading of a titled section: "Das Wichtigste: Warum Serien?" → "Warum Serien?". */
function ownTitle(heading: string, section: TemplateSection | null | undefined): string | null {
  if (!section?.titled) return null;
  const match = heading.match(/^(.+?)(?:\s*[:：]|\s+[–—-])\s+(.+)$/);
  if (!match) return null;
  const key = headingKey(match[1]);
  return [section.heading, ...(section.aliases ?? [])].some((name) => headingKey(name) === key) ? match[2].trim() : null;
}

function fillDetails(block: DetailsBlock, details: LessonDetails): DetailsBlock {
  const value = (item: DetailItem) => {
    const given = item.role === "other" ? "" : (details as Record<string, string>)[item.role] ?? "";
    return given.trim() ? given.trim() : item.value;
  };
  return { ...block, items: block.items.map((item) => ({ ...item, value: value(item) })) };
}

/**
 * Fills a template with the lesson details and, optionally, structured content.
 * With content: a section the content does not mention is left out (personal
 * sections stay, as writing space), and a section the template does not have is
 * added before the personal sections. Nothing from the content is dropped.
 */
export function fill(blocks: Block[], template: DidacticaTemplate | null, details: LessonDetails, content: ParsedDidactica | null): { blocks: Block[]; notices: string[] } {
  const notices: string[] = [];
  const { head, sections } = sectionsOf(blocks);
  const filledHead = head.map((block) => block.type === "details" ? fillDetails(block, details) : block);
  if (content?.preamble) filledHead.push(textBlock(content.preamble));
  if (!content) return { blocks: [...filledHead, ...sections.flatMap(({ heading, body }) => [heading, ...body])], notices };

  const used = new Set<number>();
  const match = (heading: string) => {
    const key = headingKey(heading);
    const target = knownSection(heading, template);
    const known = target?.key;
    const free = (test: (section: ParsedSection) => boolean) => content.sections.findIndex((section, index) => !used.has(index) && test(section));
    const named = free((section) => headingKey(section.heading) === key || (known !== undefined && knownSection(section.heading, template)?.key === known));
    if (named >= 0 || !target?.titled) return named;
    const titled = free((section) => ownTitle(section.heading, target) !== null);
    // Under a heading of the lesson's own, the key points are recognised by their form.
    return titled >= 0 ? titled : free((section) => !knownSection(section.heading, template) && isPointList(tidySheetPart("points", section.parts.map((part) => part.markdown).join("\n"))));
  };
  const out: Block[] = [...filledHead];
  const personal: Block[] = [];
  const left: string[] = [];
  for (const { heading, body } of sections) {
    const known = template?.looks ? knownSection(heading.text, template) : null;
    const shape = inferKind(body, known);
    const index = match(heading.text);
    if (index < 0) {
      if (shape.kind === "personal") personal.push(heading, ...body);
      else left.push(heading.text);
      continue;
    }
    used.add(index);
    const source = content.sections[index];
    const given = known?.titled && knownSection(source.heading, template)?.key !== known.key ? ownTitle(source.heading, known) ?? source.heading : null;
    const title = given ? { ...heading, text: given.slice(0, 200) } : heading;
    const filled = contentFor(known ? { ...source, parts: source.parts.map((part) => (part.added ? part : { ...part, markdown: tidySheetPart(known.key, part.markdown) })) } : source, shape.kind);
    if (!filled.length) { if (shape.kind === "personal") personal.push(heading, ...body); else left.push(heading.text); continue; }
    // The template's own extra blocks (ruled lines, callouts, spacing) are kept after the content.
    const kept = body.filter((block) => !(block.type === "text" && !block.callout) && !(block.type === "divider" && block.style === "lines" && shape.kind !== "personal"));
    (shape.kind === "personal" ? personal : out).push(title, ...filled, ...kept);
  }
  content.sections.forEach((section, index) => {
    if (used.has(index)) return;
    const filled = contentFor(section, knownSection(section.heading, template)?.kind);
    if (!filled.length) return;
    out.push(sectionHeading(section.heading), ...filled);
    notices.push(`“${section.heading}” is not in the template; it was added before your notes.`);
  });
  if (left.length) notices.push(`Left out because the content has nothing for ${left.length === 1 ? "it" : "them"}: ${left.join(", ")}. Add ${left.length === 1 ? "it" : "them"} back from Add block if needed.`);
  return { blocks: [...out, ...personal], notices };
}

export function buildDidacticaArticle(input: {
  userId: string; choice: TemplateChoice; details: LessonDetails; content: ParsedDidactica | null;
  /** The look of a one-page sheet (built-in one-page template only; a saved template has its own). */
  look?: SheetLook;
  placement?: Partial<Pick<CatalogueArticle, "subject_id" | "volume_id" | "folder_id">>;
}): BuildResult {
  const template = templateOf(input.choice);
  const merged: LessonDetails = { ...input.details };
  for (const key of ["title", "subtitle", "level", "date", "source", "reference"] as const) {
    if (!merged[key].trim() && input.content?.meta[key]) merged[key] = input.content.meta[key]!;
  }
  if (!merged.source.trim()) merged.source = template.defaultSource;
  const start = input.choice.kind === "builtin" ? skeleton(input.choice.template, input.content) : savedSkeleton(input.choice.article);
  const look = input.choice.kind === "builtin" && template.looks ? input.look ?? "clear" : null;
  const { blocks, notices } = fill(start, template, merged, input.content);
  const article = blankArticle(input.userId, {
    title: merged.title.slice(0, 200), subject_id: input.placement?.subject_id ?? null, volume_id: input.placement?.volume_id ?? null,
    folder_id: input.placement?.folder_id ?? null, typography_preset: template.typography, colour_preset: template.colour,
    // What a version of Heuresis from before the looks shows instead.
    ...(look === "literature" ? { typography_preset: "classical", colour_preset: "warm" } : {}),
  });
  const name = input.choice.kind === "builtin" ? `${template.language} · ${template.name}${look ? ` · ${SHEET_LOOKS.find((item) => item.id === look)!.label}` : ""}` : (input.choice.article.title || "My template");
  const made = look ? withSheetLook({ pages: [newPage(blocks)] }, look).pages : [newPage(blocks)];
  return {
    article: {
      ...article, subtitle: merged.subtitle.slice(0, 300), pages: made, page_numbers: true,
      source_kind: "blank", source_label: `${SOURCE_PREFIX} · ${name}${input.content ? " · from prepared content" : ""}`.slice(0, 300),
    },
    notices,
  };
}

/**
 * A template made from a document: its structure and look, without the lesson's words.
 * Headings, table columns, ruled lines, callout labels and detail names are kept;
 * text and table rows are emptied (a table keeps four blank rows).
 */
export function templateFromArticle(source: CatalogueArticle, userId: string, collectionId: string): CatalogueArticle {
  const savedPoints = new Set(sectionsOf(source.pages.flatMap((page) => page.blocks)).sections
    .filter(({ heading, body }) => !knownSection(heading.text, ONE_PAGE_TEMPLATE) && body.some((block) => block.type === "text" && isPointList(block.content)))
    .map(({ heading }) => heading.text));
  const look = sheetLook(source);
  let section: TemplateSection | null = null;
  const blocks = savedSkeleton(source).map((block): Block => {
    if (look && isSection(block)) {
      section = knownSection(block.text, ONE_PAGE_TEMPLATE);
      // "Warum Serien?" belongs to the lesson, not to the template.
      const next = savedPoints.has(block.text) ? ONE_PAGE_TEMPLATE.sections.find((item) => item.key === "points")! : null;
      return next ? { ...block, text: next.heading } : block;
    }
    if (section?.open && block.type === "text" && block.content.includes("|")) return { ...block, content: OPEN_SPACE };
    switch (block.type) {
      case "details": return { ...block, items: block.items.map((item) => ({ ...item, value: item.role === "source" ? item.value : "" })) };
      case "text": {
        const header = block.content.split("\n").findIndex((line) => line.trim().startsWith("|"));
        if (header >= 0) {
          const columns = block.content.split("\n")[header].trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
          return { ...block, content: emptyTable(columns) };
        }
        return { ...block, content: "" };
      }
      case "heading": return block.level === "opening" ? { ...block, intro: "" } : block;
      case "image": case "image-text": case "cover": return { ...block, image: null } as Block;
      default: return block;
    }
  }).filter((block, index, list) => !(block.type === "text" && block.callout && !block.content && list[index - 1]?.type === "text"));
  const now = new Date().toISOString();
  // Named after the kind of document (its label), not after the lesson it was made from.
  const kicker = blocks.find((block): block is HeadingBlock => block.type === "heading" && block.level === "opening")?.kicker.trim()
    || (look ? `German · One page · ${SHEET_LOOKS.find((item) => item.id === look)!.label}` : "");
  return {
    ...source, id: uid(), user_id: userId, title: (kicker ? `${kicker} — my template` : "My template").slice(0, 200),
    subtitle: "", subject_id: collectionId, volume_id: null, volume_order: 0, folder_id: null,
    status: "draft", published_at: null, cover: null, pages: [newPage(blocks)],
    source_kind: "blank", source_label: `${SOURCE_PREFIX} · template`, source_note_id: null, created_at: now, updated_at: now,
  };
}

/** Whether an article is a Didactica document (made from a template, or with a Details block). */
export function isDidacticaArticle(article: Pick<CatalogueArticle, "pages" | "source_label">) {
  return isStudyArticle(article);
}

/** Instructions for an external assistant (Claude, ChatGPT…) that produce Didactica Markdown. */
export function assistantPrompt(template: DidacticaTemplate, details: Partial<LessonDetails> = {}) {
  const purpose = template.purpose === "one-page" ? "a one-page summary of a lesson, to read on my computer"
    : template.purpose === "synthesis" ? "a synthesis of a lesson I have taken" : "a preparation sheet for a lesson I am about to take";
  const header = [
    "---",
    `template: ${template.id}`,
    `title: ${details.title?.trim() || "<the original lesson title, exactly as in the material>"}`,
    `subtitle: ${details.subtitle?.trim() || template.hints?.subtitle || "<optional: the title translated into English>"}`,
    ...template.details.filter((item) => item.role !== "other").map((item) => {
      const given = (details as Record<string, string | undefined>)[item.role]?.trim();
      const hint = item.role === "date" ? template.hints?.date ?? "<the lesson date if the material gives one, otherwise leave empty>"
        : item.role === "source" ? (template.defaultSource || "<where the lesson comes from, e.g. the course or textbook>")
          : item.role === "level" ? template.hints?.level ?? "<the level, e.g. B1.2 or HSK 3>" : "<the lesson number or code, if any>";
      return `${item.role}: ${given || hint}`;
    }),
    "---",
  ];
  const sections = template.sections.filter((section) => section.kind !== "personal").flatMap((section) => {
    const lines = [`## ${section.heading}${section.titled ? ": <a short German heading of your own for these points, e.g. Warum Serien?>" : ""}`];
    if (section.kind === "table" && section.columns?.length) {
      lines.push(`| ${section.columns.join(" | ")} |`, `| ${section.columns.map(() => "---").join(" | ")} |`);
      lines.push(`| ${(section.example ?? section.columns.map(() => "…")).join(" | ")} |`);
    }
    lines.push(`<${section.guidance}>`, "");
    return lines;
  });
  const personal = template.sections.filter((section) => section.kind === "personal" && !section.open).map((section) => `“${section.heading}”`);
  // The open space of a one-page sheet takes the words the person chose, and nothing else.
  const open = template.sections.find((section) => section.open);
  return [
    `Please write ${purpose}, for my study app. It is a ${template.language} lesson.`,
    "Use only the lesson material I attach or paste below.",
    "Answer with the document only, inside ONE ```markdown code block, in exactly this format, starting with the --- lines:",
    "",
    ...header,
    "",
    ...sections,
    "Rules:",
    "- Stay faithful to the material. Do not invent lesson content, vocabulary, exercises or answers.",
    "- Leave a section out completely if the material has nothing for it. Do not fill sections for the sake of it.",
    ...(personal.length ? [`- Do not write ${personal.join(" or ")}: ${personal.length === 1 ? "that section is" : "those sections are"} for me.`] : []),
    ...(open ? [`- “${open.heading}” is mine: write it only if I give you words I chose myself. Then it is the last section, “## ${open.heading}”, with exactly those words in a table like the vocabulary (${(open.columns ?? ["Deutsch", "English"]).join(" | ")}), and they are not repeated in the vocabulary.`] : []),
    "- Anything you add that is not in the material (an explanation, an extra example, a tip) goes in its own block right under the section it belongs to, like this:",
    "  > [!added]",
    "  > your addition",
    "- Tables exactly as shown: one row per item, the same columns, no merged cells.",
    `- Keep the section headings exactly as written above, in this order.${template.sections.filter((section) => section.titled).map((section) => ` Only the words after “${section.heading}:” are yours.`).join("")}`,
    ...template.rules.map((rule) => `- ${rule}`),
    "- Put the whole document in a single code block and add no commentary before or after it.",
  ].join("\n");
}

export { templateById };
