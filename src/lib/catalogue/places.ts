import type { CatalogueArticle } from "./model";

/**
 * Where each article was left on this device: the page, how far down it, the zoom, and whether
 * it was being read or edited. A convenience only: it never touches the article itself.
 */
export type Zoom = number | "fit" | "page";
export type PlaceMode = "read" | "design";
export type ArticlePlace = {
  pageId: string; page: number; /** Share of the page above the reading line (0 to 1). */ offset: number;
  mode: PlaceMode; at: number; zoom?: Partial<Record<PlaceMode, Zoom>>;
};
const KEEP = 200;
const key = (userId: string) => `heuresis.catalogue.places.v1:${userId}`;
let memory: { userId: string; places: Record<string, ArticlePlace> } | null = null;

export function articlePlaces(userId: string): Record<string, ArticlePlace> {
  if (memory?.userId !== userId) {
    let places: Record<string, ArticlePlace> = {};
    try {
      const stored = JSON.parse(localStorage.getItem(key(userId)) ?? "{}") as Record<string, ArticlePlace>;
      for (const [id, place] of Object.entries(stored)) if (place && typeof place.at === "number") places[id] = place;
    } catch { places = {}; }
    memory = { userId, places };
  }
  return memory.places;
}
export function rememberPlace(userId: string, articleId: string, change: Partial<ArticlePlace>) {
  const places = articlePlaces(userId);
  const before = places[articleId] ?? { pageId: "", page: 0, offset: 0, mode: "design" as const, at: 0 };
  places[articleId] = { ...before, ...change, ...(change.zoom ? { zoom: { ...before.zoom, ...change.zoom } } : {}) };
  const ids = Object.keys(places);
  if (ids.length > KEEP) for (const id of ids.sort((a, b) => places[a].at - places[b].at).slice(0, ids.length - KEEP)) delete places[id];
  try { localStorage.setItem(key(userId), JSON.stringify(places)); } catch { /* optional */ }
}

/** The articles worked with last: opened on this device or edited anywhere, the latest first. */
export function recentArticles(userId: string, articles: CatalogueArticle[], count: number) {
  const places = articlePlaces(userId);
  return articles.map((article) => ({ article, place: places[article.id] as ArticlePlace | undefined, at: Math.max(places[article.id]?.at ?? 0, Date.parse(article.updated_at) || 0) }))
    .sort((a, b) => b.at - a.at).slice(0, count);
}
