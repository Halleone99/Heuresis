import { blockText, type CatalogueArticle } from "./model";

/**
 * Search in the Catalogue. Capitals, accents, apostrophes, hyphens and punctuation make no
 * difference, and the words may stand in any order: "Thomas' Sprachlogik" finds "Thomas’
 * Sprachlogik", and "anti dumping" as well as "antidumping" find "Anti-dumping".
 */
type Folded = { text: string; /** For every character of `text`, its place in the original. */ map: number[] };
const APOSTROPHE = /['’‘ʼ`´′]/;
const HYPHEN = /[-‐‑‒\u00ad]/;
function fold(source: string, joined = false): Folded {
  let text = "";
  const map: number[] = [];
  let at = 0;
  for (const char of source) {
    const start = at;
    at += char.length;
    if (APOSTROPHE.test(char) || (joined && HYPHEN.test(char))) continue;
    const plain = char.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase().replace("ß", "ss");
    if (!plain) continue;
    if (/[\p{L}\p{N}]/u.test(plain)) { for (const letter of plain) { text += letter; for (let index = 0; index < letter.length; index += 1) map.push(start); } }
    else if (text && !text.endsWith(" ")) { text += " "; map.push(start); }
  }
  return { text, map };
}
/** The words that are looked for. */
export function searchWords(query: string): string[] {
  return fold(query).text.trim().split(" ").filter(Boolean);
}

type Indexed = { plain: Folded; joined: Folded | null };
const indexed = (source: string): Indexed => ({ plain: fold(source), joined: HYPHEN.test(source) ? fold(source, true) : null });
const has = (text: Indexed, word: string) => text.plain.text.includes(word) || Boolean(text.joined?.text.includes(word));
/** Whether every word occurs somewhere in the text. */
export function matchesWords(source: string, words: string[]): boolean {
  const text = indexed(source);
  return words.every((word) => has(text, word));
}

type ArticleIndex = { title: Indexed; subtitle: Indexed; author: Indexed; blocks: Array<{ blockId: string; page: number; source: string; text: Indexed }> };
const indexes = new WeakMap<CatalogueArticle, ArticleIndex>();
function indexOf(article: CatalogueArticle): ArticleIndex {
  let index = indexes.get(article);
  if (!index) {
    index = {
      title: indexed(article.title || "Untitled article"), subtitle: indexed(article.subtitle), author: indexed(article.author),
      blocks: article.pages.flatMap((page, at) => page.blocks.filter((block) => block.type !== "contents").map((block) => {
        const source = blockText(block);
        return { blockId: block.id, page: at, source, text: indexed(source) };
      })),
    };
    indexes.set(article, index);
  }
  return index;
}

/** Where the words stand in an article, with the sentence around them. */
export type SearchPlace = { blockId: string; page: number; before: string; match: string; after: string };
export type SearchHit = { article: CatalogueArticle; score: number; place: SearchPlace | null };

/** The first place of a phrase (or, failing that, of a word) in a text, as positions in the original. */
export function findWords(source: string, words: string[]): { start: number; end: number } | null {
  const { plain, joined } = indexed(source);
  for (const wanted of [words.join(" "), ...[...words].sort((a, b) => b.length - a.length)]) {
    for (const text of joined ? [plain, joined] : [plain]) {
      const at = wanted ? text.text.indexOf(wanted) : -1;
      if (at < 0) continue;
      const last = text.map[at + wanted.length - 1];
      return { start: text.map[at], end: last + (source.codePointAt(last)! > 0xffff ? 2 : 1) };
    }
  }
  return null;
}
const BEFORE = 44;
const AFTER = 90;
function sentence(source: string, words: string[]): Pick<SearchPlace, "before" | "match" | "after"> {
  const found = findWords(source, words) ?? { start: 0, end: 0 };
  const tidy = (text: string) => text.replace(/\s+/g, " ");
  let from = Math.max(0, found.start - BEFORE);
  if (from > 0) { const space = source.indexOf(" ", from); if (space >= 0 && space < found.start) from = space + 1; }
  let to = Math.min(source.length, found.end + AFTER);
  if (to < source.length) { const space = source.lastIndexOf(" ", to); if (space > found.end) to = space; }
  return {
    before: `${from > 0 ? "…" : ""}${tidy(source.slice(from, found.start))}`, match: tidy(source.slice(found.start, found.end)),
    after: `${tidy(source.slice(found.end, to))}${to < source.length ? "…" : ""}`,
  };
}

/**
 * The articles that hold every word, the best first: titles, then where the article is kept,
 * then its text (the words together before the words apart), and the latest edit among equals.
 * `shelf` names an article's collection, folder and volume.
 */
export function searchCatalogue(articles: CatalogueArticle[], query: string, shelf: (article: CatalogueArticle) => string = () => ""): SearchHit[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const phrase = words.join(" ");
  const hits: SearchHit[] = [];
  for (const article of articles) {
    const index = indexOf(article);
    const title = index.title.plain.text;
    const around = indexed(shelf(article));
    const named = (word: string) => has(index.title, word) || has(index.subtitle, word) || has(index.author, word) || has(around, word);
    let score = title.trim() === phrase ? 100 : title.startsWith(phrase) ? 90 : has(index.title, phrase) ? 80
      : words.every((word) => has(index.title, word)) ? 70 : words.every(named) ? 50 : 0;
    let place: SearchPlace | null = null;
    if (score < 70) {
      const exact = index.blocks.find((block) => has(block.text, phrase));
      const together = exact ?? index.blocks.find((block) => words.every((word) => has(block.text, word)));
      const apart = together ?? (words.every((word) => named(word) || index.blocks.some((block) => has(block.text, word)))
        ? index.blocks.find((block) => words.some((word) => !named(word) && has(block.text, word))) : undefined);
      if (apart) {
        place = { blockId: apart.blockId, page: apart.page, ...sentence(apart.source, words) };
        score = Math.max(score, exact ? 40 : together ? 30 : 10);
      }
    }
    if (score) hits.push({ article, score, place });
  }
  return hits.sort((a, b) => b.score - a.score || b.article.updated_at.localeCompare(a.article.updated_at));
}
