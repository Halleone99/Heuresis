/**
 * Export preferences for Didactica documents, remembered on the device for each
 * account. They change only the exported copy: the document itself is untouched.
 */
import type { CatalogueArticle, DetailsBlock } from "../catalogue/model";

export type DidacticaExportPrefs = {
  /** The discreet Heuresis mark in the Details line. */
  logo: boolean;
  /** The date detail. */
  date: boolean;
  /** Source and lesson reference details. */
  source: boolean;
  /** Page numbers (never on a single page). */
  pageNumbers: boolean;
  /** White paper, no tints, black-and-white mark. */
  printFriendly: boolean;
};

export const DEFAULT_EXPORT_PREFS: DidacticaExportPrefs = { logo: true, date: true, source: true, pageNumbers: true, printFriendly: false };

const key = (userId: string) => `heuresis.didactica.export.v1:${userId}`;

export function loadExportPrefs(userId: string): DidacticaExportPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(key(userId)) ?? "null") as Partial<DidacticaExportPrefs> | null;
    if (!raw || typeof raw !== "object") return { ...DEFAULT_EXPORT_PREFS };
    const out = { ...DEFAULT_EXPORT_PREFS };
    for (const name of Object.keys(DEFAULT_EXPORT_PREFS) as Array<keyof DidacticaExportPrefs>) if (typeof raw[name] === "boolean") out[name] = raw[name]!;
    return out;
  } catch { return { ...DEFAULT_EXPORT_PREFS }; }
}

export function saveExportPrefs(userId: string, prefs: DidacticaExportPrefs) {
  try { localStorage.setItem(key(userId), JSON.stringify(prefs)); } catch { /* a convenience only */ }
}

/** The copy of an article that is laid out and exported with these preferences. */
export function applyExportPrefs(article: CatalogueArticle, prefs: DidacticaExportPrefs): CatalogueArticle {
  const hidden = new Set<string>([...(prefs.date ? [] : ["date"]), ...(prefs.source ? [] : ["source", "reference"])]);
  const pages = article.pages.map((page) => ({
    ...page,
    blocks: page.blocks.map((block) => block.type !== "details" ? block : {
      ...block, mark: block.mark && prefs.logo,
      items: block.items.filter((item) => !hidden.has(item.role)),
      ...(prefs.printFriendly ? { tone: "mono" as const } : {}),
    } as DetailsBlock),
  }));
  return {
    ...article, pages,
    page_numbers: prefs.pageNumbers && article.pages.length > 1,
    colour_preset: prefs.printFriendly ? "white" : article.colour_preset,
  };
}
