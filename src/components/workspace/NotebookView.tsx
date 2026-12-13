import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, CheckSquare, ChevronDown, ChevronRight, CircleHelp, Download, FilePlus2, FolderInput, FolderPlus, GraduationCap, LayoutGrid, List, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Plus, ListChecks, SlidersHorizontal, TableProperties, Trash2, Pin, PinOff, Search, X } from "lucide-react";
import {
  entryTitle, isDocument, isLesson, isOpenQuestion, localDateKey, normaliseSearch,
  type KnowledgeEntry, type KnowledgeTopic,
} from "../../lib/knowledgeWorkspace";
import type { NotebookLocation } from "../../lib/workspaceMemory";
import { isInboxTopic } from "../../lib/lessonCleanup";
import { exportCachedKnowledgeForRecovery } from "../../lib/offlineFetch";
import { HAND_NOTE_PREFIX } from "../../lib/handNote";
import { inlinePlain } from "../../lib/noteFormat";
import { DocumentPage } from "./DocumentPage";
import { quickQueueKind, isCaptureOnlySubject } from "../../lib/quickQueue";
import { NoteIdentityPicker } from "./NoteIdentityPicker";
import { NoteSymbol, noteSymbolKey, noteSymbolLabel } from "./NoteSymbol";
import { openNoteWindow } from "../../lib/noteWindow";
import { prefersSingleWindowNavigation } from "../../lib/platform";
import { matchesReference, noteReferenceText, referenceTerms } from "../../lib/noteReference";
import { useNotesVersion } from "../../lib/notesVersion";
import { friendlyError } from "../../lib/knowledgeWorkspace";
import { SubjectCard } from "./SubjectCard";
import { NotebookSidebarTree } from "./NotebookSidebarTree";
import { NotebookBoard } from "./NotebookBoard";
import { EmptyState, InlineNameForm, MOD_KEY, Portal, ShowMore, TopicPicker, entryKindLabel, formatDay, relativeTime, usePopover, useProgressiveList } from "./ui";
import { useWorkspace } from "./WorkspaceContext";
import { useBackStep } from "../../lib/backNavigation";
import "./notebook-views.css";

type ListFilter = "all" | "notes" | "questions";
type NoteSort = "updated" | "created" | "title" | "icon" | "colour";
type NoteView = "cards" | "list" | "details" | "board";
type TopicReferenceState = { query?: string; selectedId?: string };
export type NewDocRequest = { topicId: string; category?: KnowledgeEntry["category"]; title?: string; draftKey?: string } | null;

// Sidebar actions open the same editor as the Notebook's own New menu.
export const NEW_NOTE_EVENT = "heuresis:notebook-new-note";
export function requestNewNote(topicId: string) {
  window.dispatchEvent(new CustomEvent(NEW_NOTE_EVENT, { detail: { topicId } }));
}

function countLabel(count: number, singular: string) {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

function docSortKey(entry: KnowledgeEntry) {
  return isLesson(entry) && entry.lesson_date ? `${entry.lesson_date}T23:59:59` : entry.updated_at;
}

export function NotebookView() {
  const workspace = useWorkspace();
  const notesV2 = useNotesVersion() === "2.0";
  const { memory, updateMemory, snapshot, entryById, topicById, subjectById } = workspace;
  const location = memory.notebook;
  const [history, setHistory] = useState<NotebookLocation[]>([]);
  const [newDoc, setNewDoc] = useState<NewDocRequest>(null);
  const [creatingKind, setCreatingKind] = useState<"subject" | "topic" | null>(null);
  const [targetSubjectId, setTargetSubjectId] = useState("");
  const [railOpenMobile, setRailOpenMobile] = useState(false);
  const missingNotified = useRef<string | null>(null);
  // A new note keeps the same page instance once it has been saved for the first time,
  // so the editor (caret, undo history) is not reset under the user's fingers.
  const stableKeys = useRef(new Map<string, string>());
  const topicReferences = useRef(new Map<string, TopicReferenceState>());

  const internalNavigation = useRef(false);
  const previousLocation = useRef<NotebookLocation>({ topicId: location.topicId, docId: location.docId, subjectId: location.subjectId ?? null });
  const navigate = useCallback((next: NotebookLocation, options: { push?: boolean } = { push: true }) => {
    internalNavigation.current = true;
    if (options.push !== false) setHistory((stack) => [...stack.slice(-30), { topicId: location.topicId, docId: location.docId, subjectId: location.subjectId ?? null }]);
    setNewDoc(null);
    setRailOpenMobile(false);
    updateMemory((current) => ({
      ...current,
      notebook: { ...current.notebook, topicId: next.topicId, docId: next.docId, subjectId: next.subjectId ?? null },
      recentDocs: next.docId ? [next.docId, ...current.recentDocs.filter((id) => id !== next.docId)].slice(0, 12) : current.recentDocs,
    }));
  }, [location.docId, location.subjectId, location.topicId, updateMemory]);

  // Openings from elsewhere (search, Overview, Mistake Log links) also become Back steps.
  useEffect(() => {
    const previous = previousLocation.current;
    const current = { topicId: location.topicId, docId: location.docId, subjectId: location.subjectId ?? null };
    const changed = previous.topicId !== current.topicId || previous.docId !== current.docId || (previous.subjectId ?? null) !== current.subjectId;
    if (changed && !internalNavigation.current) setHistory((stack) => [...stack.slice(-30), previous]);
    internalNavigation.current = false;
    previousLocation.current = current;
  }, [location.docId, location.subjectId, location.topicId]);

  const doc = location.docId ? entryById.get(location.docId) ?? null : null;
  const topic = location.topicId ? topicById.get(location.topicId) ?? null : null;
  const subject = location.subjectId ? subjectById.get(location.subjectId) ?? null : null;

  // A remembered document may have been deleted (here or on another device).
  useEffect(() => {
    if (workspace.loading || !location.docId || doc) return;
    if (missingNotified.current === location.docId) return;
    missingNotified.current = location.docId;
    workspace.toast("That note is no longer available. It may have been deleted on another device.");
    internalNavigation.current = true;
    setHistory((stack) => stack.filter((item) => item.docId !== location.docId));
    updateMemory((current) => ({ ...current, notebook: { ...current.notebook, docId: null }, recentDocs: current.recentDocs.filter((id) => id !== location.docId) }));
  }, [doc, location.docId, updateMemory, workspace]);
  useEffect(() => {
    if (workspace.loading || !location.topicId || topic) return;
    updateMemory((current) => ({ ...current, notebook: { ...current.notebook, topicId: null } }));
  }, [location.topicId, topic, updateMemory, workspace.loading]);

  // Reveal the topic only when navigation changes. Background refreshes must
  // never re-open a folder that was deliberately collapsed by the user.
  const visibleTopicId = doc?.topic_id ?? topic?.id ?? null;
  const lastRevealedTopicId = useRef<string | null>(null);
  useEffect(() => {
    if (lastRevealedTopicId.current === visibleTopicId) return;
    lastRevealedTopicId.current = visibleTopicId;
    if (!visibleTopicId) return;
    const path = workspace.topicPath(visibleTopicId);
    const ids = [path.subject?.id, ...path.chain.slice(0, -1).map((item) => item.id)].filter(Boolean) as string[];
    if (!ids.length) return;
    updateMemory((current) => {
      const missing = ids.filter((id) => !current.notebook.expanded.includes(id));
      if (!missing.length) return current;
      return { ...current, notebook: { ...current.notebook, expanded: [...current.notebook.expanded, ...missing] } };
    });
  }, [visibleTopicId, updateMemory, workspace.topicPath]);

  const closeDocument = useCallback((topicId: string) => {
    navigate({ topicId, docId: null }, { push: false });
  }, [navigate]);

  const goBack = useCallback(() => {
    const previous = history[history.length - 1];
    if (previous) {
      setHistory((stack) => stack.slice(0, -1));
      navigate(previous, { push: false });
      return;
    }
    if (doc) navigate({ topicId: doc.topic_id, docId: null }, { push: false });
    else if (topic?.parent_id) navigate({ topicId: topic.parent_id, docId: null }, { push: false });
    else if (topic) navigate({ topicId: null, docId: null, subjectId: topic.subject_id }, { push: false });
    else navigate({ topicId: null, docId: null }, { push: false });
  }, [doc, history, navigate, topic]);

  // Browser and Android Back take the same step as the Notebook's own Back.
  useBackStep(2, Boolean(location.topicId || location.docId || location.subjectId || newDoc), goBack);

  // Mouse "back" button and Alt+← go back inside the Notebook.
  useEffect(() => {
    const onMouse = (event: MouseEvent) => { if (event.button === 3) { event.preventDefault(); goBack(); } };
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey && event.key === "ArrowLeft" && !(event.target instanceof HTMLElement && event.target.isContentEditable)) { event.preventDefault(); goBack(); }
    };
    window.addEventListener("mouseup", onMouse);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("mouseup", onMouse); window.removeEventListener("keydown", onKey); };
  }, [goBack]);

  const startNewNote = useCallback((topicId: string | null, title?: string, category?: KnowledgeEntry["category"]) => {
    const target = topicId ?? topic?.id ?? doc?.topic_id ?? null;
    if (!target) { workspace.toast("Choose or create a topic first.", { tone: "error" }); return; }
    setHistory((stack) => [...stack.slice(-30), { topicId: location.topicId, docId: location.docId, subjectId: location.subjectId ?? null }]);
    internalNavigation.current = true;
    updateMemory((current) => ({ ...current, notebook: { ...current.notebook, topicId: target, docId: null, subjectId: null } }));
    setNewDoc({ topicId: target, title, category, draftKey: crypto.randomUUID() });
  }, [doc?.topic_id, location.docId, location.subjectId, location.topicId, topic?.id, updateMemory, workspace]);

  useEffect(() => {
    const onRequest = (event: Event) => {
      const topicId = (event as CustomEvent<{ topicId?: string }>).detail?.topicId;
      if (topicId && workspace.topicById.has(topicId)) startNewNote(topicId);
    };
    window.addEventListener(NEW_NOTE_EVENT, onRequest);
    return () => window.removeEventListener(NEW_NOTE_EVENT, onRequest);
  }, [startNewNote, workspace.topicById]);

  const railCollapsed = memory.notebook.railCollapsed;
  const toggleRail = () => updateMemory((current) => ({ ...current, notebook: { ...current.notebook, railCollapsed: !current.notebook.railCollapsed } }));

  // A different page opens at its top; a new note keeps its place when its first save gives it an id.
  const pageKey = newDoc ? `new-${newDoc.draftKey ?? newDoc.topicId}` : doc ? stableKeys.current.get(doc.id) ?? doc.id : topic?.id ?? subject?.id ?? "home";
  const shownPage = useRef(pageKey);
  useLayoutEffect(() => {
    if (shownPage.current === pageKey) return;
    shownPage.current = pageKey;
    window.scrollTo(0, 0);
  }, [pageKey]);

  const newAction = workspace.writable ? <RowMenu label="New Notebook item" buttonLabel="New" items={[
    { label: "New subject", icon: <Plus size={14}/>, run: () => setCreatingKind("subject") },
    { label: "New topic", icon: <FolderPlus size={14}/>, run: () => {
      setTargetSubjectId(topic?.subject_id ?? subject?.id ?? (snapshot.subjects.length === 1 ? snapshot.subjects[0].id : ""));
      setCreatingKind("topic");
    } },
    { label: "New note", icon: <FilePlus2 size={14}/>, run: () => {
      const currentSubjectId = topic?.subject_id ?? subject?.id ?? null;
      const target = doc?.topic_id ?? topic?.id ?? (currentSubjectId
        ? snapshot.topics.find((row) => row.subject_id === currentSubjectId && isInboxTopic(row))?.id ?? null : null);
      if (target) { startNewNote(target); return; }
      if (!currentSubjectId) {
        // From Notebook home, use the same Unsorted → Inbox destination as
        // Quick Capture, but open the *document editor*, not the capture panel.
        void (async () => {
          const unsorted = snapshot.subjects.find((row) => row.name.trim().toLocaleLowerCase() === "unsorted")
            ?? await workspace.addSubject("Unsorted");
          const inbox = await workspace.ensureInbox(unsorted.id);
          startNewNote(inbox.id);
        })().catch((error) => workspace.toast(friendlyError(error), { tone: "error" }));
        return;
      }
      void workspace.ensureInbox(currentSubjectId).then((inbox) => startNewNote(inbox.id))
        .catch((error) => workspace.toast(friendlyError(error), { tone: "error" }));
    } },
    { label: "New writing window", icon: <FilePlus2 size={14}/>, run: () => {
      const currentSubjectId = topic?.subject_id ?? subject?.id ?? null;
      const target = doc?.topic_id ?? topic?.id ?? (currentSubjectId
        ? snapshot.topics.find((row) => row.subject_id === currentSubjectId && isInboxTopic(row))?.id ?? null : null);
      if (!target) { workspace.toast("Open a topic or its Inbox before creating a window.", { tone: "error" }); return; }
      void openNoteWindow({ topicId: target }).catch((error) => workspace.toast(friendlyError(error), { tone: "error" }));
    } },
  ]} /> : null;

  let main;
  if (workspace.loading && !snapshot.subjects.length) main = <div className="ws-loading" role="status"><span className="ws-spinner" />Opening your notebook…</div>;
  else if (newDoc) main = <DocumentPage key={`new-${newDoc.draftKey ?? newDoc.topicId}`} entry={null} newDoc={newDoc} onBack={goBack} onClose={() => closeDocument(newDoc!.topicId)} navigate={navigate}
    onCreated={(created) => { stableKeys.current.set(created.id, `new-${newDoc.draftKey ?? newDoc.topicId}`); setNewDoc(null); navigate({ topicId: created.topic_id, docId: created.id }, { push: false }); }}
    onNewNote={startNewNote} newAction={newAction} notesV2={notesV2} />;
  else if (doc && isDocument(doc)) main = <DocumentPage key={stableKeys.current.get(doc.id) ?? doc.id} entry={doc} newDoc={null} onBack={goBack} onClose={() => closeDocument(doc.topic_id)} navigate={navigate} onCreated={() => undefined} onNewNote={startNewNote} newAction={newAction}
    notesV2={notesV2} onDetach={notesV2 || prefersSingleWindowNavigation() ? undefined :
      () => void openNoteWindow({ noteId: doc.id }).catch((error) => workspace.toast(friendlyError(error), { tone: "error" }))} />;
  else if (topic) main = <ScopePage key={topic.id} scope={{ topic }} navigate={navigate} newAction={newAction}
    notesV2={notesV2} topicReferences={topicReferences.current} />;
  else if (subject) main = <ScopePage key={subject.id} scope={{ subjectId: subject.id }} navigate={navigate} newAction={newAction} notesV2={notesV2} />;
  else main = <NotebookHome navigate={navigate} newAction={newAction} onShowCaptures={() => workspace.goTo("queue")} />;

  return <div className={`nb-layout ${railCollapsed ? "is-rail-collapsed" : ""} ${railOpenMobile ? "is-rail-open" : ""} ${notesV2 ? "nb-notes-v2" : ""}`}>
    <aside className="nb-rail" aria-label="Notebook topics">
      <NotebookSidebarTree drawer onNavigate={navigate} onNewNote={(id) => { setRailOpenMobile(false); startNewNote(id); }}/>
    </aside>
    <button type="button" className="nb-rail-scrim" aria-label="Close topics" onClick={() => setRailOpenMobile(false)} />
    <section className="nb-main">
      <div className="nb-main-tools">
        <button type="button" className="ws-icon-button nb-rail-toggle" onClick={() => { if (window.matchMedia("(max-width: 900px)").matches) setRailOpenMobile((value) => !value); else toggleRail(); }}
          aria-label={railCollapsed ? "Show topics" : "Hide topics"} title={railCollapsed ? "Show topics" : "Hide topics"}>
          {railCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>
      {creatingKind ? <div className="nb-create-shell">
        {creatingKind === "subject" ? <InlineNameForm label="New subject" placeholder="Philosophy, History, German…" onCancel={() => setCreatingKind(null)}
          onSubmit={async (name) => {
            const created = await workspace.addSubject(name);
            await workspace.ensureInbox(created.id);
            setCreatingKind(null);
            navigate({ topicId: null, docId: null, subjectId: created.id });
          }} /> : <>
          <label className="nb-create-label" htmlFor="nb-new-topic-subject">Subject</label>
          <select id="nb-new-topic-subject" value={targetSubjectId} onChange={(event) => setTargetSubjectId(event.target.value)}>
            <option value="">Choose subject…</option>
            {snapshot.subjects.filter((row) => !isCaptureOnlySubject(row, snapshot)).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
          {targetSubjectId ? <InlineNameForm label="New topic" placeholder="Grammar, Philosophy of mind…" onCancel={() => setCreatingKind(null)}
            onSubmit={async (name) => {
              const parent = topic?.subject_id === targetSubjectId ? topic.id : null;
              const created = await workspace.addTopic(targetSubjectId, name, parent);
              setCreatingKind(null);
              navigate({ topicId: created.id, docId: null });
            }} /> : <button className="ws-button" type="button" onClick={() => setCreatingKind(null)}>Cancel</button>}
        </>}
      </div> : null}
      {main}
    </section>
  </div>;
}

// ---------------------------------------------------------------------------
// Rail: subjects → topics (nested), with inline creation and a small menu
// ---------------------------------------------------------------------------
type MenuItem = { label: string; icon?: React.ReactNode; run: () => void; danger?: boolean };
export function RowMenu({ label, items, icon, buttonLabel, align = "left" }: { label: string; items: MenuItem[]; icon?: React.ReactNode; buttonLabel?: string; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = usePopover(open, close);
  return <div className="ws-menu" ref={ref}>
    <button type="button" className={`ws-icon-button ws-menu-trigger ${buttonLabel ? "nb-new-button" : ""}`} aria-label={buttonLabel ?? `Actions for ${label}`} aria-haspopup="menu" aria-expanded={open}
      onClick={(event) => { event.stopPropagation(); setOpen((value) => !value); }}>{buttonLabel ? <><Plus size={15} /> {buttonLabel}</> : icon ?? <MoreHorizontal size={15} />}</button>
    {open ? <div className={`ws-menu-list ${align === "right" ? "is-right" : ""}`} role="menu">
      {items.map((item) => <button type="button" role="menuitem" key={item.label} className={item.danger ? "is-danger" : ""}
        onClick={(event) => { event.stopPropagation(); setOpen(false); item.run(); }}>{item.icon}{item.label}</button>)}
    </div> : null}
  </div>;
}

// ---------------------------------------------------------------------------
// Topic or subject page: what lives here, newest first
// ---------------------------------------------------------------------------
function ScopePage({ scope, navigate, newAction, notesV2, topicReferences }: {
  scope: { topic: KnowledgeTopic } | { subjectId: string };
  navigate: (location: NotebookLocation) => void;
  newAction: React.ReactNode;
  notesV2: boolean;
  topicReferences?: Map<string, TopicReferenceState>;
}) {
  const workspace = useWorkspace();
  const { snapshot, memory, updateMemory } = workspace;
  const topic = "topic" in scope ? scope.topic : null;
  const subjectId = topic ? topic.subject_id : (scope as { subjectId: string }).subjectId;
  const subject = workspace.subjectById.get(subjectId) ?? null;
  const path = topic ? workspace.topicPath(topic.id) : { subject, chain: [] };
  const children = workspace.childrenOf(topic?.id ?? null, subjectId);

  const filter: ListFilter = memory.notebook.filter === "lessons" ? "all" : memory.notebook.filter;
  const [search, setSearch] = useState(() => notesV2 && topic ? topicReferences?.get(topic.id)?.query ?? "" : "");
  const [previewId, setPreviewId] = useState(() => topic ? topicReferences?.get(topic.id)?.selectedId : undefined);
  const rememberTopicReference = (patch: TopicReferenceState) => {
    if (notesV2 && topic) topicReferences?.set(topic.id, { ...topicReferences.get(topic.id), ...patch });
  };
  const [sort, setSort] = useState<NoteSort>(() => {
    try {
      const stored = localStorage.getItem("heuresis:notebook:sort");
      return stored === "created" || stored === "title" || stored === "icon" || stored === "colour" ? stored : "updated";
    } catch { return "updated"; }
  });
  useEffect(() => {
    try { localStorage.setItem("heuresis:notebook:sort", sort); } catch { /* Optional device preference. */ }
  }, [sort]);
  const [iconFilter, setIconFilter] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterPopover = usePopover(filtersOpen, useCallback(() => setFiltersOpen(false), []));
  // A reading preference belongs to the device, not to individual notes or the database.
  const viewKey = notesV2 ? "heuresis:notebook:view:v2" : "heuresis:notebook:view";
  const storedView = (key: string): NoteView => {
    try {
      const saved = window.localStorage.getItem(key);
      if (saved === "cards" || saved === "list" || saved === "details") return saved;
    } catch { /* Optional device preference. */ }
    return notesV2 ? "board" : "cards";
  };
  const [viewPreference, setViewPreference] = useState(() => ({ key: viewKey, view: storedView(viewKey) }));
  const view = viewPreference.key === viewKey ? viewPreference.view : storedView(viewKey);
  const setView = (value: NoteView) => {
    setViewPreference({ key: viewKey, view: value });
    try { localStorage.setItem(viewKey, value); } catch { /* Optional device preference. */ }
  };
  const [selecting, setSelecting] = useState(false);
  const listView = view === "board" ? "list" : view;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionAnchor, setSelectionAnchor] = useState<string | null>(null);
  const [selectionBusy, setSelectionBusy] = useState(false);
  const [descriptionEditor, setDescriptionEditor] = useState<{ id: string; value: string } | null>(null);
  const [movingNote, setMovingNote] = useState<KnowledgeEntry | null>(null);
  const [movingBusy, setMovingBusy] = useState(false);
  const [descriptionSaving, setDescriptionSaving] = useState(false);
  // Never flatten a subject's notes onto an ancestor page.
  const docs = topic ? snapshot.entries.filter((entry) =>
    entry.topic_id === topic.id && isDocument(entry)) : [];
  const counts = {
    all: docs.length,
    notes: docs.filter((entry) => !isOpenQuestion(entry)).length,
    questions: docs.filter(isOpenQuestion).length,
  };
  const symbolCounts = new Map<string, number>();
  for (const entry of docs) {
    const key = noteSymbolKey(entry.icon);
    if (key) symbolCounts.set(key, (symbolCounts.get(key) ?? 0) + 1);
  }
  const symbols = [...symbolCounts].sort(([a], [b]) => noteSymbolLabel(a).localeCompare(noteSymbolLabel(b)));
  const query = normaliseSearch(search.trim());
  const terms = referenceTerms(query);
  const searching = Boolean(query);
  const referenceIndex = useMemo(() => {
    if (!notesV2 || !searching || !topic) return null;
    return new Map(snapshot.entries.filter((entry) => entry.topic_id === topic.id && isDocument(entry))
      .map((entry) => [entry.id, noteReferenceText(entry)]));
  }, [notesV2, searching, snapshot.entries, topic]);
  const visibleBodyText = (body: string) => body.split("\n")
    .filter((line) => !line.startsWith(HAND_NOTE_PREFIX))
    .map(inlinePlain).join("\n");
  const shown = docs.filter((entry) => {
    if (filter !== "all" && (filter === "questions") !== isOpenQuestion(entry)) return false;
    if (iconFilter !== "all" && noteSymbolKey(entry.icon) !== (iconFilter === "none" ? null : iconFilter)) return false;
    if (referenceIndex) return matchesReference(referenceIndex.get(entry.id) ?? "", terms);
    return !query || normaliseSearch(entryTitle(entry)).includes(query)
      || (!quickQueueKind(entry) && normaliseSearch(entry.description).includes(query))
      || normaliseSearch(visibleBodyText(entry.body)).includes(query);
  }).sort((a, b) => {
    const pinned = Number(b.pinned) - Number(a.pinned);
    if (pinned) return pinned;
    if (sort === "title") return entryTitle(a).localeCompare(entryTitle(b));
    if (sort === "icon") {
      const symbolA = noteSymbolKey(a.icon);
      const symbolB = noteSymbolKey(b.icon);
      return (symbolA ? noteSymbolLabel(symbolA) : "￿").localeCompare(symbolB ? noteSymbolLabel(symbolB) : "￿")
        || entryTitle(a).localeCompare(entryTitle(b));
    }
    if (sort === "colour") return (a.accent_color ?? "￿").localeCompare(b.accent_color ?? "￿") || entryTitle(a).localeCompare(entryTitle(b));
    if (sort === "created") return a.created_at.localeCompare(b.created_at);
    return docSortKey(b).localeCompare(docSortKey(a));
  });
  const page = useProgressiveList(shown, `${topic?.id ?? subjectId}|${filter}|${search}|${sort}|${iconFilter}`);
  const setFilter = (next: ListFilter) => updateMemory((current) =>
    ({ ...current, notebook: { ...current.notebook, filter: next } }));
  const title = topic?.name ?? subject?.name ?? "Notebook";
  const selected = docs.filter((entry) => selectedIds.includes(entry.id));
  const selectedVisibleCount = page.visible.filter((entry) => selectedIds.includes(entry.id)).length;
  const toggleSelection = (id: string, extendRange = false) => {
    setSelecting(true);
    setSelectedIds((previous) => {
      const next = new Set(previous);
      const ids = shown.map((entry) => entry.id);
      const start = selectionAnchor ? ids.indexOf(selectionAnchor) : -1;
      const end = ids.indexOf(id);
      if (extendRange && start >= 0 && end >= 0) {
        for (let i = Math.min(start, end); i <= Math.max(start, end); i++) next.add(ids[i]);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      return [...next];
    });
    setSelectionAnchor(id);
  };
  const stopSelection = () => { setSelecting(false); setSelectedIds([]); setSelectionAnchor(null); };
  const selectVisible = () => {
    const visibleIds = page.visible.map((entry) => entry.id);
    setSelectedIds((previous) => [...new Set([...previous, ...visibleIds])]);
    setSelecting(true);
  };
  async function applyToSelection(action: "pin" | "unpin" | "delete") {
    if (!selected.length || selectionBusy || !workspace.writable) return;
    setSelectionBusy(true);
    try {
      if (action === "delete") {
        const failed = await workspace.trashEntries(selected.map((entry) => entry.id));
        setSelectedIds(failed);
        if (!failed.length) { setSelecting(false); setSelectionAnchor(null); }
        return;
      }
      const outcome = await Promise.allSettled(selected.map((entry) => workspace.patchEntry(entry.id, { pinned: action === "pin" })));
      const failed = outcome.flatMap((result, index) => result.status === "rejected" ? [selected[index].id] : []);
      const succeeded = selected.length - failed.length;
      setSelectedIds(failed);
      if (!failed.length) { setSelecting(false); setSelectionAnchor(null); }
      if (succeeded) workspace.toast(`${succeeded} ${succeeded === 1 ? "note" : "notes"} ${action === "pin" ? "pinned" : "unpinned"}.`);
      if (failed.length) workspace.toast(`Could not update ${failed.length} ${failed.length === 1 ? "note" : "notes"}. The failed items remain selected.`, { tone: "error" });
    } finally { setSelectionBusy(false); }
  }

  async function moveNoteTo(destination: string) {
    if (!movingNote || movingBusy) return;
    const origin = movingNote.topic_id;
    if (destination === origin) { setMovingNote(null); return; }
    setMovingBusy(true);
    try {
      await workspace.patchEntry(movingNote.id, { topic_id: destination });
      const noteId = movingNote.id;
      setMovingNote(null);
      workspace.toast(`Moved to ${workspace.pathLabel(destination)}.`, {
        action: { label: "Undo", run: () => {
          void workspace.patchEntry(noteId, { topic_id: origin })
            .catch((error) => workspace.toast(friendlyError(error), { tone: "error" }));
        } },
      });
    } catch (error) { workspace.toast(friendlyError(error), { tone: "error" }); }
    finally { setMovingBusy(false); }
  }

  async function saveDescription() {
    if (!descriptionEditor || descriptionSaving) return;
    setDescriptionSaving(true);
    try {
      await workspace.patchEntry(descriptionEditor.id, { description: descriptionEditor.value });
      setDescriptionEditor(null);
      workspace.toast("Description saved.");
    } catch (error) {
      workspace.toast(`Could not save description: ${friendlyError(error)}`, { tone: "error" });
    } finally {
      setDescriptionSaving(false);
    }
  }

  const noteSearch = <label className="nb-list-search"><Search size={15} aria-hidden="true" />
    <input type="search" value={search} onChange={(event) => {
      setSearch(event.target.value);
      rememberTopicReference({ query: event.target.value });
    }}
      placeholder={notesV2 ? "Search notes and phrases…" : "Find a note…"} aria-label="Search notes in this topic" />
  </label>;
  const bySymbol = <select aria-label="Filter notes by symbol" value={iconFilter} onChange={(event) => setIconFilter(event.target.value)}>
    <option value="all">All symbols</option>
    <option value="none">Default symbol</option>
    {symbols.map(([key, count]) => <option key={key} value={key}>{noteSymbolLabel(key)} · {count}</option>)}
  </select>;
  const sortNotes = <select aria-label="Sort notes" value={sort} onChange={(event) => setSort(event.target.value as NoteSort)}>
    <option value="updated">Recently edited</option>
    <option value="created">Oldest first</option>
    <option value="title">Title A–Z</option>
    <option value="icon">By symbol</option>
    <option value="colour">By colour</option>
  </select>;
  const selectNotes = workspace.writable ? <button type="button" className={`nb-select-toggle ${selecting ? "is-active" : ""}`}
    aria-pressed={selecting} onClick={() => selecting ? stopSelection() : setSelecting(true)}>
    {selecting ? <X size={15}/> : <CheckSquare size={15}/>} {selecting ? "Done" : "Select"}
  </button> : null;

  return <div className="nb-scope">
    {movingNote ? <Portal><div className="ws-dialog-backdrop" role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !movingBusy) setMovingNote(null); }}>
      <TopicPicker value={movingNote.topic_id} allowCreate={false}
        onChange={(destination) => void moveNoteTo(destination)}
        onClose={() => { if (!movingBusy) setMovingNote(null); }} />
    </div></Portal> : null}
    <nav className="nb-crumbs" aria-label="Location">
      <button type="button" onClick={() => navigate({ topicId: null, docId: null })}>Notebook</button>
      {path.subject ? <><ChevronRight size={12} /><button type="button"
        onClick={() => navigate({ topicId: null, docId: null, subjectId: path.subject!.id })}>{path.subject.name}</button></> : null}
      {path.chain.slice(0, -1).map((item) => <span key={item.id} className="nb-crumb"><ChevronRight size={12} />
        <button type="button" onClick={() => navigate({ topicId: item.id, docId: null })}>{item.name}</button>
      </span>)}
    </nav>
    <header className="nb-scope-head">
      <h1>{title}</h1>
      <div className="nb-scope-actions">
        {workspace.writable && topic && isInboxTopic(topic) ? <button type="button" className="ws-button"
          onClick={() => workspace.openCleanup({ kind: "inbox", id: topic.id })}><ListChecks size={15}/> Organise Inbox</button> : null}
        {newAction}
      </div>
    </header>

    {children.length ? <div className="nb-topic-grid" aria-label={topic ? "Subtopics" : "Topics"}>
      {children.map((child) => {
        const subtree = new Set(workspace.subtreeIds(child.id));
        const noteCount = snapshot.entries.filter((entry) => subtree.has(entry.topic_id) && isDocument(entry)).length;
        const mistakeCount = snapshot.entries.filter((entry) => subtree.has(entry.topic_id) && entry.kind === "mistake").length;
        const childCount = workspace.childrenOf(child.id, subjectId).length;
        return <button type="button" key={child.id} className="nb-topic-card"
          onClick={() => navigate({ topicId: child.id, docId: null })}>
          <span className="nb-topic-card-title">{child.name}<ChevronRight size={16} aria-hidden="true"/></span>
          <span className="nb-topic-card-count">{countLabel(noteCount, "note")}{mistakeCount ? ` · ${countLabel(mistakeCount, "mistake")}` : ""}{childCount ? ` · ${countLabel(childCount, "subtopic")}` : ""}</span>
        </button>;
      })}
    </div> : null}

    {!topic ? (
      !children.length ? <EmptyState icon={<FolderPlus size={22}/>} title="No topics yet">
        Use New → New topic to organise your notes. Quick captures can go into an Inbox.
      </EmptyState> : null
    ) : docs.length ? <>
      {notesV2 ? <div className="nb-list-toolbar nb-v2-topic-tools">
        {noteSearch}
        <div className="nb-v2-topic-controls">
          <label className="nb-v2-layout-control">View
            <select aria-label="Note layout" value={view} onChange={(event) => setView(event.target.value as NoteView)}>
              <option value="board">Board</option>
              <option value="cards">Cards</option>
              <option value="list">List</option>
              <option value="details">Details</option>
            </select>
          </label>
          <div className="nb-v2-filters" ref={filterPopover}>
            <button type="button" className={`nb-select-toggle ${filter !== "all" || iconFilter !== "all" ? "is-active" : ""}`}
              aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={15}/> Filters</button>
            {filtersOpen ? <div className="nb-v2-filter-popover" role="group" aria-label="Note filters">
              <label>Show<select aria-label="Show notes" value={filter} onChange={(event) => setFilter(event.target.value as ListFilter)}>
                <option value="all">All ({counts.all})</option>
                <option value="notes">Notes ({counts.notes})</option>
                <option value="questions">Questions ({counts.questions})</option>
              </select></label>
              <label>Symbol{bySymbol}</label>
              <label>Sort by{sortNotes}</label>
            </div> : null}
          </div>
          {selectNotes}
        </div>
      </div> : <div className="nb-list-toolbar">
        <div className="ws-segmented" role="tablist" aria-label="Show notes">
          {(["all", "notes", "questions"] as ListFilter[]).map((key) => <button type="button" role="tab" key={key}
            aria-selected={filter === key} className={`${filter === key ? "is-active" : ""} ${counts[key] === 0 ? "is-zero" : ""}`}
            onClick={() => setFilter(key)}>
            {key === "all" ? "All" : key === "notes" ? "Notes" : "Questions"}<small>{counts[key]}</small>
          </button>)}
        </div>
        <div className="nb-list-tools">
          {noteSearch}{bySymbol}{sortNotes}
          <div className="nb-view-switch" role="group" aria-label="Note layout">
            {([{ key: "cards", icon: <LayoutGrid size={16} />, label: "Cards" },
              { key: "list", icon: <List size={16} />, label: "List" },
              { key: "details", icon: <TableProperties size={16} />, label: "Details" }] as const).map((option) =>
              <button key={option.key} type="button" title={`${option.label} view`}
                aria-label={`${option.label} view`} aria-pressed={view === option.key}
                className={view === option.key ? "is-active" : ""}
                onClick={() => setView(option.key)}>{option.icon}<span>{option.label}</span></button>)}
          </div>
          {selectNotes}
        </div>
      </div>}
      {selecting ? <div className="nb-selection-bar" role="region" aria-label="Note selection">
        <strong>{selected.length} selected</strong>
        <button type="button" disabled={selectionBusy || !page.visible.length || selectedVisibleCount === page.visible.length}
          onClick={selectVisible}>Select all visible</button>
        <button type="button" disabled={!selected.length || selectionBusy} onClick={() => { setSelectedIds([]); setSelectionAnchor(null); }}>Clear</button>
        <span className="nb-selection-spacer"/>
        <button type="button" disabled={!selected.length || selectionBusy} onClick={() => void applyToSelection("pin")}><Pin size={14}/> Pin</button>
        <button type="button" disabled={!selected.length || selectionBusy} onClick={() => void applyToSelection("unpin")}><PinOff size={14}/> Unpin</button>
        <button type="button" className="is-danger" disabled={!selected.length || selectionBusy} onClick={() => void applyToSelection("delete")}><Trash2 size={14}/> Delete</button>
      </div> : null}
      {view === "board" && !selecting ? <NotebookBoard notes={shown} query={search} topicTitle={title} showNoteList={docs.length > 1}
        selectedId={previewId} onSelect={(id) => { setPreviewId(id); rememberTopicReference({ selectedId: id }); }}
        onEdit={(entry) => {
          rememberTopicReference({ selectedId: entry.id });
          workspace.openDocument(entry.id, { edit: true });
        }}
        onOpen={(entry) => {
          rememberTopicReference({ selectedId: entry.id });
          navigate({ topicId: entry.topic_id, docId: entry.id });
        }}/> : shown.length ?
      <>{listView === "details" ? <div className="nb-details-header" aria-hidden="true"><span>Name</span><span>Modified</span><span>Type</span></div> : null}
      <ul className={`nb-doc-list nb-display-${listView} ${selecting ? "is-selecting" : ""}`} aria-label={`${title} notes`}>
        {page.visible.map((entry) => {
          const captures = isLesson(entry) ? snapshot.entries.filter((row) => row.lesson_id === entry.id).length : 0;
          const kindLabel = isLesson(entry) ? "Note" : entryKindLabel(entry);
          const showKind = topic.name.trim().toLocaleLowerCase() !== kindLabel.toLocaleLowerCase();
          const metadata = [showKind ? kindLabel : null, captures ? `${captures} captured` : null].filter(Boolean).join(" · ");
          const isSelected = selectedIds.includes(entry.id);
          return <li key={entry.id} className={`nb-doc-item nb-accent-${entry.accent_color ?? "none"} ${isSelected ? "is-selected" : ""}`}>
            <div className={`nb-doc-row ${isLesson(entry) ? "is-lesson" : ""}`}>
              {selecting ? <button type="button" role="checkbox" aria-checked={isSelected}
                className={`nb-doc-checkbox ${isSelected ? "is-checked" : ""}`}
                aria-label={`Select ${entryTitle(entry)}`} onClick={() => toggleSelection(entry.id)}>
                {isSelected ? <Check size={14}/> : null}
              </button> : workspace.writable ? <NoteIdentityPicker entry={entry} /> :
                <span className="nb-doc-icon" aria-hidden="true"><NoteSymbol entry={entry}/></span>}
              <button type="button" className="nb-doc-open"
                aria-label={`${selecting ? isSelected ? "Deselect" : "Select" : "Open"} ${entryTitle(entry)}`}
                onClick={(event) => {
                  if (selecting || (workspace.writable && (event.ctrlKey || event.metaKey || event.shiftKey))) {
                    event.preventDefault();
                    toggleSelection(entry.id, event.shiftKey);
                  } else navigate({ topicId: entry.topic_id, docId: entry.id });
                }}>
                <span className="nb-doc-text"><strong>{entryTitle(entry)}{entry.pinned ? <span className="nb-pin-dot" title="Pinned">•</span> : null}</strong>
                  {!quickQueueKind(entry) && entry.description.trim() ? <span className="nb-doc-preview">{entry.description}</span> : null}
                </span>
                <span className="nb-doc-meta"><span>{isLesson(entry) && entry.lesson_date ? formatDay(entry.lesson_date) : relativeTime(entry.updated_at)}</span>
                  <small>{metadata || "Note"}</small></span>
              </button>
              {!selecting && workspace.writable ? <RowMenu label={entryTitle(entry)} align="right" items={[
                { label: entry.pinned ? "Unpin note" : "Pin to top", icon: entry.pinned ? <PinOff size={14} /> : <Pin size={14} />,
                  run: () => void workspace.patchEntry(entry.id, { pinned: !entry.pinned }).catch((error) => workspace.toast(friendlyError(error), { tone: "error" })) },
                { label: quickQueueKind(entry) ? "Organise capture" : "Edit description", icon: <Pencil size={14} />,
                  run: () => quickQueueKind(entry) ? workspace.goTo("queue") : setDescriptionEditor({ id: entry.id, value: entry.description }) },
                { label: "Edit note", icon: <Pencil size={14} />, run: () => workspace.openDocument(entry.id, { edit: true }) },
                { label: "Move to…", icon: <FolderInput size={14} />, run: () => setMovingNote(entry) },
                { label: "Delete", icon: <Trash2 size={14} />, danger: true,
                  run: () => void workspace.removeEntry(entry.id).catch((error) => workspace.toast(friendlyError(error), { tone: "error" })) },
              ]} /> : null}
            </div>
            {descriptionEditor?.id === entry.id ? <form className="nb-description-editor" aria-label={`Description for ${entryTitle(entry)}`}
              onSubmit={(event) => { event.preventDefault(); void saveDescription(); }}
              onKeyDown={(event) => { if (event.key === "Escape" && !descriptionSaving) { event.stopPropagation(); setDescriptionEditor(null); } }}>
              <label htmlFor={`nb-description-${entry.id}`}>Short description</label>
              <textarea id={`nb-description-${entry.id}`} autoFocus rows={2} maxLength={240}
                placeholder="What is this note about?" value={descriptionEditor.value} disabled={descriptionSaving}
                onChange={(event) => setDescriptionEditor({ id: entry.id, value: event.target.value })} />
              <div className="nb-description-actions">
                <small>{descriptionEditor.value.length}/240</small>
                <button type="button" disabled={descriptionSaving} onClick={() => setDescriptionEditor(null)}>Cancel</button>
                <button type="submit" disabled={descriptionSaving}>{descriptionSaving ? "Saving…" : "Save description"}</button>
              </div>
            </form> : null}
          </li>;
        })}
      </ul><ShowMore remaining={page.remaining} onMore={page.showMore} label="notes"/></> :
      <p className="ws-muted nb-topic-empty-filter">No notes match these filters. Try another symbol or search.</p>}
    </> : !children.length ? <EmptyState icon={<FilePlus2 size={22}/>} title="No notes here yet">
      Use New → New note to capture something here.
    </EmptyState> : null}
  </div>;
}

// ---------------------------------------------------------------------------
// Notebook home: what to reopen, and the first-run path
// ---------------------------------------------------------------------------
function NotebookHome({ navigate, newAction, onShowCaptures }: { navigate: (location: NotebookLocation) => void; newAction: React.ReactNode; onShowCaptures: () => void }) {
  const workspace = useWorkspace();
  const { snapshot } = workspace;
  // The capture-only "Unsorted" subject is the Captures page's storage, not a subject to browse.
  const subjects = snapshot.subjects.filter((row) => !isCaptureOnlySubject(row, snapshot)).sort((a, b) => a.name.localeCompare(b.name));
  const docs = snapshot.entries.filter((entry) => isDocument(entry));
  const inboxIds = new Set(snapshot.topics.filter(isInboxTopic).map((row) => row.id));
  const pendingCaptures = snapshot.entries.filter((entry) => inboxIds.has(entry.topic_id) && quickQueueKind(entry)).length;
  const [rescueBusy, setRescueBusy] = useState(false);
  async function exportDeviceCache() {
    if (rescueBusy) return;
    setRescueBusy(true);
    try {
      const { json, counts } = await exportCachedKnowledgeForRecovery(workspace.userId);
      if (!counts.knowledge_topics && !counts.knowledge_records) {
        workspace.toast("No older Notebook topics or notes were found in this device's cache. Check another installation or an earlier backup.", { tone: "error" });
        return;
      }
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `heuresis-recovery-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.append(anchor);
        try { anchor.click(); } finally { anchor.remove(); }
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 30_000); }
      workspace.toast(`Recovery copy exported: ${counts.knowledge_topics} topics and ${counts.knowledge_records} records. This did not alter the database.`);
    } catch (error) { workspace.toast(friendlyError(error), { tone: "error" }); }
    finally { setRescueBusy(false); }
  }
  return <div className="nb-scope nb-home">
    <header className="nb-scope-head">
      <div><span className="ws-eyebrow">{formatDay(localDateKey(new Date()))}</span><h1>Notebook</h1></div>
      <div className="nb-scope-actions">
        <button type="button" className="ws-button nb-capture-open" onClick={onShowCaptures}>
          <ListChecks size={15}/> Captures{pendingCaptures ? ` · ${pendingCaptures}` : ""}
        </button>
        {newAction}
      </div>
    </header>
    {subjects.length > 0 && snapshot.topics.length === 0 && snapshot.entries.length === 0 ? <div className="nb-home-recovery" role="status">
      <strong>Subjects are present, but their topics and notes are missing.</strong>
      <p>Do not clear this device's app data. You can export any older notes held in its offline cache. The recovery file does not restore or overwrite anything automatically.</p>
      <button className="ws-button" type="button" disabled={rescueBusy} onClick={() => void exportDeviceCache()}>
        <Download size={14} /> {rescueBusy ? "Checking device…" : "Export any cached notes"}
      </button>
    </div> : null}
    {subjects.length ? <div className="nb-home-subjects">
      {subjects.map((subject) => {
        const topicIds = new Set(snapshot.topics.filter((topic) => topic.subject_id === subject.id).map((topic) => topic.id));
        const notes = docs.filter((entry) => topicIds.has(entry.topic_id)).length;
        return <SubjectCard key={subject.id} subject={subject} topics={topicIds.size} notes={notes}
          onOpen={() => navigate({ topicId: null, docId: null, subjectId: subject.id })} />;
      })}
    </div> : <EmptyState icon={<FolderPlus size={24}/>} title="Your notebook is ready">
      Choose New → New subject to begin, or capture a note directly and organise it later.
    </EmptyState>}
  </div>;
}
