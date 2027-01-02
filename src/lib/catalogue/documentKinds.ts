/**
 * What a document is, read from its file name, and the folders of the Documents page.
 * Nothing here touches a file or the database.
 */
import type { AccentKey, Collection } from "../heuresis";

const ENDING = /\.([a-z0-9]{1,5})$/i;
export const endingOf = (file: string) => (ENDING.exec(file)?.[1] ?? "file").toUpperCase();
/** "Wortschatz_Handel__2.pdf" is "Wortschatz Handel 2". */
export const titleFor = (file: string) =>
  (file.normalize("NFC").replace(ENDING, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim() || file).slice(0, 240);
export const isPdf = (file: { type?: string; name: string }) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);
export const isImage = (file: { name: string }) => /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(file.name);
/** Typed "german"? Then it is the folder that is already there. */
export function sameFolder(typed: string, known: string[]) {
  const word = typed.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 120);
  return known.find((name) => name.toLocaleLowerCase() === word.toLocaleLowerCase()) ?? word;
}

/** The colour of a folder: an accent of Study, or one of the two that Study does not have. */
export type FolderColour = AccentKey | "blue" | "violet";
export type DocumentFolder = {
  name: string;
  /** The letter of its collection in Study (ß, 漢, Ж), otherwise its own first letter. */
  glyph: string;
  colour: FolderColour;
  /** It is a collection of Study, and is named there. */
  study: boolean;
};

/** A collection that mixes subjects is not where a document goes, unless one is put there by hand. */
const MIXTURE = /\bmix(ed)?\b/i;
const COLOURS: FolderColour[] = ["blue", "sage", "violet", "amber", "slate", "burgundy", "indigo", "cinnabar"];
const firstLetter = (name: string) => ([...name.trim()][0] ?? "·").toLocaleUpperCase();

/**
 * The folders: the collections of Study first, in their order, then the ones made by hand and those a document is in.
 * Two folders do not have the same colour while another is free.
 */
export function documentFolders(
  collections: Pick<Collection, "title" | "glyph" | "accent" | "sort_order">[], made: string[], files: { folder?: string }[],
): DocumentFolder[] {
  const used = [...new Set([...made, ...files.map((file) => file.folder ?? "")])].filter(Boolean);
  const folders: DocumentFolder[] = [], taken = new Set<FolderColour>();
  const colour = (wanted: FolderColour, from = 0): FolderColour => {
    const order = [wanted, ...COLOURS.slice(from), ...COLOURS.slice(0, from)];
    const free = order.find((item) => !taken.has(item)) ?? wanted;
    taken.add(free);
    return free;
  };
  for (const collection of [...collections].sort((a, b) => a.sort_order - b.sort_order)) {
    const name = collection.title.trim();
    if (!name || folders.some((folder) => folder.name === name) || (MIXTURE.test(name) && !used.includes(name))) continue;
    folders.push({ name, glyph: collection.glyph?.trim() || firstLetter(name), colour: colour(collection.accent), study: true });
  }
  for (const name of used.filter((item) => !folders.some((folder) => folder.name === item)).sort((a, b) => a.localeCompare(b))) {
    // Started from its name, so that it mostly keeps its colour when another folder is made.
    const from = [...name].reduce((sum, letter) => sum + letter.codePointAt(0)!, 0) % COLOURS.length;
    folders.push({ name, glyph: firstLetter(name), colour: colour(COLOURS[from], from), study: false });
  }
  return folders;
}

/**
 * The subject a file name speaks of: its writing first, then the name of a language, then the words of a subject.
 * `folder` is how that subject's folder may be called.
 */
const SUBJECTS: { folder: RegExp; signs: (name: string, words: string) => boolean }[] = [
  { folder: /^(chinese|chinois|mandarin|中文|汉语|漢語)/i, signs: (name) => /\p{Script=Han}/u.test(name) },
  { folder: /^(russian|russe|русский)/i, signs: (name) => /\p{Script=Cyrillic}/u.test(name) },
  { folder: /^(german|allemand|deutsch)/i, signs: (_, words) => /\b(german|allemand|deutsch\w*|lingoda)\b/.test(words) },
  { folder: /^(chinese|chinois|mandarin|中文|汉语|漢語)/i, signs: (_, words) => /\b(chinese|chinois|mandarin|hsk ?\d?|pinyin)\b/.test(words) },
  { folder: /^(russian|russe|русский)/i, signs: (_, words) => /\b(russian|russe|russisch|torfl)\b/.test(words) },
  { folder: /\b(impex|compliance|trade)\b/i, signs: (_, words) => /\b(incoterms?|customs|douanes?|dual use|sanctions?|compliance|exports?|imports?|hs codes?|impex)\b/.test(words) },
  { folder: /^(german|allemand|deutsch)/i, signs: (name, words) => /[äöüß]/i.test(name) || /\b(lektion|grammatik|wortschatz|konjunktiv|ubung(en)?|hausaufgaben?|redemittel)\b/.test(words) },
];
/** The folder a file name speaks of, or "" when it says nothing sure. */
export function folderFor(file: string, folders: string[]): string {
  const name = file.normalize("NFC");
  const words = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[_.\-–—()]+/g, " ").replace(/\s+/g, " ").toLowerCase();
  for (const subject of SUBJECTS) {
    if (!subject.signs(name, words)) continue;
    const found = folders.find((folder) => subject.folder.test(folder));
    if (found) return found;
  }
  // The name of a folder itself: "Philosophy notes.pdf".
  const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return folders.find((folder) => folder.length > 3 && ` ${words} `.includes(` ${plain(folder)} `)) ?? "";
}
