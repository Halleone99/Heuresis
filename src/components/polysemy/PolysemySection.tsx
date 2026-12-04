import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Columns3, Pencil, Plus, Trash2, TriangleAlert } from "lucide-react";
import { registerCatalogueFonts } from "../../lib/catalogue/fonts";
import {
  collectionLanguages, languageLabel, layoutId, LIMITS, POLY_LANGUAGES,
  type LayoutItem, type PolyCollection, type PolyLang,
} from "../../lib/polysemy/model";
import { polysemyError } from "../../lib/polysemy/store";
import { usePolysemyDesign } from "../../lib/polysemy/design";
import { useConfirm } from "../workspace/ui";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { PolysemyProvider, usePolysemy } from "./PolysemyData";
import { PolysemyTable } from "./PolysemyTable";
import { PolyDialog, PolyMenu, useAnchoredPanel } from "./parts";
import "./designs.css";
import "./polysemy.css";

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

function roman(value: number) {
  const numerals: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let rest = value, out = "";
  for (const [size, letters] of numerals) while (rest >= size) { out += letters; rest -= size; }
  return out;
}

/** The first words of a collection, so the index shows what each list holds. */
function Glimpse({ collection }: { collection: PolyCollection }) {
  const poly = usePolysemy();
  const languages = collectionLanguages(collection);
  const words = [...new Set(poly.rowsOf(collection.id).map(({ entry }) => languages.map((lang) => entry.words[lang]?.text.trim()).find(Boolean))
    .filter((word): word is string => Boolean(word)))];
  if (!words.length) return null;
  return <span className="py-glimpse">{words.slice(0, 6).join(", ")}{words.length > 6 ? "…" : ""}</span>;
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
    <button type="button" className="py-button" disabled={busy} onClick={onClose}>Cancel</button>
    <button type="submit" form="py-collection-form" className="py-button is-primary" disabled={!title.trim() || busy}>{collection ? "Save" : "Create collection"}</button>
  </>}>
    <form id="py-collection-form" className="py-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <label className="py-field"><span>Title</span>
        <input autoFocus maxLength={LIMITS.title} value={title} placeholder="e.g. Communication & Reasoning" onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="py-field"><span>Description (optional)</span>
        <input maxLength={LIMITS.description} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      {collection ? null : <>
        <div className="py-field-pair">
          <label className="py-field"><span>First language</span>{languageSelect(0)}</label>
          <label className="py-field"><span>Second language</span>{languageSelect(1)}</label>
        </div>
        {poly.collections.length ? <label className="py-field"><span>Columns</span>
          <select value={copyFrom} onChange={(event) => setCopyFrom(event.target.value)}>
            <option value="">These two languages</option>
            {poly.collections.map((item) => <option key={item.id} value={item.id}>The same columns as {item.title}</option>)}
          </select></label> : null}
        <p className="py-quiet">More languages and your own columns can be added at any time.</p>
      </>}
    </form>
    {error ? <p className="py-error" role="alert">{error}</p> : null}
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
    <button type="button" className="py-button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      <Columns3 size={15} /> Columns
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
        <button type="submit" className="py-button is-primary" disabled={!name.trim()}>Add</button>
      </form>
      <p className="py-quiet">Hiding a column never deletes anything: the words stay on the entries.</p>
    </div> : null}
  </div>;
}

// ------------------------------------------------------------------------------ pages
function PolysemyHome({ onCreated }: { onCreated: (id: string) => void }) {
  const poly = usePolysemy();
  const [dialog, setDialog] = useState<{ collection: PolyCollection | null } | null>(null);
  const [confirmElement, confirm] = useConfirm();

  async function remove(collection: PolyCollection) {
    const count = poly.countOf(collection.id);
    if (!await confirm({ title: `Delete “${collection.title}”?`, confirmLabel: "Delete collection", danger: true,
      body: count ? `Its ${entryCount(count)} are deleted with it, unless they also belong to another collection. You can undo this straight afterwards.` : undefined })) return;
    poly.deleteCollection(collection);
  }

  return <div className="py-page">
    {confirmElement}
    {dialog ? <CollectionDialog collection={dialog.collection} onClose={() => setDialog(null)}
      onCreated={(created) => { setDialog(null); onCreated(created.id); poly.navigate({ view: "collection", id: created.id }); }} /> : null}
    <header className="py-masthead">
      <h1>Polysemy</h1>
      <button type="button" className="py-button is-primary" onClick={() => setDialog({ collection: null })}><Plus size={14} /> New collection</button>
    </header>
    {poly.collections.length ? <ol className="py-collections">
      {poly.collections.map((collection, index) => <li key={collection.id}>
        <button type="button" className="py-collection" onClick={() => poly.navigate({ view: "collection", id: collection.id })}>
          <span className="py-num" data-roman={roman(index + 1)} aria-hidden="true">{index + 1}</span>
          <span className="py-collection-body">
            <strong>{collection.title}</strong>
            {collection.description ? <span className="py-collection-description">{collection.description}</span> : null}
            <Glimpse collection={collection} />
            <span className="py-collection-meta">{collectionLanguages(collection).map(languageLabel).join(" · ")}</span>
          </span>
          <span className="py-tally"><b>{poly.countOf(collection.id)}</b><small>{poly.countOf(collection.id) === 1 ? "entry" : "entries"}</small></span>
        </button>
        <PolyMenu label={`${collection.title} actions`} items={[
          { label: "Edit", icon: <Pencil size={14} />, run: () => setDialog({ collection }) },
          { label: "Move up", icon: <ArrowUp size={14} />, disabled: index === 0, run: () => poly.moveCollection(collection, -1) },
          { label: "Move down", icon: <ArrowDown size={14} />, disabled: index === poly.collections.length - 1, run: () => poly.moveCollection(collection, 1) },
          "divider",
          { label: "Delete collection", icon: <Trash2 size={14} />, danger: true, run: () => void remove(collection) },
        ]} />
      </li>)}
    </ol> : <div className="py-empty">
      <p className="py-quiet">No collections yet.</p>
      <button type="button" className="py-link" onClick={() => setDialog({ collection: null })}>Create a collection</button>
    </div>}
  </div>;
}

function PolysemyCollectionPage({ collection, focusFirst, onFocused }: { collection: PolyCollection; focusFirst: boolean; onFocused: () => void }) {
  const poly = usePolysemy();
  const [editing, setEditing] = useState(false);
  const [confirmElement, confirm] = useConfirm();
  const heading = useRef<HTMLHeadingElement>(null);
  const count = poly.countOf(collection.id);
  const languages = collectionLanguages(collection).map(languageLabel);
  const typingFirst = useRef(focusFirst);
  // Opening a collection puts focus on its title, unless it was just created and opens ready for typing.
  useEffect(() => { if (!typingFirst.current) heading.current?.focus({ preventScroll: true }); }, [collection.id]);

  async function remove() {
    if (!await confirm({ title: `Delete “${collection.title}”?`, confirmLabel: "Delete collection", danger: true,
      body: count ? `Its ${entryCount(count)} are deleted with it, unless they also belong to another collection. You can undo this straight afterwards.` : undefined })) return;
    poly.deleteCollection(collection);
  }

  return <div className="py-page is-collection">
    {confirmElement}
    {editing ? <CollectionDialog collection={collection} onClose={() => setEditing(false)} /> : null}
    <nav className="py-crumbs" aria-label="Polysemy navigation">
      <button type="button" onClick={() => poly.navigate({ view: "home" })}><ArrowLeft size={14} /> Polysemy</button>
    </nav>
    <header className="py-head">
      <div className="py-intro">
        <h1 ref={heading} tabIndex={-1}>{collection.title}</h1>
        {collection.description ? <p className="py-description">{collection.description}</p> : null}
        <span className="py-count">{entryCount(count)}{languages.length ? <span aria-hidden="true"> · </span> : null}{languages.join(", ")}<em className={poly.saving ? "is-on" : undefined} aria-live="polite">{poly.saving ? "Saving…" : ""}</em></span>
      </div>
      <div className="py-actions">
        <ColumnsPanel collection={collection} />
        <PolyMenu label="Collection actions" items={[
          { label: "Edit collection", icon: <Pencil size={14} />, run: () => setEditing(true) },
          "divider",
          { label: "Delete collection", icon: <Trash2 size={14} />, danger: true, run: () => void remove() },
        ]} />
      </div>
    </header>
    <PolysemyTable collection={collection} focusFirst={focusFirst} onFocused={onFocused} />
  </div>;
}

function PolysemyRoutes() {
  const poly = usePolysemy();
  const [focusFirst, setFocusFirst] = useState<string | null>(null);
  const onFocused = useCallback(() => setFocusFirst(null), []);
  if (poly.loading && !poly.schema) return <div className="ws-loading" role="status"><span className="ws-spinner" /> Opening Polysemy…</div>;
  if (poly.error && !poly.schema) return <div className="ws-error-panel" role="alert">
    <strong>Polysemy could not be loaded.</strong><span>{poly.error}</span>
    <button type="button" className="py-button" onClick={() => void poly.reload()}>Try again</button>
  </div>;
  if (poly.schema === "missing") return <div className="py-page"><header className="py-masthead"><h1>Polysemy</h1></header>
    <p className="py-schema"><TriangleAlert size={16} /> Polysemy’s database tables do not exist yet. Apply <code>supabase/migrations/20261203224554_polysemy.sql</code> to your Supabase project, then try again. Nothing else in Heuresis is affected.</p>
    <button type="button" className="py-button" onClick={() => void poly.reload()}>Check again</button>
  </div>;
  const route = poly.route;
  const collection = route.view === "collection" ? poly.collections.find((item) => item.id === route.id) : null;
  if (collection) return <PolysemyCollectionPage key={collection.id} collection={collection} focusFirst={focusFirst === collection.id} onFocused={onFocused} />;
  // A collection created from the home page opens with its first row ready for typing.
  return <PolysemyHome onCreated={setFocusFirst} />;
}

/** Polysemy: a permanent multilingual vocabulary library, independent of Study and the Catalogue. */
export default function PolysemySection({ userId }: { userId: string }) {
  const design = usePolysemyDesign();
  // The design is set on the document, so the page's paper, dialogs and menus all take it.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.pyDesign = design;
    return () => { delete root.dataset.pyDesign; };
  }, [design]);
  return <PolysemyProvider userId={userId}><div className="py-root"><PolysemyRoutes /></div></PolysemyProvider>;
}
