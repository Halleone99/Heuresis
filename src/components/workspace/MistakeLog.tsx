import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ArrowRight, Check, ChevronDown, ChevronRight, Copy, GraduationCap, LayoutGrid, List, Play, Plus, Search, Trash2, X } from "lucide-react";
import { comparableCorrection, friendlyError, type KnowledgeEntry } from "../../lib/knowledgeWorkspace";
import { formatDay, Kbd, MOD_KEY, Portal, TopicPicker, useConfirm } from "./ui";
import { useWorkspace } from "./WorkspaceContext";
import { RichEditor, type RichEditorHandle } from "./RichEditor";
import { RichText } from "./RichText";
import { mistakeDifference, type DifferencePart } from "../../lib/mistakeDiff";
import { parseCaptureLine } from "../../lib/captureParse";
import { createReviewRoute, openCosmosWindow } from "../../lib/cosmosWindow";
import { quickQueueKind } from "../../lib/quickQueue";
import { useStudyMistakes, type StudyMistake } from "./useStudyMistakes";
import "./mistake-cards.css";

function DiffLine({ parts }: { parts: DifferencePart[] }) {
  return <>{parts.map((part, index) => <span key={index}
    title={part.kind === "gap" ? "Missing here" : undefined}
    aria-label={part.kind === "gap" ? "Missing here" : undefined}
    className={part.kind === "wrong" ? "ml-diff-wrong" : part.kind === "corrected" ? "ml-diff-right"
      : part.kind === "gap" ? "ml-diff-gap" : undefined}>{part.text}</span>)}</>;
}

function MistakeDisplay({ parts, chinese }: { parts: DifferencePart[]; chinese: boolean }) {
  if (!chinese) return <DiffLine parts={parts}/>;
  const lines: DifferencePart[][] = [[]];
  for (const part of parts) {
    part.text.split(/\r?\n/u).forEach((text, index) => {
      if (index > 0) lines.push([]);
      if (text) lines[lines.length - 1].push({ ...part, text });
    });
  }
  return <>{lines.map((line, index) => <span key={index}
    className={"ml-display-line" + (line.some((part) => /[\u3400-\u9FFF]/u.test(part.text)) ? " is-han" : " is-pinyin")}>
    <DiffLine parts={line}/>
  </span>)}</>;
}

function ruleParts(title: string) {
  const match = title.trim().match(/^(.+?)\s+[–—]\s+(.+)$/u);
  return { rule: (match?.[1] ?? title).trim(), detail: match?.[2]?.trim() ?? "" };
}

/** Exact pair, within a subject. Matching only the correction merges unrelated errors. */
function findRepeatedMistake(entries: KnowledgeEntry[], topics: ReturnType<typeof useWorkspace>["topicById"],
  topicId: string, attempt: string, correction: string) {
  const subject = topics.get(topicId)?.subject_id;
  if (!subject) return undefined;
  const wrong = comparableCorrection(attempt), right = comparableCorrection(correction);
  return entries.find((entry) => entry.kind === "mistake"
    && topics.get(entry.topic_id)?.subject_id === subject
    && comparableCorrection(entry.attempt) === wrong
    && comparableCorrection(entry.correction) === right);
}

function isNotFiled(entry: KnowledgeEntry, topicById: ReturnType<typeof useWorkspace>["topicById"],
  subjectById: ReturnType<typeof useWorkspace>["subjectById"]) {
  const topic = topicById.get(entry.topic_id);
  return !topic || topic.name.trim().toLowerCase() === "inbox"
    || subjectById.get(topic.subject_id)?.name.trim().toLowerCase() === "unsorted";
}


type CardStatus = "missed" | "fresh" | "recalled";
type SortKind = "newest" | "most" | "fresh" | "oldest";
type MistakeCardItem = {
  id: string; source: "logged" | "study"; subject: string; subjectKey: string;
  topic: string; topicKey: string; date: string; misses: number; status: CardStatus;
  pinned: boolean; repeated: number; entry?: KnowledgeEntry; study?: StudyMistake;
};
const normalise = (value: string) => value.trim().toLocaleLowerCase();
const SHOW_OPTIONS = [
  { value: "all", label: "Any status" }, { value: "missed", label: "Missed last time" },
  { value: "fresh", label: "Not practised yet" }, { value: "recalled", label: "Recalled" },
];
const SORT_OPTIONS = [
  { value: "newest", label: "Newest first" }, { value: "most", label: "Most missed" },
  { value: "fresh", label: "Not practised first" }, { value: "oldest", label: "Oldest first" },
];

/** A compact keyboard-accessible dropdown; closes on Escape and outside clicks. */
function CardFilter({ label, value, options, onChange }: {
  label: string; value: string; options: Array<{ value: string; label: string; count?: number }>;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  const current = options.find((option) => option.value === value)?.label ?? options[0]?.label ?? "All";
  return <div className="hc-dropdown" ref={ref}>
    <button type="button" className={"hc-filter" + (value !== options[0]?.value ? " is-set" : "")}
      aria-label={label + ": " + current} aria-haspopup="menu" aria-expanded={open}
      onClick={() => setOpen((shown) => !shown)}
      onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}>
      <span className="hc-filter-label">{label}:</span><strong title={current}>{current}</strong><ChevronDown size={13}/>
    </button>
    {open ? <div role="menu" aria-label={label} className="hc-menu" onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); ref.current?.querySelector("button")?.focus(); }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
      }
    }}>
      {options.map((option) => <button type="button" role="menuitemradio" key={option.value}
        aria-checked={value === option.value} onClick={() => { onChange(option.value); setOpen(false); }}>
        <span className="hc-menu-check">{value === option.value ? "✓" : ""}</span>{option.label}
        {option.count !== undefined ? <small>{option.count}</small> : null}
      </button>)}
    </div> : null}
  </div>;
}

type MistakeItemProps = {
  item: MistakeCardItem; selecting: boolean; selected: boolean; highlighted: boolean;
  onSelect: () => void; onEdit: () => void; onPractise: () => void;
  onReview: () => void; onLog: () => void;
};

function mistakeContent(item: MistakeCardItem) {
  const entry = item.entry;
  const card = item.study;
  const idea = Boolean(entry && isIdeaStyle(entry));
  const diff = entry && !idea ? mistakeDifference(entry.attempt, entry.correction) : null;
  const chinese = Boolean(entry && /[\u3400-\u9FFF]/u.test(entry.attempt + entry.correction));
  const rule = entry?.title ? ruleParts(entry.title).rule : "";
  const statusText = item.status === "missed" ? "Missed last time" :
    item.status === "recalled" ? "Recalled" : "Not practised yet";
  const context = <>
    <span className="hc-subject" data-subject={item.subjectKey}>{item.subject}</span>
    <span className="hc-card-place">{item.topic}{rule ? " · " + rule : ""}</span>
  </>;
  const attempt = entry ? entry.attempt.trim() ? diff ? <MistakeDisplay parts={diff.before} chinese={chinese}/> : entry.attempt
    : "Not recorded" : card?.title;
  const correction = entry ? entry.correction.trim() ? diff ? <MistakeDisplay parts={diff.after} chinese={chinese}/> : entry.correction
    : <span className="hc-missing">Correction needed</span> : card?.reference || "No answer recorded";
  const status = entry ? <span className={"hc-status is-" + item.status}>
    <i/>{statusText}{item.repeated ? " · Made again " + item.repeated + "×" : ""}{item.pinned ? " · Pinned" : ""}
  </span> : <span className="hc-status is-study"><Copy size={12}/> Missed {item.misses}× in Review</span>;
  const explanation = entry?.explanation ? <RichText text={entry.explanation} className="hc-explanation is-compact"/>
    : card ? <div className="hc-explanation">
      {card.attempt ? <span className="hc-wrong">You wrote {card.attempt}. </span> : null}
      {card.direction}{card.explanation ? " · " + card.explanation : ""}
    </div> : null;
  const hasCorrection = Boolean(entry ? entry.correction.trim() : card?.reference.trim());
  return { idea, context, attempt, correction, hasCorrection, status, explanation };
}

function MistakeSideLabel({ tone, children }: { tone?: "mistake" | "correction"; children: ReactNode }) {
  return <span className="hc-side-label" data-tone={tone}>
    {tone === "mistake" ? <X size={13} aria-hidden="true"/> : tone === "correction" ? <Check size={13} aria-hidden="true"/> : null}
    {children}
  </span>;
}

function MistakeSide({ label, tone, idea, children }: {
  label: string; tone?: "mistake" | "correction"; idea?: boolean; children: ReactNode;
}) {
  return <div className="hc-side" data-tone={tone}>
    <MistakeSideLabel tone={tone}>{label}</MistakeSideLabel>
    <div className={"hc-main" + (idea ? " is-idea" : "")}>{children}</div>
  </div>;
}

function MistakeActions({ item, onEdit, onPractise, onReview, onLog }: MistakeItemProps) {
  if (item.entry) return <>
    {item.entry.correction.trim() ? <>
      <button type="button" onClick={onPractise}>Practise</button>
      <button type="button" className="is-quiet" onClick={onEdit}>Edit</button>
    </> : <button type="button" onClick={onEdit}>Add correction</button>}
  </>;
  return <>
    <button type="button" onClick={onReview}>Review this card</button>
    <button type="button" className="is-quiet" onClick={onLog}>Add to my log</button>
  </>;
}

function FlippingCard(props: MistakeItemProps) {
  const { item, selecting, selected, highlighted, onSelect } = props;
  const [flipped, setFlipped] = useState(false);
  const { entry, study: card } = item;
  const { idea, context, attempt, correction, hasCorrection, status, explanation } = mistakeContent(item);
  const showingAnswer = flipped && !selecting;
  const toggle = () => selecting && entry ? onSelect() : setFlipped((value) => !value);
  const press = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); }
  };
  return <article className={"hc-card" + (showingAnswer ? " is-flipped" : "") +
    (card ? " is-study" : "") + (selected ? " is-selected" : "") + (highlighted ? " is-highlighted" : "")}
    role="button" tabIndex={0} aria-pressed={selecting ? selected : flipped}
    aria-label={(selecting ? "Select " : flipped ? "Hide answer for " : "Show answer for ") + (entry?.attempt ?? card?.title ?? "mistake")}
    data-mistake={entry?.id} onClick={(event) => {
      if ((event.target as HTMLElement).closest("button, input, a")) return;
      toggle();
    }} onKeyDown={press}>
    <div className="hc-face hc-front">
      <div className="hc-card-top">{context}</div>
      <MistakeSide label={entry ? "Mistake" : "Prompt"} tone={entry ? "mistake" : undefined} idea={idea}>{attempt}</MistakeSide>
      <div className="hc-card-foot">
        {status}
        {selecting && entry
          ? <span aria-hidden="true" className="hc-select-mark">{selected ? "✓" : "○"}</span>
          : <span className="hc-hint">{card ? "Show answer" : "Show correction"} <ChevronRight size={13}/></span>}
      </div>
    </div>
    <div className="hc-face hc-back">
      <div className="hc-card-top">{context}</div>
      <MistakeSide label={entry ? "Correction" : "Answer"}
        tone={hasCorrection ? "correction" : undefined} idea={idea}>{correction}</MistakeSide>
      {explanation}
      <div className="hc-card-actions">
        <MistakeActions {...props}/>
        <span className="hc-hint">{card ? "Show prompt" : "Show mistake"} <ChevronRight size={13}/></span>
      </div>
    </div>
  </article>;
}

function MistakeListRow(props: MistakeItemProps) {
  const { item, selecting, selected, highlighted, onSelect } = props;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const { idea, context, attempt, correction, hasCorrection, status, explanation } = mistakeContent(item);
  const date = formatDay(item.date);
  return <article className={"hc-row" + (selected ? " is-selected" : "") + (highlighted ? " is-highlighted" : "")}
    data-mistake={item.entry?.id}>
    <div className="hc-row-head">
      {selecting && item.entry ? <input type="checkbox" checked={selected} onChange={onSelect}
        aria-label={"Select " + (item.entry.attempt || item.entry.correction || "mistake")}/> : null}
      <div className="hc-card-top">{context}</div>
      {date ? <time dateTime={item.date} title={item.entry ? "Logged date" : "Last missed"}>{date}</time> : null}
    </div>
    <div className="hc-row-pair">
      <MistakeSide label={item.entry ? "Mistake" : "Prompt"} tone={item.entry ? "mistake" : undefined} idea={idea}>{attempt}</MistakeSide>
      <ArrowRight className="hc-row-arrow" size={15} aria-hidden="true"/>
      <MistakeSide label={item.entry ? "Correction" : "Answer"}
        tone={hasCorrection ? "correction" : undefined} idea={idea}>{correction}</MistakeSide>
    </div>
    <div className="hc-row-foot">
      {status}
      {!selecting ? <div className="hc-row-actions">
        {explanation ? <button type="button" className="is-quiet" aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((open) => !open)}>{item.entry ? "Why" : "Review details"}</button> : null}
        <MistakeActions {...props}/>
      </div> : null}
    </div>
    {detailsOpen && !selecting ? <div className="hc-row-explanation">{explanation}</div> : null}
  </article>;
}

function AddMistakeTile({ initialTopicId, prefill, onCancel, onSaved }: {
  initialTopicId: string; prefill: { attempt: string; correction: string; explanation: string } | null;
  onCancel: () => void; onSaved: (id: string) => void;
}) {
  const workspace = useWorkspace();
  const [topicId, setTopicId] = useState(initialTopicId);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [attempt, setAttempt] = useState(prefill?.attempt ?? "");
  const [correction, setCorrection] = useState(prefill?.correction ?? "");
  const [explanation, setExplanation] = useState(prefill?.explanation ?? "");
  const [duplicate, setDuplicate] = useState<KnowledgeEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const clear = () => { setAttempt(""); setCorrection(""); setExplanation(""); setDuplicate(null); input.current?.focus(); };
  async function save(forceSeparate = false) {
    if (!attempt.trim() || busy) return;
    if (!topicId || !workspace.topicById.has(topicId)) { setPickerOpen(true); setError("Choose a subject and topic."); return; }
    const fixed = correction.trim() === attempt.trim() ? "" : correction.trim();
    if (!forceSeparate) {
      const repeated = findRepeatedMistake(workspace.snapshot.entries, workspace.topicById, topicId, attempt, fixed);
      if (repeated) { setDuplicate(repeated); return; }
    }
    setBusy(true); setError(""); setDuplicate(null);
    try {
      const saved = await workspace.addEntry({ kind: "mistake", topicId, attempt: attempt.trim(),
        correction: fixed, explanation: explanation.trim() });
      onSaved(saved.id); clear();
    } catch (reason) { setError(friendlyError(reason)); } finally { setBusy(false); }
  }
  async function madeAgain() {
    if (!duplicate || busy) return;
    setBusy(true);
    try { await workspace.recordRepeated(duplicate.id); onSaved(duplicate.id);
      workspace.toast("Recorded as made again."); clear();
    } catch (reason) { setError(friendlyError(reason)); } finally { setBusy(false); }
  }
  return <div className="hc-addform" id="hc-add-mistake">
    <form onSubmit={(event) => { event.preventDefault(); void save(); }}
      onKeyDown={(event) => { if (event.key === "Escape" && !pickerOpen) { event.preventDefault(); onCancel(); } }}>
      <label className="hc-capture-field">
        <MistakeSideLabel tone="mistake">Mistake</MistakeSideLabel>
        <textarea ref={input} rows={2} maxLength={5000} placeholder="What you wrote or said"
          value={attempt} onChange={(event) => { setAttempt(event.target.value); setDuplicate(null); }}/>
      </label>
      <div>
        <label className="hc-capture-field">
          <MistakeSideLabel tone="correction">Correction</MistakeSideLabel>
          <textarea rows={2} maxLength={5000} placeholder="The correct version"
            value={correction} onChange={(event) => { setCorrection(event.target.value); setDuplicate(null); }}/>
        </label>
        {attempt.trim() && !correction.trim() ? <button type="button" className="nb-link-button hc-copy-attempt"
          onClick={() => { setCorrection(attempt); setDuplicate(null); }}>Copy mistake to edit</button> : null}
      </div>
      <label className="hc-capture-field">
        <MistakeSideLabel>Why <small>optional</small></MistakeSideLabel>
        <textarea rows={2} maxLength={5000} placeholder="A short rule or reminder"
          value={explanation} onChange={(event) => setExplanation(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
              event.preventDefault(); void save();
            }
          }}/>
      </label>
      <button type="button" className="hc-destination" onClick={() => setPickerOpen(true)}>
        Saved to {topicId ? workspace.pathLabel(topicId) : "Choose a topic"} <ChevronDown size={12}/>
      </button>
      {error ? <p className="ws-field-error" role="alert">{error}</p> : null}
      {duplicate ? <div className="hc-duplicate" role="status">
        You logged this before.
        <button type="button" disabled={busy} onClick={() => void madeAgain()}>Made again</button>
        <button type="button" disabled={busy} onClick={() => void save(true)}>Keep separately</button>
      </div> : null}
      <div className="hc-add-actions"><button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="hc-primary" disabled={busy || !attempt.trim()}>{busy ? "Saving…" : "Save mistake"}</button></div>
    </form>
    {topicId ? <MistakeBulkAdd topicId={topicId}/> : null}
    {pickerOpen ? <Portal><div className="ws-dialog-backdrop" role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) setPickerOpen(false); }}>
      <TopicPicker value={topicId || null} onClose={() => setPickerOpen(false)}
        onChange={(id) => { setTopicId(id); setError(""); setPickerOpen(false); }}/>
    </div></Portal> : null}
  </div>;
}

export function MistakeLog() {
  const workspace = useWorkspace();
  const { snapshot, focusMistake, clearFocusMistake } = workspace;
  const study = useStudyMistakes();
  const stored = workspace.memory.mistakes;
  const layout = stored.layout;
  const MistakeItem = layout === "list" ? MistakeListRow : FlippingCard;
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(stored.subjectId);
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(stored.topicId);
  const [status, setStatus] = useState<CardStatus | "all">(stored.status ?? "all");
  const [sort, setSort] = useState<SortKind>(stored.sort ?? "newest");
  const [showStudy, setShowStudy] = useState(Boolean(stored.study));
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [prefill, setPrefill] = useState<{ attempt: string; correction: string; explanation: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [session, setSession] = useState<string[] | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkPicker, setBulkPicker] = useState(false);
  const [bulkRule, setBulkRule] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const mistakes = useMemo(() => snapshot.entries.filter((entry) => entry.kind === "mistake"), [snapshot.entries]);
  const waitingInCaptures = useMemo(() => snapshot.entries.filter((entry) => quickQueueKind(entry) === "mistake").length, [snapshot.entries]);
  const practiceStatus = useMemo(() => {
    const map = new Map<string, { last: { outcome: string; created_at: string } | null; repeated: number; missed: number }>();
    for (const event of snapshot.practice) {
      const row = map.get(event.record_id) ?? { last: null, repeated: 0, missed: 0 };
      if (event.source === "repeated") row.repeated++;
      else {
        if (event.outcome === "incorrect") row.missed++;
        if (!row.last || event.created_at > row.last.created_at) row.last = event;
      }
      map.set(event.record_id, row);
    }
    return map;
  }, [snapshot.practice]);
  const allItems = useMemo((): MistakeCardItem[] => {
    const own = mistakes.map((entry): MistakeCardItem => {
      const topic = workspace.topicById.get(entry.topic_id);
      const subject = topic ? workspace.subjectById.get(topic.subject_id) : undefined;
      const name = subject?.name ?? "Unsorted";
      const state = practiceStatus.get(entry.id);
      return { id: "log:" + entry.id, source: "logged", subject: name, subjectKey: normalise(name),
        topic: isNotFiled(entry, workspace.topicById, workspace.subjectById)
          ? "Not filed" : topic?.name ?? "Not filed",
        topicKey: topic?.id ?? "__not-filed__",
        date: entry.created_at, misses: (state?.missed ?? 0) + (state?.repeated ?? 0),
        status: state?.last?.outcome === "incorrect" ? "missed" : state?.last ? "recalled" : "fresh",
        pinned: Boolean(entry.pinned), repeated: state?.repeated ?? 0, entry };
    });
    const linked = study.items.map((item): MistakeCardItem => ({
      id: "study:" + item.cardId, source: "study", subject: item.subject, subjectKey: normalise(item.subject),
      topic: item.topic, topicKey: normalise(item.topic),
      date: item.lastWrongAt, misses: item.missCount, status: "missed", pinned: false, repeated: 0, study: item,
    }));
    return [...own, ...linked];
  }, [mistakes, practiceStatus, workspace.topicById, workspace.subjectById, study.items]);
  const base = allItems.filter((item) => item.source === (showStudy ? "study" : "logged"));
  // Previously saved Notebook UUIDs continue to resolve after the chips adopt shared subject-name keys.
  const subjectKey = selectedSubjectId ? normalise(workspace.subjectById.get(selectedSubjectId)?.name ?? selectedSubjectId) : null;
  const bySubject = subjectKey ? base.filter((item) => item.subjectKey === subjectKey) : base;
  const legacyTopics = !showStudy && selectedTopicId && !workspace.topicById.has(selectedTopicId)
    ? [...workspace.topicById.values()].filter((topic) => normalise(topic.name) === normalise(selectedTopicId)
      && (!subjectKey || normalise(workspace.subjectById.get(topic.subject_id)?.name ?? "") === subjectKey)) : [];
  const topicKey = !selectedTopicId ? null : showStudy ? normalise(selectedTopicId)
    : workspace.topicById.has(selectedTopicId) || selectedTopicId === "__not-filed__" ? selectedTopicId
    : legacyTopics.length === 1 ? legacyTopics[0].id : null;
  const topicTree = !showStudy && topicKey && workspace.topicById.has(topicKey)
    ? new Set(workspace.subtreeIds(topicKey)) : null;
  const inTopic = (item: MistakeCardItem) => topicTree
    ? Boolean(item.entry && topicTree.has(item.entry.topic_id))
    : !topicKey || (!showStudy && topicKey === "__not-filed__"
      ? Boolean(item.entry && isNotFiled(item.entry, workspace.topicById, workspace.subjectById))
      : item.topicKey === topicKey);
  const subjectMap = new Map<string, { value: string; label: string; count: number }>();
  for (const item of base) {
    const existing = subjectMap.get(item.subjectKey);
    if (existing) existing.count++;
    else subjectMap.set(item.subjectKey, { value: item.subjectKey, label: item.subject, count: 1 });
  }
  const subjects = [...subjectMap.values()].sort((a, b) => a.label.localeCompare(b.label));
  const topicMap = new Map<string, { value: string; label: string; count: number }>();
  for (const item of bySubject) {
    const found = topicMap.get(item.topicKey);
    if (found) found.count++;
    else topicMap.set(item.topicKey, { value: item.topicKey, label: item.source === "logged" && item.entry && workspace.topicById.has(item.entry.topic_id)
      ? workspace.pathLabel(item.entry.topic_id) : item.topic, count: 1 });
  }
  if (!showStudy) {
    // Include ancestor topics as options and count the same subtree that filtering uses.
    for (const item of bySubject) if (item.entry) {
      for (const topic of workspace.topicPath(item.entry.topic_id).chain) {
        if (!topicMap.has(topic.id)) topicMap.set(topic.id, { value: topic.id, label: workspace.pathLabel(topic.id), count: 0 });
      }
    }
    for (const option of topicMap.values()) {
      if (!workspace.topicById.has(option.value)) continue;
      const subtree = new Set(workspace.subtreeIds(option.value));
      option.count = bySubject.filter((item) => item.entry && subtree.has(item.entry.topic_id)).length;
    }
  }
  const topics = [...topicMap.values()].sort((a, b) => a.label.localeCompare(b.label));
  if (topicKey && !topics.some((topic) => topic.value === topicKey)) {
    const label = !showStudy && workspace.topicById.has(topicKey) ? workspace.pathLabel(topicKey) : undefined;
    topics.unshift({ value: topicKey, label: label ?? (topicKey === "__not-filed__" ? "Not filed" : topicKey), count: bySubject.filter(inTopic).length });
  }
  const searchTerm = normalise(search);
  const filtered = bySubject.filter((item) => {
    if (!inTopic(item)) return false;
    if (!showStudy && status !== "all" && item.status !== status) return false;
    const values = item.entry ? [item.entry.attempt, item.entry.correction, item.entry.explanation, item.entry.title]
      : [item.study?.title, item.study?.reference, item.study?.attempt, item.study?.explanation, item.study?.direction];
    return !searchTerm || [...values, item.topic, item.subject].some((text) => normalise(text ?? "").includes(searchTerm));
  }).sort((a, b) => Number(b.pinned) - Number(a.pinned) ||
    (sort === "most" ? b.misses - a.misses : sort === "fresh" ? Number(b.status === "fresh") - Number(a.status === "fresh") :
      sort === "oldest" ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)) ||
    b.date.localeCompare(a.date));
  const visibleLogged = filtered.filter((item) => item.entry?.correction.trim()).map((item) => item.entry!);
  const activeFilters = Boolean(subjectKey || topicKey || searchTerm || (!showStudy && status !== "all"));
  function remember(patch: Partial<typeof stored>) {
    workspace.updateMemory((current) => ({ ...current, mistakes: { ...current.mistakes, ...patch } }));
  }
  function chooseSubject(key: string | null) {
    setSelectedSubjectId(key); setSelectedTopicId(null); setSelectedIds([]);
    remember({ subjectId: key, topicId: null });
  }
  function chooseTopic(key: string | null) { setSelectedTopicId(key); remember({ topicId: key }); }
  function chooseStatus(next: CardStatus | "all") { setStatus(next); remember({ status: next }); }
  function chooseSort(next: SortKind) { setSort(next); remember({ sort: next }); }
  function switchStudy() {
    const next = !showStudy; setShowStudy(next); setSelectedTopicId(null); setStatus("all");
    setSelectedIds([]); setSelecting(false); setAdding(false); setEditingId(null);
    const nextSort = next && sort === "fresh" ? "newest" : sort;
    setSort(nextSort);
    remember({ study: next, topicId: null, status: "all", sort: nextSort });
    listRef.current?.scrollIntoView({ block: "start" });
  }
  function clearFilters() {
    setSelectedSubjectId(null); setSelectedTopicId(null); setSearch(""); setStatus("all");
    remember({ subjectId: null, topicId: null, status: "all" });
  }
  function openAddMistake() {
    setAdding(true); setPrefill(null); setEditingId(null);
  }
  function closeAddMistake() {
    setAdding(false); setPrefill(null); setDraftTopicId("");
  }
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing || target?.closest("input, textarea, select, [contenteditable]")) return;
      if (document.querySelector('[aria-modal="true"], .ws-dialog-backdrop, .qc-panel')) return;
      if (event.key === "/") { event.preventDefault(); event.stopPropagation(); searchRef.current?.focus(); }
      if (!showStudy && workspace.writable && event.key.toLowerCase() === "n") {
        event.preventDefault(); openAddMistake();
      }
    };
    document.addEventListener("keydown", keys); return () => document.removeEventListener("keydown", keys);
  }, [showStudy, workspace.writable]);
  useEffect(() => {
    if (!focusMistake) return;
    clearFocusMistake();
    if (focusMistake.practise) { setSession(focusMistake.ids?.length ? focusMistake.ids : [focusMistake.id]); return; }
    const entry = mistakes.find((item) => item.id === focusMistake.id);
    if (!entry) return;
    const topic = workspace.topicById.get(entry.topic_id);
    const subject = topic ? workspace.subjectById.get(topic.subject_id) : undefined;
    setShowStudy(false); setSelectedSubjectId(subject ? normalise(subject.name) : null);
    setSelectedTopicId(null); setStatus("all"); setHighlightId(entry.id);
    remember({ study: false, subjectId: subject ? normalise(subject.name) : null, topicId: null, status: "all" });
  }, [focusMistake, clearFocusMistake, mistakes, workspace.topicById, workspace.subjectById]);
  useEffect(() => {
    if (!highlightId) return;
    const scroll = window.setTimeout(() => listRef.current?.querySelector<HTMLElement>('[data-mistake="' + highlightId + '"]')
      ?.scrollIntoView({ block: "center", behavior: "smooth" }), 80);
    const clear = window.setTimeout(() => setHighlightId(null), 2500);
    return () => { window.clearTimeout(scroll); window.clearTimeout(clear); };
  }, [highlightId]);

  function startPractice(entries: KnowledgeEntry[]) {
    const eligible = entries.filter((entry) => entry.correction.trim());
    eligible.sort((a, b) => Number(practiceStatus.get(a.id)?.last?.outcome !== "incorrect") -
      Number(practiceStatus.get(b.id)?.last?.outcome !== "incorrect"));
    if (eligible.length) setSession(eligible.map((entry) => entry.id));
  }
  async function reviewStudy(items: MistakeCardItem[]) {
    const ordered = new Map<string, string[]>();
    for (const item of items) {
      if (!item.study) continue;
      const ids = ordered.get(item.study.packId) ?? [];
      if (!ids.includes(item.study.cardId)) ids.push(item.study.cardId);
      ordered.set(item.study.packId, ids);
    }
    const entries = [...ordered].map(([packId, cardIds]) => ({ packId, cardIds }));
    if (!entries.length) return;
    try {
      const reviewRouteToken = createReviewRoute(entries);
      await openCosmosWindow({ mode: "review", packId: entries[0].packId,
        source: "all", order: "weakest", count: "all",
        cardIds: entries[0].cardIds, reviewRouteToken });
      study.reload();
    } catch (reason) { workspace.toast(friendlyError(reason), { tone: "error" }); }
  }
  function logStudy(card: StudyMistake) {
    const notebookSubject = snapshot.subjects.find((subject) => normalise(subject.name) === normalise(card.subject));
    const latest = mistakes.find((entry) => notebookSubject &&
      workspace.topicById.get(entry.topic_id)?.subject_id === notebookSubject.id);
    const fallback = snapshot.topics.find((topic) => topic.subject_id === notebookSubject?.id);
    setSelectedSubjectId(notebookSubject ? normalise(notebookSubject.name) : null);
    setSelectedTopicId(null); setShowStudy(false); setAdding(true); setEditingId(null);
    setPrefill({ attempt: card.attempt, correction: card.title + " = " + card.reference, explanation: card.explanation });
    remember({ study: false, subjectId: notebookSubject ? normalise(notebookSubject.name) : null, topicId: null });
    setDraftTopicId(latest?.topic_id ?? fallback?.id ?? "");
  }
  const [draftTopicId, setDraftTopicId] = useState<string>("");
  const selectedNotebookSubject = snapshot.subjects.find((subject) => normalise(subject.name) === subjectKey);
  const selectedNotebookTopic = !showStudy && topicKey ? workspace.topicById.get(topicKey) : undefined;
  const chosenDefaultTopic = draftTopicId || selectedNotebookTopic?.id ||
    (selectedTopicId && workspace.topicById.has(selectedTopicId) ? selectedTopicId : "") ||
    mistakes.find((entry) => !selectedNotebookSubject ||
      workspace.topicById.get(entry.topic_id)?.subject_id === selectedNotebookSubject.id)?.topic_id ||
    snapshot.topics.find((topic) => !selectedNotebookSubject || topic.subject_id === selectedNotebookSubject.id)?.id || "";

  async function moveSelected(topicId: string) {
    setBulkPicker(false);
    if (!selectedIds.length || bulkBusy) return;
    setBulkBusy(true);
    const oldLocations = selectedIds.map((id) => ({ id, topicId: workspace.entryById.get(id)?.topic_id ?? "" }));
    let moved = 0;
    try {
      for (const id of selectedIds) { await workspace.patchEntry(id, { topic_id: topicId }); moved++; }
      const restore = oldLocations.slice(0, moved);
      workspace.toast("Moved " + moved + " mistakes.", { action: { label: "Undo", run: () => {
        void Promise.all(restore.filter((row) => row.topicId).map((row) =>
          workspace.patchEntry(row.id, { topic_id: row.topicId }))).catch((reason) =>
          workspace.toast(friendlyError(reason), { tone: "error" }));
      } } });
      setSelectedIds([]); setSelecting(false);
    } catch (reason) {
      workspace.toast("Moved " + moved + " before an error: " + friendlyError(reason), { tone: "error" });
      setSelectedIds((ids) => ids.slice(moved));
    } finally { setBulkBusy(false); }
  }
  async function applyRule() {
    if (!selectedIds.length || !bulkRule.trim() || bulkBusy) return;
    setBulkBusy(true);
    try {
      for (const id of selectedIds) {
        const entry = workspace.entryById.get(id);
        if (!entry) continue;
        const detail = ruleParts(entry.title).detail;
        await workspace.patchEntry(id, { title: bulkRule.trim() + (detail ? " – " + detail : "") });
      }
      setSelectedIds([]); setSelecting(false); setBulkRule(""); workspace.toast("Rule updated.");
    } catch (reason) { workspace.toast(friendlyError(reason), { tone: "error" }); }
    finally { setBulkBusy(false); }
  }
  async function deleteSelected() {
    if (!selectedIds.length || bulkBusy) return;
    setBulkBusy(true);
    try {
      const failed = await workspace.trashEntries(selectedIds);
      setSelectedIds(failed); if (!failed.length) setSelecting(false);
    } catch (reason) { workspace.toast(friendlyError(reason), { tone: "error" }); }
    finally { setBulkBusy(false); }
  }

  return <div className="ml-page hc-page" ref={listRef}>
    <header className="hc-head">
      <div><h1>Mistake Log</h1>
        {!showStudy ? <p className="hc-routine">Log the mistake. Recall the correction. Try it again another day.</p> : null}
        {waitingInCaptures ? <button type="button" className="hc-captures-link" onClick={() => workspace.goTo("queue")}>
          {waitingInCaptures} waiting in Captures</button> : null}</div>
      <div className="hc-head-actions">
        {!showStudy && workspace.writable && !selecting ? <button type="button" className="hc-add-button"
          aria-expanded={adding} aria-controls={adding ? "hc-add-mistake" : undefined}
          onClick={adding ? closeAddMistake : openAddMistake}>
          <Plus size={16}/> Add a mistake</button> : null}
        {!showStudy ? <button type="button" className="hc-primary" disabled={!visibleLogged.length}
          onClick={() => startPractice(visibleLogged)}><Play size={14} fill="currentColor"/> Practise {visibleLogged.length}</button> : null}
      </div>
    </header>
    <div className="hc-views" role="group" aria-label="Mistake source">
      <button type="button" aria-pressed={!showStudy} onClick={() => { if (showStudy) switchStudy(); }}>
        Logged mistakes <span>{mistakes.length}</span></button>
      <button type="button" aria-pressed={showStudy} onClick={() => { if (!showStudy) switchStudy(); }}>
        From Study <span>{study.items.length}</span></button>
    </div>
    {showStudy ? <div className="hc-study-banner">
      <div className="hc-study-icon"><Copy size={19}/></div>
      <div><strong>Cards to work on from Study</strong>
        <p>Flashcards you missed twice or more in Review. They leave this list once you get them right again.</p></div>
      <div className="hc-banner-actions"><button type="button" className="hc-primary" disabled={!filtered.length}
        onClick={() => void reviewStudy(filtered)}>Review these {filtered.length} in Study</button>
        <button type="button" onClick={switchStudy}>Back to my mistakes</button></div>
    </div> : null}
    {study.error ? <p className="hc-study-error" role="status">Cards from Study could not be loaded. {study.error}</p> : null}
    <div className="hc-filters">
      <div className="hc-subject-filters" role="group" aria-label="Subjects">
        <button type="button" aria-pressed={!subjectKey} className={"hc-chip" + (!subjectKey ? " is-on" : "")}
          onClick={() => chooseSubject(null)}>All <small>{base.length}</small></button>
        {subjects.map((subject) => <button type="button" key={subject.value} aria-pressed={subjectKey === subject.value}
          className={"hc-chip" + (subjectKey === subject.value ? " is-on" : "")}
          onClick={() => chooseSubject(subject.value)}>{subject.label} <small>{subject.count}</small></button>)}
      </div>
      <div className="hc-filter-controls">
        <label className="hc-search"><Search size={15} aria-hidden="true"/>
          <input ref={searchRef} type="search" value={search} aria-label="Search mistakes" placeholder="Search mistakes"
            onChange={(event) => setSearch(event.target.value)}/></label>
        <CardFilter label="Topic" value={topicKey ?? ""} options={[
          { value: "", label: "All topics" }, ...topics,
        ]} onChange={(key) => chooseTopic(key || null)}/>
        {!showStudy ? <CardFilter label="Status" value={status} options={SHOW_OPTIONS}
          onChange={(key) => chooseStatus(key as CardStatus | "all")}/> : null}
        <CardFilter label="Sort" value={sort}
          options={showStudy ? SORT_OPTIONS.filter((option) => option.value !== "fresh") : SORT_OPTIONS}
          onChange={(key) => chooseSort(key as SortKind)}/>
      </div>
    </div>
    <div className="hc-count"><span>{activeFilters ? <>Showing <strong>{filtered.length}</strong> of {base.length}
      {" · "}<button type="button" onClick={clearFilters}>Clear filters</button></> : null}</span>
      <div className="hc-view-actions">
        {!showStudy && workspace.writable ? <button type="button" className="hc-select-toggle" aria-pressed={selecting}
          onClick={() => { setSelecting((value) => !value); setSelectedIds([]); }}>
          {selecting ? "Done selecting" : "Select mistakes"}</button> : null}
        <div className="hc-layout-switch" role="group" aria-label="Mistake layout">
          <button type="button" aria-pressed={layout === "cards"} onClick={() => remember({ layout: "cards" })}>
            <LayoutGrid size={14} aria-hidden="true"/> Cards</button>
          <button type="button" aria-pressed={layout === "list"} onClick={() => remember({ layout: "list" })}>
            <List size={15} aria-hidden="true"/> List</button>
        </div>
      </div>
    </div>
    {selecting && !showStudy ? <div className="ml-bulk-toolbar ml-bulk-expanded" role="group" aria-label="Selected mistakes">
      <span className="ws-muted">{selectedIds.length} selected</span>
      <button className="ws-button" type="button" disabled={bulkBusy}
        onClick={() => setSelectedIds(filtered.flatMap((item) => item.entry ? [item.entry.id] : []))}>Select all visible</button>
      <button className="ws-button" type="button" disabled={!selectedIds.length || bulkBusy}
        onClick={() => setBulkPicker(true)}>Move to…</button>
      <input type="text" maxLength={200} className="ml-bulk-rule-input" value={bulkRule}
        placeholder="Set rule…" aria-label="Set rule on selected mistakes" onChange={(event) => setBulkRule(event.target.value)}/>
      <button className="ws-button" type="button" disabled={!selectedIds.length || !bulkRule.trim() || bulkBusy}
        onClick={() => void applyRule()}>Apply rule</button>
      <button className="ws-button ml-bulk-delete" type="button" disabled={!selectedIds.length || bulkBusy}
        onClick={() => void deleteSelected()}>Move to Trash</button>
    </div> : null}
    {bulkPicker ? <Portal><div className="ws-dialog-backdrop" role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) setBulkPicker(false); }}>
      <TopicPicker value={selectedTopicId && workspace.topicById.has(selectedTopicId) ? selectedTopicId : null}
        onClose={() => setBulkPicker(false)} onChange={(id) => void moveSelected(id)}/>
    </div></Portal> : null}
    <div className="hc-grid" data-layout={layout}>
      {!showStudy && workspace.writable && !selecting && adding ? <AddMistakeTile key={"add:" + (prefill?.correction ?? "blank")}
        initialTopicId={chosenDefaultTopic} prefill={prefill}
        onCancel={closeAddMistake}
        onSaved={(id) => { setHighlightId(id); setPrefill(null); setDraftTopicId("");
          setSelectedSubjectId(null); setSelectedTopicId(null); setSearch(""); setStatus("all");
          remember({ subjectId: null, topicId: null, status: "all" }); }}/> : null}
      {filtered.map((item) => item.entry && editingId === item.entry.id
        ? <div className="hc-edit-row" key={item.id}><MistakeEditor entry={item.entry}
            onDone={() => setEditingId(null)}/></div>
        : <MistakeItem key={item.id} item={item} selecting={selecting} highlighted={highlightId === item.entry?.id}
          selected={Boolean(item.entry && selectedIds.includes(item.entry.id))}
          onSelect={() => { if (item.entry) setSelectedIds((ids) => ids.includes(item.entry!.id)
            ? ids.filter((id) => id !== item.entry!.id) : [...ids, item.entry!.id]); }}
          onEdit={() => { if (item.entry) { setEditingId(item.entry.id); setAdding(false); } }}
          onPractise={() => { if (item.entry) startPractice([item.entry]); }}
          onReview={() => void reviewStudy([item])}
          onLog={() => { if (item.study) logStudy(item.study); }}/>)}
      {!base.length && !study.loading ? <p className="hc-empty">{showStudy ?
        "Nothing to work on from Study right now." : "No mistakes yet. Write what you got wrong, and what's right."}</p>
        : !filtered.length ? <p className="hc-empty">Nothing matches these filters.
          <button type="button" onClick={clearFilters}>Clear filters</button></p> : null}
    </div>
    {session ? <RecallSession ids={session} onClose={() => setSession(null)}/> : null}
  </div>;
}

function MistakeBulkAdd({ topicId }: { topicId: string }) {
  const workspace = useWorkspace();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rawLines = text.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  const lines = rawLines.map((raw) => ({ raw, result: parseCaptureLine(raw) }));
  const valid = lines.filter((item) => item.result.kind === "mistake" && item.result.attempt.trim()
    && item.result.attempt.length <= 5000 && item.result.correction.length <= 5000);
  const rejected = lines.length - valid.length;

  async function addAll() {
    if (busy || !valid.length || rejected || valid.length > 50) return;
    setBusy(true); setError("");
    let saved = 0, skipped = 0;
    const known = new Set(workspace.snapshot.entries.filter((entry) => entry.kind === "mistake"
      && workspace.topicById.get(entry.topic_id)?.subject_id === workspace.topicById.get(topicId)?.subject_id)
      .map((entry) => comparableCorrection(entry.attempt) + "\u0000" + comparableCorrection(entry.correction)));
    try {
      for (const item of valid) {
        const parsed = item.result;
        if (parsed.kind !== "mistake") continue;
        const key = comparableCorrection(parsed.attempt) + "\u0000" + comparableCorrection(parsed.correction);
        if (known.has(key)) { skipped++; continue; }
        await workspace.addEntry({ kind: "mistake", topicId, attempt: parsed.attempt,
          correction: parsed.correction, explanation: parsed.explanation });
        known.add(key); saved++;
      }
      setText(""); setOpen(false);
      workspace.toast("Added " + saved + " mistakes" + (skipped ? "; skipped " + skipped + " exact duplicates." : "."));
    } catch (reason) {
      // Keep the input on failure so the user can recover it; successful rows
      // will be skipped on the next attempt by exact-pair matching.
      setError("Saved " + saved + " before an error. Input retained. " + friendlyError(reason));
    } finally { setBusy(false); }
  }
  return <div className="ml-bulk-add">
    <button type="button" className="nb-link-button" onClick={() => setOpen((current) => !current)}>
      {open ? "Close bulk paste" : "Paste several"}
    </button>
    {open ? <div className="ml-bulk-panel">
      <label className="ws-field"><span>One correction per line: wrong → right // why</span>
        <textarea rows={5} value={text} placeholder={"Wrong sentence → Correct sentence // Explanation\nAnother error → Another correction"}
          onChange={(event) => { setText(event.target.value); setError(""); }} disabled={busy}/>
      </label>
      {rawLines.length ? <small>{valid.length} ready{rejected ? " · " + rejected + " invalid lines" : ""}
        {valid.length > 50 ? " · maximum 50 per batch" : ""} · German, Chinese and other subjects use the same format</small> : null}
      {error ? <p className="ws-field-error" role="alert">{error}</p> : null}
      <button type="button" className="ws-button is-primary" disabled={busy || !valid.length || Boolean(rejected) || valid.length > 50}
        onClick={() => void addAll()}>{busy ? "Adding…" : "Add " + valid.length + " mistakes"}</button>
    </div> : null}
  </div>;
}


function isIdeaStyle(entry: KnowledgeEntry): boolean {
  if (!entry.correction.trim()) return false;
  const original = entry.attempt.trim();
  const corrected = entry.correction.trim();
  // Short Hanzi sentences need character-level comparison, not a whitespace heuristic.
  if (/[\u3400-\u9fff]/u.test(original + corrected) && Math.max(original.length, corrected.length) < 120) return false;
  const a = original.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const b = corrected.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (a.length > 30 || b.length > 30) return true;
  const remaining = [...b];
  let common = 0;
  for (const token of a) {
    const index = remaining.indexOf(token);
    if (index >= 0) { common += 1; remaining.splice(index, 1); }
  }
  return Math.max(a.length, b.length) > 4 && common / Math.max(a.length, b.length) < 0.5;
}

function MistakeEditor({ entry, preferredSubjectId, preferredTopicId, onDone }: {
  entry?: KnowledgeEntry; preferredSubjectId?: string | null; preferredTopicId?: string | null; onDone: () => void;
}) {
  const workspace = useWorkspace();
  const [confirmElement, confirm] = useConfirm();
  const originalRule = ruleParts(entry?.title ?? "");
  const [topicId, setTopicId] = useState(entry?.topic_id ?? preferredTopicId ?? "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [attempt, setAttempt] = useState(entry?.attempt ?? "");
  const [correction, setCorrection] = useState(entry?.correction ?? "");
  const [rule, setRule] = useState(originalRule.rule);
  const [explanation, setExplanation] = useState(entry?.explanation ?? "");
  const [pinned, setPinned] = useState(Boolean(entry?.pinned));
  const explanationRef = useRef<RichEditorHandle>(null);
  const [notesOpen, setNotesOpen] = useState(Boolean(entry?.explanation));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (busy) return;
    if (!attempt.trim()) { setError("Write the mistake first. The correction can be added later."); return; }
    if (!topicId || !workspace.topicById.has(topicId)) {
      setError("Choose a topic. You can create one in the destination picker.");
      return;
    }
    setBusy(true); setError("");
    const title = rule.trim() + (rule.trim() && originalRule.detail ? " – " + originalRule.detail : "");
    try {
      if (entry) {
        await workspace.patchEntry(entry.id, {
          attempt: attempt.trim(), correction: correction.trim(), title,
          explanation: (explanationRef.current?.getMarkdown() ?? explanation).trim(),
          topic_id: topicId, pinned,
        });
      } else {
        await workspace.addEntry({
          kind: "mistake", topicId, title, attempt: attempt.trim(),
          correction: correction.trim(), explanation: (explanationRef.current?.getMarkdown() ?? explanation).trim(),
        });
      }
      onDone();
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!entry || busy) return;
    if (!await confirm({ title: "Delete this mistake?", body: "You can undo this deletion immediately afterwards.", confirmLabel: "Delete mistake", danger: true })) return;
    setBusy(true);
    try { await workspace.removeEntry(entry.id); onDone(); }
    catch (reason) { setError(friendlyError(reason)); setBusy(false); }
  }

  return <>{confirmElement}<form className="ml-simple-edit" onSubmit={(event) => { event.preventDefault(); void save(); }}
    onKeyDown={(event) => {
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      if (event.key === "Escape" && !pickerOpen) { event.preventDefault(); onDone(); }
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); void save(); }
    }}>
    <div className="ml-edit-head"><strong>{entry ? "Edit mistake" : "New mistake"}</strong>
      <button type="button" className="ws-icon-button" aria-label="Cancel editing" disabled={busy}
        onClick={onDone}><X size={16}/></button>
    </div>
    <label className="ws-field">
      <span>Mistake</span>
      <textarea autoFocus rows={2} maxLength={5000} value={attempt}
        placeholder="What did you get wrong?" onChange={(event) => setAttempt(event.target.value)}/>
    </label>
    <label className="ws-field">
      <span>Correction</span>
      <textarea rows={2} maxLength={5000} value={correction}
        placeholder="What is the correct version?" onChange={(event) => setCorrection(event.target.value)}/>
    </label>
    {attempt.trim().length > 0 && attempt.length < 240 && !correction.trim()
      ? <button type="button" className="nb-link-button ml-copy-mistake"
        onClick={() => setCorrection(attempt)}>Copy mistake to correction</button> : null}
    <div className="ml-edit-options">
      <label className="ws-field">
        <span>Rule <small>(optional)</small></span>
        <input type="text" maxLength={200} value={rule} placeholder="Adjektivendung, Compound interest…"
          onChange={(event) => setRule(event.target.value)}/>
      </label>
      <div className="ws-field">
        <span>Location</span>
        <button type="button" className="ws-button ml-destination" onClick={() => setPickerOpen(true)}>
          {topicId ? workspace.pathLabel(topicId) : preferredSubjectId
            ? "Choose topic in " + (workspace.subjectById.get(preferredSubjectId)?.name ?? "subject")
            : "Choose subject and topic"}
          <ChevronRight size={15}/>
        </button>
      </div>
    </div>
    {entry ? <label className="ml-pin-option"><input type="checkbox" checked={pinned}
      onChange={(event) => setPinned(event.target.checked)}/> Pin this mistake</label> : null}
    {pickerOpen ? <Portal><div className="ws-dialog-backdrop" role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) setPickerOpen(false); }}>
      <TopicPicker value={topicId || null} onClose={() => setPickerOpen(false)}
        onChange={(id) => { setTopicId(id); setPickerOpen(false); setError(""); }}/>
    </div></Portal> : null}
    <details className="ml-edit-notes" open={notesOpen} onToggle={(event) => setNotesOpen(event.currentTarget.open)}>
      <summary>Explanation &amp; examples <small>— optional</small></summary>
      <div className="ml-explanation-editor">
        <RichEditor ref={explanationRef} resetKey={entry?.id ?? "new-mistake"} value={explanation}
          ariaLabel="Formatted explanation" placeholder="Why was this wrong? Add a rule or short explanation."
          onChange={setExplanation} onSave={() => void save()} onDone={() => void save()} compactToolbar/>
      </div>
    </details>
    {error ? <p className="ws-field-error" role="alert">{error}</p> : null}
    <div className="ml-simple-edit-actions">
      {entry ? <button className="ws-button ml-delete-in-editor" type="button" disabled={busy}
        onClick={() => void remove()}><Trash2 size={14}/> Delete</button> : null}
      <button className="ws-button" type="button" disabled={busy} onClick={onDone}>Cancel</button>
      <button className="ws-button is-primary" type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save"}
      </button>
    </div>
  </form></>;
}

// ---------------------------------------------------------------------------
// Recall: produce the corrected form before seeing it, then grade yourself.
// ---------------------------------------------------------------------------
// Compare written answers without stripping the distinctions learners must master:
// German capitals/umlauts, Cyrillic й/и and Mandarin pinyin tones.

function RecallSession({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const workspace = useWorkspace();
  const [index, setIndex] = useState(0);
  const [roundLimit, setRoundLimit] = useState(10);
  const [answer, setAnswer] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [missed, setMissed] = useState(false);
  const [hint, setHint] = useState(false);
  const [results, setResults] = useState<Array<{ id: string; correct: boolean }>>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const comparisonRef = useRef<HTMLDivElement>(null);
  const queue = useMemo(() => ids.map((id) => workspace.entryById.get(id)).filter((entry): entry is KnowledgeEntry => Boolean(entry?.correction)), [ids, workspace.entryById]);
  const current = queue[index];
  const finished = index >= queue.length;
  const roundComplete = !finished && index >= roundLimit;

  useEffect(() => { if (!finished && !roundComplete) window.requestAnimationFrame(() => inputRef.current?.focus()); }, [finished, roundComplete, index]);
  useEffect(() => { if (revealed) comparisonRef.current?.focus(); }, [revealed]);

  const next = useCallback(() => {
    setIndex((value) => value + 1);
    setAnswer(""); setRevealed(false); setHint(false); setMissed(false);
  }, []);

  const grade = useCallback(async (correct: boolean, showBeforeNext = false) => {
    if (!current || busy) return;
    setBusy(true);
    try {
      if (workspace.writable) await workspace.practise(current.id, correct ? "correct" : "incorrect", answer);
      setResults((list) => [...list, { id: current.id, correct }]);
      if (showBeforeNext) { setMissed(true); setRevealed(true); }
      else next();
    } catch (error) { workspace.toast(friendlyError(error), { tone: "error" }); }
    finally { setBusy(false); }
  }, [answer, busy, current, next, workspace]);

  const ideaRecall = Boolean(current && isIdeaStyle(current));
  const exact = Boolean(current && answer.trim() && comparableCorrection(answer) === comparableCorrection(current.correction));
  const before = answer.trim() || current?.attempt || "";
  const comparison = current && revealed && !ideaRecall ? mistakeDifference(before, current.correction) : null;
  const chinese = Boolean(current && /[\u3400-\u9fff]/u.test(before + current.correction));

  return <Portal><div className="ws-dialog-backdrop" role="presentation">
    <div className="ws-dialog is-recall hc-recall" role="dialog" aria-modal="true" aria-labelledby="recall-title"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (event.key === "Escape") { event.preventDefault(); onClose(); }
        if (!finished && !roundComplete && (event.ctrlKey || event.metaKey) && event.key === "Enter") {
          event.preventDefault(); if (!revealed) setRevealed(true);
        }
        if (!finished && !roundComplete && revealed && !missed && !busy && !event.ctrlKey && !event.metaKey && !event.altKey
          && !(event.target as HTMLElement).closest(".hc-apply-rule")) {
          if (event.key === "1") { event.preventDefault(); void grade(false); }
          if (event.key === "2") { event.preventDefault(); void grade(true); }
        }
      }}>
      <div className="ws-dialog-head">
        <h2 id="recall-title"><GraduationCap size={17} /> Practise {queue.length > 1 && !finished ? <small>{index + 1} of {queue.length}</small> : null}</h2>
        <button type="button" className="ws-icon-button" aria-label="Close" onClick={onClose}><X size={16} /></button>
      </div>
      {finished || roundComplete ? <div className="recall-summary">
        <strong>{results.filter((result) => result.correct).length} of {results.length} recalled</strong>
        <p className="ws-muted">{finished ? "Try these again on another day." : index + " of " + queue.length + " practised so far."}</p>
        <div className="ws-dialog-actions">
          <button type="button" className="ws-button" autoFocus={finished} onClick={onClose}>Done</button>
          {!finished ? <button type="button" className="ws-button is-primary" autoFocus
            onClick={() => setRoundLimit((count) => count + 10)}>10 more</button> : null}
        </div>
      </div> : current ? <>
        <span className="hc-recall-context">{workspace.pathLabel(current.topic_id)}</span>
        {revealed ? <>
          <div className="hc-recall-comparison" tabIndex={-1} ref={comparisonRef} role="group" aria-label="Compare with correction">
            {before.trim() ? <MistakeSide label={answer.trim() ? "Your answer" : "Mistake"}
              tone={answer.trim() ? undefined : "mistake"} idea={ideaRecall}>
              {comparison ? <MistakeDisplay parts={comparison.before} chinese={chinese}/> : before}
            </MistakeSide> : null}
            <MistakeSide label="Correction" tone="correction" idea={ideaRecall}>
              {comparison ? <MistakeDisplay parts={comparison.after} chinese={chinese}/> : current.correction}
            </MistakeSide>
          </div>
          {answer.trim() ? <p className="hc-recall-feedback">{exact && !ideaRecall ? "You matched the correction." : "Compare your answer with the correction."}</p> : null}
        </> : <>
          {current.attempt.trim() ? <MistakeSide label="Mistake" tone="mistake" idea={ideaRecall}>
            <MistakeDisplay parts={[{ text: current.attempt, kind: "same" }]} chinese={chinese}/>
          </MistakeSide> : current.title ? <p className="hc-recall-feedback">{current.title}</p> : null}
          <label className="ws-field"><span>{ideaRecall ? "Explain the correction in your own words" : "Write the correction from memory"}</span>
            <textarea ref={inputRef} rows={2} value={answer} maxLength={5000} onChange={(event) => setAnswer(event.target.value)}
              placeholder={ideaRecall ? "Your explanation" : "Your correction"}/></label>
        </>}
        {current.explanation ? (hint || revealed ? <div className="hc-recall-why recall-hint"><span className="hc-side-label">Why</span>
          <RichText text={current.explanation} className="is-compact"/>
        </div> : <button type="button" className="nb-link-button hc-recall-hint" onClick={() => setHint(true)}>Show a hint</button>) : null}
        {revealed && !ideaRecall && current.attempt.trim() && (current.title.trim() || current.explanation.trim()) ? <details key={current.id} className="hc-apply-rule">
          <summary>Try it in a new sentence</summary>
          <label className="ws-field"><span>Write a sentence using the same rule.</span>
            <textarea rows={2} maxLength={5000} placeholder="Your new sentence"/></label>
        </details> : null}
        <div className="ws-dialog-actions">
          {!revealed ? <>
            <button type="button" className="ws-button" onClick={() => void grade(false, true)} disabled={busy}>Missed</button>
            <button type="button" className="ws-button is-primary" onClick={() => setRevealed(true)}>Check correction <Kbd>{MOD_KEY} ↵</Kbd></button>
          </> : missed ? <button type="button" className="ws-button is-primary" onClick={next}>Next</button> : <>
            <button type="button" className="ws-button" onClick={() => void grade(false)} disabled={busy}>Missed</button>
            <button type="button" className="ws-button is-primary" onClick={() => void grade(true)} disabled={busy}><Check size={15} /> Recalled</button>
          </>}
        </div>
      </> : <p className="ws-muted">These mistakes have no correction to recall yet.</p>}
    </div>
  </div></Portal>;
}
