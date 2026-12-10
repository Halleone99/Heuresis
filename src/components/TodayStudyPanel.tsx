import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, CircleAlert, Clock3, Flag, Layers3, Play, RotateCcw, Search, Shuffle, Sparkle, Star, TrendingUp, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { Collection, PackWithType } from "../lib/heuresis";
import type { LearnKind, ReviewOverview } from "../lib/reviewOverview";
import { loadStudyActivity, type StudyActivity } from "../lib/studyActivity";
import { LEARN_SETUP_MESSAGE } from "../lib/learnRounds";
import { readNewCardOrder, saveNewCardOrder, type NewCardOrder } from "../lib/sort";
import { SegmentedChoice } from "./SegmentedChoice";
import { dailyStudyRemaining, dailyStudyTargets, type DailyStudyLimits } from "../lib/dailyStudy";

type StudyMode = "new" | "learn" | "review";
type StatsView = "activity" | "today" | "quality";
type CountKey =
  | "ready" | "reviewCards" | "strongCards" | "reviewFirstTryLast7" | "reviewGradedLast7"
  | "movedToReviewLast7" | "returnedToLearnLast7" | "learnEnteredCohort" | "learnSucceededCohort"
  | "learnCards" | "learnDue" | "learnReady" | "learnExercisesToday" | "learnExercisesLast7"
  | "learnScoredLast7" | "learnCorrectLast7" | "reviewedToday" | "reverseTomorrow"
  | "newReady" | "newToday" | "newLast7" | "reviewsLast7"
  | "curveRecognise" | "curveRecall" | "curveExplain" | "curveApply" | "curveLongTerm" | "curveDueWeek" | "curveRecallPercent" | "curveMeasured";
type Props = {
  collections: Collection[];
  packs: PackWithType[];
  overview: ReviewOverview | null;
  selection: string;
  onSelectionChange: (value: string) => void;
  launchRequest?: { topicId: string; nonce: number } | null;
  dailyLimits: DailyStudyLimits;
  opening: boolean;
  error: string;
  onReview: (collectionIds: string[], topicId?: string) => void;
  /** cardIds narrows New to particular cards (tags chosen in the Start popup). */
  onStartNew: (packs: PackWithType[], count: number, order: NewCardOrder, cardIds?: string[]) => void;
  onResumeNew?: (packs: PackWithType[]) => void;
  onStartLearning: (packs: PackWithType[], scopeLabel: string, cardIds: string[]) => void;
  onStartReview: (count: number, scopedPacks: PackWithType[], cardIdsByPack?: Record<string, string[]>) => void;
  onRedFlags: () => void;
};
const MODE_KEY = "heuresis.study.mode.v1";
const RAIL_KEY = "heuresis.study.rail.v1";
type ReviewFlag = "favourite" | "important" | "missed" | "red";
const REVIEW_FLAGS: Array<{ id: ReviewFlag; label: string }> = [
  { id: "favourite", label: "Favourite" }, { id: "important", label: "Important" },
  { id: "missed", label: "Frequently missed" }, { id: "red", label: "Red flags" },
];
const LEARN_KINDS: Array<{ id: LearnKind; label: string }> = [
  { id: "first", label: "First time" }, { id: "learn", label: "Learn" }, { id: "relearn", label: "Relearn" },
];
const TAG_PREVIEW = 18;
function storedRail(): boolean {
  try { return localStorage.getItem(RAIL_KEY) !== "closed"; } catch { return true; }
}

/** Horizontal pill row: arrows only where there is more, mouse drag, wheel scrolls sideways. */
function useSlider(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const drag = useRef<{ x: number; start: number; id: number; moved: boolean } | null>(null);
  const update = () => {
    const el = ref.current;
    if (!el) return;
    const next = { left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 };
    setEdges((current) => current.left === next.left && current.right === next.right ? current : next);
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    const wheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && el.scrollWidth > el.clientWidth) { el.scrollLeft += event.deltaY; event.preventDefault(); }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("resize", update);
    return () => { el.removeEventListener("wheel", wheel); window.removeEventListener("resize", update); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  const by = (direction: 1 | -1) => ref.current?.scrollBy({ left: direction * ref.current.clientWidth * 0.7, behavior: "smooth" });
  const handlers = {
    onScroll: update,
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "mouse" || event.button !== 0 || !ref.current) return;
      drag.current = { x: event.clientX, start: ref.current.scrollLeft, id: event.pointerId, moved: false };
    },
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
      const state = drag.current, el = ref.current;
      if (!state || !el) return;
      const dx = event.clientX - state.x;
      if (!state.moved && Math.abs(dx) > 5) { state.moved = true; el.setPointerCapture(state.id); el.classList.add("dragging"); }
      if (state.moved) el.scrollLeft = state.start - dx;
    },
    onPointerUp: () => {
      ref.current?.classList.remove("dragging");
      // A drag ends with a click on whatever was under the pointer; swallow that one click only.
      if (drag.current?.moved) setTimeout(() => { drag.current = null; }, 0); else drag.current = null;
    },
    onClickCapture: (event: ReactMouseEvent) => {
      if (drag.current?.moved) { event.stopPropagation(); event.preventDefault(); }
      drag.current = null;
    },
  };
  return { ref, edges, by, handlers, update };
}
const VIEW_KEY = "heuresis.study.statistics.v1";
const STAGES: StudyMode[] = ["new", "learn", "review"];
const MODES: Record<StudyMode, string> = { new: "New", learn: "Learn", review: "Review" };
const countText = (n: number) => n.toLocaleString("en-GB");
const sum = (a: number[]) => a.reduce((acc, n) => acc + n, 0);
function percent(numerator: number, denominator: number): number | null {
  return denominator > 0 ? Math.min(100, Math.round(numerator / denominator * 100)) : null;
}
function storedMode(): StudyMode {
  try { const saved = sessionStorage.getItem(MODE_KEY); return saved === "new" || saved === "learn" || saved === "review" ? saved : "review"; }
  catch { return "review"; }
}
function storedView(): StatsView {
  try { const saved = sessionStorage.getItem(VIEW_KEY); return saved === "today" || saved === "quality" ? saved : "activity"; }
  catch { return "activity"; }
}
function localWindow(offset: number) {
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() - offset * 14);
  return Array.from({ length: 14 }, (_, index) => {
    const day = new Date(end);
    day.setDate(end.getDate() - 13 + index);
    return day;
  });
}
const dayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
function rangeLabel(from: Date, to: Date) {
  return from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear()
    ? String(from.getDate()) + "–" + dateFormat.format(to)
    : dateFormat.format(from) + " – " + dateFormat.format(to);
}
function weekName(date: Date) { return dayFormat.format(date).slice(0, 2); }

function PillSlider({ label, watch, children }: { label: string; watch: string; children: ReactNode }) {
  const { ref, edges, by, handlers, update } = useSlider([watch]);
  useEffect(() => { const frame = requestAnimationFrame(update); return () => cancelAnimationFrame(frame); }, [watch]);
  return <div className={"sh-slider" + (edges.left ? " can-l" : "") + (edges.right ? " can-r" : "")}>
    <div className="sh-slider-track" ref={ref} role="group" aria-label={label} {...handlers}>{children}</div>
    <button type="button" className="sh-slider-nav prev" tabIndex={-1} aria-hidden="true" onClick={() => by(-1)}><ChevronLeft size={13} /></button>
    <button type="button" className="sh-slider-nav next" tabIndex={-1} aria-hidden="true" onClick={() => by(1)}><ChevronRight size={13} /></button>
  </div>;
}

export default function TodayStudyPanel({
  collections, packs, overview, selection, onSelectionChange, launchRequest, dailyLimits, opening, error, onReview, onStartNew, onResumeNew, onStartLearning, onStartReview, onRedFlags,
}: Props) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuCollectionId, setMenuCollectionId] = useState<string | null>(null);
  const [mode, setModeState] = useState<StudyMode>(storedMode);
  const [view, setViewState] = useState<StatsView>(storedView);
  const [allStages, setAllStages] = useState(false);
  const [extra, setExtra] = useState(false);
  const [offset, setOffset] = useState(0);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [sessionSizeDraft, setSessionSizeDraft] = useState("10");
  const [newOrder, setNewOrder] = useState(readNewCardOrder);
  const [activity, setActivity] = useState<StudyActivity | null>(null);
  const [activityStatus, setActivityStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [railOpen, setRailOpen] = useState(storedRail);
  // Start popup choices. null decks = every deck in the selection.
  const [deckIds, setDeckIds] = useState<string[] | null>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [flags, setFlags] = useState<ReviewFlag[]>([]);
  const [learnKinds, setLearnKinds] = useState<LearnKind[]>(["first", "learn", "relearn"]);
  const [tagQuery, setTagQuery] = useState("");
  const [tagSearch, setTagSearch] = useState(false);
  const [sizeTouched, setSizeTouched] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLDivElement>(null);
  const handledLaunch = useRef<number | null>(null);
  const reviewChosen = useRef(false);
  const panelRef = useRef<HTMLElement>(null);

  const selectedCollection = collections.find((c) => selection === "collection:" + c.id) ?? null;
  const selectedPack = packs.find((p) => selection === "topic:" + p.id) ?? null;
  const parent = selectedPack ? collections.find((c) => c.id === selectedPack.collection_id) : null;
  const collectionIds = selectedPack ? [selectedPack.collection_id] : selectedCollection
    ? [selectedCollection.id] : collections.map((c) => c.id);
  const scopePacks = selectedPack ? [selectedPack] : packs.filter((p) => collectionIds.includes(p.collection_id));
  const idsKey = scopePacks.map((p) => p.id).join("|");
  const count = (key: CountKey) => scopePacks.reduce((n, p) => n + (overview?.topics[p.id]?.[key] ?? 0), 0);
  const newReady = count("newReady");
  const learnCards = count("learnCards");
  const learnDue = count("learnDue");
  const learnReady = count("learnReady");
  // Ready-to-move cards still have an action in Learn; daily-capped cards do not.
  const learnActionable = overview?.learnAvailable ? learnDue + learnReady : 0;
  const ready = count("ready");
  const reviewCards = count("reviewCards");
  const reviewedToday = count("reviewedToday");
  const totalCards = scopePacks.reduce((n, p) => n + p.card_count, 0);
  const newToday = count("newToday");
  const newLast7 = count("newLast7");
  const learnExercisesLast7 = count("learnExercisesLast7");
  const reviewLast7 = count("reviewsLast7");
  const scopeLabel = selectedPack ? (parent?.title ?? "Collection") + " · " + selectedPack.title
    : selectedCollection ? selectedCollection.title : "All subjects";
  const scopeGlyph = parent?.glyph || selectedCollection?.glyph;
  const newTopics = scopePacks.filter((p) => (overview?.topics[p.id]?.newReady ?? 0) > 0)
    .sort((a, b) => Date.parse(b.last_opened_at ?? "1970-01-01") - Date.parse(a.last_opened_at ?? "1970-01-01"));
  const learningPacks = scopePacks.filter((p) => overview?.learnAvailable &&
    ((overview.topics[p.id]?.learnDue ?? 0) + (overview.topics[p.id]?.learnReady ?? 0)) > 0);
  const targets = dailyStudyTargets(dailyLimits);
  const quota = targets.new;
  const backlog = { new: newReady, learn: learnActionable, review: ready };
  const done = { new: overview?.newToday ?? 0, learn: overview?.learnDoneToday ?? 0, review: overview?.reviewedToday ?? 0 };
  const dailyCounts = dailyStudyRemaining(targets, done, backlog);
  const stageCounts = extra ? backlog : dailyCounts;
  const complete = Boolean(overview && !overview.incomplete && overview.learnAvailable && STAGES.every(stage => dailyCounts[stage] === 0));
  const hasBacklog = STAGES.some(stage => backlog[stage] > 0);
  // ---- Start popup: which cards the chosen stage would open, after decks, tags, flags and learning kinds.
  const topicOf = (packId: string) => overview?.topics[packId];
  const stageIdsOf = (packId: string): string[] => {
    const topic = topicOf(packId);
    if (!topic) return [];
    return mode === "new" ? topic.newCardIds ?? [] : mode === "learn" ? topic.learnActionableCardIds : topic.readyCardIds;
  };
  const redMode = mode === "review" && flags.includes("red");
  const passes = (packId: string, id: string, ignoreKind = false) => {
    const facet = topicOf(packId)?.facets?.[id];
    if (!facet) return !tagIds.length && !(mode === "review" && flags.some((flag) => flag !== "red"))
      && (ignoreKind || mode !== "learn" || learnKinds.length === LEARN_KINDS.length);
    if (tagIds.some((tag) => !facet.tags.some((item) => item.id === tag))) return false;
    if (mode === "review" && flags.some((flag) => flag !== "red" && !facet[flag])) return false;
    if (mode === "learn" && !ignoreKind && facet.learnKind && !learnKinds.includes(facet.learnKind)) return false;
    return true;
  };
  const popPacks = scopePacks.filter((pack) => redMode ? (topicOf(pack.id)?.redFlagCount ?? 0) > 0 : stageIdsOf(pack.id).length > 0);
  const chosenPacks = popPacks.filter((pack) => !deckIds || deckIds.includes(pack.id));
  const idsByPack: Record<string, string[]> = Object.fromEntries(chosenPacks.map((pack) =>
    [pack.id, redMode ? [] : stageIdsOf(pack.id).filter((id) => passes(pack.id, id))]));
  const filteredCount = redMode ? sum(chosenPacks.map((pack) => topicOf(pack.id)?.redFlagCount ?? 0))
    : sum(Object.values(idsByPack).map((ids) => ids.length));
  // The daily target is a recommendation, not a limit on a manually configured session.
  const maximum = filteredCount;
  const recommendedSize = Math.min(maximum, stageCounts[mode]);
  const defaultSize = mode === "review" ? Math.min(10, recommendedSize || maximum)
    : recommendedSize || Math.min(10, maximum);
  const typedSize = Number(sessionSizeDraft);
  const sessionSize = sizeTouched ? typedSize : defaultSize;
  const validSize = Number.isSafeInteger(sessionSize) && sessionSize >= 1 && sessionSize <= maximum;
  const setSessionSize = (size: number) => { setSizeTouched(true); setSessionSizeDraft(String(size)); };
  const kindCount = (kind: LearnKind) => sum(chosenPacks.map((pack) => stageIdsOf(pack.id)
    .filter((id) => topicOf(pack.id)?.facets?.[id]?.learnKind === kind && passes(pack.id, id, true)).length));
  const tagList = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; n: number }>();
    for (const pack of popPacks) for (const id of stageIdsOf(pack.id)) for (const tag of topicOf(pack.id)?.facets?.[id]?.tags ?? []) {
      if (tag.name.toLowerCase() === "important") continue;
      const entry = counts.get(tag.id) ?? { id: tag.id, name: tag.name, n: 0 };
      entry.n += 1;
      counts.set(tag.id, entry);
    }
    return [...counts.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview, mode, idsKey, redMode, sessionOpen]);
  const query = tagQuery.trim().toLowerCase();
  const pickedTags = tagIds.map((id) => tagList.find((tag) => tag.id === id)).filter((tag): tag is { id: string; name: string; n: number } => Boolean(tag));
  const otherTags = tagList.filter((tag) => !tagIds.includes(tag.id) && (!query || tag.name.toLowerCase().includes(query)));
  const shownTags = query ? otherTags : otherTags.slice(0, TAG_PREVIEW);
  const hiddenTags = query ? 0 : otherTags.length - shownTags.length;
  function resetSession() {
    setDeckIds(null); setTagIds([]); setFlags([]); setLearnKinds(["first", "learn", "relearn"]);
    setTagQuery(""); setTagSearch(false); setSizeTouched(false);
  }
  const toggleIn = <T,>(list: T[], item: T) => list.includes(item) ? list.filter((value) => value !== item) : [...list, item];
  function toggleDeck(id: string) {
    const all = popPacks.map((pack) => pack.id);
    const current = deckIds ?? all;
    const next = toggleIn(current, id);
    setDeckIds(next.length === all.length && all.every((value) => next.includes(value)) ? null : next);
  }
  const allDecksOn = !deckIds || popPacks.every((pack) => deckIds.includes(pack.id));
  const activeCollectionId = selectedCollection?.id ?? selectedPack?.collection_id ?? null;
  const topicCollection = collections.find((c) => c.id === (menuCollectionId ?? activeCollectionId)) ?? null;
  const topicPacks = topicCollection ? packs.filter((p) => p.collection_id === topicCollection.id) : [];
  function toggleRail() {
    setRailOpen((open) => {
      try { localStorage.setItem(RAIL_KEY, open ? "closed" : "open"); } catch { /* only a preference */ }
      return !open;
    });
  }
  const stageTotal = sum(STAGES.map((stage) => stageCounts[stage]));
  const stageFloor = Math.max(1, stageTotal * 0.18);
  const days = useMemo(() => localWindow(offset), [offset]);

  function chooseMode(next: StudyMode) {
    if (next !== "review" && backlog[next] <= 0) return;
    reviewChosen.current = next === "review";
    setModeState(next);
    setAllStages(false);
    setSessionOpen(false);
    resetSession();
    try { sessionStorage.setItem(MODE_KEY, next); } catch { /* only a preference */ }
  }
  function chooseView(next: StatsView) {
    setViewState(next);
    try { sessionStorage.setItem(VIEW_KEY, next); } catch { /* only a preference */ }
  }
  useEffect(() => {
    if (!overview) return;
    if (backlog[mode] > 0 || (mode === "review" && reviewChosen.current)) return;
    const next: StudyMode = stageCounts.review > 0 ? "review" : stageCounts.learn > 0 ? "learn" : stageCounts.new > 0 ? "new"
      : backlog.review > 0 ? "review" : backlog.learn > 0 ? "learn" : backlog.new > 0 ? "new" : mode;
    if (next === mode) return; // Keep the completed stage visible when nothing is left today.
    setModeState(next);
    setAllStages(false);
    setSessionOpen(false);
    try { sessionStorage.setItem(MODE_KEY, next); } catch { /* only a preference */ }
  }, [selection, mode, overview, stageCounts.review, stageCounts.learn, stageCounts.new, backlog.review, backlog.learn, backlog.new]);

  useEffect(() => {
    if (view !== "activity" || !overview) return;
    let active = true;
    setActivity(null);
    setActivityStatus("loading");
    void loadStudyActivity(idsKey ? idsKey.split("|") : [], offset).then((data) => {
      if (active) { setActivity(data); setActivityStatus("ready"); }
    }).catch(() => {
      if (active) { setActivity(null); setActivityStatus("unavailable"); }
    });
    return () => { active = false; };
  }, [view, idsKey, offset, overview]);

  useEffect(() => {
    if (!pickerOpen && !sessionOpen) return;
    const outside = (event: PointerEvent) => {
      if (pickerOpen && !pickerRef.current?.contains(event.target as Node)) setPickerOpen(false);
      if (sessionOpen && !startRef.current?.contains(event.target as Node)) setSessionOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (pickerOpen && menuCollectionId) setMenuCollectionId(null);
        else { setPickerOpen(false); setSessionOpen(false); }
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [pickerOpen, sessionOpen, menuCollectionId]);

  function launchForStage(stage: StudyMode) {
    if (opening || (stage !== "review" && (!overview || !backlog[stage]))) return;
    // Start always opens the popup for the chosen stage; the popup's own Start opens the session.
    resetSession();
    setSessionSizeDraft("");
    if (stage === "new") setNewOrder(readNewCardOrder());
    setSessionOpen(true);
    panelRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function launch() { launchForStage(mode); }
  useEffect(() => {
    if (!launchRequest || !overview || selection !== "topic:" + launchRequest.topicId
        || handledLaunch.current === launchRequest.nonce) return;
    handledLaunch.current = launchRequest.nonce;
    const target: StudyMode = backlog[mode] ? mode : stageCounts.review ? "review" : stageCounts.learn ? "learn" : stageCounts.new ? "new"
      : backlog.review ? "review" : backlog.learn ? "learn" : backlog.new ? "new" : mode;
    if (target !== mode) {
      setModeState(target);
      try { sessionStorage.setItem(MODE_KEY, target); } catch { /* preference only */ }
    }
    launchForStage(target);
  // The nonce and controlled selection determine exactly one launch.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchRequest, selection, overview]);
  function confirmSession() {
    if (opening) return;
    if (redMode) { setSessionOpen(false); onRedFlags(); return; }
    if (!validSize) return;
    setSessionOpen(false);
    const withCards = chosenPacks.filter((pack) => (idsByPack[pack.id] ?? []).length);
    if (mode === "new") {
      saveNewCardOrder(newOrder);
      const ordered = [...withCards].sort((a, b) => Date.parse(b.last_opened_at ?? "1970-01-01") - Date.parse(a.last_opened_at ?? "1970-01-01"));
      onStartNew(ordered, sessionSize, newOrder, tagIds.length ? ordered.flatMap((pack) => idsByPack[pack.id]) : undefined);
    } else if (mode === "learn") {
      const ids = withCards.flatMap((pack) => idsByPack[pack.id]).slice(0, sessionSize);
      if (ids.length) onStartLearning(withCards, scopeLabel, ids);
    } else onStartReview(sessionSize, withCards, idsByPack);
  }
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const target = event.target as HTMLElement;
      if (target.closest("input,textarea,select,[contenteditable=true]") || pickerOpen) return;
      if (sessionOpen) {
        if (event.key === "Enter" && (target === document.body || target === document.documentElement)) {
          event.preventDefault(); confirmSession();
        }
        return;
      }
      const stage = event.key === "1" ? "new" : event.key === "2" ? "learn" : event.key === "3" ? "review" : null;
      if (stage) { event.preventDefault(); chooseMode(stage); }
      else if (event.key === "Enter" && (target === document.body || target === document.documentElement)) {
        event.preventDefault(); launch();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  });

  function chooseScope(value: string) {
    onSelectionChange(value);
    setSessionOpen(false);
    resetSession();
    setPickerOpen(false);
    setAllStages(false);
    setOffset(0);
    setMenuCollectionId(null);
  }

  const chartValues = activity
    ? { new: activity.new, learn: activity.learn, review: activity.review } : null;
  const activeValues = chartValues?.[mode] ?? [];
  const fullValues = chartValues ? days.map((_, i) => chartValues.new[i] + chartValues.learn[i] + chartValues.review[i]) : [];
  const shownValues = allStages ? fullValues : activeValues;
  const chartTotal = sum(shownValues);
  // The activity RPC already returns each topic's counts. Aggregate those
  // under their parent subject for the day currently hovered or focused.
  const collectionNames = new Map(collections.map((item) => [item.id, item.title]));
  const chartBreakdowns = days.map((_, index) => {
    const groups = new Map<string, number>();
    for (const pack of scopePacks) {
      const values = activity?.byPack[pack.id];
      if (!values) continue;
      const n = allStages
        ? values.new[index] + values.learn[index] + values.review[index]
        : values[mode][index];
      if (!n) continue;
      const name = collectionNames.get(pack.collection_id) ?? "Unassigned";
      groups.set(name, (groups.get(name) ?? 0) + n);
    }
    const lines = [...groups].map(([name, count]) => ({ name, count }));
    const unassigned = (shownValues[index] ?? 0) - lines.reduce((total, item) => total + item.count, 0);
    if (unassigned > 0) lines.push({ name: "Unassigned", count: unassigned });
    return lines.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  });

  // A card contributes once per stage per local day, not once across all stages.
  const chartUnit = allStages ? "card activities" : mode === "new" ? "new cards" : mode === "learn" ? "cards practised" : "cards reviewed";
  const chartMaximum = Math.max(1, ...shownValues);
  const showChart = activityStatus === "ready" && chartTotal > 0;
  const trendRecent = sum(shownValues.slice(7));
  const trendPrevious = sum(shownValues.slice(0, 7));
  const weekUnit = chartUnit;
  const weekCaption = (n: number, start: Date, end: Date, name: string) =>
    (offset === 0 ? name : rangeLabel(start, end)) + " · " + countText(n) + " " + weekUnit;
  const label = (n: number) => overview ? countText(n) : "—";
  const qualityCard = (title: string, achieved: number, of: number, caption: string, stage: StudyMode) => {
    const pct = overview ? percent(achieved, of) : null;
    return <div className={"sh-quality tone-" + stage} key={title}>
      <div className="sh-quality-head"><strong>{pct === null ? "—" : pct}<small>{pct === null ? "" : "%"}</small></strong><span>{title}</span></div>
      <div className="sh-quality-meter"><i style={{ width: (pct ?? 0) + "%" }} /></div><p>{overview ? caption : "No results yet"}</p>
    </div>;
  };

  const retention = () => qualityCard("Retention", count("reviewFirstTryLast7"), count("reviewGradedLast7"),
    "Recalled on the first try · " + countText(count("reviewGradedLast7")) + " graded answers, last 7 days", "review");
  const success = () => qualityCard("Learning success", count("learnSucceededCohort"), count("learnEnteredCohort"),
    countText(count("learnSucceededCohort")) + " of " + countText(count("learnEnteredCohort")) +
    " learning entries from 2–6 weeks ago reached Review", "learn");

  // Applied knowledge in Review sits on the knowledge curve: show where, and what is coming.
  const curveStages = [
    { name: "Recognise", count: count("curveRecognise") }, { name: "Recall", count: count("curveRecall") },
    { name: "Explain", count: count("curveExplain") }, { name: "Apply", count: count("curveApply") }, { name: "Long-term", count: count("curveLongTerm") },
  ];
  const curveTotal = curveStages.reduce((total, stage) => total + stage.count, 0);
  const curveRecall = count("curveMeasured") ? Math.round(count("curveRecallPercent") / count("curveMeasured")) : null;
  const curveCard = () => <div className="sh-quality tone-review sh-curve" key="curve">
    <div className="sh-quality-head"><strong>{curveRecall ?? "—"}<small>{curveRecall === null ? "" : "%"}</small></strong><span>Knowledge curve · model estimate, not a measured recall rate</span></div>
    <div className="sh-curve-bar" role="img" aria-label={curveStages.map((stage) => stage.name + " " + stage.count).join(", ")}>
      {curveStages.map((stage, index) => stage.count ? <i key={stage.name} data-stage={index} style={{ flex: stage.count }} title={stage.name + " · " + countText(stage.count)} /> : null)}
    </div>
    <p className="sh-curve-legend">{curveStages.filter((stage) => stage.count).map((stage) => stage.name + " " + countText(stage.count)).join(" · ")}</p>
    <p>{countText(count("curveDueWeek"))} due in the next 7 days · reviews come back less often as each one holds</p>
  </div>;
  const quality = allStages ? [retention(), success()]
    : mode === "review" ? [retention(), curveTotal ? curveCard() : qualityCard("Strong or Mastered", count("strongCards"), reviewCards,
      countText(count("strongCards")) + " of " + countText(reviewCards) + " cards in Review", "review")]
    : mode === "learn" ? [success(), qualityCard("Right first time", count("learnCorrectLast7"), count("learnScoredLast7"),
      countText(count("learnScoredLast7")) + " exercises, last 7 days", "learn")]
    : [qualityCard("Started", Math.max(0, totalCards - newReady), totalCards,
      countText(Math.max(0, totalCards - newReady)) + " of " + countText(totalCards) + " cards started at least once", "new"),
      qualityCard("Of your weekly target", Math.min(newLast7, quota * 7), quota * 7,
        countText(newLast7) + " of " + countText(quota * 7) + " new cards this week", "new")];

  type TodayInfo = { done: number; of: number; title: string; note: string; facts: Array<{ icon: "clock" | "trend" | "back" | "layers"; count: number; label: string }> };
  const today: Record<StudyMode, TodayInfo> = {
    new: {
      done: done.new, of: targets.new, title: "new cards started today · all subjects",
      note: countText(dailyCounts.new) + " left in this selection · " + countText(newToday) + " started here today",
      facts: [
        { icon: "layers", count: newReady, label: "not started yet" },
        { icon: "trend", count: newLast7, label: "started this week · " + (newLast7 / 7).toFixed(1) + " a day" },
        { icon: "clock", count: quota ? Math.ceil(newReady / quota) : 0, label: "days to start them all at " + quota + " a day" },
      ],
    },
    learn: {
      done: done.learn, of: targets.learn, title: "learning cards completed today · all subjects",
      note: overview?.learnAvailable ? countText(dailyCounts.learn) + " left in this selection · " + countText(learnReady) + " ready for Review · " + countText(Math.max(0, learnCards - learnDue - learnReady)) + " waiting until another day" : "Learning availability unknown",
      facts: [
        { icon: "layers", count: count("learnExercisesToday"), label: "exercises today" },
        { icon: "trend", count: learnExercisesLast7, label: "exercises this week" },
        { icon: "layers", count: count("movedToReviewLast7"), label: "moved to Review this week" },
      ],
    },
    review: {
      done: done.review, of: targets.review, title: "cards reviewed today · all subjects",
      note: countText(dailyCounts.review) + " left in this selection · " + countText(reviewedToday) + " reviewed here today · " + countText(reviewCards) + " in Review",
      facts: [
        { icon: "clock", count: count("reverseTomorrow"), label: "reverse sides open tomorrow" },
        { icon: "back", count: count("returnedToLearnLast7"), label: "returned to Learn this week" },
        { icon: "trend", count: reviewLast7, label: "reviews this week" },
      ],
    },
  };

  const selectedToday = today[mode];
  const startTitle = mode === "new" ? "Start new cards" : mode === "learn" ? "Continue learning" : "Start review";
  void onReview; // Retain the existing Review Centre callback for callers outside this panel.

  return <section className="study-home" aria-label="Study" ref={panelRef}>
    <div className="sh-top sh-top-v2">
      <div className="sh-rail" role="group" aria-label="Choose collection" ref={pickerRef}>
        <button type="button" className={"sh-rail-all" + (selection === "all" ? " on" : "")} aria-pressed={selection === "all"}
          onClick={() => chooseScope("all")}><Sparkle size={13} aria-hidden="true" /><span>All</span></button>
        <button type="button" className="sh-rail-toggle" aria-expanded={railOpen}
          aria-label={railOpen ? "Hide collections" : "Show collections"} title={railOpen ? "Hide collections" : "Show collections"}
          onClick={toggleRail}>{railOpen ? <ChevronsLeft size={13} aria-hidden="true" /> : <ChevronsRight size={13} aria-hidden="true" />}</button>
        <div className="sh-rail-track">
          {collections.filter((collection) => railOpen || collection.id === activeCollectionId).map((collection) =>
            <button type="button" key={collection.id} title={collection.title} aria-label={collection.title}
              aria-pressed={collection.id === activeCollectionId}
              className={"sh-rail-pill" + (collection.id === activeCollectionId ? " on" : "")}
              onClick={() => {
                // A second click on the chosen collection opens its topics, to study one topic only.
                if (collection.id === activeCollectionId) { setMenuCollectionId(collection.id); setPickerOpen((open) => !open); }
                else chooseScope("collection:" + collection.id);
              }}>
              <span aria-hidden="true">{collection.glyph || collection.title.slice(0, 1)}</span>
            </button>)}
        </div>
        {pickerOpen && topicCollection ? <div className="sh-picker-pane one sh-topic-pane" role="dialog" aria-label={"Topics in " + topicCollection.title}>
          <div className="sh-pane-right">
            <button type="button" className={"sh-pane-topic" + (selection === "collection:" + topicCollection.id ? " current" : "")}
              onClick={() => chooseScope("collection:" + topicCollection.id)}>
              <span>All of {topicCollection.title}</span><small>{topicPacks.reduce((n, p) => n + p.card_count, 0)}</small>
            </button>
            {topicPacks.map((pack) => <button type="button" key={pack.id} className={"sh-pane-topic" + (selection === "topic:" + pack.id ? " current" : "")}
              onClick={() => chooseScope("topic:" + pack.id)}><span>{pack.title}</span><small>{pack.card_count}</small></button>)}
            {!topicPacks.length ? <p className="sh-empty-topics">No topics yet</p> : null}
          </div>
        </div> : null}
        {selectedPack ? <span className="sh-rail-topic" title={scopeLabel}><span>{selectedPack.title}</span>
          <button type="button" aria-label={"Study all of " + (parent?.title ?? "this collection")}
            onClick={() => chooseScope("collection:" + selectedPack.collection_id)}><X size={11} aria-hidden="true" /></button></span> : null}
      </div>

      <div className="sh-start-area" ref={startRef}>
        {extra || (complete && hasBacklog) ? <button className="sh-all" type="button" onClick={() => { setExtra(value => !value); setSessionOpen(false); }}>{extra ? "Daily queue" : "Study extra"}</button> : null}
        <button className="sh-start" type="button" title={startTitle + " · " + scopeLabel} onClick={() => sessionOpen ? setSessionOpen(false) : launch()}
          aria-expanded={sessionOpen} aria-haspopup="dialog"
          disabled={opening || (mode !== "review" && (!overview || backlog[mode] === 0))}>
          <Play size={12} fill="currentColor" aria-hidden="true" />{opening ? "Opening…" : !extra && !stageCounts[mode] && backlog[mode] > 0 ? "Start extra" : complete && !extra && mode !== "review" ? "Done today"
            : "Start" + (overview && stageCounts[mode] ? " · " + countText(stageCounts[mode]) : "")}
        </button>
        {sessionOpen ? <form className={"sh-session-pop sh-launch tone-" + mode} role="dialog" aria-label={MODES[mode] + " session"}
          onSubmit={(event) => { event.preventDefault(); confirmSession(); }}>
          <div className="sh-launch-head">
            <i className="sh-dot" /><h3>{MODES[mode]}</h3><span title={scopeLabel}>{scopeLabel}</span>
            <button type="button" className="sh-launch-x" aria-label="Close" onClick={() => setSessionOpen(false)}><X size={15} aria-hidden="true" /></button>
          </div>

          {mode === "learn" ? <div className="sh-learn-kinds" role="group" aria-label="Learning cards">
            {LEARN_KINDS.map((kind) => <button type="button" key={kind.id} aria-pressed={learnKinds.includes(kind.id)}
              className={learnKinds.includes(kind.id) ? "on" : ""} onClick={() => setLearnKinds((list) => toggleIn(list, kind.id))}>
              <strong>{countText(kindCount(kind.id))}</strong><span>{kind.label}</span>
            </button>)}
          </div> : null}

          {!redMode ? <div className="sh-launch-row">
            <span className="sh-launch-label">Decks</span>
            {popPacks.length ? <PillSlider label="Decks" watch={popPacks.map((pack) => pack.id).join("|") + "/" + (deckIds ?? []).join("|")}>
              {popPacks.length > 1 ? <button type="button" className={"sh-pill all" + (allDecksOn ? " on" : "")} aria-pressed={allDecksOn}
                onClick={() => setDeckIds(allDecksOn ? [] : null)}>All</button> : null}
              {popPacks.map((pack) => { const on = !deckIds || deckIds.includes(pack.id); const glyph = collections.find((c) => c.id === pack.collection_id)?.glyph;
                return <button type="button" key={pack.id} aria-pressed={on} title={pack.title}
                  className={"sh-pill" + (on ? " on" : "")} onClick={() => toggleDeck(pack.id)}>
                  {selection === "all" && glyph ? <span className="sh-pill-glyph" aria-hidden="true">{glyph}</span> : null}{pack.title}
                </button>; })}
            </PillSlider> : <span className="sh-launch-empty">Nothing to study here</span>}
          </div> : null}

          <div className="sh-launch-row">
            <span className="sh-launch-label">Filter</span>
            <div className="sh-filter">
              {mode === "review" ? <><div className="sh-flags" role="group" aria-label="Review flags">
                {REVIEW_FLAGS.map((flag) => { const on = flags.includes(flag.id); const Icon = flag.id === "favourite" ? Star : flag.id === "important" ? CircleAlert : flag.id === "missed" ? RotateCcw : Flag;
                  return <button type="button" key={flag.id} className={"sh-flag" + (on ? " on" : "") + (flag.id === "red" ? " red" : "")}
                    aria-pressed={on} aria-label={flag.label} title={flag.label}
                    onClick={() => setFlags((list) => flag.id === "red" ? (list.includes("red") ? [] : ["red"]) : toggleIn(list.filter((item) => item !== "red"), flag.id))}>
                    <Icon size={14} aria-hidden="true" fill={flag.id === "favourite" && on ? "currentColor" : "none"} />{on ? <span>{flag.label}</span> : null}
                  </button>; })}
              </div><i className="sh-filter-sep" /></> : null}
              {!redMode ? <PillSlider label="Tags" watch={tagIds.join("|") + "/" + query + "/" + shownTags.length}>
                {tagIds.length ? <button type="button" className="sh-tag clear" aria-label="Clear tags" onClick={() => setTagIds([])}><X size={12} aria-hidden="true" /></button> : null}
                {[...pickedTags, ...shownTags].map((tag) => { const on = tagIds.includes(tag.id);
                  return <button type="button" key={tag.id} aria-pressed={on} className={"sh-tag" + (on ? " on" : "")}
                    onClick={() => setTagIds((list) => toggleIn(list, tag.id))}><span aria-hidden="true">#</span>{tag.name}</button>; })}
                {hiddenTags > 0 ? <button type="button" className="sh-tag more" onClick={() => setTagSearch(true)}>+{countText(hiddenTags)}</button> : null}
                {!tagList.length ? <span className="sh-launch-empty">No tags</span> : null}
                {query && !otherTags.length ? <span className="sh-launch-empty">No tag matches “{tagQuery.trim()}”</span> : null}
              </PillSlider> : <span className="sh-launch-empty">Red flags open their own review across all collections</span>}
              {!redMode && tagList.length ? <button type="button" className={"sh-tag-search-toggle" + (tagSearch ? " on" : "")} aria-label="Search tags"
                aria-pressed={tagSearch} onClick={() => { setTagSearch((open) => !open); setTagQuery(""); }}><Search size={14} aria-hidden="true" /></button> : null}
            </div>
          </div>
          {tagSearch && !redMode ? <div className="sh-tag-search"><Search size={14} aria-hidden="true" />
            <input type="search" autoFocus value={tagQuery} placeholder={"Search " + countText(tagList.length) + " tags"}
              aria-label="Search tags" onChange={(event) => setTagQuery(event.target.value)} />
            <button type="button" aria-label="Close tag search" onClick={() => { setTagSearch(false); setTagQuery(""); }}><X size={13} aria-hidden="true" /></button>
          </div> : null}

          {!redMode && maximum > 1 ? <div className="sh-launch-size">
            <label htmlFor="sh-session-count">Cards</label>
            <input id="sh-session-count" type="number" min={1} max={maximum} step={1} inputMode="numeric"
              value={sizeTouched ? sessionSizeDraft : String(defaultSize)}
              onChange={(event) => { setSizeTouched(true); setSessionSizeDraft(event.target.value); }} />
            <button type="button" className={"sh-pill" + (sessionSize === maximum ? " on" : "")} aria-pressed={sessionSize === maximum}
              onClick={() => setSessionSize(maximum)}>All {countText(maximum)}</button>
            {mode === "new" ? <SegmentedChoice label="New card order" className="sh-session-order" value={newOrder} onChange={setNewOrder}
              options={[{ value: "topic", label: "Topic order" }, { value: "random", label: "Random", icon: <Shuffle size={13} aria-hidden="true" /> }]} /> : null}
          </div> : null}

          <button className="sh-session-confirm" type="submit" disabled={opening || (!redMode && !validSize)}>
            <Play size={12} fill="currentColor" aria-hidden="true" />
            {redMode ? "Open red flags review"
              : validSize ? "Start " + countText(sessionSize) + (sessionSize === 1 ? " card" : " cards") : maximum ? "Start" : "Nothing selected"}
          </button>
          {mode === "new" && onResumeNew ? <button className="sh-session-resume" type="button" disabled={opening}
            onClick={() => { setSessionOpen(false); onResumeNew(scopePacks); }}>Resume previous session</button> : null}
        </form> : null}
      </div>

      <div className="sh-stage-bar" role="radiogroup" aria-label="Choose what Start opens">
        {STAGES.map((stage) => <button type="button" key={stage} role="radio"
          aria-checked={mode === stage} disabled={stage !== "review" && (!overview || backlog[stage] === 0)}
          className={"sh-stage tone-" + stage + (mode === stage ? " on" : "")}
          style={{ flexGrow: stageTotal ? Math.max(stageCounts[stage], stageFloor) : 1 }}
          onClick={() => chooseMode(stage)}>
          <span className="sh-stage-label"><i className="sh-dot" /><span className="sh-stage-name">{MODES[stage]}</span>
            <strong>{overview ? countText(stageCounts[stage]) : "—"}</strong><small title={countText(backlog[stage]) + " available in this selection"}>{extra ? "available" : "left today"}</small>
          </span><i className="sh-stage-track" title={countText(done[stage]) + " of " + countText(targets[stage]) + " daily target completed across all subjects"} style={{ background: `linear-gradient(to right, var(--tone) ${percent(done[stage], targets[stage]) ?? 0}%, color-mix(in srgb, var(--tone) 15%, transparent) ${percent(done[stage], targets[stage]) ?? 0}%)` }} />
        </button>)}
      </div>
    </div>

    <div className="sh-statistics">
      <div className="sh-stats-head">
        <span className={"sh-scope-chip" + (allStages ? "" : " tone-" + mode)}>{!allStages ? <i className="sh-dot" /> : null}{allStages ? "All stages" : MODES[mode]}</span>
        <span className="sh-stats-summary" title={view === "activity" ? "Each card counts once per stage each day. A card can appear in more than one stage." : undefined}>{view === "activity"
          ? showChart ? <><strong>{countText(chartTotal)}</strong> {chartUnit} · <strong>{(chartTotal / 14).toFixed(1)}</strong> a day</>
            : activityStatus === "loading" ? "Loading activity…" : "—"
          : view === "today" ? "Daily progress · all subjects" : "How well it is sticking"}</span>
        <span className="sh-head-grow" />
        {view === "activity" ? <div className="sh-date-nav">
          <button aria-label="Earlier 14 days" type="button" onClick={() => setOffset((n) => n + 1)}><ChevronLeft size={14} /></button>
          <span>{rangeLabel(days[0], days[13])}</span>
          <button aria-label="Later 14 days" type="button" onClick={() => setOffset((n) => Math.max(0, n - 1))} disabled={offset === 0}><ChevronRight size={14} /></button>
        </div> : null}
        <button type="button" className={"sh-all" + (allStages ? " on" : "")} aria-pressed={allStages}
          title={allStages ? "Return to " + MODES[mode] : "Show all stages"}
          onClick={() => setAllStages((on) => !on)}>All</button>
        <div className="sh-view-switch" role="group" aria-label="Statistics view">
          {(["activity", "today", "quality"] as StatsView[]).map((name) =>
            <button key={name} type="button" aria-pressed={view === name} className={view === name ? "on" : ""}
              onClick={() => chooseView(name)}>{name[0].toUpperCase() + name.slice(1)}</button>)}
        </div>
      </div>

      {view === "activity" ? showChart ? <>
        <div className={"sh-chart" + (allStages ? " all" : " tone-" + mode)} role="group" aria-label="Study activity for the last 14 days. Each card is counted once per stage per day.">
          {days.map((day, index) => {
            const n = shownValues[index];
            const height = n ? Math.max(6, n / chartMaximum * 100) : 0;
            return <div className={"sh-chart-column" + (index === 7 ? " divider" : "") + (index === 13 && offset === 0 ? " today" : "")}
              key={index} tabIndex={0}
              aria-label={dayFormat.format(day) + " " + dateFormat.format(day) + ": " + countText(n) + " " + chartUnit +
                (chartBreakdowns[index].length ? "; " + chartBreakdowns[index].map((item) => item.name + " " + item.count).join(", ") : "")}>
              <span className="sh-chart-count">{n ? countText(n) : ""}</span>
              {n ? <span className={"sh-chart-bar" + (!allStages ? " single" : "")} style={{ height: height + "%" }}>
                {allStages && chartValues ? <>
                  {chartValues.review[index] > 0 ? <i className="r" style={{ flex: chartValues.review[index] }} /> : null}
                  {chartValues.learn[index] > 0 ? <i className="l" style={{ flex: chartValues.learn[index] }} /> : null}
                  {chartValues.new[index] > 0 ? <i className="n" style={{ flex: chartValues.new[index] }} /> : null}
                </> : <i className={mode} />}
              </span> : <span className="sh-zero" />}
              <span className="sh-weekday">{index === 13 && offset === 0 ? "Today" : weekName(day)}</span>
              <div className="sh-chart-tooltip" role="tooltip">
                <span className="sh-chart-tip-date">{dayFormat.format(day)} {dateFormat.format(day)}</span>
                <strong>{countText(n)} {chartUnit}</strong>
                {chartBreakdowns[index].length ? <div className="sh-chart-tip-subjects">
                  {chartBreakdowns[index].map((item) => <span key={item.name}>
                    <span>{item.name}</span><b>{countText(item.count)}</b>
                  </span>)}
                </div> : <span className="sh-chart-tip-empty">No activity</span>}
                {allStages && chartValues ? <span className="sh-chart-tip-stages">
                  New {chartValues.new[index]} · Learn {chartValues.learn[index]} · Review {chartValues.review[index]}
                </span> : null}
              </div>
            </div>;
          })}
        </div>
        {allStages && chartValues ? <div className="sh-chart-foot sh-chart-legend">
          <span><i className="n" />New {countText(sum(chartValues.new))}</span>
          <span><i className="l" />Learn {countText(sum(chartValues.learn))}</span>
          <span><i className="r" />Review {countText(sum(chartValues.review))}</span>
        </div> : null}
        <div className="sh-week-captions">
          <span>{weekCaption(trendPrevious, days[0], days[6], "Previous 7 days")}</span>
          <span>{weekCaption(trendRecent, days[7], days[13], "Last 7 days")}</span>
        </div>
      </> : <p className="sh-no-history">{activityStatus === "loading" ? "Loading activity…" : "No activity history yet"}</p> : null}

      {view === "today" ? allStages ? <div className="sh-today-all">
        {STAGES.map((stage) => { const t = today[stage]; return <div className={"sh-today-row tone-" + stage} key={stage}>
          <span><i className="sh-dot" />{MODES[stage]}</span>
          <div className="sh-today-all-meter"><i style={{ width: (percent(t.done, t.of) ?? 0) + "%" }} /></div>
          <strong>{overview ? countText(t.done) + " of " + countText(t.of) : "—"} <small>{"daily target · all subjects"}</small></strong>
        </div>; })}
        <p>{label(count("reverseTomorrow"))} reverse sides open tomorrow in this selection</p>
      </div> : <div className={"sh-today tone-" + mode}>
        <div className="sh-today-main">
          <div className="sh-today-n"><strong>{label(selectedToday.done)}</strong><span>/ {label(selectedToday.of)}</span></div>
          <p className="sh-today-title">{selectedToday.title}</p>
          <div className="sh-today-meter"><i style={{ width: (percent(selectedToday.done, selectedToday.of) ?? 0) + "%" }} />
            {selectedToday.of > 1 && selectedToday.of <= 40 ? <span className="sh-today-ticks">{Array.from({ length: selectedToday.of - 1 }, (_, n) => <b key={n} />)}</span> : null}
          </div>
          <p className="sh-today-note">{selectedToday.note}</p>
        </div>
        <ul className="sh-today-facts">
          {selectedToday.facts.map((fact, index) => { const Icon = fact.icon === "clock" ? Clock3 : fact.icon === "back" ? RotateCcw : fact.icon === "trend" ? TrendingUp : Layers3;
            return <li key={index}><Icon className={fact.icon === "back" ? "sh-back" : ""} size={15} />
              <strong>{label(fact.count)}</strong><span>{fact.label}</span></li>;
          })}
        </ul>
      </div> : null}

      {view === "quality" ? <div className="sh-quality-grid">{quality}</div> : null}
    </div>
    {error && (mode === "new" || mode === "learn") ? <p className="sh-notice" role="alert">{error}</p> : null}
    {overview?.learnAvailable === false && !error
      ? <p className="sh-notice" role="status">{LEARN_SETUP_MESSAGE}</p> : null}
    {overview ? <p className="sh-notice" role="status">{complete && !extra ? "Daily queue complete for this selection. " : ""}Collection backlog · {countText(newReady)} new · {countText(learnCards)} learning · {countText(ready)} due for review</p> : null}
    {overview?.incomplete ? <p className="sh-notice" role="status">Some topic counts are unavailable.</p> : null}
  </section>;
}
