/**
 * Documents: every file in one place, in folders, each with a copy in Google Drive. One level only. The folders are the
 * collections of Study (German, Chinese, Russian…) and the ones made by hand; what has no folder lies under them, to file.
 * A file that is added goes to its folder by its name, and is asked about once when its name says nothing.
 * A paper opens in a window (PaperWindow.tsx). How it works: docs/DOCUMENTS.md.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { ChevronLeft, Plus, Search, X } from "lucide-react";
import type { Collection } from "../../lib/heuresis";
import { documentFolders, folderFor, sameFolder } from "../../lib/catalogue/documentKinds";
import type { SavedFile } from "../../lib/catalogue/files";
import { registerCatalogueFonts } from "../../lib/catalogue/fonts";
import { normaliseSearch } from "../../lib/catalogue/model";
import LoadingState from "../ui/LoadingState";
import { formatDay, ShowMore, useConfirm, useProgressiveList } from "../workspace/ui";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { folderOver, glide, openFor, useCarry } from "./carry";
import { Backing, FolderChoice, FolderName, Letter, NewFolder, Sheet } from "./FolderParts";
import { PaperWindow } from "./PaperWindow";
import { usePictures } from "./pictures";
import { titleOf, useDocuments } from "./useDocuments";
import "./documents.css";

// The Chinese letters, as on Catalogue pages.
registerCatalogueFonts();

/** How many papers stand out of a folder. */
const OUT = 3;
const typing = (target: EventTarget | null) => target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
const modal = () => Boolean(document.querySelector('[aria-modal="true"]'));
const nameFor = (file: SavedFile): CSSProperties => ({ viewTransitionName: `dcs-${file.path.split("/").pop()}` } as CSSProperties);

export function DocumentsPage({ userId, collections, ready }: { userId: string; collections: Collection[]; /** The collections are known, or could not be loaded. */ ready: boolean }) {
  const workspace = useWorkspace(), documents = useDocuments(userId), pictures = usePictures(), [confirmation, confirm] = useConfirm();
  const { files, made } = documents;
  /** The folder one is in, or null in front of them. */
  const [inside, setInside] = useState<string | null>(null), [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null), [asked, setAsked] = useState<string[]>([]);
  /** A file of the computer is held over the page; a paper is carried; the folder whose papers are on their way out or in. */
  const [held, setHeld] = useState<string | null>(null), [carrying, setCarrying] = useState(false), [lift, setLift] = useState<string | null>(null);
  const page = useRef<HTMLElement>(null), input = useRef<HTMLInputElement>(null), was = useRef(0);

  const all = useMemo(() => [...files ?? []].sort((a, b) => b.created_at.localeCompare(a.created_at)), [files]);
  const folders = useMemo(() => documentFolders(collections, made, all), [collections, made, all]), names = folders.map((folder) => folder.name);
  const folder = folders.find((item) => item.name === inside) ?? null;
  const words = normaliseSearch(query ?? ""), finding = Boolean(words);
  const list = finding ? all.filter((file) => normaliseSearch(`${titleOf(file)} ${file.filename} ${file.folder ?? ""}`).includes(words)) : all.filter((file) => (file.folder ?? "") === (folder?.name ?? ""));
  const shown = useProgressiveList(list, `${inside ?? ""}|${words}`);
  const paper = all.find((file) => file.path === open), place = paper ? list.indexOf(paper) : -1;

  /** Into a folder, and back to where one was in front of them. */
  function go(to: string | null, event?: MouseEvent) {
    const from = inside, keyboard = event?.detail === 0;
    if (to !== null) was.current = window.scrollY;
    void glide(() => { setInside(to); window.queueMicrotask(() => window.scrollTo(0, to === null ? was.current : 0)); }, (on) => setLift(on ? to ?? from : null))
      .then(() => { if (keyboard) page.current?.querySelector<HTMLElement>(to === null ? `[data-folder="${CSS.escape(from ?? "")}"]` : ".dcs-return")?.focus({ preventScroll: true }); });
  }

  async function move(path: string, to: string) {
    const file = all.find((item) => item.path === path), from = file?.folder ?? "";
    if (!file || from === to || !await documents.change(file, { folder: to })) return;
    workspace.toast(to ? `Moved to ${to}.` : "Moved out of its folder.", { action: { label: "Undo", run: () => void documents.change({ ...file, folder: to }, { folder: from }) } });
  }
  const carry = useCarry((path, to) => void move(path, to), setCarrying);

  async function remove(file: SavedFile) {
    if (!await confirm({ title: `Delete “${titleOf(file)}”?`, confirmLabel: "Delete", danger: true,
      body: file.backed_up_at ? "It is removed from Heuresis. The copy in Google Drive is kept." : "It is removed for good: there is no copy in Google Drive yet." })) return;
    if (await documents.remove(file)) { setOpen(null); workspace.toast("Document deleted."); }
  }

  /** The name of a folder that is already there is that folder. */
  function make(typed: string) {
    const name = sameFolder(typed, names);
    if (names.includes(name)) workspace.toast(`${name} is already there.`); else if (name && name !== "__unfiled__") void documents.makeFolder(name);
  }
  function rename(typed: string) {
    const from = folder!.name, name = typed.normalize("NFC").replace(/\s+/g, " ").trim();
    if (!name || name === from || name === "__unfiled__") return;
    const there = names.find((item) => item !== from && item.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (there) { workspace.toast(`${there} is already there.`); return; }
    setInside(name); void documents.renameFolder(from, name);
  }

  /** `to` is the folder a file was dropped on; otherwise the one that is open, and in front of the folders its name decides. */
  async function add(selected: File[], to = finding ? "" : folder?.name ?? "") {
    if (!selected.length || !files) return;
    const added = await documents.add(selected, (file) => to || folderFor(file.name, names), (saved, file) => pictures.draw(saved.path, file));
    if (!added.length) return;
    const unsure = added.filter((file) => !file.folder), where = [...new Set(added.map((file) => file.folder ?? ""))];
    if (unsure.length) { setAsked(unsure.map((file) => file.path)); return; }
    workspace.toast(where.length === 1 ? `Added to ${where[0]}.` : `${added.length} added, each in its folder.`, { action: { label: "Change", run: () => setAsked(added.map((file) => file.path)) } });
  }
  const question = all.find((file) => file.path === asked[0]);
  const answer = (to: string) => { setAsked((now) => now.slice(1)); if (question && (question.folder ?? "") !== to) void documents.change(question, { folder: to }); };

  // Files from the computer. A dialog in front of the page keeps its own.
  const drop = useRef(add); drop.current = add;
  useEffect(() => {
    const has = (event: DragEvent) => !modal() && [...event.dataTransfer?.types ?? []].includes("Files");
    const hold = (event: DragEvent) => { if (!has(event)) return; event.preventDefault(); const at = folderOver(event.target); openFor(at); setHeld(at?.dataset.folder ?? ""); };
    const leave = (event: DragEvent) => { if (!event.relatedTarget) { openFor(null); setHeld(null); } };
    const land = (event: DragEvent) => { openFor(null); setHeld(null); if (has(event)) { event.preventDefault(); void drop.current([...event.dataTransfer!.files], folderOver(event.target)?.dataset.folder); } };
    window.addEventListener("dragover", hold); window.addEventListener("dragleave", leave); window.addEventListener("drop", land);
    return () => { window.removeEventListener("dragover", hold); window.removeEventListener("dragleave", leave); window.removeEventListener("drop", land); };
  }, []);
  const back = useRef(() => undefined as void);
  back.current = () => { if (query !== null) setQuery(null); else if (inside !== null) go(null); };
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented && !typing(event.target) && !modal()) back.current(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const seen = pictures.ask;
  const sheet = useCallback((file: SavedFile, style?: CSSProperties) => <Sheet key={file.path} file={file} picture={pictures.pictures[file.path]} onSeen={seen} style={style} />, [pictures.pictures, seen]);

  if (documents.failed && !files) return <section className="ct-library dcs"><header className="dcs-head"><h1>Documents</h1></header>
    <div className="dcs-none" role="alert"><b>Your documents could not be loaded</b><p>{documents.failed}</p><button type="button" className="ws-button" onClick={() => void documents.load()}>Try again</button></div></section>;
  if (!files || !ready) return <LoadingState variant="page" />;

  /** Seen in both views while a folder opens or closes: the papers that stand out of it, and its front. */
  const rising = lift === null ? [] : all.filter((file) => file.folder === lift).slice(0, OUT), named = (file: SavedFile) => rising.includes(file) ? nameFor(file) : undefined;
  const front = !folder && !finding;
  return <section ref={page} className="ct-library dcs" data-carrying={carrying || undefined}>
    {confirmation}
    <input ref={input} type="file" multiple hidden aria-label="Add documents" onChange={(event) => { const selected = [...event.currentTarget.files ?? []]; event.currentTarget.value = ""; void add(selected); }} />
    <header className="dcs-head" data-colour={folder?.colour}>
      {folder && !finding ? <div className="dcs-in"><button type="button" className="dcs-return" aria-label="Back to the folders" onClick={(event) => go(null, event)}><ChevronLeft size={22} /></button>
        <Letter folder={folder} />{folder.study ? <h1 title="A collection of Study, which is named there">{folder.name}</h1> : <FolderName key={folder.name} name={folder.name} onSave={rename} />}</div>
        : <h1>Documents</h1>}
      {query === null ? <button type="button" className="ws-button is-quiet dcs-find" aria-label="Find a document" title="Find a document" onClick={() => setQuery("")}><Search size={16} aria-hidden="true" /></button>
        : <div className="dcs-field"><input type="search" autoFocus aria-label="Find a document" placeholder="Find a document" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setQuery(null); } }} />
          <button type="button" aria-label="Close the search" onClick={() => setQuery(null)}><X size={16} /></button></div>}
      {front ? <NewFolder onMake={make} /> : null}
      <button type="button" className="ws-button is-primary" onClick={() => input.current?.click()}><Plus size={16} aria-hidden="true" />Add</button>
    </header>
    {documents.error ? <p className="dcs-error" role="alert"><span>{documents.error}</span><button type="button" aria-label="Dismiss" onClick={() => documents.setError("")}><X size={15} /></button></p> : null}

    {front ? <div className="dcs-folders">
      {folders.map((item) => { const papers = all.filter((file) => file.folder === item.name); return <button type="button" key={item.name} className="dcs-folder" data-folder={item.name} data-colour={item.colour}
        aria-label={`${item.name}, ${papers.length === 1 ? "1 document" : `${papers.length} documents`}`} onClick={(event) => go(item.name, event)}>
        <Backing /><span className="dcs-inner">{papers.slice(0, OUT).reverse().map((file) => sheet(file, named(file)))}</span>
        <span className="dcs-flap" style={lift === item.name ? { viewTransitionName: "dcs-flap" } as CSSProperties : undefined}><Letter folder={item} /><b>{item.name}</b><small>{papers.length || ""}</small></span></button>; })}
    </div> : null}
    {documents.coming.length || list.length ? <div className={front ? "dcs-loose" : undefined}>
      {front && list.length ? <h2>To file</h2> : null}
      <ul className={`dcs-papers ${list.length + documents.coming.length < 6 ? "is-few" : ""}`}>
        {documents.coming.map((item) => <li key={item.id} className="is-coming"><span className="dcs-sheet" /><b>{item.title}</b><small>Adding…</small></li>)}
        {shown.visible.map((file) => <li key={file.path}><button type="button" onPointerDown={(event) => carry.pick(event, file.path)} onDragStart={(event) => event.preventDefault()} onClick={() => { if (!carry.moved.current) setOpen(file.path); }}>
          {sheet(file, named(file))}<b>{titleOf(file)}</b><small>{finding ? file.folder || "To file" : formatDay(file.created_at)}</small></button></li>)}
      </ul>
      <ShowMore remaining={shown.remaining} onMore={shown.showMore} label="documents" />
    </div> : null}
    {finding && !list.length ? <div className="dcs-none" role="status"><b>No document with that name</b><p>Try another word.</p></div>
      : folder && !finding && !list.length && !documents.coming.length ? <div className="dcs-none"><b>Nothing in it yet</b><p>Drop a document here, or press Add.</p></div>
      : front && !all.length && !documents.coming.length ? <div className="dcs-none"><p>Drop a document here, or press Add. It goes to its folder by its name.</p></div> : null}
    <DriveLine documents={documents} />

    {held !== null ? <div className="dcs-drop" aria-hidden="true"><span>{held || (!finding && folder?.name) ? `Drop to add to ${held || folder?.name}` : "Drop to add"}</span></div> : null}
    {carrying && !front ? <div className="dcs-pill" aria-hidden="true"><FolderChoice folders={folders} value={folder?.name} onPick={() => undefined} /></div> : null}
    {question && !paper && !carrying ? <div className="dcs-pill" role="group" aria-label="Where it goes" key={question.path}>
      <span className="dcs-asks">{sheet(question)}<span>Where does <b>{titleOf(question)}</b> go?</span></span>
      <FolderChoice folders={folders} value={question.folder || undefined} onPick={answer} />
      <button type="button" className="ws-button is-quiet" onClick={() => setAsked((now) => now.slice(1))}>{question.folder ? "Leave it" : "Later"}</button></div> : null}
    {paper ? <PaperWindow key={paper.path} file={paper} picture={pictures.pictures[paper.path]} folders={folders} documents={documents} onClose={() => setOpen(null)}
      onMove={(to) => void move(paper.path, to)} onDelete={() => void remove(paper)}
      onPrevious={place > 0 ? () => setOpen(list[place - 1].path) : undefined} onNext={place >= 0 && place < list.length - 1 ? () => setOpen(list[place + 1].path) : undefined} /> : null}
  </section>;
}

/** The one line about Google Drive: quiet when all is well, plain when it is not. */
function DriveLine({ documents: { files, copying, trouble, copyRest } }: { documents: ReturnType<typeof useDocuments> }) {
  const count = files?.length ?? 0, left = files?.filter((file) => !file.backed_up_at).length ?? 0;
  if (!count) return null;
  if (!left) return <p className="dcs-drive"><i aria-hidden="true" />{count === 1 ? "In Google Drive" : `All ${count} are in Google Drive`}</p>;
  if (!navigator.onLine) return null; // the list kept on this device can be older than the copies
  if (copying.length) return <p className="dcs-drive" role="status">Copying to Google Drive…</p>;
  if (trouble === "soon") return <p className="dcs-drive" role="status">On the way to Google Drive, within a few minutes</p>;
  if (trouble === "not_connected") return <p className="dcs-drive">Google Drive is not connected to Documents yet. Your documents are safe in Heuresis.</p>;
  return <p className="dcs-drive is-left">{left === 1 ? "One document is" : `${left} documents are`} not in Google Drive yet. <button type="button" onClick={copyRest}>Try again</button></p>;
}
