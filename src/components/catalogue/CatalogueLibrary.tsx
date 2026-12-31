import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  ArrowLeft, ArrowRight, BookMarked, BookOpen, ChevronRight, FileDown, FolderClosed, FolderPlus, ImagePlus,
  LayoutGrid, List, Pencil, Plus, RotateCcw, Search, Trash2, X,
} from "lucide-react";
import {
  articleText, articleTitle, LIMITS, sortArticles,
  type CatalogueArticle, type CatalogueSubject, type CatalogueFolder, type ImageRef,
} from "../../lib/catalogue/model";
import { catalogueError } from "../../lib/catalogue/store";
import { recentArticles } from "../../lib/catalogue/places";
import { matchesWords, searchCatalogue, searchWords, type SearchHit } from "../../lib/catalogue/search";
import { shelfName } from "../../lib/catalogue/session";
import { attributionLine } from "../../lib/catalogue/wikimedia";
import { useConfirm } from "../workspace/ui";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { ImageFrame } from "./ArticlePage";
import { useCatalogue, type CatalogueShelfRoute } from "./CatalogueData";
import { CreateArticleDialog } from "./CreateArticleDialog";
import { ExportDialog } from "./ExportDialog";
import { ImageDialog } from "./ImageDialog";
import { Dialog, Field, Menu, PageThumb, formatDate } from "./parts";
import { VolumeDialog } from "./VolumeView";

const ILLUSTRATION_ASPECT = 16 / 9;
type ArticleView = "grid" | "list";
type SortOrder = "recent" | "oldest" | "title";
type LibraryRoute = Exclude<CatalogueShelfRoute, { view: "volume" }>;

function articleCount(count: number) {
  return `${count} ${count === 1 ? "article" : "articles"}`;
}

function CollectionIllustration({ illustration }: { illustration: ImageRef | null }) {
  return <span className="ct-collection-art">
    {illustration ? <ImageFrame image={illustration} aspect={ILLUSTRATION_ASPECT} />
      : <span className="ct-bookplate" aria-hidden="true"><BookOpen size={40} strokeWidth={1} /></span>}
  </span>;
}

function CollectionDialog({ subject, onClose }: { subject: CatalogueSubject | null; onClose: () => void }) {
  const catalogue = useCatalogue();
  const [name, setName] = useState(subject?.name ?? "");
  const [description, setDescription] = useState(subject?.description ?? "");
  const [illustration, setIllustration] = useState(subject?.illustration ?? null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (busy || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      if (subject) {
        await catalogue.changeSubject(subject, {
          ...(name.trim() !== subject.name ? { name } : {}),
          ...(description.trim() !== subject.description ? { description } : {}),
          ...(illustration !== subject.illustration ? { illustration } : {}),
        });
      } else {
        const created = await catalogue.addSubject(name, { description, illustration });
        catalogue.navigate({ view: "collection", id: created.id });
      }
      onClose();
    } catch (cause) { setError(catalogueError(cause)); }
    finally { setBusy(false); }
  }

  return <Dialog title={subject ? "Edit collection" : "New collection"} wide onClose={() => { if (!busy) onClose(); }}
    actions={<>
      <button type="button" className="ws-button" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="submit" form="ct-collection-form" className="ws-button is-primary" disabled={!name.trim() || busy}>
        {subject ? "Save collection" : "Create collection"}
      </button>
    </>}>
    <form id="ct-collection-form" className="ct-collection-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="ct-collection-fields">
        <Field label="Name"><input autoFocus maxLength={LIMITS.name} value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label="Description (optional)">
          <textarea rows={4} maxLength={LIMITS.subtitle} value={description} onChange={(event) => setDescription(event.target.value)} />
        </Field>
      </div>
      <div className="ct-collection-image-field">
        <button type="button" className="ct-illustration-pick" onClick={() => setChoosing(true)}
          aria-label={illustration ? "Edit illustration" : "Choose illustration"}>
          {illustration ? <CollectionIllustration illustration={illustration} /> : <span><ImagePlus size={20} /> Choose illustration</span>}
        </button>
        {illustration ? <button type="button" className="ws-button is-small is-quiet" onClick={() => setIllustration(null)}><X size={13} /> Remove illustration</button> : null}
      </div>
    </form>
    {error ? <p className="ct-error" role="alert">{error}</p> : null}
    {choosing ? <ImageDialog initial={illustration} lockedAspect={ILLUSTRATION_ASPECT} title="Collection illustration"
      onClose={() => setChoosing(false)} onApply={(image) => { setIllustration(image); setChoosing(false); }} /> : null}
  </Dialog>;
}

function DeletedDialog({ onClose }: { onClose: () => void }) {
  const catalogue = useCatalogue();
  const workspace = useWorkspace();
  const [confirmElement, confirm] = useConfirm();
  return <Dialog title="Deleted articles" onClose={onClose} wide>
    {confirmElement}
    {catalogue.deleted.length ? <ul className="ct-deleted">
      {catalogue.deleted.map((article) => <li key={article.id}>
        <span><strong>{articleTitle(article)}</strong><small>Last edited {formatDate(article.updated_at)}</small></span>
        <button type="button" className="ws-button is-small" onClick={() => void catalogue.restoreArticle(article).then(() => workspace.toast("Article restored."))
          .catch((cause) => workspace.toast(catalogueError(cause), { tone: "error" }))}><RotateCcw size={13} /> Restore</button>
        <button type="button" className="ws-button is-small is-quiet" onClick={() => void (async () => {
          if (!await confirm({ title: "Delete permanently?", body: "This article will be removed from the Catalogue for good. Notebook notes are not affected.", confirmLabel: "Delete permanently", danger: true })) return;
          try { await catalogue.purgeArticle(article); workspace.toast("Article deleted permanently."); }
          catch (cause) { workspace.toast(catalogueError(cause), { tone: "error" }); }
        })()}><Trash2 size={13} /> Delete</button>
      </li>)}
    </ul> : <p className="ws-muted">No deleted articles.</p>}
  </Dialog>;
}

function ArticleSearch({ onClose }: { onClose: () => void }) {
  const catalogue = useCatalogue();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const hits = useMemo(() => searchCatalogue(catalogue.snapshot.articles, query, (article) => shelfName(catalogue.snapshot, article)), [catalogue.snapshot, query]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [active, hits]);

  function open(hit: SearchHit | undefined) {
    if (!hit) return;
    onClose();
    catalogue.navigate({ view: "read", id: hit.article.id, from: { view: "library" },
      ...(hit.place ? { at: { blockId: hit.place.blockId, page: hit.place.page, words: searchWords(query) } } : {}) });
  }
  return <Dialog title="Search the Catalogue" onClose={onClose} wide>
    <label className="ct-search"><Search size={15} aria-hidden="true" />
      <input autoFocus type="search" value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }}
        placeholder="Find an article in any collection…" aria-label="Find an article in any collection"
        role="combobox" aria-expanded={hits.length > 0} aria-controls="ct-search-results" aria-activedescendant={hits[active] ? `ct-hit-${active}` : undefined}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || !hits.length) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setActive((value) => Math.max(0, Math.min(hits.length - 1, value + (event.key === "ArrowDown" ? 1 : -1)))); }
          else if (event.key === "Enter") { event.preventDefault(); open(hits[active]); }
        }} />
    </label>
    {hits.length ? <ul className="ct-note-list" id="ct-search-results" ref={list} role="listbox" aria-label="Article results">
      {hits.map((hit, index) => <li key={hit.article.id} role="presentation"><button type="button" role="option" id={`ct-hit-${index}`} aria-selected={index === active} tabIndex={-1}
        onMouseMove={() => setActive(index)} onClick={() => open(hit)}>
        <strong>{articleTitle(hit.article)}</strong>
        {hit.place ? <span className="ct-hit-text">{hit.place.before}<mark>{hit.place.match}</mark>{hit.place.after}</span> : null}
        <small>{shelfName(catalogue.snapshot, hit.article) || "Independent articles"}{hit.place && hit.article.pages.length > 1 ? ` · page ${hit.place.page + 1}` : ""}</small>
      </button></li>)}
    </ul> : searchWords(query).length ? <p className="ct-quiet ct-collection-empty" role="status">No matching articles.</p> : null}
  </Dialog>;
}

/** The articles worked with last, each opened where it was left. */
function ContinueRow() {
  const catalogue = useCatalogue();
  const recent = useMemo(() => recentArticles(catalogue.userId, catalogue.snapshot.articles, 4), [catalogue.snapshot.articles, catalogue.userId]);
  if (!recent.length) return null;
  return <section className="ct-continue" aria-labelledby="ct-continue-title">
    <h2 id="ct-continue-title">Continue</h2>
    <ul>{recent.map(({ article, place }) => {
      const page = place ? Math.max(article.pages.findIndex((item) => item.id === place.pageId), 0) + 1 : 1;
      return <li key={article.id}><button type="button" onClick={() => catalogue.navigate({ view: place?.mode ?? "design", id: article.id, from: { view: "library" } })}>
        <span className="ct-continue-page" aria-hidden="true"><PageThumb article={article} page={article.pages[page - 1] ?? article.pages[0]} pageIndex={page - 1} width={44} {...catalogue.labelFor(article)} /></span>
        <span className="ct-continue-copy"><strong>{articleTitle(article)}</strong>
          <small>{place && article.pages.length > 1 ? `Page ${page} of ${article.pages.length}` : formatDate(article.updated_at)}</small></span>
      </button></li>;
    })}</ul>
  </section>;
}

const FOLDER_SYMBOLS = ["文", "Α", "∑", "π", "⚖︎", "⚗︎", "☿", "✧", "❖", "⌘", "☉", "♜", "✒︎", "☷", "𓂀", "𓅓"];

function FolderArtwork({ illustration, symbol }: { illustration?: ImageRef | null; symbol?: string | null }) {
  return <span className="ct-folder-art">
    {illustration ? <ImageFrame image={illustration} aspect={ILLUSTRATION_ASPECT} /> :
      <span className="ct-folder-bookplate" aria-hidden="true">
        <span className="ct-folder-emblem">{symbol || <FolderClosed size={40} strokeWidth={1} />}</span>
      </span>}
  </span>;
}

function FolderDialog({ subjectId, folder, onClose }: { subjectId: string; folder: CatalogueFolder | null; onClose: () => void }) {
  const catalogue = useCatalogue();
  const [name, setName] = useState(folder?.name ?? "");
  const [illustration, setIllustration] = useState(folder?.illustration ?? null);
  const [symbol, setSymbol] = useState(folder?.symbol ?? "");
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy || !name.trim()) return;
    setBusy(true); setError("");
    try {
      const appearance = { illustration, symbol: symbol.trim() || null };
      if (folder) await catalogue.renameFolder(folder, name, appearance);
      else await catalogue.addFolder(subjectId, name, appearance);
      onClose();
    } catch (cause) { setError(catalogueError(cause)); }
    finally { setBusy(false); }
  }
  return <Dialog title={folder ? "Edit folder" : "New folder"} wide onClose={() => { if (!busy) onClose(); }}
    actions={<><button type="button" className="ws-button" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="submit" form="ct-folder-form" className="ws-button is-primary" disabled={busy || !name.trim()}>{folder ? "Save folder" : "Create folder"}</button></>}>
    <form id="ct-folder-form" className="ct-collection-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="ct-collection-fields">
        <Field label="Folder name"><input autoFocus maxLength={LIMITS.name} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Languages" /></Field>
        <Field label="Symbol (optional)"><input maxLength={24} value={symbol} onChange={(event) => { setSymbol(event.target.value); setIllustration(null); }} placeholder="Choose or paste a symbol" /></Field>
        <div className="ct-folder-symbols" role="group" aria-label="Folder symbols">
          {FOLDER_SYMBOLS.map((glyph) => <button key={glyph} type="button" aria-label={`Use symbol ${glyph}`} aria-pressed={!illustration && symbol === glyph} onClick={() => { setSymbol(glyph); setIllustration(null); }}>{glyph}</button>)}
        </div>
        <p className="ct-quiet">Choose a symbol, an image, or leave both empty for the default bookplate.</p>
      </div>
      <div className="ct-collection-image-field">
        <button type="button" className="ct-illustration-pick" aria-label="Choose folder illustration" onClick={() => setChoosing(true)}>
          <FolderArtwork illustration={illustration} symbol={symbol} />
        </button>
        <button type="button" className="ws-button is-small" onClick={() => setChoosing(true)}><ImagePlus size={14} /> {illustration ? "Change image" : "Choose image"}</button>
        {illustration || symbol ? <button type="button" className="ws-button is-small is-quiet" onClick={() => { setIllustration(null); setSymbol(""); }}><X size={13} /> Clear appearance</button> : null}
      </div>
    </form>
    {error ? <p role="alert" className="ct-error">{error}</p> : null}
    {choosing ? <ImageDialog initial={illustration} lockedAspect={ILLUSTRATION_ASPECT} title="Folder illustration" onClose={() => setChoosing(false)} onApply={(image) => { setIllustration(image); setChoosing(false); }} /> : null}
  </Dialog>;
}

function MoveFolderDialog({ article, onClose }: { article: CatalogueArticle; onClose: () => void }) {
  const catalogue = useCatalogue();
  const workspace = useWorkspace();
  const [subjectId, setSubjectId] = useState(article.subject_id ?? "");
  const [folderId, setFolderId] = useState(article.folder_id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const folders = (catalogue.snapshot.folders ?? []).filter((row) => row.subject_id === subjectId);
  const subjectChanged = subjectId !== (article.subject_id ?? "");
  const changed = subjectChanged || folderId !== (article.folder_id ?? "");
  const leavesVolume = subjectChanged && Boolean(article.volume_id);
  async function move() {
    if (busy || !changed) return;
    setBusy(true); setError("");
    try {
      await catalogue.patchArticle(article, {
        subject_id: subjectId || null,
        folder_id: folderId || null,
        ...(leavesVolume ? { volume_id: null, volume_order: 0 } : {}),
      });
      workspace.toast("Article moved.");
      onClose();
    }
    catch (cause) { setError(catalogueError(cause)); }
    finally { setBusy(false); }
  }
  return <Dialog title="Move article" onClose={() => { if (!busy) onClose(); }}
    actions={<><button type="button" className="ws-button" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="ws-button is-primary" disabled={busy || !changed} onClick={() => void move()}>Move article</button></>}>
    <p className="ct-quiet">{articleTitle(article)}</p>
    <Field label="Destination section"><select autoFocus disabled={busy} value={subjectId} onChange={(event) => {
      setSubjectId(event.target.value);
      setFolderId("");
    }}>
      <option value="">Independent articles</option>
      {catalogue.snapshot.subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
    </select></Field>
    {subjectId ? <Field label="Destination folder"><select disabled={busy} value={folderId} onChange={(event) => setFolderId(event.target.value)}>
      <option value="">Section root</option>
      {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
    </select></Field> : null}
    {leavesVolume ? <p className="ct-quiet">Moving to another section will remove this article from its current volume. Its pages and content will be preserved.</p> : null}
    {error ? <p role="alert" className="ct-error">{error}</p> : null}
  </Dialog>;
}

function ArticleEntry({ article, view, from, onDelete, onExport, onMove, onDragStart, onDragEnd }: {
  article: CatalogueArticle; view: ArticleView; from: LibraryRoute; onDelete: () => void; onExport: () => void; onMove?: () => void;
  onDragStart?: (event: DragEvent<HTMLButtonElement>) => void; onDragEnd?: () => void;
}) {
  const catalogue = useCatalogue();
  const title = articleTitle(article);
  const volume = article.volume_id ? catalogue.volumeById.get(article.volume_id) : null;
  const edit = () => catalogue.navigate({ view: "design", id: article.id, from });
  const read = () => catalogue.navigate({ view: "read", id: article.id, from });
  const labels = catalogue.labelFor(article);

  return <article className="ct-index-entry">
    <button type="button" className="ct-index-open" draggable={Boolean(onDragStart)} onDragStart={onDragStart} onDragEnd={onDragEnd} onClick={edit} aria-label={`Edit ${title}`}>
      {view === "grid" ? <span className="ct-index-cover" aria-hidden="true">
        {article.cover ? <ImageFrame image={article.cover} aspect={1 / Math.SQRT2} />
          : <PageThumb article={article} page={article.pages[0]} pageIndex={0} width={210} {...labels} />}
      </span> : null}
      <span className="ct-index-copy">
        <strong>{title}</strong>
        {article.subtitle ? <span className="ct-index-subtitle">{article.subtitle}</span> : null}
        <span className="ct-index-meta">
          {volume ? <span>{volume.title}</span> : null}
          <span title="Last edited">{formatDate(article.updated_at)}</span>
        </span>
      </span>
    </button>
    <button type="button" className="ct-index-read" onClick={read} aria-label={`Read ${title}`}><BookOpen size={14} aria-hidden="true" /> Read</button>
    <Menu label={`Actions for ${title}`} items={[
      { label: "Read", icon: <BookOpen size={14} />, run: read },
      { label: "Edit article", icon: <Pencil size={14} />, run: edit },
      { label: "Export PDF", icon: <FileDown size={14} />, run: onExport },
      ...(onMove ? [{ label: "Move to folder or section…", icon: <FolderClosed size={14} />, run: onMove }] : []),
      "divider",
      { label: "Move to deleted articles", icon: <Trash2 size={14} />, danger: true, run: onDelete },
    ]} />
  </article>;
}

export function CatalogueLibrary({ route }: { route: LibraryRoute }) {
  const catalogue = useCatalogue();
  const workspace = useWorkspace();
  const { snapshot } = catalogue;
  const home = route.view === "library";
  const subjectId = route.view === "collection" ? route.id : null;
  const subject = subjectId ? catalogue.subjectById.get(subjectId) : null;
  const folderId = route.view === "collection" ? route.folderId ?? null : null;
  const folders = (snapshot.folders ?? []).filter((row) => row.subject_id === subjectId).sort((a, b) => a.name.localeCompare(b.name));
  const folder = folders.find((row) => row.id === folderId);
  const [folderDialog, setFolderDialog] = useState<{ folder: CatalogueFolder | null } | null>(null);
  const [moving, setMoving] = useState<CatalogueArticle | null>(null);
  const draggedArticle = useRef<string | null>(null);
  const movePending = useRef(false);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [collectionDialog, setCollectionDialog] = useState<{ subject: CatalogueSubject | null } | null>(null);
  const [creatingVolume, setCreatingVolume] = useState(false);
  const [searching, setSearching] = useState(false);
  const [deletedOpen, setDeletedOpen] = useState(false);
  const [exporting, setExporting] = useState<CatalogueArticle | null>(null);
  const [confirmElement, confirm] = useConfirm();
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<SortOrder>("recent");
  const viewKey = `heuresis.catalogue.article-view.v1:${catalogue.userId}`;
  const [view, setView] = useState<ArticleView>(() => {
    try { return localStorage.getItem(viewKey) === "list" ? "list" : "grid"; }
    catch { return "grid"; }
  });
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (!home) heading.current?.focus({ preventScroll: true }); }, [home]);

  const counts = useMemo(() => {
    const counts = new Map<string | null, number>();
    for (const article of snapshot.articles) counts.set(article.subject_id, (counts.get(article.subject_id) ?? 0) + 1);
    return counts;
  }, [snapshot.articles]);

  const count = folderId ? snapshot.articles.filter((row) => row.subject_id === subjectId && row.folder_id === folderId).length : counts.get(subjectId) ?? 0;
  const words = useMemo(() => searchWords(query), [query]);
  const search = words.length > 0;
  const matches = useMemo(() => {
    if (home) return [];
    const articles = sortArticles(snapshot.articles.filter((article) =>
      article.subject_id === subjectId && (folderId ? article.folder_id === folderId : search || !article.folder_id)
      && (!search || matchesWords(`${articleText(article)} ${catalogue.volumeById.get(article.volume_id ?? "")?.title ?? ""}`, words))));
    if (order === "title") return articles.sort((a, b) => articleTitle(a).localeCompare(articleTitle(b), undefined, { sensitivity: "base" }));
    return order === "oldest" ? articles.reverse() : articles;
  }, [catalogue.volumeById, folderId, home, order, search, snapshot.articles, subjectId, words]);

  const volumes = snapshot.volumes.filter((volume) => volume.subject_id === subjectId)
    .sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title));
  const landing = { view: "library" } as const;

  // Use the same persisted article patch as the keyboard-accessible Move dialog.
  // Only accept drags started by an article in this library instance.
  function beginArticleDrag(event: DragEvent<HTMLButtonElement>, article: CatalogueArticle) {
    if (movePending.current) { event.preventDefault(); return; }
    draggedArticle.current = article.id;
    event.dataTransfer.clearData();
    event.dataTransfer.setData("application/x-heuresis-catalogue-article", article.id);
    event.dataTransfer.effectAllowed = "move";
  }

  function endArticleDrag() {
    draggedArticle.current = null;
    setDropTarget(null);
  }

  function dropHandlers(destination: string | null) {
    const key = destination ?? "section-root";
    function eligible() {
      const article = snapshot.articles.find((row) => row.id === draggedArticle.current);
      return article && !movePending.current && article.subject_id === subjectId &&
        (article.folder_id ?? null) !== destination ? article : null;
    }
    return {
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!eligible()) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDropTarget(key);
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        setDropTarget((current) => current === key ? null : current);
      },
      onDrop(event: DragEvent<HTMLElement>) {
        const article = eligible();
        if (!article || event.dataTransfer.getData("application/x-heuresis-catalogue-article") !== article.id) return;
        event.preventDefault();
        event.stopPropagation();
        endArticleDrag();
        movePending.current = true;
        void (async () => {
          try {
            await catalogue.patchArticle(article, { folder_id: destination });
            workspace.toast(destination ? "Article moved to folder." : "Article moved to collection.");
          } catch (cause) {
            workspace.toast(catalogueError(cause), { tone: "error" });
          } finally { movePending.current = false; }
        })();
      },
    };
  }

  function changeView(next: ArticleView) {
    setView(next);
    try { localStorage.setItem(viewKey, next); } catch { /* optional preference */ }
  }

  async function deleteCollection(collection: CatalogueSubject) {
    if (!await confirm({
      title: `Delete “${collection.name}”?`, body: "Its articles and volumes will remain accessible under Independent articles.",
      confirmLabel: "Delete collection", danger: true,
    })) return;
    try {
      await catalogue.removeSubject(collection.id);
      catalogue.returnTo(landing);
      workspace.toast("Collection deleted. Its articles and volumes are kept.");
    } catch (cause) { workspace.toast(catalogueError(cause), { tone: "error" }); }
  }

  async function deleteArticle(article: CatalogueArticle) {
    if (!await confirm({
      title: `Delete “${articleTitle(article)}”?`, body: "You can restore it from Deleted articles.",
      confirmLabel: "Delete article", danger: true,
    })) return;
    try { await catalogue.removeArticle(article); }
    catch (cause) { workspace.toast(catalogueError(cause), { tone: "error" }); }
  }

  async function deleteFolder(target: CatalogueFolder) {
    if (!await confirm({ title: `Delete “${target.name}”?`, body: "Its articles will remain in the collection, outside any folder.", confirmLabel: "Delete folder", danger: true })) return;
    try {
      await catalogue.removeFolder(target);
      if (folderId === target.id) catalogue.returnTo({ view: "collection", id: target.subject_id });
      workspace.toast("Folder deleted. Its articles are kept.");
    } catch (cause) { workspace.toast(catalogueError(cause), { tone: "error" }); }
  }

  if (subjectId && !subject) return <div className="ct-library">
    <p className="ct-quiet">This collection is no longer available.</p>
    <button type="button" className="ws-button" onClick={() => catalogue.returnTo(landing)}>Back to Catalogue</button>
  </div>;

  if (folderId && !folder && subject) return <div className="ct-library">
    <p className="ct-quiet">This folder is no longer available.</p>
    <button type="button" className="ws-button" onClick={() => catalogue.returnTo({ view: "collection", id: subject.id })}>Back to collection</button>
  </div>;

  const actions = <div className="ct-masthead-actions">
    {home ? <button type="button" className="ws-icon-button ct-catalogue-search" aria-label="Search the Catalogue"
      onClick={() => setSearching(true)}><Search size={17} /></button> : null}
    {subject && !folder ? <button type="button" className="ct-create ct-folder-create" onClick={() => setFolderDialog({ folder: null })}><FolderPlus size={15} /> New folder</button> : null}
    <button type="button" className="ct-create is-primary" onClick={() => setCreating(true)}><Plus size={15} /> New article</button>
    <Menu label={subject ? "Collection actions" : home ? "Catalogue actions" : "Independent article actions"} items={[
      ...(folder ? [{ label: "Edit folder", icon: <Pencil size={14} />, run: () => setFolderDialog({ folder }) }, { label: "Delete folder", icon: <Trash2 size={14} />, danger: true, run: () => void deleteFolder(folder) }] : []),
      ...(subject && !folder ? [{ label: "Edit collection", icon: <Pencil size={14} />, run: () => setCollectionDialog({ subject }) }] : []),
      ...(home ? [{ label: "New collection", icon: <FolderPlus size={14} />, run: () => setCollectionDialog({ subject: null }) }] : []),
      ...(!folder ? [{ label: "New volume", icon: <BookMarked size={14} />, run: () => setCreatingVolume(true) }] : []),
      ...(subject && !folder ? ["divider" as const, { label: "Delete collection", icon: <Trash2 size={14} />, danger: true, run: () => void deleteCollection(subject) }] : []),
      ...(home ? ["divider" as const, { label: "Deleted articles", icon: <Trash2 size={14} />, run: () => setDeletedOpen(true) }] : []),
    ]} />
  </div>;
  const back = <nav className="ct-crumbs" aria-label="Catalogue navigation">
    <button type="button" onClick={() => catalogue.returnTo(landing)}><ArrowLeft size={15} /> Catalogue</button>
    {folder && subject ? <><ChevronRight size={12} aria-hidden="true" /><button type="button" {...dropHandlers(null)} style={dropTarget === "section-root" ? { outline: "2px solid var(--ws-accent)", background: "var(--ws-accent-soft)" } : undefined} onClick={() => catalogue.returnTo({ view: "collection", id: subject.id })}>{subject.name}</button></> : null}
  </nav>;
  const credit = attributionLine((folder ? folder.illustration : subject?.illustration)?.attribution);

  return <div className={`ct-library ${home ? "ct-collection-index" : "ct-collection-page"}`}>
    {confirmElement}
    {creating ? <CreateArticleDialog onClose={() => setCreating(false)} defaultSubjectId={subjectId} defaultFolderId={folderId} /> : null}
    {folderDialog && subjectId ? <FolderDialog subjectId={subjectId} folder={folderDialog.folder} onClose={() => setFolderDialog(null)} /> : null}
    {moving ? <MoveFolderDialog article={moving} onClose={() => setMoving(null)} /> : null}
    {collectionDialog ? <CollectionDialog subject={collectionDialog.subject} onClose={() => setCollectionDialog(null)} /> : null}
    {creatingVolume ? <VolumeDialog volume={null} subjectId={subjectId} onClose={() => setCreatingVolume(false)}
      onSaved={(volume) => catalogue.navigate({ view: "volume", id: volume.id })} /> : null}
    {searching ? <ArticleSearch onClose={() => setSearching(false)} /> : null}
    {deletedOpen ? <DeletedDialog onClose={() => setDeletedOpen(false)} /> : null}
    {exporting ? <ExportDialog articles={[exporting]} title={articleTitle(exporting)} onClose={() => setExporting(null)} /> : null}

    {home ? <>
      <header className="ct-masthead">
        <h1>Catalogue</h1>
        {actions}
      </header>
      <ContinueRow />
      {snapshot.subjects.length ? <div className="ct-collection-cards">
        {snapshot.subjects.map((collection) => <button key={collection.id} type="button" className="ct-collection-card"
          onClick={() => catalogue.navigate({ view: "collection", id: collection.id })}>
          <CollectionIllustration illustration={collection.illustration} />
          <span className="ct-collection-card-copy">
            <strong>{collection.name}</strong>
            {collection.description ? <span className="ct-collection-description">{collection.description}</span> : null}
            <span className="ct-collection-card-foot"><span>{articleCount(counts.get(collection.id) ?? 0)}</span><ArrowRight size={18} aria-hidden="true" /></span>
          </span>
        </button>)}
      </div> : <div className="ct-collection-empty">
        <p className="ct-quiet">No collections yet.</p>
        <button type="button" className="ct-link" onClick={() => setCollectionDialog({ subject: null })}>Create a collection</button>
      </div>}
      {count || volumes.length ? <button type="button" className="ct-independent" onClick={() => catalogue.navigate({ view: "independent" })}>
        <span>Independent articles</span><small>{articleCount(count)}</small><ChevronRight size={16} aria-hidden="true" />
      </button> : null}
    </> : <>
      {back}
      <header className="ct-collection-head">
        <div className="ct-collection-intro">
          <h1 ref={heading} tabIndex={-1}>{folder?.name ?? subject?.name ?? "Independent articles"}</h1>
          {!folder && subject?.description ? <p className="ct-collection-description">{subject.description}</p> : null}
          <span className="ct-collection-count">{articleCount(count)}</span>
        </div>
        {subject ? <figure className="ct-collection-feature">
          {folder ? <FolderArtwork illustration={folder.illustration} symbol={folder.symbol} /> : <CollectionIllustration illustration={subject.illustration} />}
          {credit ? <figcaption>{credit}</figcaption> : null}
        </figure> : null}
      </header>
      {subject && !folder && folders.length ? <section className="ct-folders" aria-labelledby="ct-folders-title">
        <h2 id="ct-folders-title">Folders</h2>
        <ul className="ct-folder-grid">{folders.map((item) => {
          const total = snapshot.articles.filter((article) => article.folder_id === item.id && article.subject_id === subjectId).length;
          return <li key={item.id} className="ct-folder-card" {...dropHandlers(item.id)}
            style={dropTarget === item.id ? { outline: "2px solid var(--ws-accent)", outlineOffset: 3, boxShadow: "0 0 0 5px var(--ws-accent-soft)" } : undefined}>
            <button type="button" className="ct-folder-open" onClick={() => catalogue.navigate({ view: "collection", id: subject.id, folderId: item.id })}>
              <FolderArtwork illustration={item.illustration} symbol={item.symbol} />
              <span className="ct-folder-copy"><strong>{item.name}</strong><span className="ct-folder-foot"><small>{articleCount(total)}</small><ArrowRight size={17} aria-hidden="true" /></span></span>
            </button>
            <Menu label={`Actions for folder ${item.name}`} items={[
              { label: "Edit folder", icon: <Pencil size={14} />, run: () => setFolderDialog({ folder: item }) },
              { label: "Delete folder", icon: <Trash2 size={14} />, danger: true, run: () => void deleteFolder(item) },
            ]} />
          </li>;
        })}</ul>
      </section> : null}
      <section className="ct-article-index" aria-labelledby="ct-articles">
        <div className="ct-index-head"><h2 id="ct-articles">Articles</h2>{actions}</div>
        {count ? <div className="ct-toolbar" role="search" aria-label="Search articles">
          <label className="ct-search"><Search size={15} aria-hidden="true" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find an article…" aria-label="Find an article" />
          </label>
          <select aria-label="Sort articles" value={order} onChange={(event) => setOrder(event.target.value as SortOrder)}>
            <option value="recent">Latest edits</option><option value="oldest">Earliest edits</option><option value="title">Title A–Z</option>
          </select>
          <div className="ct-view-switch" role="group" aria-label="Article view">
            <button type="button" aria-pressed={view === "grid"} onClick={() => changeView("grid")}><LayoutGrid size={15} /> Grid</button>
            <button type="button" aria-pressed={view === "list"} onClick={() => changeView("list")}><List size={16} /> List</button>
          </div>
        </div> : null}
        {matches.length ? <ul className={`ct-index-items ct-index-${view}`}>
          {matches.map((article) => <li key={article.id}><ArticleEntry article={article} view={view} from={route}
            onDelete={() => void deleteArticle(article)} onExport={() => setExporting(article)} onMove={() => setMoving(article)}
            onDragStart={subject && (folder || folders.length) ? (event) => beginArticleDrag(event, article) : undefined}
            onDragEnd={endArticleDrag} /></li>)}
        </ul> : <p className="ct-quiet ct-collection-empty" role="status">{search ? "No articles match." : folder ? "This folder is empty." : "No articles here yet."}</p>}
      </section>
      {!folder && volumes.length ? <section className="ct-collection-volumes" aria-labelledby="ct-volumes">
        <h2 id="ct-volumes">Volumes</h2>
        <ul>{volumes.map((volume) => <li key={volume.id}>
          <button type="button" onClick={() => catalogue.navigate({ view: "volume", id: volume.id })}>
            <BookMarked size={17} aria-hidden="true" /><span><strong>{volume.title}</strong>{volume.edition ? <small>{volume.edition}</small> : null}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </li>)}</ul>
      </section> : null}
    </>}
  </div>;
}
