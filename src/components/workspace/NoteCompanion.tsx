import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Maximize2, Pin, Search, X, PanelTop, PanelRight, Link2 } from "lucide-react";
import { entryTitle, friendlyError, isDocument, type KnowledgeEntry } from "../../lib/knowledgeWorkspace";
import { findNotebookLink, matchesReference, noteReferenceText, referenceTerms } from "../../lib/noteReference";
import { closeNoteWindow, subscribeToCompanionNotes } from "../../lib/noteWindow";
import { NoteLessonView } from "./NoteLessonView";
import { ReferenceNoteList } from "./ReferenceNoteList";
import { useWorkspace } from "./WorkspaceContext";
import { usePopover } from "./ui";

const PIN_KEY = "heuresis.note-companion.pinned";
type CompanionLink = { label: string; url: string };
type CompanionSession = { tabs: string[]; scroll: Record<string, number>; queries: Record<string, string>; layout: "column" | "strip"; links: CompanionLink[] };
function readSession(key: string): CompanionSession {
  const empty: CompanionSession = { tabs: [], scroll: {}, queries: {}, layout: "column", links: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!saved || !Array.isArray(saved.tabs)) return empty;
    return {
      tabs: [...new Set<string>(saved.tabs.filter((id: unknown) => typeof id === "string"))],
      scroll: saved.scroll && typeof saved.scroll === "object" ? saved.scroll : {},
      queries: saved.queries && typeof saved.queries === "object" ? saved.queries : {},
      layout: saved.layout === "strip" ? "strip" : "column",
      links: Array.isArray(saved.links) ? saved.links.filter((link: CompanionLink) => link && typeof link.label === "string" && typeof link.url === "string" && safeLink(link.url)) : [],
    };
  } catch { return empty; }
}
function safeLink(value: string) {
  try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) ? url : null; }
  catch { return null; }
}

export function NoteCompanion({ initialId, renderFullNote }: {
  initialId: string;
  renderFullNote: (id: string, onReturn: () => void) => ReactNode;
}) {
  const workspace = useWorkspace();
  const sessionKey = "heuresis.note-companion.session.v1:" + workspace.userId;
  const [saved] = useState(() => readSession(sessionKey));
  const [tabs, setTabs] = useState(() => saved.tabs.includes(initialId) ? saved.tabs : [...saved.tabs, initialId]);
  const [layout, setLayout] = useState(saved.layout);
  const [links, setLinks] = useState(saved.links);
  const [linksOpen, setLinksOpen] = useState(false);
  const [linkLabel, setLinkLabel] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [toolsOpen, setToolsOpen] = useState(false);
  const scrollByNote = useRef(saved.scroll);
  const queryByNote = useRef(saved.queries);
  const [noteId, setNoteId] = useState(initialId);
  const [choosing, setChoosing] = useState(false);
  const [search, setSearch] = useState("");
  const [noteQuery, setNoteQuery] = useState(saved.queries[initialId] ?? "");
  const [expanded, setExpanded] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const compactScroll = useRef(saved.scroll[initialId] ?? 0);
  const queuedNote = useRef<string | null>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const onRequestedNote = useRef<(id: string) => void>(() => undefined);
  const [pinnedWindow, setPinnedWindow] = useState(() => {
    try { return sessionStorage.getItem(PIN_KEY) === "true"; }
    catch { return false; }
  });
  const [pinningWindow, setPinningWindow] = useState(false);
  const browseButton = useRef<HTMLButtonElement>(null);

  const entry = workspace.entryById.get(noteId);
  const subjectId = entry ? workspace.topicById.get(entry.topic_id)?.subject_id : undefined;
  const subject = subjectId ? workspace.subjectById.get(subjectId) : undefined;
  const notes = useMemo(() => workspace.snapshot.entries.filter((item) => isDocument(item)
    && (!subjectId || workspace.topicById.get(item.topic_id)?.subject_id === subjectId))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at)),
  [subjectId, workspace.snapshot.entries, workspace.topicById]);
  const deferredSearch = useDeferredValue(search);
  const searching = Boolean(deferredSearch.trim());
  const searchIndex = useMemo(() => searching ? new Map(notes.map((item) => [item.id, noteReferenceText(item)])) : null,
    [notes, searching]);
  const results = useMemo(() => {
    const terms = referenceTerms(deferredSearch);
    return searchIndex ? notes.filter((item) => matchesReference(searchIndex.get(item.id) ?? "", terms)) : notes;
  }, [deferredSearch, notes, searchIndex]);

  const showError = (error: unknown) => workspace.toast(friendlyError(error), { tone: "error" });
  const closePicker = useCallback(() => {
    setChoosing(false);
    setSearch("");
  }, []);
  const picker = usePopover(choosing, useCallback(() => {
    closePicker();
    browseButton.current?.focus({ preventScroll: true });
  }, [closePicker]));
  const rememberPosition = useCallback((id: string) => {
    scrollByNote.current[id] = window.scrollY;
    const input = mainRef.current?.querySelector<HTMLInputElement>('input[aria-label="Find in this note"]');
    if (input) queryByNote.current[id] = input.value;
  }, []);
  const persist = useCallback(() => {
    try { localStorage.setItem(sessionKey, JSON.stringify({ tabs, scroll: scrollByNote.current, queries: queryByNote.current, layout, links })); }
    catch { /* Optional local preference. */ }
  }, [sessionKey, tabs, layout, links]);
  useEffect(() => { persist(); }, [persist]);
  const changeNote = useCallback((id: string, query = "") => {
    if (!expanded && id !== noteId) { rememberPosition(noteId); persist(); }
    setTabs((previous) => previous.includes(id) ? previous : [...previous, id]);
    if (query) { scrollByNote.current[id] = 0; queryByNote.current[id] = query; }
    if (id !== noteId || query) {
      setNoteId(id);
      setNoteQuery(query || queryByNote.current[id] || "");
      compactScroll.current = scrollByNote.current[id] ?? 0;
    }
    if (query && id === noteId) window.scrollTo(0, 0);
    closePicker();
    const url = new URL(window.location.href);
    url.searchParams.set("noteId", id);
    window.history.replaceState(null, "", url);
  }, [closePicker, expanded, noteId, rememberPosition, persist]);
  function choose(next: KnowledgeEntry, query = "") {
    changeNote(next.id, query);
    browseButton.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    onRequestedNote.current = (id) => {
      if (expanded) {
        if (id === noteId || id === queuedNote.current) return;
        queuedNote.current = id;
        workspace.toast("Return to the companion to open the requested note.");
      } else if (id !== noteId) changeNote(id);
    };
  }, [changeNote, expanded, noteId, workspace.toast]);
  useEffect(() => subscribeToCompanionNotes((id) => onRequestedNote.current(id)), []);
  const ready = !workspace.loading && Boolean(entry);
  useEffect(() => {
    if (workspace.loading || workspace.error) return;
    setTabs((previous) => {
      const remaining = previous.filter((id) => {
        const item = workspace.entryById.get(id);
        return id === noteId || (item && isDocument(item));
      });
      return remaining.length === previous.length ? previous : remaining;
    });
  }, [workspace.loading, workspace.error, workspace.entryById, noteId]);
  useLayoutEffect(() => {
    if (expanded) window.scrollTo(0, 0);
    else if (ready) window.scrollTo(0, compactScroll.current);
  }, [expanded, noteId, ready, noteQuery]);
  useEffect(() => {
    if (expanded || !ready) return;
    let timer: number | undefined;
    const save = () => { rememberPosition(noteId); persist(); };
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(save, 180); };
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("pagehide", save);
    const main = mainRef.current;
    main?.addEventListener("input", schedule);
    return () => { window.clearTimeout(timer); window.removeEventListener("scroll", schedule); window.removeEventListener("pagehide", save); main?.removeEventListener("input", schedule); };
  }, [expanded, noteId, ready, rememberPosition, persist]);
  function closeTab(id: string) {
    const remaining = tabs.filter((tab) => tab !== id);
    if (!remaining.length) return;
    if (id === noteId) changeNote(remaining[Math.max(0, tabs.indexOf(id) - 1)]);
    setTabs(remaining);
  }
  const resizeLayout = useCallback(async (next: CompanionSession["layout"]) => {
    const width = next === "strip" ? Math.min(1050, screen.availWidth) : Math.min(460, screen.availWidth);
    const height = Math.min(next === "strip" ? 360 : 680, screen.availHeight);
    try {
      if ("__TAURI_INTERNALS__" in window) {
        const { getCurrentWindow, LogicalSize } = await import("@tauri-apps/api/window");
        await getCurrentWindow().setSize(new LogicalSize(width, height));
      } else window.resizeTo(width, height);
    } catch { /* The user can still resize manually. */ }
  }, []);
  useEffect(() => {
    if (saved.layout === "strip") void resizeLayout("strip");
  }, [saved.layout, resizeLayout]);
  async function toggleLayout() {
    rememberPosition(noteId);
    const next = layout === "column" ? "strip" : "column";
    setLayout(next);
    setToolsOpen(false);
    await resizeLayout(next);
  }
  function addLink() {
    const url = safeLink(linkUrl.trim());
    if (!url) { workspace.toast("Enter a valid https:// or http:// address.", { tone: "error" }); return; }
    setLinks((previous) => [...previous.filter((link) => link.url !== url.href), { label: linkLabel.trim() || url.hostname, url: url.href }]);
    setLinkLabel(""); setLinkUrl("");
  }
  const returnToCompanion = useCallback(() => {
    const next = queuedNote.current;
    queuedNote.current = null;
    if (next) {
      changeNote(next);
    }
    setExpanded(false);
    window.requestAnimationFrame(() => expandButton.current?.focus({ preventScroll: true }));
  }, [changeNote]);
  async function toggleWindowPin() {
    setPinningWindow(true);
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().setAlwaysOnTop(!pinnedWindow);
      setPinnedWindow(!pinnedWindow);
      try { sessionStorage.setItem(PIN_KEY, String(!pinnedWindow)); } catch { /* Optional window preference. */ }
    } catch (error) { showError(error); }
    finally { setPinningWindow(false); }
  }

  return <>
    <div className={`nb-detached-root nb-notes-v2 nb-v2-companion${layout === "strip" ? " is-strip" : ""}${toolsOpen ? " show-tools" : ""}`} hidden={expanded}>
      <style>{`
        .nb-v2-companion { --nb-v2-companion-bar: 84px; }
        .nb-detached-root.nb-v2-companion .nb-window-top { height: auto; min-height: var(--nb-v2-companion-bar); grid-template-rows: 44px 32px; gap: 0 7px; }
        .nb-v2-companion .nb-window-actions .ws-icon-button { width: 30px; height: 30px; min-width: 30px; }
        .nb-companion-tabs { grid-column: 1 / -1; display: flex; align-items: center; gap: 3px; overflow-x: auto; scrollbar-width: thin; min-width: 0; }
        .nb-companion-tab { display: flex; align-items: center; flex: 0 0 auto; max-width: 180px; border-bottom: 2px solid transparent; }
        .nb-companion-tab.is-active { border-color: var(--ws-accent); background: var(--ws-accent-soft); }
        .nb-companion-tab button { background: transparent; border: 0; color: var(--ws-ink); cursor: pointer; font: 500 12px/1.3 var(--ws-sans); padding: 6px 7px; }
        .nb-companion-tab button:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
        .nb-companion-tab button:last-child:not(:first-child) { padding: 4px; color: var(--ws-muted); }
        .nb-companion-tab button:focus-visible { outline: 2px solid var(--ws-accent); outline-offset: -2px; }
        .nb-v2-companion.is-strip .nb-v2-companion-main { max-width: none; padding-top: 6px; }
        .nb-v2-companion.is-strip .nb-v2-companion-heading h1 { font-size: 19px; }
        .nb-v2-companion.is-strip .nb-v2-companion-heading p { display: none; }
        .nb-v2-companion.is-strip:not(.show-tools) .nb-v2-lesson-tools { display: none; }
        .nb-companion-links { position: absolute; right: 12px; top: 44px; z-index: 20; width: min(320px, calc(100vw - 24px)); background: var(--nb-v2-panel); border: 1px solid var(--ws-line-strong); border-radius: 8px; padding: 10px; display: grid; gap: 7px; box-shadow: 0 8px 24px #0002; }
        .nb-companion-links input { width: 100%; box-sizing: border-box; padding: 6px; color: var(--ws-ink); background: var(--nb-v2-inset); border: 1px solid var(--nb-v2-stroke); border-radius: 5px; }
        .nb-companion-link { display: flex; align-items: center; gap: 8px; }
        .nb-companion-link a { flex: 1; color: var(--ws-accent); overflow-wrap: anywhere; }
      `}</style>
      <header className="nb-window-top">
        <div className="nb-v2-companion-picker" ref={picker}>
          <button type="button" className="nb-v2-choose-note" ref={browseButton} aria-expanded={choosing} aria-controls={choosing ? "companion-notes" : undefined}
            disabled={workspace.loading || Boolean(workspace.error)}
            onClick={() => { if (choosing) closePicker(); else setChoosing(true); }}>
            <span>{subject?.name ?? "Notebook"} notes</span><ChevronDown size={14}/>
          </button>
          {choosing ? <div id="companion-notes" className="nb-v2-companion-picker-panel">
            <label className="nb-v2-search"><Search size={16} aria-hidden="true"/>
              <input type="search" autoFocus placeholder="Find notes or phrases…" aria-label="Find notes or phrases"
                value={search} onChange={(event) => setSearch(event.target.value)}/>
            </label>
            {results.length ? <ReferenceNoteList notes={results} activeId={noteId} resetKey={deferredSearch}
              onChoose={(item) => choose(item, search)} detail={(item) => workspace.topicById.get(item.topic_id)?.name ?? ""}/>
              : <p className="nb-v2-empty">No notes match this search.</p>}
          </div> : null}
        </div>
        <div className="nb-window-actions">
          {layout === "strip" ? <button type="button" className="ws-icon-button" aria-label="Search and sections" aria-pressed={toolsOpen} title="Search and sections" onClick={() => setToolsOpen(!toolsOpen)}><Search size={15}/></button> : null}
          <button type="button" className="ws-icon-button" aria-label={layout === "column" ? "Horizontal strip" : "Vertical column"} title={layout === "column" ? "Horizontal strip" : "Vertical column"} onClick={() => void toggleLayout()}>{layout === "column" ? <PanelTop size={16}/> : <PanelRight size={16}/>}</button>
          <button type="button" className="ws-icon-button" title="Lesson links" aria-label="Lesson links" aria-expanded={linksOpen} onClick={() => setLinksOpen(!linksOpen)}><Link2 size={16}/></button>
          {entry && isDocument(entry) ? <button type="button" ref={expandButton} className="ws-icon-button" title="Open full note" aria-label="Open full note"
            onClick={() => { rememberPosition(noteId); persist(); compactScroll.current = window.scrollY; closePicker(); setExpanded(true); }}><Maximize2 size={16}/></button> : null}
          {"__TAURI_INTERNALS__" in window ? <button type="button" className="ws-icon-button" aria-label="Always on top"
            aria-pressed={pinnedWindow} title="Always on top" onClick={() => void toggleWindowPin()} disabled={pinningWindow}>
            <Pin size={16} fill={pinnedWindow ? "currentColor" : "none"}/>
          </button> : null}
          <button type="button" className="ws-icon-button" aria-label="Close companion" title="Close companion"
            onClick={() => { if (ready) rememberPosition(noteId); persist(); void closeNoteWindow().catch(showError); }}><X size={18}/></button>
        </div>
        <nav className="nb-companion-tabs" aria-label="Open notes">
          {tabs.map((id) => {
            const tab = workspace.entryById.get(id);
            if (!tab || !isDocument(tab)) return null;
            const title = entryTitle(tab);
            return <div key={id} className={`nb-companion-tab${id === noteId ? " is-active" : ""}`}>
              <button type="button" title={title} aria-current={id === noteId ? "page" : undefined} onClick={() => changeNote(id)}>{title}</button>
              {tabs.length > 1 ? <button type="button" aria-label={`Close tab: ${title}`} title={`Close ${title}`} onClick={() => closeTab(id)}><X size={12}/></button> : null}
            </div>;
          })}
        </nav>
        {linksOpen ? <div className="nb-companion-links" onKeyDown={(event) => { if (event.key === "Escape") setLinksOpen(false); }}>
          {links.map((link) => safeLink(link.url) ? <div className="nb-companion-link" key={link.url}>
            <a href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a>
            <button className="ws-icon-button" type="button" aria-label={`Remove ${link.label}`} onClick={() => setLinks((previous) => previous.filter((item) => item.url !== link.url))}><X size={13}/></button>
          </div> : null)}
          <form onSubmit={(event) => { event.preventDefault(); addLink(); }} style={{ display: "grid", gap: 6 }}>
            <input aria-label="Link name" placeholder="Name (optional)" value={linkLabel} onChange={(event) => setLinkLabel(event.target.value)}/>
            <input aria-label="Link address" placeholder="https://…" value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)} required/>
            <button className="ws-button" type="submit">Save link</button>
          </form>
        </div> : null}
      </header>
      <main className="nb-v2-companion-main" ref={mainRef}>
        {workspace.loading ? <p className="nb-v2-empty" role="status">Opening your note…</p>
          : workspace.error ? <div className="nb-v2-empty" role="alert">Could not load this note.
            <button type="button" className="ws-button" onClick={() => void workspace.reload()}>Retry</button>
          </div>
            : !entry || !isDocument(entry) ? <p className="nb-v2-empty">This note is unavailable. Choose another above.</p>
              : <>
                <div className="nb-v2-companion-heading">
                  <p>{workspace.topicById.get(entry.topic_id)?.name}</p><h1>{entryTitle(entry)}</h1>
                </div>
                <NoteLessonView key={`${entry.id}:${noteQuery}`} text={entry.body} suggestedQuery={noteQuery}
                  previewTitle={entryTitle(entry)} topicTitle={workspace.topicById.get(entry.topic_id)?.name} jumpToSections resolve={(target) => {
                  const match = findNotebookLink(target, entry.topic_id, workspace.snapshot.entries, workspace.topicById);
                  return { exists: Boolean(match), open: match ? () => choose(match) : undefined };
                }}/>
              </>}
      </main>
      {!expanded && workspace.toasts.length ? <div className="nb-window-toasts" role="status">
        {workspace.toasts.map((item) => <p key={item.id} className={item.tone === "error" ? "is-error" : ""}>{item.message}</p>)}
      </div> : null}
    </div>
    {expanded ? renderFullNote(noteId, returnToCompanion) : null}
  </>;
}
