import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, FileDown, Pencil } from "lucide-react";
import { PAGE_HEIGHT_PX, PAGE_WIDTH_PX, articleTitle, volumeArticles, type CatalogueArticle } from "../../lib/catalogue/model";
import { registerCatalogueFonts } from "../../lib/catalogue/fonts";
import { Portal } from "../workspace/ui";
import { ArticlePageView, ContentsLinks } from "./ArticlePage";
import { useCatalogue, type CatalogueShelfRoute, type ReadAt } from "./CatalogueData";
import { ExportDialog } from "./ExportDialog";
import { ZoomControl } from "./parts";
import { markWords } from "./markWords";
import { pageOverflowPx } from "./stage";
import { useFullScreenSurface } from "./surface";
import { showHeading, usePlace, useZoom, type Spot } from "./usePlace";

/**
 * A distraction-free reader: the article's real A4 pages, one after another.
 * As the designer's Preview it is given the article being edited, exactly as it is
 * on screen (saved or not), and closes back into the designer.
 */
export function ArticleReader({ articleId, from, at, preview }: {
  articleId: string; from?: CatalogueShelfRoute;
  /** Words found by a search: the article opens there. */
  at?: ReadAt;
  preview?: { article: CatalogueArticle; start: Spot | null; onClose: () => void };
}) {
  const catalogue = useCatalogue();
  const article = preview?.article ?? catalogue.articleById.get(articleId) ?? null;
  const scroller = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.8);
  const [current, setCurrent] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [overflowing, setOverflowing] = useState<number[]>([]);
  const keep = !preview;
  const { zoom, setZoom, scale } = useZoom({ scroller, article, mode: "read", userId: catalogue.userId, fit, keep });
  usePlace({ scroller, article, mode: "read", userId: catalogue.userId, scale, keep,
    start: preview ? preview.start : at ? { pageId: "", page: at.page, offset: 0 } : null });
  registerCatalogueFonts();
  // Space, the arrows and Page Down work at once, without clicking the page first.
  useFullScreenSurface(article !== null, () => scroller.current?.focus({ preventScroll: true }));

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => setFit(Math.max(0.28, Math.min(1.15, (element.clientWidth - (window.innerWidth < 700 ? 16 : 64)) / PAGE_WIDTH_PX)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [article !== null]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);

  useEffect(() => {
    const element = scroller.current;
    if (!element || !article) return;
    const timer = window.setTimeout(() => {
      const pages = Array.from(element.querySelectorAll<HTMLElement>(".ap-page"));
      setOverflowing(pages.map((page, index) => pageOverflowPx(page) > 1 ? index : -1).filter((index) => index >= 0));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [article, scale]);

  const onScroll = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    const pageHeight = (PAGE_HEIGHT_PX * scale) + 28;
    const middle = (element.scrollTop + element.clientHeight * 0.35 - 28) / pageHeight;
    setCurrent(Math.min((article?.pages.length ?? 1) - 1, Math.max(0, Math.floor(middle))));
  }, [article?.pages.length, scale]);
  // The page number is right from the first moment, also when the article opens further on.
  useEffect(() => { onScroll(); }, [onScroll]);

  // A search result: the words are brought into view and marked for a moment.
  useEffect(() => {
    const element = scroller.current;
    if (!at || !element) return;
    let clear: (() => void) | null = null;
    let live = true;
    void document.fonts.ready.then(() => { if (live) clear = markWords(element, at); });
    // From now on this is an article like any other: a refresh opens it where it was left.
    catalogue.navigate({ view: "read", id: articleId, ...(from ? { from } : {}) }, { replace: true });
    return () => { live = false; clear?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openEntry = useCallback((entry: { key: string; title: string }) => {
    showHeading(scroller.current, entry);
  }, []);

  const goToPage = useCallback((index: number) => {
    const element = scroller.current?.querySelectorAll<HTMLElement>(".ct-read-slot")[index];
    element?.scrollIntoView({ block: zoom === "page" ? "center" : "start", behavior: "smooth" });
  }, [zoom]);

  const back = useCallback(() => {
    if (preview) preview.onClose();
    else if (from) catalogue.returnTo(from);
    else catalogue.returnTo(article?.volume_id ? { view: "volume", id: article.volume_id } : { view: "library" });
  }, [article?.volume_id, catalogue, from, preview]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector(".ws-dialog-backdrop")) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.key === "Escape") { event.preventDefault(); back(); }
      else if (event.key === "ArrowRight" || event.key === "PageDown") { event.preventDefault(); goToPage(current + 1); }
      else if (event.key === "ArrowLeft" || event.key === "PageUp") { event.preventDefault(); goToPage(Math.max(0, current - 1)); }
      else if (event.key === "Home") { event.preventDefault(); goToPage(0); }
      else if (event.key === "End" && article) { event.preventDefault(); goToPage(article.pages.length - 1); }
      else if ((event.key === "+" || event.key === "=") && !event.ctrlKey) { event.preventDefault(); setZoom(Math.min(2.5, scale + 0.15)); }
      else if (event.key === "-" && !event.ctrlKey) { event.preventDefault(); setZoom(Math.max(0.3, scale - 0.15)); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [article, back, current, goToPage, scale]);

  if (!article) return <Portal><div className="ct-reader" role="dialog" aria-modal="true" aria-label="Reader">
    <div className="ct-studio-missing"><p>This article is no longer in the Catalogue.</p><button type="button" className="ws-button" onClick={() => catalogue.navigate({ view: "library" })}>Back to Catalogue</button></div>
  </div></Portal>;

  const labels = catalogue.labelFor(article);
  const volume = article.volume_id ? catalogue.volumeById.get(article.volume_id) ?? null : null;
  const sequence = volume && !preview ? volumeArticles(catalogue.snapshot.articles, volume.id) : [];
  const position = sequence.findIndex((row) => row.id === article.id);
  const previous = position > 0 ? sequence[position - 1] : null;
  const next = position >= 0 && position < sequence.length - 1 ? sequence[position + 1] : null;
  const keepFrom = from;
  const isPreview = Boolean(preview);
  const backLabel = isPreview ? "Designer"
    : from?.view === "collection" ? catalogue.subjectById.get(from.id)?.name ?? "Catalogue"
    : from?.view === "independent" ? "Independent articles" : volume?.title ?? "Catalogue";

  return <Portal><div className="ct-reader" role="dialog" aria-modal="true" aria-label={`Reading ${articleTitle(article)}`}>
    {exporting ? <ExportDialog articles={[article]} title={articleTitle(article)} onClose={() => setExporting(false)} /> : null}
    <header className="ct-reader-bar">
      <button type="button" className="ct-bar-back" onClick={back} aria-label={`Back to ${backLabel}`}><ArrowLeft size={17} /><span>{backLabel}</span></button>
      <div className="ct-reader-title"><strong>{articleTitle(article)}</strong>{isPreview ? <small>Preview</small> : volume ? <small>{volume.edition || volume.title}</small> : null}</div>
      <span className="ct-reader-page" aria-live="polite">{current + 1} / {article.pages.length}</span>
      <ZoomControl inline zoom={zoom} scale={scale} onZoom={setZoom} />
      {!isPreview ? <button type="button" className="ws-button is-small ct-bar-button" aria-label="Edit article" onClick={() => catalogue.navigate({ view: "design", id: article.id, from: { view: "read", id: article.id, from: keepFrom } })}><Pencil size={14} /><span>Edit</span></button> : null}
      <button type="button" className="ws-button is-small ct-bar-button" aria-label="Export PDF" onClick={() => setExporting(true)}><FileDown size={14} /><span>Export PDF</span></button>
    </header>
    {overflowing.length ? <div className="ct-notice" role="status"><p>Page {overflowing.map((index) => index + 1).join(", ")} {overflowing.length === 1 ? "has" : "have"} more content than fits; the excess is not shown. Edit the article to move it onto the next page.</p></div> : null}
    <div className="ct-reader-scroll" ref={scroller} tabIndex={-1} onScroll={onScroll}>
      <ContentsLinks.Provider value={openEntry}><div className="ct-reader-column" style={{ width: PAGE_WIDTH_PX * scale }}>
        {article.pages.map((page, index) => <div key={page.id} className="ct-read-slot" data-slot={page.id} style={{ width: PAGE_WIDTH_PX * scale, height: PAGE_HEIGHT_PX * scale }}>
          <ArticlePageView article={article} page={page} pageIndex={index} pageCount={article.pages.length} kicker={labels.kicker} runningTitle={labels.runningTitle} mode="read" scale={scale} />
        </div>)}
        {previous || next ? <nav className="ct-reader-next" aria-label="In this volume">
          {previous ? <button type="button" onClick={() => catalogue.navigate({ view: "read", id: previous.id, from: keepFrom }, { replace: true })}><ArrowLeft size={15} /><span><small>Previous</small>{articleTitle(previous)}</span></button> : <span />}
          {next ? <button type="button" className="is-next" onClick={() => catalogue.navigate({ view: "read", id: next.id, from: keepFrom }, { replace: true })}><span><small>Next</small>{articleTitle(next)}</span><ArrowRight size={15} /></button> : null}
        </nav> : null}
      </div></ContentsLinks.Provider>
    </div>
  </div></Portal>;
}
