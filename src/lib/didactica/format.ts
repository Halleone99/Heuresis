/**
 * Didactica Markdown: the structured text an AI assistant (or a person) writes and
 * Didactica reads. It is ordinary Markdown with three conventions:
 *
 *   ---                         optional header: template, title, subtitle,
 *   title: Über Umweltschutz    level, date, source, reference (one per line)
 *   level: B1.2
 *   ---
 *   ## Essential vocabulary     every "##" heading starts a section
 *   | Deutsch | English |       tables, lists, **bold**, *italic* as usual
 *   > [!added]                  material that is NOT in the lesson source
 *   > An extra explanation…     (kept apart and labelled in the document)
 *
 * Nothing is rewritten: the text of each section is kept as written, only moved into
 * the Heuresis note format (one heading level lower inside a section).
 */

export type ParsedPart = { added: boolean; label: string; markdown: string };
export type ParsedSection = { heading: string; parts: ParsedPart[] };
export type ParsedDidactica = {
  meta: Partial<Record<MetaKey, string>>;
  /** Text before the first section (not the header). */
  preamble: string;
  sections: ParsedSection[];
};

export const META_KEYS = ["template", "title", "subtitle", "level", "date", "source", "reference"] as const;
export type MetaKey = typeof META_KEYS[number];
const META_ALIASES: Record<string, MetaKey> = {
  template: "template", title: "title", "lesson title": "title", titel: "title", subtitle: "subtitle", translation: "subtitle",
  level: "level", niveau: "level", hsk: "level", date: "date", datum: "date", source: "source", quelle: "source",
  reference: "reference", lesson: "reference", ref: "reference", lektion: "reference", unit: "reference", 课: "reference",
};

const ADDED_RE = /^>\s?\[!added\][ \t]*(.*)$/i;
export const ADDED_LABEL = "Added · not in the source";

/**
 * The document itself: assistants are asked to answer inside one ``` code block (so their
 * Copy button copies exactly the document); any words before or after it are ignored.
 */
function unwrap(text: string) {
  const body = text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").trim();
  const fences = [...body.matchAll(/(^|\n)```[a-z]*[ \t]*\n([\s\S]*?)\n```[ \t]*(?=\n|$)/gi)].map((match) => match[2].trim());
  const document = fences.find((block) => /^---\n|^##?[ \t]/m.test(block)) ?? fences[0];
  return (document ?? body).trim();
}

function readHeader(lines: string[]) {
  const meta: ParsedDidactica["meta"] = {};
  if (lines[0]?.trim() !== "---") return { meta, rest: lines };
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
  if (end < 0) return { meta, rest: lines };
  for (const line of lines.slice(1, end)) {
    const match = line.match(/^\s*([^:]{1,30}):\s*(.*)$/);
    if (!match) continue;
    const key = META_ALIASES[match[1].trim().toLocaleLowerCase()];
    const value = match[2].trim().replace(/^["']|["']$/g, "").replace(/^<.*>$/, "");
    if (key && value) meta[key] = value.slice(0, 300);
  }
  return { meta, rest: lines.slice(end + 1) };
}

/** Inside a section, Markdown headings move one level down (### → the note format's ##). */
function shiftHeadings(markdown: string) {
  return markdown.split("\n").map((line) => {
    const heading = line.match(/^(#{3,6})[ \t]+(.*)$/);
    return heading ? `${"#".repeat(Math.min(3, heading[1].length - 1))} ${heading[2]}` : line;
  }).join("\n");
}

/**
 * In Markdown a blank line only separates paragraphs, lists and tables; in the Heuresis
 * note format every line is already its own paragraph and a blank line is an empty one.
 * Blank lines are therefore dropped (a loose list stays one list, as in Markdown).
 */
function tidy(markdown: string) {
  return markdown.split("\n").filter((line) => line.trim()).join("\n").trim();
}

/** Splits a section body into source text and "[!added]" blocks, in order. */
function splitParts(body: string[]): ParsedPart[] {
  const parts: ParsedPart[] = [];
  let source: string[] = [];
  const flush = () => {
    const markdown = tidy(shiftHeadings(source.join("\n")));
    if (markdown) parts.push({ added: false, label: "", markdown });
    source = [];
  };
  for (let index = 0; index < body.length; index += 1) {
    const added = body[index].match(ADDED_RE);
    if (!added) { source.push(body[index]); continue; }
    flush();
    const lines: string[] = [];
    while (index + 1 < body.length && /^>/.test(body[index + 1]) && !ADDED_RE.test(body[index + 1])) {
      index += 1;
      lines.push(body[index].replace(/^>\s?/, ""));
    }
    const markdown = tidy(shiftHeadings(lines.join("\n")));
    if (markdown) parts.push({ added: true, label: added[1].trim().slice(0, 80) || ADDED_LABEL, markdown });
  }
  flush();
  return parts;
}

export function parseDidactica(text: string): ParsedDidactica {
  const { meta, rest } = readHeader(unwrap(text).split("\n"));
  const sections: ParsedSection[] = [];
  const preamble: string[] = [];
  let current: { heading: string; body: string[] } | null = null;
  const close = () => {
    if (current) sections.push({ heading: current.heading, parts: splitParts(current.body) });
    current = null;
  };
  for (const line of rest) {
    const h1 = line.match(/^#[ \t]+(.+)$/);
    const h2 = line.match(/^##[ \t]+(.+)$/);
    if (h1 && !sections.length && !current) {
      // A single top-level heading before any section is the title.
      if (!meta.title) meta.title = h1[1].trim().slice(0, 200);
      continue;
    }
    if (h2 || h1) {
      close();
      current = { heading: (h2 ?? h1)![1].replace(/\*\*/g, "").trim().slice(0, 200), body: [] };
      continue;
    }
    if (current) (current as { body: string[] }).body.push(line);
    else preamble.push(line);
  }
  close();
  return { meta, preamble: tidy(preamble.join("\n")), sections: sections.filter((section) => section.heading) };
}

/** True when the text looks like structured content rather than a stray paste. */
export function looksStructured(parsed: ParsedDidactica) {
  return parsed.sections.length > 0 || Object.keys(parsed.meta).length > 0;
}
