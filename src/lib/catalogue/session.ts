import type { CatalogueArticle, CatalogueSnapshot } from "./model";
import type { SearchPlace } from "./search";

/** The Catalogue as it was last loaded, for the search that covers all of Heuresis (Ctrl+K). */
let shared: { userId: string; snapshot: CatalogueSnapshot; at: number } | null = null;
export function shareCatalogue(userId: string, snapshot: CatalogueSnapshot) { shared = { userId, snapshot, at: Date.now() }; }

/** The Catalogue for a search: as it is open now, or a fresh copy, kept for a few minutes. */
const FRESH_MS = 5 * 60_000;
let loading: { userId: string; job: Promise<CatalogueSnapshot> } | null = null;
export function sharedCatalogue(userId: string): Promise<CatalogueSnapshot> {
  if (shared?.userId === userId && Date.now() - shared.at < FRESH_MS) return Promise.resolve(shared.snapshot);
  if (loading?.userId === userId) return loading.job;
  const job = import("./store").then(({ loadCatalogue }) => loadCatalogue(userId)).then(({ snapshot }) => { shareCatalogue(userId, snapshot); return snapshot; })
    .finally(() => { loading = null; });
  loading = { userId, job };
  return job;
}
export function shelfName(snapshot: CatalogueSnapshot, article: CatalogueArticle): string {
  const subject = snapshot.subjects.find((row) => row.id === article.subject_id)?.name;
  const folder = (snapshot.folders ?? []).find((row) => row.id === article.folder_id)?.name;
  const volume = snapshot.volumes.find((row) => row.id === article.volume_id)?.title;
  return [subject, folder, volume].filter(Boolean).join(" › ");
}

/** An article asked for from outside the Catalogue; taken over when the Catalogue is there. */
export type WantedArticle = { id: string; words?: string[]; place?: Pick<SearchPlace, "blockId" | "page"> };
export const OPEN_ARTICLE = "heuresis-open-article";
let wanted: WantedArticle | null = null;
export function askForArticle(article: WantedArticle) {
  wanted = article;
  window.dispatchEvent(new Event(OPEN_ARTICLE));
}
export function takeWantedArticle() { const article = wanted; wanted = null; return article; }
