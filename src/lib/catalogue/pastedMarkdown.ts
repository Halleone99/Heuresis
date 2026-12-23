/**
 * Plain text copied from an assistant (Claude, ChatGPT) or another Markdown source. It is
 * recognised by its structure, so that ordinary text is never changed, and turned into the
 * article's own text format at the moment it is pasted.
 */
const HEADING = /^#{1,6}[ \t]+\S/;
const LIST = /^[ \t]*(?:[-*+•]|\d{1,3}[.)])[ \t]+\S/;
const QUOTE = /^>[ \t]?/;
const RULE = /^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/;
const DIVIDER_ROW = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;
const STRONG = /(^|[^\\*])\*\*(?=\S)[^*\n]*\S\*\*(?!\*)/;
const FENCE = /^[ \t]*(?:```|~~~)/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;

const lines = (text: string) => text.replace(/\r\n?/g, "\n").split("\n");

/** True when the text is written in Markdown and not merely contains one of its characters. */
export function looksLikeMarkdown(text: string): boolean {
  const rows = lines(text);
  if (rows.some((line, index) => DIVIDER_ROW.test(line) && (rows[index - 1] ?? "").includes("|"))) return true;
  if (STRONG.test(text)) return true;
  if (rows.some((line) => /^#{2,6}[ \t]+\S/.test(line))) return true;
  // "# 5", "> 3 kg", one dash or "1. Januar" alone are ordinary text; two list lines in a
  // row, or a heading followed by something else, are not.
  if (rows.some((line, index) => LIST.test(line) && LIST.test(rows[index + 1] ?? ""))) return true;
  return rows.filter((line) => line.trim()).length > 1 && rows.some((line) => HEADING.test(line) || /^>[ \t]\S/.test(line));
}

/**
 * The same text in the article's format. Empty lines beside headings, lists, tables,
 * quotations and rules are left out (these have their own space on the page); an empty
 * line between two paragraphs stays, as it was written.
 */
export function markdownToArticleText(text: string): string {
  const source = lines(text.replace(/\u00a0/g, " "));
  const out: string[] = [];
  let code = false;
  for (const raw of source) {
    if (FENCE.test(raw)) { code = !code; continue; }
    // Lines of code stay as they are: a backslash keeps them from being read as Markdown.
    if (code) { out.push(raw.replace(/([\\*=~[{])/g, "\\$1").replace(/^(?=[#>|_-])/, "\\")); continue; }
    let line = raw.replace(/[ \t]+$/, "");
    line = line.replace(/^([ \t]*)[*+•]([ \t]+)/, "$1-$2");
    line = line.replace(/(^|[^\w\\])__(?=\S)([^_\n]*\S)__(?!\w)/g, "$1**$2**").replace(/(^|[^\w\\])_(?=\S)([^_\n]*\S)_(?!\w)/g, "$1*$2*");
    line = line.replace(/(^|[^`])`([^`\n]+)`(?!`)/g, "$1$2");
    // A bold line of its own above its text is a small title; a link keeps its words.
    line = line.replace(/!\[([^\]]*)\]\([^)\s]*\)/g, "$1").replace(/\[([^\]]+)\]\((?:https?:|mailto:|\/|#)[^)\s]*\)/g, "$1");
    const heading = line.match(/^(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?$/);
    if (heading) line = `${"#".repeat(Math.min(3, heading[1].length))} ${heading[2].replace(/^\*\*(.+)\*\*$/, "$1")}`;
    if (QUOTE.test(line)) line = line.replace(QUOTE, "> ").trimEnd();
    out.push(line);
  }
  const spaced = (line: string | undefined) => line !== undefined && (HEADING.test(line) || LIST.test(line) || QUOTE.test(line) || RULE.test(line) || TABLE_ROW.test(line));
  const result: string[] = [];
  out.forEach((line, index) => {
    if (line.trim()) { result.push(line); return; }
    let next = index;
    while (next < out.length && !out[next].trim()) next += 1;
    const previous = result[result.length - 1];
    if (previous === undefined || next >= out.length) return;
    if (!previous.trim() || spaced(previous) || spaced(out[next])) {
      // Two lists or two tables that were apart stay apart.
      if ((LIST.test(previous) && LIST.test(out[next]) && !/^[ \t]/.test(out[next]) && /\d/.test(previous.trim()[0]) !== /\d/.test(out[next].trim()[0]))
        || (TABLE_ROW.test(previous) && TABLE_ROW.test(out[next]))) result.push("");
      return;
    }
    result.push("");
  });
  // Assistants indent nested lists by two, three or four spaces; the article uses two per level.
  const indents: number[] = [];
  return result.map((line) => {
    const list = line.match(/^([ \t]*)((?:-|\d{1,3}[.)])[ \t]+\S.*)$/);
    if (!list) {
      const nested = indents.length > 0 && /^[ \t]{2,}\S/.test(line);
      if (!nested) indents.length = 0;
      return nested ? line.trimStart() : line;
    }
    const width = list[1].replace(/\t/g, "    ").length;
    while (indents.length && width < indents[indents.length - 1]) indents.pop();
    if (!indents.length || width > indents[indents.length - 1]) indents.push(width);
    return `${"  ".repeat(indents.length - 1)}${list[2]}`;
  }).join("\n");
}
