import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Columns3, Languages, Pencil, Plus, Trash2, TriangleAlert } from "lucide-react";
import { registerCatalogueFonts } from "../../lib/catalogue/fonts";
import {
  collectionLanguages, languageLabel, layoutId, LIMITS, POLY_LANGUAGES,
  type LayoutItem, type PolyCollection, type PolyLang,
} from "../../lib/polysemy/model";
import { polysemyError } from "../../lib/polysemy/store";
import {
  showsFillAids, usePolysemyDesign, usePolysemyFillAids, usePolysemyHomeLayout, usePolysemyView, writePolysemyView,
} from "../../lib/polysemy/design";
import { EmptyState, useConfirm } from "../workspace/ui";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { PolysemyProvider, usePolysemy } from "./PolysemyData";
import { PolysemyTable, type TableHandle } from "./PolysemyTable";
import { CardsView, CoverageBar, FocusView, NextToFill, ViewSwitch } from "./PolysemyFill";
import { PolyDialog, PolyMenu, useAnchoredPanel } from "./parts";
import "./polysemy.css";
import "./designs.css";
import "./polysemy-styles.css";

registerCatalogueFonts();

const PAIR_KEY = "heuresis.polysemy.pair.v1";
function readPair(): [PolyLang, PolyLang] {
  try {
    const [a, b] = JSON.parse(localStorage.getItem(PAIR_KEY) ?? "[]") as string[];
    if (POLY_LANGUAGES.includes(a as PolyLang) && POLY_LANGUAGES.includes(b as PolyLang)) return [a as PolyLang, b as PolyLang];
  } catch { /* device preference only */ }
  return ["de", "ru"];
}

const entryCount = (count: number) => `${count} ${count === 1 ? "entry" : "entries"}`;

/** The first entry across the collection's languages ("Vermittlung · посредничество"), as a preview. */
function Preview({ collection }: { collection: PolyCollection }) {
  const poly = usePolysemy();
  const languages = collectionLanguages(collection);
  const first = poly.rowsOf(collection.id).find(({ entry }) => languages.some((lang) => entry.words[lang]?.text.trim()));
  if (!first) return null;
  const words = languages.map((lang) => [lang, first.entry.words[lang]?.text.trim() ?? ""] as const).filter(([, text]) => text).slice(0, 3);
  // One span per word (separators are drawn by the design), each in its own language.
  return <span className="py-preview">{words.map(([lang, text]) => <span key={lang} lang={lang}>{text}</span>)}</span>;
}

// ------------------------------------------------------------------------------ dialogs
function CollectionDialog({ collection, onClose, onCreated }: { collection: PolyCollection | null; onClose: () => void; onCreated?: (collection: PolyCollection) => void }) {
  const poly = usePolysemy();
  const [title, setTitle] = useState(collection?.title ?? "");
  const [description, setDescription] = useState(collection?.description ?? "");
  const [pair, setPair] = useState(readPair);
  const [copyFrom, setCopyFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (busy || !title.trim()) return;
    setBusy(true);
    setError("");
    try {
      if (collection) {
        await poly.updateCollection(collection, { title, description });
        onClose();
      } else {
        const languages = pair[0] === pair[1] ? [pair[0]] : pair;
        try { localStorage.setItem(PAIR_KEY, JSON.stringify(pair)); } catch { /* optional */ }
        const created = await poly.createCollection({ title, description, languages, copyFrom: poly.collections.find((item) => item.id === copyFrom) ?? null });
        onCreated?.(created);
      }
    } catch (cause) { setError(polysemyError(cause)); }
    finally { setBusy(false); }
  }

  const languageSelect = (index: 0 | 1) => <select value={pair[index]} disabled={Boolean(copyFrom)}
    onChange={(event) => setPair((current) => index === 0 ? [event.target.value as PolyLang, current[1]] : [current[0], event.target.value as PolyLang])}>
    {POLY_LANGUAGES.map((lang) => <option key={lang} value={lang}>{languageLabel(lang)}</option>)}
  </select>;

  return <PolyDialog title={collection ? "Edit collection" : "New collection"} onClose={() => { if (!busy) onClose(); }} actions={<>
    <button type="button" className="ws-button" disabled={busy} onClick={onClose}>Cancel</button>
    <button type="submit" form="py-collection-form" className="ws-button is-primary" disabled={!title.trim() || busy}>{collection ? "Save" : "Create collection"}</button>
  </>}>
    <form id="py-collection-form" className="py-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <label className="ws-field">Title
        <input autoFocus maxLength={LIMITS.title} value={title} placeholder="e.g. Communication & Reasoning" onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="ws-field">Description (optional)
        <input maxLength={LIMITS.description} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      {collection ? null : <>
        <div className="py-field-pair">
          <label className="ws-field">First language{languageSelect(0)}</label>
          <label className="ws-field">Second language{languageSelect(1)}</label>
        </div>
        {poly.collections.length ? <label className="ws-field">Columns
          <select value={copyFrom} onChange={(event) => setCopyFrom(event.target.value)}>
            <option value="">These two languages</option>
            {poly.collections.map((item) => <option key={item.id} value={item.id}>The same columns as {item.title}</option>)}
          </select></label> : null}
        <p className="ws-muted ws-tiny">More languages and your own columns can be added at any time.</p>
      </>}
    </form>
    {error ? <p className="ws-field-error" role="alert">{error}</p> : null}
  </PolyDialog>;
}

// ------------------------------------------------------------------------------ columns
function ColumnsPanel({ collection }: { collection: PolyCollection }) {
  const poly = usePolysemy();
  const workspace = useWorkspace();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { ref, panel } = useAnchoredPanel(open, close);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const columns = useMemo(() => new Map(poly.columns.map((column) => [column.id, column])), [poly.columns]);
  const layout = collection.layout.filter((item) => "lang" in item || columns.has(item.column));
  const hiddenLanguages = POLY_LANGUAGES.filter((lang) => !layout.some((item) => "lang" in item && item.lang === lang));
  const hiddenColumns = poly.columns.filter((column) => !layout.some((item) => "column" in item && item.column === column.id));

  const setLayout = (next: LayoutItem[]) => void poly.updateCollection(collection, { layout: next }).catch((cause) => workspace.toast(polysemyError(cause), { tone: "error" }));
  const move = (index: number, by: -1 | 1) => {
    const next = [...layout];
    if (!next[index + by]) return;
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setLayout(next);
  };
  const hide = (index: number) => {
    if ("lang" in layout[index] && layout.filter((item) => "lang" in item).length === 1) { workspace.toast("A collection keeps at least one language."); return; }
    setLayout(layout.filter((_, position) => position !== index));
  };
  async function addColumn() {
    const clean = name.trim();
    if (!clean) return;
    try {
      const column = poly.columns.find((item) => item.name.toLocaleLowerCase() === clean.toLocaleLowerCase()) ?? await poly.addColumn(clean);
      if (!layout.some((item) => "column" in item && item.column === column.id)) setLayout([...layout, { column: column.id }]);
      setName("");
    } catch (cause) { workspace.toast(polysemyError(cause), { tone: "error" }); }
  }

  return <div className="py-columns" ref={ref}>
    <button type="button" className="ws-button is-small" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      <Columns3 size={14} /> Columns
    </button>
    {open ? <div ref={panel} className="py-panel" role="dialog" aria-label="Columns">
      <ul className="py-panel-list">
        {layout.map((item, index) => <li key={layoutId(item)}>
          {"column" in item && renaming?.id === item.column
            ? <input className="py-rename" autoFocus value={renaming.name} aria-label="Column name" maxLength={LIMITS.column}
              onChange={(event) => setRenaming({ id: item.column, name: event.target.value })}
              onBlur={() => { poly.renameColumn(columns.get(item.column)!, renaming.name); setRenaming(null); }}
              onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); if (event.key === "Escape") { event.stopPropagation(); setRenaming(null); } }} />
            : <span className="py-panel-name">{"lang" in item ? languageLabel(item.lang) : columns.get(item.column)?.name}</span>}
          {"column" in item && renaming?.id !== item.column ? <button type="button" aria-label="Rename" title="Rename"
            onClick={() => setRenaming({ id: item.column, name: columns.get(item.column)?.name ?? "" })}><Pencil size={13} /></button> : null}
          <button type="button" aria-label="Move left" title="Move left" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={13} /></button>
          <button type="button" aria-label="Move right" title="Move right" disabled={index === layout.length - 1} onClick={() => move(index, 1)}><ArrowDown size={13} /></button>
          <button type="button" className="is-text" onClick={() => hide(index)}>Hide</button>
        </li>)}
      </ul>
      <label className="py-check"><input type="checkbox" checked={collection.show_sense}
        onChange={(event) => void poly.updateCollection(collection, { show_sense: event.target.checked }).catch((cause) => workspace.toast(polysemyError(cause), { tone: "error" }))} />
        Sense column, to tell meanings of one word apart</label>
      {hiddenLanguages.length ? <><h3>Add a language</h3><div className="py-chips">
        {hiddenLanguages.map((lang) => <button type="button" key={lang} onClick={() => setLayout([...layout, { lang }])}>{languageLabel(lang)}</button>)}
      </div></> : null}
      {hiddenColumns.length ? <><h3>Your columns</h3><div className="py-chips">
        {hiddenColumns.map((column) => <button type="button" key={column.id} onClick={() => setLayout([...layout, { column: column.id }])}>{column.name}</button>)}
      </div></> : null}
      <h3>New column</h3>
      <form className="py-new-column" onSubmit={(event) => { event.preventDefault(); void addColumn(); }}>
        <input value={name} maxLength={LIMITS.column} placeholder="e.g. Präteritum, Plural, Theme" aria-label="New column name" onChange={(event) => setName(event.target.value)} />
        <button type="submit" className="ws-button is-small is-primary" disabled={!name.trim()}>Add</button>
      </form>
      <p className="py-panel-note">Hiding a column never deletes anything: the words stay on the entries.</p>
    </div> : null}
  </div>;
}

// ------------------------------------------------------------------------------ pages
type Dialog = { collection: PolyCollection | null } | null;

/** Edit, reorder and delete, shared by every place a collection is listed. */
function useCollectionActions() {
  const poly = usePolysemy();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [confirmElement, confirm] = useConfirm();
  async function remove(collection: PolyCollection) {
    const count = poly.countOf(collection.id);
    if (!await confirm({ title: `Delete “${collection.title}”?`, confirmLabel: "Delete collection", danger: true,
      body: count ? `Its ${entryCount(count)} are deleted with it, unless they also belong to another collection. You can undo this straight afterwards.` : undefined })) return;
    poly.deleteCollection(collection);
  }
  const menu = (collection: PolyCollection) => {
    const index = poly.collections.findIndex((item) => item.id === collection.id);
    return [
      { label: "Edit collection", icon: <Pencil size={14} />, run: () => setDialog({ collection }) },
      { label: "Move up", icon: <ArrowUp size={14} />, disabled: index <= 0, run: () => poly.moveCollection(collection, -1) },
      { label: "Move down", icon: <ArrowDown size={14} />, disabled: index === poly.collections.length - 1, run: () => poly.moveCollection(collection, 1) },
      "divider" as const,
      { label: "Delete collection", icon: <Trash2 size={14} />, danger: true, run: () => void remove(collection) },
    ];
  };
  return { dialog, setDialog, confirmElement, menu };
}

/** The collection's languages. Each carries its code too: the Intellectual Instrument shows the codes (DE, RU),
 *  while the names stay readable to screen readers. Separators are drawn in CSS. */
function LanguageLine({ collection }: { collection: PolyCollection }) {
  return <span className="py-languages">{collectionLanguages(collection).map((lang) => <span key={lang} className="py-lang">
    <span className="py-lang-name">{languageLabel(lang)}</span><span className="py-lang-code" aria-hidden="true">{lang.toUpperCase()}</span>
  </span>)}</span>;
}

function HomeHeader({ onNew }: { onNew: () => void }) {
  return <header className="py-masthead">
    <div><h1>Polysemy</h1><p>Multilingual vocabulary collections</p></div>
    <button type="button" className="ws-button" onClick={onNew}><Plus size={15} /> New collection</button>
  </header>;
}

function NoCollections({ onNew }: { onNew: () => void }) {
  return <EmptyState icon={<Languages size={20} />} title="No collections yet"
    action={<div className="ws-empty-actions"><button type="button" className="ws-button is-primary" onClick={onNew}><Plus size={15} /> New collection</button></div>}>
    A collection holds one meaning per row, in as many languages and columns as you need.
  </EmptyState>;
}

/** Library and Index: the collections on their own page; a collection opens full width. */
function PolysemyHome({ layout, onCreated }: { layout: "library" | "index"; onCreated: (id: string) => void }) {
  const poly = usePolysemy();
  const { dialog, setDialog, confirmElement, menu } = useCollectionActions();
  const open = (collection: PolyCollection) => poly.navigate({ view: "collection", id: collection.id });
  return <div className={`py-page is-home is-${layout}`}>
    {confirmElement}
    {dialog ? <CollectionDialog collection={dialog.collection} onClose={() => setDialog(null)}
      onCreated={(created) => { setDialog(null); onCreated(created.id); poly.navigate({ view: "collection", id: created.id }); }} /> : null}
    <HomeHeader onNew={() => setDialog({ collection: null })} />
    {!poly.collections.length ? <NoCollections onNew={() => setDialog({ collection: null })} />
      : layout === "library" ? <ul className="py-cards">
        {poly.collections.map((collection) => <li key={collection.id} className="py-card">
          <button type="button" className="py-card-open" onClick={() => open(collection)}>
            <span className="py-mark" aria-hidden="true"><Languages size={17} /></span>
            <strong>{collection.title}</strong>
            <LanguageLine collection={collection} />
            {collection.description ? <span className="py-description">{collection.description}</span> : null}
            <Preview collection={collection} />
            <span className="py-card-foot"><span>{entryCount(poly.countOf(collection.id))}</span><ArrowRight size={16} aria-hidden="true" /></span>
          </button>
          <PolyMenu className="py-card-menu" label={`${collection.title} actions`} items={() => menu(collection)} />
        </li>)}
      </ul>
      : <div className="py-index" role="table" aria-label="Collections">
        <div className="py-index-head" role="row">
          <span role="columnheader">Collection</span><span role="columnheader">Languages</span><span role="columnheader" className="is-count">Entries</span><span aria-hidden="true" />
        </div>
        {poly.collections.map((collection) => <div key={collection.id} className="py-index-row" role="row">
          <button type="button" className="py-index-open" role="cell" onClick={() => open(collection)}>
            <span className="py-mark" aria-hidden="true"><Languages size={15} /></span>
            <span className="py-index-copy"><strong>{collection.title}</strong>
              {collection.description ? <span className="py-description">{collection.description}</span> : <Preview collection={collection} />}</span>
          </button>
          <span role="cell"><LanguageLine collection={collection} /></span>
          <span role="cell" className="is-count">{poly.countOf(collection.id)}</span>
          <span role="cell"><PolyMenu label={`${collection.title} actions`} items={() => menu(collection)} /></span>
        </div>)}
      </div>}
  </div>;
}

function CollectionView({ collection, focusFirst, onFocused, back }: { collection: PolyCollection; focusFirst: boolean; onFocused: () => void; back: boolean }) {
  const poly = usePolysemy();
  const { dialog, setDialog, confirmElement, menu } = useCollectionActions();
  const heading = useRef<HTMLHeadingElement>(null);
  const table = useRef<TableHandle | null>(null) as MutableRefObject<TableHandle | null>;
  const count = poly.countOf(collection.id);
  const typingFirst = useRef(focusFirst);
  const design = usePolysemyDesign();
  const aids = showsFillAids(design, usePolysemyFillAids());
  const chosenView = usePolysemyView();
  const view = design === "atelier" ? chosenView : "table";
  const fill = () => { if (design === "atelier") writePolysemyView("focus"); else table.current?.fillNextGap(); };
  // Opening a collection puts focus on its title, unless it was just created and opens ready for typing,
  // or opens in Atelier's Focus, which puts it on the first missing word.
  const openedInFocus = useRef(view === "focus");
  useEffect(() => { if (!typingFirst.current && !openedInFocus.current) heading.current?.focus({ preventScroll: true }); }, [collection.id]);

  return <div className="py-collection-view">
    {confirmElement}
    {dialog ? <CollectionDialog collection={dialog.collection} onClose={() => setDialog(null)} /> : null}
    <header className="py-head">
      {back ? <button type="button" className="py-back" onClick={() => poly.navigate({ view: "home" })}><ArrowLeft size={14} /> Polysemy</button> : null}
      <div className="py-head-row">
        <div className="py-intro">
          {aids ? <span className="py-kicker">Polysemy</span> : null}
          <h1 ref={heading} tabIndex={-1}>{collection.title}</h1>
          <p className="py-meta"><LanguageLine collection={collection} /><span>{entryCount(count)}</span>
            <span className={`py-saving${poly.saving ? " is-on" : ""}`} aria-live="polite">{poly.saving ? "Saving…" : ""}</span></p>
          {collection.description ? <p className="py-description">{collection.description}</p> : null}
        </div>
        <div className="py-actions">
          {design === "atelier" ? <ViewSwitch view={view} /> : null}
          {view !== "focus" ? <button type="button" className="ws-button is-small" onClick={() => table.current?.addRow()}><Plus size={14} /> New row</button> : null}
          <ColumnsPanel collection={collection} />
          <PolyMenu label="Collection actions" items={() => menu(collection)} />
        </div>
      </div>
    </header>
    {aids && view !== "focus" ? <div className="py-fillbar">
      <CoverageBar collection={collection} onFill={fill} />
      {design === "broadsheet" ? <NextToFill collection={collection} /> : null}
    </div> : null}
    {view === "cards" ? <CardsView collection={collection} handle={table} focusFirst={focusFirst} onFocused={onFocused} />
      : view === "focus" ? <FocusView collection={collection} onDone={() => writePolysemyView("cards")} />
      : <PolysemyTable collection={collection} focusFirst={focusFirst} onFocused={onFocused} handle={table} typeset={aids ? design : null} />}
  </div>;
}

/** Workspace: the collections stay on the left and the open table fills the rest. */
function PolysemyWorkspace({ focusFirst, onFocused, onCreated }: { focusFirst: string | null; onFocused: () => void; onCreated: (id: string) => void }) {
  const poly = usePolysemy();
  const { dialog, setDialog, confirmElement } = useCollectionActions();
  const route = poly.route;
  const active = (route.view === "collection" ? poly.collections.find((item) => item.id === route.id) : null) ?? poly.collections[0] ?? null;
  return <div className="py-page is-workspace">
    {confirmElement}
    {dialog ? <CollectionDialog collection={dialog.collection} onClose={() => setDialog(null)}
      onCreated={(created) => { setDialog(null); onCreated(created.id); poly.navigate({ view: "collection", id: created.id }); }} /> : null}
    <nav className="py-nav" aria-label="Collections">
      <div className="py-nav-head"><h2>Polysemy</h2>
        <button type="button" className="ws-icon-button" aria-label="New collection" title="New collection" onClick={() => setDialog({ collection: null })}><Plus size={16} /></button></div>
      <ul>
        {poly.collections.map((collection) => <li key={collection.id}>
          <button type="button" className={collection.id === active?.id ? "is-active" : undefined} aria-current={collection.id === active?.id ? "page" : undefined}
            onClick={() => poly.navigate({ view: "collection", id: collection.id })}>
            <span className="py-nav-copy"><strong>{collection.title}</strong><LanguageLine collection={collection} /></span>
            <span className="py-nav-count">{poly.countOf(collection.id)}</span>
          </button>
        </li>)}
      </ul>
    </nav>
    <div className="py-workspace-main">
      {active ? <CollectionView key={active.id} collection={active} focusFirst={focusFirst === active.id} onFocused={onFocused} back={false} />
        : <NoCollections onNew={() => setDialog({ collection: null })} />}
    </div>
  </div>;
}

function PolysemyRoutes() {
  const poly = usePolysemy();
  const layout = usePolysemyHomeLayout();
  const [focusFirst, setFocusFirst] = useState<string | null>(null);
  const onFocused = useCallback(() => setFocusFirst(null), []);
  if (poly.loading && !poly.schema) return <div className="ws-loading" role="status"><span className="ws-spinner" /> Opening Polysemy…</div>;
  if (poly.error && !poly.schema) return <div className="ws-error-panel" role="alert">
    <strong>Polysemy could not be loaded.</strong><span>{poly.error}</span>
    <button type="button" className="ws-button" onClick={() => void poly.reload()}>Try again</button>
  </div>;
  if (poly.schema === "missing") return <div className="py-page is-home"><header className="py-masthead"><div><h1>Polysemy</h1></div></header>
    <p className="py-schema"><TriangleAlert size={16} /> Polysemy’s database tables do not exist yet. Apply <code>supabase/migrations/20261203224554_polysemy.sql</code> to your Supabase project, then try again. Nothing else in Heuresis is affected.</p>
    <button type="button" className="ws-button" onClick={() => void poly.reload()}>Check again</button>
  </div>;
  if (layout === "workspace") return <PolysemyWorkspace focusFirst={focusFirst} onFocused={onFocused} onCreated={setFocusFirst} />;
  const route = poly.route;
  const collection = route.view === "collection" ? poly.collections.find((item) => item.id === route.id) : null;
  if (collection) return <div className="py-page is-collection">
    <CollectionView key={collection.id} collection={collection} focusFirst={focusFirst === collection.id} onFocused={onFocused} back />
  </div>;
  // A collection created from the home page opens with its first row ready for typing.
  return <PolysemyHome layout={layout} onCreated={setFocusFirst} />;
}

/** Polysemy: a permanent multilingual vocabulary library, drawn in Heuresis's own palette and controls. */
export default function PolysemySection({ userId }: { userId: string }) {
  const design = usePolysemyDesign();
  return <PolysemyProvider userId={userId}><div className="py-root" data-py-design={design}><PolysemyRoutes /></div></PolysemyProvider>;
}
