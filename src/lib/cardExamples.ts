/** The same example format for legacy Sort details and structured Review examples. */
export type SavedExample = { source: string; reading: string; translation: string };

const clean = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim();

export function readExampleBlock(value: Record<string, unknown>): SavedExample | null {
  if (value.type !== "example" && !(value.type === "text" && value.dim === "examples")) return null;
  // RichEditor may store paragraphs or Shift+Enter line breaks. Match the card face's
  // established sentence / optional reading / translation convention.
  const lines = String(value.text ?? "").split(/\n+/).map((line) => line
    .replace(/^\s*(?:>|[-*+]|\d+\.|#{1,6})\s+/, "")
    .replace(/(\*\*|__|==|`)/g, "").replace(/(^|\s)[*_](\S[^*_]*\S|\S)[*_](?=\s|$|[.,;:!?])/g, "$1$2")
    .trim()).filter(Boolean);
  const source = clean(typeof value.source === "string" ? value.source : lines[0] ?? "");
  if (!source) return null;
  const structured = value.type === "example";
  return {
    source,
    reading: clean(typeof value.reading === "string" ? value.reading : structured && typeof value.source === "string" ? "" : lines.length >= 3 ? lines.slice(1, -1).join(" ") : ""),
    translation: clean(typeof value.translation === "string" ? value.translation : structured && typeof value.source === "string" ? "" : lines.length > 1 ? lines[lines.length - 1] : ""),
  };
}

export function workspaceExampleBlocks(data: Record<string, string | string[] | null>): (SavedExample & { id: string })[] {
  const raw = data["_workspace_blocks"];
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    try {
      const row = JSON.parse(entry) as Record<string, unknown>;
      if (!row || typeof row !== "object") return [];
      const example = readExampleBlock(row);
      return example ? [{ ...example, id: typeof row.id === "string" ? row.id : "" }] : [];
    } catch { return []; }
  });
}
