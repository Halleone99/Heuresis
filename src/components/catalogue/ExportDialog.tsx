import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileCheck2, TriangleAlert } from "lucide-react";
import { articleContents, articleTitle, emptyPictureFrames, sheetLook, type CatalogueArticle, type CatalogueVolume } from "../../lib/catalogue/model";
import { safeFileName, savePdfFile } from "../../lib/catalogue/save";
import { catalogueError } from "../../lib/catalogue/store";
import { useCatalogue } from "./CatalogueData";
import { Dialog, PageThumb, formatDate } from "./parts";
import { isDidacticaArticle } from "../../lib/didactica/build";
import { applyExportPrefs, loadExportPrefs, saveExportPrefs, type DidacticaExportPrefs } from "../../lib/didactica/exportPrefs";
import { layoutForExport, layoutVolumeFrontMatter } from "./stage";

type Phase =
  | { kind: "prefs" }
  | { kind: "working"; message: string }
  | { kind: "overflow"; items: Array<{ article: CatalogueArticle; pages: number[] }> }
  | { kind: "missing"; count: number }
  | { kind: "title-overflow" }
  | { kind: "done"; where: string; pages: number; warnings: string[]; bytes: Uint8Array; fileName: string }
  | { kind: "error"; message: string };

/**
 * Exports one article, or several in order (a volume), as an A4 PDF. A volume opens
 * with its title page and contents, and its page numbers run on through the articles.
 * Refuses rather than clipping: a page whose content runs past its margin, or an
 * image not available on this device, stops the export with an explanation.
 */
export function ExportDialog({ articles, title, author, volume, onClose, onFixOverflow }: {
  articles: CatalogueArticle[]; title: string; author?: string; volume?: CatalogueVolume; onClose: () => void;
  onFixOverflow?: (article: CatalogueArticle, firstPage: number) => void;
}) {
  const catalogue = useCatalogue();
  // A single Didactica document first shows its export preferences and a preview.
  const study = !volume && articles.length === 1 && isDidacticaArticle(articles[0]);
  const [prefs, setPrefsState] = useState<DidacticaExportPrefs>(() => loadExportPrefs(catalogue.userId));
  const setPref = (name: keyof DidacticaExportPrefs, value: boolean) => setPrefsState((current) => {
    const next = { ...current, [name]: value };
    saveExportPrefs(catalogue.userId, next);
    return next;
  });
  const [go, setGo] = useState(!study);
  const [phase, setPhase] = useState<Phase>(study ? { kind: "prefs" } : { kind: "working", message: "Preparing the pages…" });
  const started = useRef(false);
  const exported = useMemo(() => (study ? [applyExportPrefs(articles[0], prefs)] : articles), [articles, prefs, study]);
  const exportedRef = useRef(exported);
  exportedRef.current = exported;

  useEffect(() => {
    if (!go || started.current) return;
    started.current = true;
    const articles = exportedRef.current;
    void (async () => {
      try {
        const { pagesToPdf, mergePdfs } = await import("../../lib/catalogue/pdf/export");
        const parts: Parameters<typeof mergePdfs>[0] = [];
        const warnings = new Set<string>();
        const overflow: Array<{ article: CatalogueArticle; pages: number[] }> = [];
        let total = 0;
        let starts: Map<string, number> | null = null;
        if (volume && articles.length) {
          setPhase({ kind: "working", message: "Laying out the title page and contents…" });
          const look = { typography_preset: articles[0].typography_preset, colour_preset: articles[0].colour_preset };
          const subject = volume.subject_id ? catalogue.snapshot.subjects.find((row) => row.id === volume.subject_id)?.name ?? "" : "";
          const front = await layoutVolumeFrontMatter(volume, articles, look, catalogue.userId, { kicker: subject, date: formatDate(volume.edition_date) });
          try {
            if (front.missingImages) { setPhase({ kind: "missing", count: front.missingImages }); return; }
            if (front.overflowing) { setPhase({ kind: "title-overflow" }); return; }
            const result = await pagesToPdf(front.pages, { title, author, keywords: ["Heuresis", "Catalogue"] });
            parts.push(result);
            total += result.pageCount;
            result.warnings.forEach((warning) => warnings.add(warning));
            starts = front.starts;
          } finally {
            front.stage.destroy();
          }
        }
        for (let index = 0; index < articles.length; index += 1) {
          const article = articles[index];
          setPhase({ kind: "working", message: articles.length > 1 ? `Laying out “${articleTitle(article)}” (${index + 1} of ${articles.length})…` : "Laying out the pages…" });
          const folioOffset = starts ? (starts.get(article.id) ?? 1) - 1 : 0;
          const layout = await layoutForExport(article, { ...catalogue.labelFor(article), folioOffset });
          try {
            if (layout.overflowing.length) { overflow.push({ article, pages: layout.overflowing }); continue; }
            if (layout.missingImages) { setPhase({ kind: "missing", count: layout.missingImages }); return; }
            if (overflow.length) continue;
            const result = await pagesToPdf(layout.pages, {
              title: articleTitle(article), author: article.author || author, subject: article.subtitle || undefined,
              keywords: ["Heuresis", "Catalogue"],
            }, (done, count) => setPhase({ kind: "working", message: `Writing page ${done} of ${count}${articles.length > 1 ? ` of “${articleTitle(article)}”` : ""}…` }), articleContents(article.pages));
            parts.push({ ...result, article: { id: article.id, title: articleTitle(article) } });
            total += result.pageCount;
            result.warnings.forEach((warning) => warnings.add(warning));
          } finally {
            layout.stage.destroy();
          }
        }
        if (overflow.length) { setPhase({ kind: "overflow", items: overflow }); return; }
        const empty = articles.reduce((sum, article) => sum + emptyPictureFrames(article), 0);
        if (empty) warnings.add(empty === 1 ? "An empty picture frame was left out." : `${empty} empty picture frames were left out.`);
        const bytes = parts.length === 1 ? parts[0].bytes : await mergePdfs(parts, { title, author });
        const fileName = safeFileName(title);
        setPhase({ kind: "working", message: "Saving the PDF…" });
        const saved = await savePdfFile(bytes, fileName);
        setPhase({ kind: "done", where: saved.where, pages: total, warnings: Array.from(warnings), bytes, fileName });
      } catch (cause) {
        setPhase({ kind: "error", message: catalogueError(cause) });
      }
    })();
  }, [go, author, catalogue, title, volume]);

  const busy = phase.kind === "working";
  const original = (article: CatalogueArticle) => articles.find((row) => row.id === article.id) ?? article;
  const preview = exported[0];
  return <Dialog title="Export PDF" onClose={() => { if (!busy) onClose(); }} label="Export PDF"
    actions={busy ? undefined : phase.kind === "prefs" ? <>
      <button type="button" className="ws-button" onClick={onClose}>Cancel</button>
      <button type="button" className="ws-button is-primary" onClick={() => { setPhase({ kind: "working", message: "Preparing the pages…" }); setGo(true); }}><Download size={14} /> Export PDF</button>
    </> : <>
      {phase.kind === "done" ? <button type="button" className="ws-button" onClick={() => void savePdfFile(phase.bytes, phase.fileName)}><Download size={14} /> Save again</button> : null}
      <button type="button" className={`ws-button ${phase.kind === "done" ? "is-primary" : ""}`} onClick={onClose}>{phase.kind === "done" ? "Done" : "Close"}</button>
    </>}>
    {phase.kind === "prefs" && preview ? <div className="dd-export">
      <div className="dd-export-options" role="group" aria-label="Include in the PDF">
        {([
          ["logo", "Heuresis mark"], ["date", "Date"], ["source", "Source and lesson"],
          ["pageNumbers", preview.pages.length > 1 ? "Page numbers" : "Page numbers (only with more than one page)"],
          ["printFriendly", "Printer-friendly: white paper, black and white"],
        ] as Array<[keyof DidacticaExportPrefs, string]>)
          // A one-page sheet offers only what it has: its logo or date may have been removed.
          .filter(([name]) => !sheetLook(preview) || (name !== "logo" && name !== "date") || articles[0].pages.some((page) => page.blocks.some((block) =>
            block.type === "details" && (name === "logo" ? block.mark : block.items.some((item) => item.role === "date")))))
          .map(([name, label]) => <label key={name} className="ct-check">
          <input type="checkbox" checked={prefs[name]} onChange={(event) => setPref(name, event.target.checked)} /> {label}
        </label>)}
        <p className="ct-quiet">A4 · {preview.pages.length} {preview.pages.length === 1 ? "page" : "pages"}. These choices are remembered on this device; the document itself does not change.</p>
      </div>
      <figure className="dd-export-preview" aria-label="Preview of the first page">
        <PageThumb article={preview} page={preview.pages[0]} pageIndex={0} width={236} {...catalogue.labelFor(preview)} />
      </figure>
    </div> : null}
    {phase.kind === "working" ? <div className="ct-busy" role="status"><span className="ws-spinner" /> {phase.message}</div> : null}
    {phase.kind === "done" ? <div className="ct-export-result" role="status">
      <FileCheck2 size={22} strokeWidth={1.5} />
      <div>
        <p><strong>{phase.fileName}</strong></p>
        <p>{phase.pages} A4 {phase.pages === 1 ? "page" : "pages"} · saved to {phase.where}.</p>
        {phase.warnings.map((warning) => <p key={warning} className="ct-warning"><TriangleAlert size={13} /> {warning}</p>)}
      </div>
    </div> : null}
    {phase.kind === "overflow" ? <div className="ct-export-problem" role="alert">
      <p>Some pages have more content than fits above their bottom margin. The PDF was not made, so nothing is cut off.</p>
      <ul>{phase.items.map((item) => <li key={item.article.id}>{articles.length > 1 ? <strong>{articleTitle(item.article)}: </strong> : null}
        {item.pages.length === 1 ? "page" : "pages"} {item.pages.map((page) => page + 1).join(", ")}
        {onFixOverflow ? <button type="button" className="ws-button is-small is-primary" onClick={() => { onFixOverflow(original(item.article), item.pages[0]); onClose(); }}>Move overflow to the following pages</button> : null}
      </li>)}</ul>
      {!onFixOverflow ? <p className="ct-quiet">Open the article in the designer to move the extra content onto the next page.</p> : null}
    </div> : null}
    {phase.kind === "missing" ? <div className="ct-export-problem" role="alert">
      <p>{phase.count} {phase.count === 1 ? "image is" : "images are"} not available on this device yet. Connect to the internet and export again, so that no picture is missing from the PDF.</p>
    </div> : null}
    {phase.kind === "title-overflow" ? <div className="ct-export-problem" role="alert">
      <p>The volume's title page has more text than fits on it. Shorten the volume's title or subtitle and export again.</p>
    </div> : null}
    {phase.kind === "error" ? <p className="ct-error" role="alert">{phase.message}</p> : null}
  </Dialog>;
}
