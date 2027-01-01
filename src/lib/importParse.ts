/**
 * Reads pasted or uploaded card data: comma, tab or semicolon separated, with optional quotes.
 *
 * A quoted cell may contain the separator, doubled quotes ("") and line breaks: an example
 * sentence exported over two lines stays one cell of one card. The text is therefore read
 * character by character; it is never split into lines first.
 */
export type ParsedTable = { headers: string[]; rows: string[][] };

/** The separator, from the header line: a tab wins, then a semicolon when there is no comma, else a comma. */
export function detectDelimiter(headerLine: string): string {
  return headerLine.includes("\t") ? "\t" : headerLine.includes(";") && !headerLine.includes(",") ? ";" : ",";
}

/** One physical line, quotes honoured within the line only (the earlier behaviour; kept as the fallback). */
function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let value = ""; let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') { value += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) { cells.push(value); value = ""; }
    else value += char;
  }
  cells.push(value);
  return cells.map((cell) => cell.trim());
}

function parseByLine(source: string, delimiter: string): string[][] {
  return source.split(/\r?\n/).filter((line) => line.trim().length).map((line) => splitLine(line, delimiter));
}

/** Records with quoted cells that may span lines, or null when a quote is never closed. */
function parseRecords(source: string, delimiter: string): string[][] | null {
  const records: string[][] = [];
  let row: string[] = []; let value = ""; let quoted = false;
  const endCell = () => { row.push(value.trim()); value = ""; };
  const endRecord = () => { endCell(); if (row.some((cell) => cell.length)) records.push(row); row = []; };
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') { value += '"'; index += 1; }
        else quoted = false;
      } else value += char === "\r" ? "" : char;
    } else if (char === '"' && !value.trim()) {
      // A quote opens a quoted cell only at the start of the cell; elsewhere it is an ordinary character (5" nail).
      quoted = true; value = "";
    } else if (char === delimiter) endCell();
    else if (char === "\n") endRecord();
    else if (char !== "\r") value += char;
  }
  if (quoted) return null;
  if (value.length || row.length) endRecord();
  return records;
}

export function parseDelimited(text: string): ParsedTable {
  const source = text.replace(/^\uFEFF/, "");
  const headerLine = source.split(/\r?\n/).find((line) => line.trim().length) ?? "";
  if (!headerLine) return { headers: [], rows: [] };
  const delimiter = detectDelimiter(headerLine);
  // An unclosed quote would swallow the rest of the file; read such text line by line instead.
  const records = parseRecords(source, delimiter) ?? parseByLine(source, delimiter);
  if (!records.length) return { headers: [], rows: [] };
  return { headers: records[0], rows: records.slice(1) };
}
