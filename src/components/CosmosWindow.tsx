import { activeWallpaper, PageWallpaper } from "./PageWallpaper";
import { ArrowLeftRight, Check, CircleHelp, Flag, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pencil, Pin, Play, Plus, SkipForward, Volume2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  fieldByRole,
  fieldText,
  listCards,
  listCollections,
  listPacks,
  listTags,
  patchCardData,
  RED_FLAG_KEY,
  type CardWithStats,
  type Collection,
  type FieldDef,
  type HeuresisTag,
  type PackWithType,
} from "../lib/heuresis";
import {
  EMPTY_LEARNING_COUNTS,
  getLearningCounts,
  toggleLearningAction,
  type LearningAction,
  type LearningCounts,
} from "../lib/learning";
import { reviewGradeCount, templateDirection } from "../lib/learningSignals";
import { languageFromCollection, languageFromName, languageFromScript, languageName } from "../lib/languages";
import FormattingRail from "./FormattingRail";
import FormattingRuleList from "./FormattingRuleList";
import {
  addRelatedWord,
  listRelatedCards,
  listRelatedCatalogue,
  removeRelatedRelation,
  type RelatedCatalogueRow,
  type RelationType,
} from "../lib/related";
import { cardHasCompletedSort, markCardSorted, setSortInterest, setSortTags } from "../lib/sort";
import {
  finishStudySession,
  loadStudySetup,
  recordStudyEvent,
  startHeuresisSession,
  type StudyGrade,
  type StudyTemplate,
} from "../lib/study";
import { isWordSized, suggestResult, suggestChineseReading, type AnswerKind, type AnswerSuggestion, type ExpectedAnswer } from "../lib/answerCheck";
import { mistakeDifference } from "../lib/mistakeDiff";
import { assessState, directionEvidence, STATE_PROGRESSION, type GradeEvent, type KnowledgeState } from "../lib/knowledgeState";
import { candidateKey, canonicalDirectionIds, defaultDirections, legacyTemplateId, recommendSession, reconcileCardDirections, reconcileGradeEvents, spaceSameCards } from "../lib/recommend";
import { loadGradeEvents } from "../lib/reviewEvidence";
import { packCardProgress, reviewEligible, reviewEligibleForMode } from "../lib/cardProgress";
import { formatGap, previewNext, stageOf, STAGE_INFO } from "../lib/knowledgeCurve";
import { KIND_INFO, knowledgeKind } from "../lib/knowledgeKinds";
import { enterLearning, inReview, readAcquisition, saveAcquisition, suggestRelearning } from "../lib/learningStage";
import { flagForPractice, readRedFlag } from "../lib/redFlags";
import { countReviewMethod, reviewMethodCounts, REVIEW_METHOD_COUNTS_KEY, REVIEW_LAST_METHOD_KEY } from "../lib/reviewMethodCounts";
import { MORE_SIZE, readReviewMethod, writeReviewMethod, type ReviewMethod } from "../lib/reviewPrefs";
import { isSuccess, RESULT_HINT, RESULT_LABEL, RESULT_ORDER } from "../lib/reviewResults";
import { signHeuresisCardImages } from "../lib/cardMedia";
import { isAndroidRuntime, prefersSingleWindowNavigation, returnToHeuresisApp } from "../lib/platform";
import { supabase } from "../lib/supabase";
import { nextReviewRouteParams, readReviewRoute, readReviewSelection } from "../lib/cosmosWindow";
import { reviewSpeechLanguage, reviewSpokenPrompt, canSpeak, speakReviewText, stopReviewAudio, readAutoPronunciation, targetSpeechLocale, type ReviewSpeechRole } from "../lib/reviewAudio";
import ConnectionsPanel from "./ConnectionsPanel";
import ReviewAnswerPad from "./ReviewAnswerPad";
import ReviewCardEditor from "./ReviewCardEditor";
import ReviewCardStatus from "./ReviewCardStatus";
import SortEnrichmentPanel, { type DirectionInfo21 } from "./SortEnrichmentPanel";
import ReviewMethod21 from "./study21/ReviewMethod21";
import { useStageWidth } from "./study21/useStageWidth";
import { useStudyMode } from "../lib/studyMode";
import ReviewCorrectionPanel, { PreviousReviewCorrection } from "./ReviewCorrectionPanel";
import { loadReviewCorrections, saveReviewCorrection, type ReviewCorrection, type ReviewCorrectionGrade } from "../lib/reviewCorrections";
import { useHeuresisBackground } from "../hooks/useHeuresisBackground";
import { useAndroidStudyWakeLock } from "../lib/androidStudySession";
import { packShape } from "../lib/teachingShape";
import { appliedReviewQuestion } from "../lib/appliedReview";
import { writtenForm, checkExercise, type Verdict } from "../lib/learnExercises";
import AppliedReviewQuestion from "./AppliedReviewQuestion";
import "./cosmos.css";
import "./review-card.css";
// Android APK only (MagicPad). Loaded after review-card.css so it wins ties; see the file header.
import "./review-card-android.css";
import "./study21/study21.css";

const WORKSPACE_BLOCKS_KEY = "_workspace_blocks";

type StudyMode = "review" | "sort";
type DimensionId = "neighbours" | "components" | "examples" | "structure" | "origin" | "facts" | "notes";
type DimensionDef = { id: DimensionId; label: string; sub: string };
type WorkspaceTextBlock = { id: string; type: "text" | "grammar" | "parts" | "origin" | "fact" | "note"; text: string; dim: DimensionId };
type WorkspaceExampleBlock = { id: string; type: "example"; source: string; reading: string; translation: string; text: string; dim: DimensionId };
type WorkspaceImageBlock = { id: string; type: "image"; path: string; caption: string; dim: DimensionId };
type WorkspaceBlock = WorkspaceTextBlock | WorkspaceExampleBlock | WorkspaceImageBlock;
type Source = "recommended" | "all" | "new" | "favourites" | "interesting" | "again" | "unsorted";
type Order = "pack" | "random" | "weakest" | "oldest";
/** One step of a session: a card in one direction, with the reasons it was chosen. */
type QueueItem = { cardId: string; templateId: string | null; reasons: string[]; state: KnowledgeState | null };
type PendingMissedNote = {
  id: string; cardId: string; packId: string; sessionId: string; templateId: string | null;
  grade: ReviewCorrectionGrade; attempt: string; referenceAnswer: string; explanation: string; repeated: boolean; submitted: boolean;
};
type SessionResult = { cardId: string; templateId: string | null; grade: StudyGrade; stateBefore: KnowledgeState | null;
  barsBefore: number; barsAfter: number; masteredBefore: boolean; masteredAfter: boolean };

type Config = {
  valid: boolean;
  mode: StudyMode;
  relatedReview: boolean;
  packId: string;
  templateId: string;
  templateIds: string[];
  source: Source;
  order: Order;
  count: number | "all";
  tagIds: string[];
  reviewFlags: string[];
  includeMastered: boolean;
  masteredOnly: boolean;
  query: string;
  selectionToken: string;
  reviewRouteToken: string;
};


/** Card knowledge, in the order the Details drawer shows it. */
const LANGUAGE_DIMS: DimensionDef[] = [
  { id: "examples", label: "Examples", sub: "in real contexts" },
  { id: "neighbours", label: "Words", sub: "synonyms, antonyms, related" },
  { id: "components", label: "Parts", sub: "characters and pieces" },
  { id: "structure", label: "Grammar", sub: "patterns and usage" },
  { id: "origin", label: "Origin", sub: "history and etymology" },
  { id: "facts", label: "Facts", sub: "useful and memorable" },
  { id: "notes", label: "Notes", sub: "my own" },
];

const CONCEPT_DIMS: DimensionDef[] = [
  { id: "examples", label: "Instances", sub: "where it appears" },
  { id: "neighbours", label: "Related", sub: "nearby concepts and contrasts" },
  { id: "components", label: "Parts", sub: "elements and sub-ideas" },
  { id: "structure", label: "Structure", sub: "argument and relationships" },
  { id: "origin", label: "Origin", sub: "history and lineage" },
  { id: "facts", label: "Facts", sub: "useful and memorable" },
  { id: "notes", label: "Notes", sub: "my own" },
];

/** Applied cards: a rule, regulation or procedure (see teachingShape.ts). */
const RULE_DIMS: DimensionDef[] = [
  { id: "structure", label: "Key features", sub: "what defines it, one per line" },
  { id: "examples", label: "Examples & cases", sub: "situations and what follows" },
  { id: "neighbours", label: "Not to be confused with", sub: "other term — how it differs" },
  { id: "components", label: "Key terms", sub: "definitions it relies on" },
  { id: "origin", label: "Source", sub: "legal basis and version" },
  { id: "facts", label: "Key figures", sub: "limits, deadlines, amounts" },
  { id: "notes", label: "Notes", sub: "my own" },
];

const RELATION_TYPES: RelationType[] = ["synonym", "antonym", "related"];
const DIMENSION_IDS = new Set<DimensionId>(["neighbours", "components", "examples", "structure", "origin", "facts", "notes"]);
const DETAILS_PIN_KEY = "heuresis.review.detailsPinned.v1";

function parseConfig(): Config {
  const params = new URLSearchParams(window.location.search);
  const packId = params.get("pack") ?? "";
  const rawCount = params.get("count") ?? "all";
  const numeric = Number(rawCount);
  const source = params.get("source");
  const relatedReview = params.get("related") === "1";
  const templateIds = (params.get("templates") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  return {
    valid: Boolean(packId),
    mode: relatedReview ? "review" : params.get("mode") === "sort" ? "sort" : "review",
    relatedReview,
    packId,
    templateId: params.get("template") ?? "",
    templateIds,
    source: source === "recommended" ? "all" : source === "new" || source === "favourites" || source === "interesting" || source === "again" || source === "unsorted" ? source : "all",
    order: params.get("order") === "random" || params.get("order") === "weakest" || params.get("order") === "oldest" ? params.get("order") as Order : source === "recommended" ? "weakest" : "pack",
    count: rawCount === "all" || !Number.isFinite(numeric) || numeric <= 0 ? "all" : Math.floor(numeric),
    tagIds: params.getAll("tag").filter(Boolean),
    reviewFlags: params.getAll("flag").filter(Boolean),
    includeMastered: params.get("mastered") === "1",
    masteredOnly: params.get("masteredOnly") === "1",
    query: params.get("q")?.trim() ?? "",
    selectionToken: params.get("selection") ?? "",
    reviewRouteToken: params.get("route") ?? "",
  };
}

function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function sourceCards(cards: CardWithStats[], source: Source) {
  if (source === "new") return cards.filter((card) => reviewGradeCount(card) === 0);
  if (source === "favourites") return cards.filter((card) => card.favourite);
  if (source === "interesting") return cards.filter((card) => (card.interest_rank ?? 0) >= 4 || card.interesting);
  if (source === "again") return cards.filter((card) => card.stats.again_count >= 2);
  return cards;
}

function normaliseDimension(value: unknown): DimensionId {
  if (value === "contrast") return "neighbours";
  return typeof value === "string" && DIMENSION_IDS.has(value as DimensionId) ? value as DimensionId : "notes";
}

function parseBlocks(card: CardWithStats | null): WorkspaceBlock[] {
  const raw = card?.data[WORKSPACE_BLOCKS_KEY];
  if (!Array.isArray(raw)) return [];
  return raw.flatMap<WorkspaceBlock>((entry) => {
    try {
      const value = JSON.parse(entry) as Record<string, unknown>;
      if (["text", "grammar", "parts", "origin", "fact", "note"].includes(String(value.type))
        && typeof value.id === "string" && typeof value.text === "string") {
        return [{
          ...value,
          id: value.id,
          type: value.type as WorkspaceTextBlock["type"],
          text: value.text,
          dim: normaliseDimension(value.dim),
        } satisfies WorkspaceTextBlock];
      }
      if (value.type === "example" && typeof value.id === "string") {
        const source = typeof value.source === "string" ? value.source : String(value.text ?? "").split("\n")[0];
        const reading = typeof value.reading === "string" ? value.reading : "";
        const translation = typeof value.translation === "string" ? value.translation : "";
        return [{
          ...value,
          id: value.id, type: "example", source, reading, translation,
          text: typeof value.text === "string" ? value.text : [source, reading, translation].filter(Boolean).join("\n"),
          dim: "examples",
        } satisfies WorkspaceExampleBlock];
      }
      if (value.type === "image" && typeof value.id === "string" && typeof value.path === "string") {
        return [{
          ...value,
          id: value.id,
          type: "image",
          path: value.path,
          caption: typeof value.caption === "string" ? value.caption : "",
          dim: normaliseDimension(value.dim),
        } satisfies WorkspaceImageBlock];
      }
    } catch {
      // Unsupported or malformed legacy entries are preserved by patchCardData.
    }
    return [];
  });
}

function serialiseBlocks(blocks: WorkspaceBlock[]) {
  return blocks.map((block) => JSON.stringify(block));
}

function fieldDimension(field: FieldDef): DimensionId | null {
  const haystack = `${field.key} ${field.label}`.toLocaleLowerCase();
  if (field.role === "example" || field.role === "example_reading" || field.role === "example_translation") return "examples";
  if (field.role === "case" || field.role === "outcome") return "examples";
  if (field.role === "condition" || field.role === "exception" || field.role === "step") return "structure";
  if (field.role === "source") return "origin";
  if (/neighbou?r|synonym|antonym|related|similar|alternative word|contrast|difference|confus|versus|\bvs\b/.test(haystack)) return "neighbours";
  if (/component|radical|character|morph|part/.test(haystack)) return "components";
  if (/etymolog|origin|history|lineage/.test(haystack)) return "origin";
  if (/structure|grammar|pattern|construction|syntax|argument|usage|collocation|register/.test(haystack)) return "structure";
  if (/fact|trivia|cultur/.test(haystack)) return "facts";
  if (field.role === "extra" && !/alt.?meaning|alternative meaning|other meaning/.test(haystack)) return "notes";
  return null;
}

function relationLabel(value: RelationType) {
  return value === "synonym" ? "Synonym" : value === "antonym" ? "Antonym" : "Related";
}

function isConceptualPack(pack: PackWithType) {
  return /philosoph|history|psycholog|concept|theor|politic|econom/i.test(`${pack.title} ${pack.cardType?.name ?? ""}`);
}

/** Display only: a short list of meanings ("before; previously") is not a sentence, even though
 * isWordSized() treats the semicolon as one for answer checking. */
function isGloss(value: string) {
  const text = value.trim();
  if (!text || text.length > 48 || /[.!?。！？]$/u.test(text) || /\p{Script=Han}/u.test(text)) return false;
  const parts = text.split(/\s*[;；,，/]\s*/u).filter(Boolean);
  return parts.length > 1 && parts.length <= 4 && parts.every((part) => part.split(/\s+/u).length <= 4);
}

/** The Android tablet has room for four 田字格 squares; desktop keeps three. */
const PAD_CELLS = isAndroidRuntime() ? 4 : 3;

/** An empty selection is not a failure: the window explains it calmly. */
class EmptySelection extends Error {}

/** Android (MagicPad APK): Review is a page inside the app's only WebView, opened from Study. */
const SINGLE_WINDOW = prefersSingleWindowNavigation()
  || new URLSearchParams(window.location.search).get("inTab") === "1";

async function closeDesktopWindow() {
  // Closing the window on Android would close the whole app (it has one window and one
  // WebView). Go back to the Study page Review was opened from instead.
  if (SINGLE_WINDOW) {
    returnToHeuresisApp();
    return;
  }
  if ("__TAURI_INTERNALS__" in window) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().close();
  } else {
    window.close();
  }
}

function plural(count: number, word: string) { return `${count} ${count === 1 ? word : `${word}s`}`; }

export default function CosmosWindow() {
  const studyMode = useStudyMode();
  const config = useMemo(parseConfig, []);
  const [pack, setPack] = useState<PackWithType | null>(null);
  const [reviewCollection, setReviewCollection] = useState<Collection | null>(null);
  const [cards, setCards] = useState<CardWithStats[]>([]);
  const [tags, setTags] = useState<HeuresisTag[]>([]);
  const [templates, setTemplates] = useState<StudyTemplate[]>([]);
  const [sessionTemplates, setSessionTemplates] = useState<StudyTemplate[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  /** Manual sessions: the rest of the chosen order, for "10 more". */
  const [manualRest, setManualRest] = useState<QueueItem[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const reviewCardRef = useRef<HTMLElement>(null);
  const cosmosShellRef = useRef<HTMLElement>(null);
  const [appliedChoice, setAppliedChoice] = useState("");
  const [appliedTiles, setAppliedTiles] = useState<string[]>([]);
  const [appliedWritten, setAppliedWritten] = useState("");
  const [appliedCovered, setAppliedCovered] = useState<string[]>([]);
  const [appliedVerdict, setAppliedVerdict] = useState<Verdict | null>(null);
  const [loading, setLoading] = useState(true);
  const reviewWidth = useStageWidth(cosmosShellRef, !loading);
  const [error, setError] = useState("");
  const [emptySelection, setEmptySelection] = useState(false);
  const [notice, setNotice] = useState("");
  const [speechAvailabilityVersion, refreshSpeechAvailability] = useState(0);
  useEffect(() => {
    const onReady = () => refreshSpeechAvailability((value) => value + 1);
    window.addEventListener("heuresis-speech-ready", onReady);
    return () => window.removeEventListener("heuresis-speech-ready", onReady);
  }, []);
  const [routeError, setRouteError] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [leftContextOpen, setLeftContextOpen] = useState(false);
  const [detailsPinned, setDetailsPinned] = useState(() => { try { return localStorage.getItem(DETAILS_PIN_KEY) === "1"; } catch { return false; } });
  // Android tablet below 1400 px: one side panel at a time, so the card keeps a readable width.
  const lastPanel = useRef<"left" | "right" | null>(null);
  useEffect(() => { if (leftContextOpen) lastPanel.current = "left"; }, [leftContextOpen]);
  useEffect(() => { if (detailsOpen) lastPanel.current = "right"; }, [detailsOpen]);
  useEffect(() => {
    if (!leftContextOpen || !detailsOpen || !isAndroidRuntime() || window.innerWidth >= 1400) return;
    if (lastPanel.current === "left") setDetailsOpen(false); else setLeftContextOpen(false);
  }, [leftContextOpen, detailsOpen]);
  const [whyOpen, setWhyOpen] = useState(false);
  const [addingDim, setAddingDim] = useState<DimensionId | null>(null);
  const [addingText, setAddingText] = useState("");
  const [relatedRows, setRelatedRows] = useState<RelatedCatalogueRow[]>([]);
  const [relatedContext, setRelatedContext] = useState<RelatedCatalogueRow[]>([]);
  const [relatedTerm, setRelatedTerm] = useState("");
  const [relatedReading, setRelatedReading] = useState("");
  const [relatedMeaning, setRelatedMeaning] = useState("");
  const [relationType, setRelationType] = useState<RelationType>("related");
  const [learningCounts, setLearningCounts] = useState<Record<string, LearningCounts>>({});
  const [selectedActions, setSelectedActions] = useState<Record<string, LearningAction[]>>({});
  const [signedImages, setSignedImages] = useState<Record<string, string>>({});
  const [events, setEvents] = useState<GradeEvent[] | null>(null);
  /** The pack's default direction, which also carries results recorded without a direction. */
  const [legacyId, setLegacyId] = useState<string | null>(null);
  const [results, setResults] = useState<SessionResult[]>([]);
  const [masteryMoment, setMasteryMoment] = useState<string | null>(null);
  const [roundStart, setRoundStart] = useState(0);
  const [method, setMethodState] = useState<ReviewMethod>(() => readReviewMethod());
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [hasWriting, setHasWriting] = useState(false);
  const [saidAnswer, setSaidAnswer] = useState(false);
  const [typed, setTyped] = useState("");
  const [suggestion, setSuggestion] = useState<AnswerSuggestion | null>(null);
  const [gradedMistake, setGradedMistake] = useState<ReviewCorrectionGrade | null>(null);
  const [gradeFeedback, setGradeFeedback] = useState<SessionResult | null>(null);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [correctionStatus, setCorrectionStatus] = useState<"synced" | "queued" | null>(null);
  const [missNote, setMissNote] = useState("");
  const [missNoteAdded, setMissNoteAdded] = useState(false);
  const [lastCorrection, setLastCorrection] = useState<ReviewCorrection | null>(null);
  const [noteToast, setNoteToast] = useState("");
  const pendingCorrectionRef = useRef<PendingMissedNote | null>(null);
  const noteInputRef = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const gradingLock = useRef(false);
  const sessionRef = useRef<string | null>(null);
  const routeAdvancing = useRef(false);
  const lastAutoAudioRef = useRef("");
  const learningInFlightRef = useRef(new Set<string>());

  const mode = config.mode;
  useAndroidStudyWakeLock(mode === "review");
  const relatedReview = config.relatedReview;
  const redesignReview = mode === "review" && !relatedReview;
  const isStudy21 = redesignReview && studyMode === "2.1";
  const lastAutoOpenIndex = useRef<number | null>(null);
  const preferredPanel = useRef<"language" | "knowledge">("language");
  const rememberStudy21Details = (open: boolean) => {
    lastAutoOpenIndex.current = index;
    setDetailsPinned(open);
    try { localStorage.setItem(DETAILS_PIN_KEY, open ? "1" : "0"); } catch { /* device only */ }
  };
  useEffect(() => {
    if (!isStudy21 || !revealed || !detailsPinned || lastAutoOpenIndex.current === index) return;
    lastAutoOpenIndex.current = index;
    setLeftContextOpen(window.innerWidth >= 1208 || preferredPanel.current === "language");
    setDetailsOpen(window.innerWidth >= 1208 || preferredPanel.current === "knowledge");
  }, [isStudy21, revealed, index, detailsPinned]);
  const studyBackground = useHeuresisBackground("heuresis-study");
  const sharedBackground = useHeuresisBackground("heuresis");
  const reviewWallpaper = activeWallpaper(studyBackground) ?? activeWallpaper(sharedBackground);
  const recommended = mode === "review" && !relatedReview && config.source === "recommended";
  const routeProgress = useMemo(() => {
    if (!config.reviewRouteToken) return null;
    try {
      const route = readReviewRoute(config.reviewRouteToken);
      const position = route.findIndex((entry) => entry.packId === config.packId);
      if (position < 0) return null;
      return {
        before: route.slice(0, position).reduce((sum, entry) => sum + entry.cardIds.length, 0),
        total: route.reduce((sum, entry) => sum + entry.cardIds.length, 0),
        hasNext: position < route.length - 1,
      };
    } catch { return null; }
  }, [config.reviewRouteToken, config.packId]);
  const item = queue[index] ?? null;
  const card = item ? cards.find((entry) => entry.id === item.cardId) ?? null : null;
  useEffect(() => { setEditOpen(false); }, [card?.id, index]);
  const templateFor = useCallback((entry: QueueItem | null) => {
    if (!entry) return null;
    return templates.find((template) => template.id === entry.templateId) ?? sessionTemplates[0] ?? templates[0] ?? null;
  }, [sessionTemplates, templates]);
  const template = templateFor(item);
  const progressDirectionIds = useMemo(() => defaultDirections(templates, legacyId).map((entry) => entry.id), [templates, legacyId]);
  const done = Boolean(queue.length && index >= queue.length);
  const appliedPack = packShape(pack) === "rule";
  /**
   * Where the card stood on the knowledge curve when it was shown. Kept for as long as it is on
   * screen, so grading it (which adds an event) does not change the question under the answer.
   */
  const shownCurve = useRef(new Map<string, ReturnType<typeof packCardProgress>["curve"]>());
  const appliedCurve = (() => {
    if (!appliedPack || !card || mode !== "review" || relatedReview) return undefined;
    const key = `${index}:${card.id}`;
    if (!shownCurve.current.has(key)) shownCurve.current.set(key, packCardProgress(true, card, events?.filter((entry) => entry.cardId === card.id) ?? null, null).curve);
    return shownCurve.current.get(key);
  })();
  const appliedQuestion = useMemo(() => {
    if (!appliedPack || !pack || !card || mode !== "review" || relatedReview) return null;
    return appliedReviewQuestion({ card, pack, cards, reviewNumber: reviewGradeCount(card), rung: appliedCurve?.rung });
  }, [appliedPack, pack, card, cards, mode, relatedReview, appliedCurve?.rung]); // eslint-disable-line react-hooks/exhaustive-deps
  const dimensions = appliedPack ? RULE_DIMS : pack && isConceptualPack(pack) ? CONCEPT_DIMS : LANGUAGE_DIMS;
  const structuredWords = Boolean(pack && !appliedPack && !isConceptualPack(pack));
  const blocks = parseBlocks(card);

  const setMethod = (next: ReviewMethod) => {
    if (method !== next) {
      setSaidAnswer(false);
      if (method === "hear") stopReviewAudio();
    }
    setMethodState(next);
    writeReviewMethod(next);
  };
  // The answering method is chosen for the whole review session, not per card.
  // A card's last method is saved for its history and counts, but must never
  // override the method the user most recently selected.
  useEffect(() => {
    if (mode !== "review" || method !== "hear" || !card) return;
    const front = template?.front.length ? template.front : [fieldByRole(pack?.cardType, "term")?.key].filter((key): key is string => Boolean(key));
    const listeningAvailable = Boolean(reviewSpokenPrompt(front ?? [], card.data, fieldByRole(pack?.cardType, "reading")?.key));
    if (!listeningAvailable) setMethodState("think");
  }, [mode, method, card?.id, template?.id, pack?.id]);

  const patchLocalCard = useCallback((cardId: string, updater: (card: CardWithStats) => CardWithStats) => {
    setCards((current) => current.map((entry) => entry.id === cardId ? updater(entry) : entry));
  }, []);

  // A correction is queued once for the rated attempt, not every time Enter is pressed
  // or the note is edited. saveReviewCorrection handles offline persistence and sync.
  const flushPendingCorrection = useCallback(async () => {
    const pending = pendingCorrectionRef.current;
    if (!pending || pending.submitted || !pending.explanation.trim()) return;
    pending.submitted = true;
    try {
      const { submitted: _submitted, repeated, ...payload } = pending;
      void _submitted;
      const status = await saveReviewCorrection(payload);
      setCorrectionStatus(status);
      setNoteToast(status === "queued" ? "Saved on this device · sync pending" : repeated ? "Note saved · also in your Mistake Log" : "Note saved");
    } catch (failure) {
      pending.submitted = false; // Same UUID on retry, never duplicate the correction.
      setNoteToast(failure instanceof Error ? `Note not saved: ${failure.message}` : "Note could not be saved");
    }
  }, []);

  useEffect(() => {
    if (!noteToast) return;
    const timer = window.setTimeout(() => setNoteToast(""), 2000);
    return () => window.clearTimeout(timer);
  }, [noteToast]);

  useEffect(() => {
    if (!redesignReview || !card || !template) { setLastCorrection(null); return; }
    let live = true;
    void loadReviewCorrections(card.id, template.id)
      .then((rows) => { if (live) setLastCorrection(rows[0] ?? null); })
      .catch(() => { if (live) setLastCorrection(null); });
    return () => { live = false; };
  }, [redesignReview, card?.id, template?.id]);

  const closeSession = useCallback(async () => {
    await flushPendingCorrection();
    stopReviewAudio();
    const id = sessionRef.current;
    if (!id) return;
    sessionRef.current = null;
    await finishStudySession(id).catch(() => undefined);
  }, [flushPendingCorrection]);

  useEffect(() => {
    if (!config.valid) {
      setError("This Heuresis popup is missing its topic.");
      setLoading(false);
      return;
    }
    let cancelled = false;

    async function open() {
      setLoading(true);
      setError("");
      try {
        if (!supabase) throw new Error("Supabase is not configured.");
        const auth = await supabase.auth.getSession();
        if (!auth.data.session) throw new Error("Sign in to the main Heuresis window first.");

        const [packs, collections] = await Promise.all([listPacks(), listCollections()]);
        const nextPack = packs.find((entry) => entry.id === config.packId) ?? null;
        if (!nextPack) throw new Error("This Heuresis topic no longer exists.");

        const wantsHistory = config.mode === "review" && !relatedReview;
        const [loadedCards, allTags, setup, contextRows, loadedHistory] = await Promise.all([
          relatedReview ? listRelatedCards(nextPack.id) : listCards(nextPack.id),
          listTags(),
          loadStudySetup(nextPack.id, nextPack.card_type_id),
          relatedReview ? listRelatedCatalogue(nextPack.id) : Promise.resolve([]),
          wantsHistory ? loadGradeEvents(nextPack.id) : Promise.resolve(null),
        ]);
        if (cancelled) return;

        const nextTemplates = setup.templates;
        // Templates that show the same fields are one direction (recommend.ts, canonicalDirections):
        // history and stored counts recorded under a duplicate are read as the canonical direction,
        // and a session asked for a duplicate runs (and records) in the canonical one.
        const history = reconcileGradeEvents(loadedHistory, nextTemplates, setup.defaultTemplateId);
        const allCards = relatedReview ? loadedCards : reconcileCardDirections(loadedCards, nextTemplates, setup.defaultTemplateId);
        const requestedIds = canonicalDirectionIds(config.templateIds.length ? config.templateIds : config.templateId ? [config.templateId] : [],
          nextTemplates, setup.defaultTemplateId);
        const requested = requestedIds.map((id) => nextTemplates.find((entry) => entry.id === id)).filter((entry): entry is StudyTemplate => Boolean(entry));
        const chosenTemplate = nextTemplates.find((entry) => entry.id === setup.defaultTemplateId) ?? nextTemplates[0] ?? null;
        const isRecommended = config.mode === "review" && !relatedReview && config.source === "recommended";
        const activeTemplates: StudyTemplate[] = requested.length
          ? requested
          : isRecommended || Boolean(config.reviewRouteToken)
            ? defaultDirections(nextTemplates, setup.defaultTemplateId)
            : chosenTemplate ? [chosenTemplate] : [];
        const progressPair = defaultDirections(nextTemplates, setup.defaultTemplateId).map((entry) => entry.id);
        if (config.mode === "review" && !activeTemplates.length) throw new Error("This topic has no review direction yet.");
        // Applied cards get one question per review whatever the direction; asking a second
        // direction in the same session would only repeat the card. They follow the knowledge curve.
        const spaced = packShape(nextPack) === "rule";
        if (spaced && config.mode === "review" && activeTemplates.length > 1) activeTemplates.splice(1);

        let nextQueue: QueueItem[] = [];
        let rest: QueueItem[] = [];
        const ready = allCards.filter(cardHasCompletedSort).filter((entry) => {
          if (config.mode !== "review") return true;
          if (!inReview(entry)) return false;
          const grades = history?.filter((event) => event.cardId === entry.id) ?? null;
          const oldState = assessState(directionEvidence(entry, null, grades)).state;
          const progress = packCardProgress(spaced, entry, grades, oldState, progressPair);
          const now = Date.now();
          const directions = activeTemplates.map((template) => template.id);
          return config.includeMastered && !config.masteredOnly
            ? reviewEligible(progress, grades, entry.stats.last_encountered_at, true, now, directions)
            : reviewEligibleForMode(progress, grades, entry.stats.last_encountered_at, config.masteredOnly, now, directions);
        });
        // A filtered or targeted review must never quietly fall back to every card.
        const selection = config.selectionToken ? readReviewSelection(config.packId, config.selectionToken) : [];
        if (config.selectionToken && !selection.length) throw new EmptySelection("This review selection has no cards.");
        if (isRecommended) {
          const legacy = legacyTemplateId(nextTemplates, setup.defaultTemplateId);
          const directions = activeTemplates.map((entry) => ({ templateId: entry.id, label: entry.name, front: entry.front, legacy: entry.id === legacy }));
          const size = config.count === "all" ? ready.length * directions.length : config.count;
          nextQueue = recommendSession({ cards: ready, directions, events: history, size })
            .map((rec) => ({ cardId: rec.cardId, templateId: rec.templateId, reasons: rec.reasons, state: rec.state }));
        } else {
          let pool = relatedReview
            ? [...allCards].filter(inReview)
            : config.mode === "sort"
              ? (config.source === "unsorted" ? allCards.filter((entry) => !cardHasCompletedSort(entry)) : sourceCards(allCards, config.source))
              : sourceCards(ready, config.source === "unsorted" ? "all" : config.source);
          if (selection.length && config.mode === "review") {
            const positions = new Map(selection.map((id, i) => [id, i]));
            pool = pool.filter((entry) => positions.has(entry.id))
              .sort((a, b) => (positions.get(a.id) ?? 0) - (positions.get(b.id) ?? 0));
          }
          if (!relatedReview && config.tagIds.length) pool = pool.filter((entry) => config.tagIds.every((id) => entry.tags.some((tag) => tag.id === id)));
          if (!relatedReview && config.reviewFlags.length) pool = pool.filter((entry) => config.reviewFlags.every((flag) =>
            flag === "favourite" ? entry.favourite : flag === "important" ? (entry.data["_review_important"] === "true" || entry.tags.some((tag) => tag.name.toLowerCase() === "important")) : flag === "missed" ? entry.stats.again_count >= 2 : true));
          if (!relatedReview && config.query) {
            const q = config.query.toLocaleLowerCase();
            pool = pool.filter((entry) => [
              entry.note ?? "",
              ...entry.tags.map((tag) => tag.name),
              ...Object.values(entry.data).flatMap((value) => Array.isArray(value) ? value : [value]).filter((value): value is string => typeof value === "string"),
            ].join(" ").toLocaleLowerCase().includes(q));
          }
          if (!relatedReview && config.mode === "review") {
            pool = pool.filter((entry) => {
              const grades = history?.filter((event) => event.cardId === entry.id) ?? null;
              const oldState = assessState(directionEvidence(entry, null, grades)).state;
              const progress = packCardProgress(spaced, entry, grades, oldState, progressPair);
              const now = Date.now();
              const directions = activeTemplates.map((template) => template.id);
              return config.includeMastered && !config.masteredOnly
                ? reviewEligible(progress, grades, entry.stats.last_encountered_at, true, now, directions)
                : reviewEligibleForMode(progress, grades, entry.stats.last_encountered_at, config.masteredOnly, now, directions);
            });
          }
          if (config.order === "random") pool = shuffle(pool);
          else if (config.order === "weakest") pool.sort((a, b) => {
            const progress = (entry: CardWithStats) => {
              const grades = history?.filter((event) => event.cardId === entry.id) ?? null;
              return packCardProgress(spaced, entry, grades, assessState(directionEvidence(entry, null, grades)).state);
            };
            const left = progress(a); const right = progress(b);
            return (left.bars + (left.mastered ? 1 : 0)) - (right.bars + (right.mastered ? 1 : 0));
          });
          else if (config.order === "oldest") pool.sort((a, b) => {
            const lastGrade = (id: string, fallback: string | null) => {
              const times = history?.filter((event) => event.cardId === id).map((event) => event.at) ?? [];
              return times.length ? Math.max(...times) : Date.parse(fallback ?? "") || 0;
            };
            return lastGrade(a.id, a.stats.last_encountered_at) - lastGrade(b.id, b.stats.last_encountered_at);
          });
          // Manual sessions alternate the chosen directions, as before.
          const all = pool.map((entry, position) => ({
            cardId: entry.id,
            templateId: config.mode === "review" && activeTemplates.length ? (() => {
              const grades = history?.filter((grade) => grade.cardId === entry.id).sort((a, b) => b.at - a.at) ?? [];
              const oldState = assessState(directionEvidence(entry, null, grades)).state;
              const pending = packCardProgress(spaced, entry, grades, oldState, progressPair).pendingDirections ?? [];
              const outstanding = activeTemplates.filter((choice) => !pending.includes(choice.id));
              const possible = outstanding.length ? outstanding : activeTemplates;
              const last = grades[0]?.templateId;
              const previous = possible.findIndex((choice) => choice.id === last);
              const idx = previous >= 0 ? (previous + 1) % possible.length : (reviewGradeCount(entry) % possible.length);
              return possible[idx].id;
            })() : null,
            reasons: [], state: null,
          } satisfies QueueItem));
          const limit = config.count === "all" ? all.length : Math.min(config.count, all.length);
          nextQueue = all.slice(0, limit);
          rest = all.slice(limit);
        }
        if (!nextQueue.length) {
          throw new EmptySelection(relatedReview
            ? "There are no related words to review yet."
            : config.mode === "sort"
              ? "There are no cards in this sorting selection."
              : config.masteredOnly
                ? "No Mastered cards are available to review today. Newly mastered cards become available for optional practice tomorrow."
                : "There are no sorted cards in this review selection. Use Sort first, or change the selection in Adjust.");
        }

        const sessionTemplateId = activeTemplates.length === 1 ? activeTemplates[0].id : null;
        const sessionId = await startHeuresisSession(nextPack.id, relatedReview ? "related" : config.mode === "sort" ? "sort" : "flashcards", sessionTemplateId);
        if (cancelled) {
          await finishStudySession(sessionId).catch(() => undefined);
          return;
        }
        sessionRef.current = sessionId;

        if (config.mode === "review") {
          await recordStudyEvent({ cardId: nextQueue[0].cardId, packId: nextPack.id, sessionId, templateId: nextQueue[0].templateId, eventType: "encountered" });
        }

        const counts = config.mode === "review" ? await getLearningCounts(nextQueue.map((entry) => entry.cardId)).catch(() => ({})) : {};
        setPack(nextPack);
        setReviewCollection(collections.find((entry) => entry.id === nextPack.collection_id) ?? null);
        setCards(allCards);
        setTags(allTags);
        setTemplates(nextTemplates);
        setSessionTemplates(activeTemplates);
        setQueue(nextQueue);
        setManualRest(rest);
        setIndex(0);
        setRevealed(config.mode === "sort");
        setLearningCounts(counts);
        setRelatedContext(contextRows);
        setEvents(history);
        setLegacyId(legacyTemplateId(nextTemplates, setup.defaultTemplateId));
        setResults([]);
        setRoundStart(0);
        document.title = `${relatedReview ? "Related" : config.mode === "sort" ? "Sort" : "Review"} · ${nextPack.title} · Heuresis`;
      } catch (openError) {
        setEmptySelection(openError instanceof EmptySelection);
        setError(openError instanceof Error ? openError.message : "Could not open Heuresis.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void open();
    const onPageHide = () => { void closeSession(); };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      cancelled = true;
      window.removeEventListener("pagehide", onPageHide);
      void closeSession();
    };
  }, [config, closeSession, relatedReview]);

  // Review all is one uninterrupted flow. Finish each topic's Supabase session
  // before replacing this popup's URL with the next topic and its exact due cards.
  useEffect(() => {
    if (!done || !pack || !config.reviewRouteToken || routeAdvancing.current) return;
    let params: URLSearchParams | null;
    try {
      params = nextReviewRouteParams(config.reviewRouteToken, pack.id, config.masteredOnly);
    } catch (failure) {
      setRouteError(failure instanceof Error ? failure.message : "Could not continue Review all.");
      return;
    }
    if (!params) return; // Last topic: retain the normal completion summary.
    const nextParams = params;
    routeAdvancing.current = true;
    void closeSession().then(() => {
      const nextUrl = new URL(window.location.href);
      nextUrl.search = nextParams.toString();
      window.location.replace(nextUrl.toString());
    }).catch((failure) => {
      routeAdvancing.current = false;
      setRouteError(failure instanceof Error ? failure.message : "Could not open the next Review topic.");
    });
  }, [done, pack?.id, config.reviewRouteToken, closeSession]);

  useEffect(() => {
    if (!card || !pack || !structuredWords || relatedReview) {
      setRelatedRows([]);
      return;
    }
    let alive = true;
    void listRelatedCatalogue(pack.id, card.id)
      .then((rows) => { if (alive) setRelatedRows(rows); })
      .catch(() => { if (alive) setRelatedRows([]); });
    return () => { alive = false; };
  }, [card?.id, pack?.id, structuredWords, relatedReview]);

  useEffect(() => {
    const paths = blocks.filter((block): block is WorkspaceImageBlock => block.type === "image").map((block) => block.path);
    let alive = true;
    if (!paths.length) {
      setSignedImages({});
      return;
    }
    void signHeuresisCardImages(paths)
      .then((urls) => { if (alive) setSignedImages(urls); })
      .catch(() => { if (alive) setSignedImages({}); });
    return () => { alive = false; };
  }, [card?.id, card?.updated_at]);

  // Hear is a first-class review method, not a separate switch layered on other methods.
  // A new listening question is spoken once; never pronounce a hidden answer.
  useEffect(() => {
    if (method !== "hear") { lastAutoAudioRef.current = ""; return; }
    if (mode !== "review" || revealed || !card || !pack || !template) return;
    const front = template.front.length ? template.front : [fieldByRole(pack.cardType, "term")?.key].filter((key): key is string => Boolean(key));
    const readingKey = fieldByRole(pack.cardType, "reading")?.key;
    const spoken = reviewSpokenPrompt(front, card.data, readingKey);
    if (!spoken) return;
    const marker = `${card.id}:${template.id}:${index}`;
    if (lastAutoAudioRef.current === marker) return;
    const termKey = fieldByRole(pack.cardType, "term")?.key;
    const meaningKey = fieldByRole(pack.cardType, "meaning")?.key;
    const role: ReviewSpeechRole = spoken.key === termKey ? "term" : spoken.key === meaningKey ? "meaning" : "other";
    const speechLocale = reviewSpeechLanguage(spoken.text, pack.title + " " + template.name, pack.cardType?.name ?? "", role);
    // Do not discard a persisted Hear preference while the native TTS engine initialises.
    if (window.HeuresisAndroidSpeech && !window.HeuresisAndroidSpeech.isReady()) return;
    if (speakReviewText(spoken.text, speechLocale, () => { void markLearning(["hear"]); })) {
      lastAutoAudioRef.current = marker;
    } else {
      setMethodState("think");
      writeReviewMethod("think");
      setNotice("Audio is unavailable on this device. Switched to Think.");
    }
  }, [method, mode, revealed, card?.id, pack?.id, template?.id, index, speechAvailabilityVersion]);

  // Keep both Review side panels visible as the session progresses; only legacy Sort uses the pinned drawer.
  useEffect(() => {
    if (mode === "sort" && !detailsPinned) setDetailsOpen(false);
    setWhyOpen(false);
    setAddingDim(null);
    setAddingText("");
    setRelatedTerm("");
    setRelatedReading("");
    setRelatedMeaning("");
    setRelationType("related");
    setNotice("");
    setTyped("");
    setSuggestion(null);
  }, [index, queue]);

  const unsavedDraft = Boolean(addingDim && (addingText.trim() || relatedTerm.trim() || relatedReading.trim() || relatedMeaning.trim()));

  async function saveTextBlock(dimension: DimensionId) {
    if (!card || !addingText.trim() || busy) return;
    setBusy(true); setNotice("");
    try {
      const next: WorkspaceBlock[] = [...blocks, { id: crypto.randomUUID(), type: "text", text: addingText.trim(), dim: dimension }];
      const data = await patchCardData(card.id, { [WORKSPACE_BLOCKS_KEY]: serialiseBlocks(next) });
      patchLocalCard(card.id, (entry) => ({ ...entry, data, updated_at: new Date().toISOString() }));
      setAddingText(""); setAddingDim(null); setNotice("Saved to this card.");
    } catch (saveError) {
      setNotice(saveError instanceof Error ? saveError.message : "Could not save this card knowledge.");
    } finally { setBusy(false); }
  }

  async function removeTextBlock(blockId: string) {
    if (!card || busy) return;
    setBusy(true); setNotice("");
    try {
      const next = blocks.filter((block) => block.id !== blockId);
      const data = await patchCardData(card.id, { [WORKSPACE_BLOCKS_KEY]: serialiseBlocks(next) });
      patchLocalCard(card.id, (entry) => ({ ...entry, data, updated_at: new Date().toISOString() }));
    } catch (removeError) {
      setNotice(removeError instanceof Error ? removeError.message : "Could not remove this note.");
    } finally { setBusy(false); }
  }

  async function saveRelated() {
    if (!card || !pack || busy) return;
    const term = relatedTerm.trim();
    const meaning = relatedMeaning.trim();
    if (!term) { setNotice("Add the related word or expression."); return; }
    if (!meaning) { setNotice("Add a meaning so this word is usable later."); return; }
    setBusy(true); setNotice("");
    try {
      await addRelatedWord({ sourceCardId: card.id, term, reading: relatedReading, meaning, relationType });
      setRelatedRows(await listRelatedCatalogue(pack.id, card.id));
      setRelatedTerm(""); setRelatedReading(""); setRelatedMeaning(""); setRelationType("related"); setAddingDim(null);
      setNotice("Saved to Words.");
    } catch (saveError) {
      setNotice(saveError instanceof Error ? saveError.message : "Could not save the related word.");
    } finally { setBusy(false); }
  }

  async function removeRelation(row: RelatedCatalogueRow) {
    if (busy) return;
    setBusy(true); setNotice("");
    try {
      await removeRelatedRelation(row.relation_id);
      setRelatedRows((current) => current.filter((entry) => entry.relation_id !== row.relation_id));
    } catch (removeError) {
      setNotice(removeError instanceof Error ? removeError.message : "Could not remove this relation.");
    } finally { setBusy(false); }
  }

  async function markLearning(actions: LearningAction[]) {
    if (!card || !pack || !sessionRef.current) return;
    const cardId = card.id;
    const alreadySelected = new Set(selectedActions[cardId] ?? []);
    const pending = Array.from(new Set(actions)).filter((action) => !alreadySelected.has(action) && !learningInFlightRef.current.has(cardId + ":" + action));
    if (!pending.length) return;
    for (const action of pending) learningInFlightRef.current.add(cardId + ":" + action);
    try {
      for (const action of pending) {
        const result = await toggleLearningAction({ cardId, packId: pack.id, sessionId: sessionRef.current, action });
        setSelectedActions((current) => {
          const previous = current[cardId] ?? [];
          const next = result.selected ? (previous.includes(action) ? previous : [...previous, action]) : previous.filter((entry) => entry !== action);
          return { ...current, [cardId]: next };
        });
        setLearningCounts((current) => ({
          ...current,
          [cardId]: { ...(current[cardId] ?? EMPTY_LEARNING_COUNTS), [action]: result.count },
        }));
      }
    } catch (actionError) {
      setNotice(actionError instanceof Error ? actionError.message : "Could not save the practice action.");
    } finally {
      for (const action of pending) learningInFlightRef.current.delete(cardId + ":" + action);
    }
  }

  /** Values the typed answer is compared with: this direction's answer fields. */
  function answerValues(): ExpectedAnswer[] {
    if (!card) return [];
    const type = pack?.cardType;
    const keys = template?.back.length ? template.back : [fieldByRole(type, "meaning")?.key ?? type?.field_schema[1]?.key].filter((key): key is string => Boolean(key));
    // The meaning of a word is a gloss (it may list alternatives with commas); terms,
    // readings and the translation of a sentence are compared as written.
    const termKey = fieldByRole(type, "term")?.key ?? type?.field_schema[0]?.key;
    const wordCard = isWordSized(fieldText(card.data, termKey));
    const meaningKey = fieldByRole(type, "meaning")?.key;
    return keys.map((key) => ({
      value: fieldText(card.data, key),
      kind: (wordCard && key === meaningKey ? "gloss" : "exact") as AnswerKind,
    })).filter((entry) => entry.value);
  }

  /** One question replaces the definition flip for Applied cards, but uses the same
   * reveal event, Review grade and SRS scheduling as every other card. */
  function appliedInputReady(): boolean {
    if (!appliedQuestion) return true;
    if (appliedQuestion.format === "choice") return Boolean(appliedChoice);
    if (appliedQuestion.format === "build") return appliedTiles.length === appliedQuestion.tiles.length;
    if (appliedQuestion.format === "judge") return Boolean(appliedWritten.trim());
    if (appliedQuestion.format === "type") return Boolean(appliedWritten.trim());
    return false;
  }

  function confirmAppliedSelfCheck() {
    if (!appliedQuestion || appliedQuestion.format !== "judge" || !revealed || appliedVerdict) return;
    setAppliedVerdict(checkExercise(appliedQuestion, { format: "judge", text: appliedWritten, covered: appliedCovered }));
  }

  async function reveal(unknown = false) {
    if (!card || !pack || !template || !sessionRef.current || revealed || busy) return;
    if (appliedQuestion && !unknown && !appliedInputReady()) {
      setNotice("Answer the question first, or choose I don't know.");
      return;
    }
    setBusy(true); setNotice("");
    try {
      await recordStudyEvent({ cardId: card.id, packId: pack.id, sessionId: sessionRef.current, templateId: template.id, eventType: "revealed" });
      if (appliedQuestion) {
        if (unknown) {
          setAppliedVerdict({ correct: false, response: "", expected: appliedQuestion.solution, message: "Not recalled this time." });
        } else if (appliedQuestion.format === "choice") {
          setAppliedVerdict(checkExercise(appliedQuestion, { format: "choice", choiceId: appliedChoice }));
        } else if (appliedQuestion.format === "build") {
          setAppliedVerdict(checkExercise(appliedQuestion, { format: "build", tileIds: appliedTiles }));
        } else if (appliedQuestion.format === "type") {
          setAppliedVerdict(checkExercise(appliedQuestion, { format: "type", text: appliedWritten }));
        }
        // For a written case, reveal the reference points first; the user then ticks
        // what was genuinely in their answer before the SRS rating becomes available.
        setRevealed(true);
        return;
      }
      if (method === "type" && typed.trim()) {
        const values = answerValues();
        const suggested = suggestResult(typed, values);
        const chineseExpected = values.some((entry) => /\p{Script=Han}/u.test(typeof entry === "string" ? entry : entry.value));
        if (chineseExpected && templateDirection(pack, template) === "production" && !/\p{Script=Han}/u.test(typed)) {
          const readingKey = fieldByRole(pack.cardType, "reading")?.key;
          const readingSuggestion = suggestChineseReading(typed, fieldText(card.data, readingKey));
          setSuggestion(readingSuggestion ?? (suggested?.grade === "good"
            ? { ...suggested, grade: "hard", reason: "Reading matches, but the Chinese characters were not entered." }
            : suggested));
        } else setSuggestion(suggested);
      }
      setRevealed(true);
      if (structuredWords && readAutoPronunciation()) {
        const termKey = fieldByRole(pack.cardType, "term")?.key ?? pack.cardType?.field_schema[0]?.key;
        const source = fieldText(card.data, termKey);
        const locale = targetSpeechLocale((reviewCollection ? languageFromCollection(reviewCollection) : null)
          ?? languageFromName(pack.title) ?? languageFromName(pack.cardType?.name) ?? languageFromScript(source));
        // Automatic reinforcement is not evidence of a listening-first attempt.
        if (source && locale && canSpeak(locale) && !(method === "hear" && template.front.includes(termKey ?? ""))) {
          speakReviewText(writtenForm(source), locale);
        }
      }
      // Record observed practice, not merely the selected input mode.
      if ((method === "handwrite" && hasWriting) || (method === "say" && saidAnswer) || (method === "type" && typed.trim())) void markLearning([method]);
      if (method === "hear" && saidAnswer) void markLearning(["say"]);
    } catch (revealError) {
      setNotice(revealError instanceof Error ? revealError.message : "Could not record reveal.");
    } finally { setBusy(false); }
  }

  /** Records the next step's encounter (as Review always has) and moves on. */
  async function advance(nextQueue: QueueItem[], nextIndex: number) {
    if (!pack || !sessionRef.current) return;
    void flushPendingCorrection(); // Do not hold up the next card for network synchronisation.
    const nextItem = nextQueue[nextIndex];
    if (nextItem) {
      await recordStudyEvent({ cardId: nextItem.cardId, packId: pack.id, sessionId: sessionRef.current, templateId: nextItem.templateId, eventType: "encountered" });
    }
    setIndex(nextIndex);
    setMasteryMoment(null);
    setGradeFeedback(null);
    setRevealed(false);
    setAppliedChoice(""); setAppliedTiles([]); setAppliedWritten(""); setAppliedCovered([]); setAppliedVerdict(null);
    setTyped(""); setSuggestion(null); setGradedMistake(null); setCorrectionOpen(false); setCorrectionStatus(null); setMissNote(""); setMissNoteAdded(false); setHasWriting(false); setSaidAnswer(false); setConnectionsOpen(false);
    stopReviewAudio();
  }

  async function answer(grade: StudyGrade): Promise<boolean> {
    if (!card || !pack || !template || !item || !sessionRef.current || !revealed || busy || gradingLock.current || unsavedDraft || gradedMistake) return false;
    if (appliedQuestion && !appliedVerdict) return false;
    if (appliedQuestion && appliedVerdict && ((appliedVerdict.correct && grade === "again")
      || (!appliedVerdict.correct && (grade === "good" || grade === "easy")))) return false;
    gradingLock.current = true; setBusy(true); setNotice("");
    try {
      await recordStudyEvent({ cardId: card.id, packId: pack.id, sessionId: sessionRef.current, templateId: template.id, eventType: grade });
      // Count the method used on each completed attempt, not just a click.
      try {
        const countedMethod: ReviewMethod = appliedQuestion ? (appliedQuestion.format === "judge" || appliedQuestion.format === "type" ? "type" : "think") : method;
        const updated = countReviewMethod(reviewMethodCounts(card, learningCounts[card.id]), countedMethod);
        const data = await patchCardData(card.id, {
          [REVIEW_METHOD_COUNTS_KEY]: JSON.stringify(updated),
          [REVIEW_LAST_METHOD_KEY]: countedMethod,
        });
        patchLocalCard(card.id, (entry) => ({ ...entry, data }));
      } catch {
        setNotice("Review saved, but the learning-method count could not be synchronised.");
      }
      const stateBefore = item.state ?? (events ? assessState(directionEvidence(card, template.id, events, { includeUnattributed: template.id === legacyId })).state : null);
      const previousGrades = events?.filter((event) => event.cardId === card.id) ?? null;
      const legacyState = assessState(directionEvidence(card, null, previousGrades)).state;
      const before = packCardProgress(appliedPack, card, previousGrades, legacyState, progressDirectionIds);
      const graded = { cardId: card.id, templateId: template.id, grade, at: Date.now() };
      const after = packCardProgress(appliedPack, card, previousGrades ? [...previousGrades, graded] : null, legacyState, progressDirectionIds);
      const result: SessionResult = { cardId: card.id, templateId: template.id, grade, stateBefore,
        barsBefore: before.bars, barsAfter: after.bars, masteredBefore: before.mastered, masteredAfter: after.mastered };
      setResults((current) => [...current, result]);
      setGradeFeedback(result);
      // Local evidence, so retries and the summary see this answer at once.
      setEvents((current) => current ? [...current, graded] : current);
      const didMaster = isSuccess(grade) && !before.mastered && after.mastered;
      // Do not present a newly Mastered card again later in this automatic queue.
      const remainingQueue = didMaster && !config.includeMastered
        ? queue.filter((candidate, position) => position <= index || candidate.cardId !== card.id)
        : queue;
      if (remainingQueue !== queue) {
        setQueue(remainingQueue);
        setManualRest((current) => current.filter((candidate) => candidate.cardId !== card.id));
      }
      if (grade === "again" || grade === "hard") {
        // Record the result immediately; the optional explanation never controls grading.
        setGradedMistake(grade);
        if (redesignReview) {
          setMissNote(""); setMissNoteAdded(false);
          pendingCorrectionRef.current = {
            id: crypto.randomUUID(), cardId: card.id, packId: pack.id,
            sessionId: sessionRef.current, templateId: template.id, grade,
            attempt: appliedQuestion ? (appliedVerdict?.response || appliedWritten) : method === "type" ? typed : "",
            referenceAnswer: appliedQuestion?.solution ?? answerValues().map((value) => typeof value === "string" ? value : value.value).filter(Boolean).join(" · "),
            explanation: "", repeated: suggestRelearning([...(events ?? []), graded].filter((entry) => entry.cardId === card.id)), submitted: false,
          };
        }
      } else {
        if (didMaster) {
          setMasteryMoment(card.id);
          await new Promise<void>((resolve) => window.setTimeout(resolve,
            window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 700 : 1250));
        } else if (redesignReview && events) {
          // Keep the confirmed +1 and new-bar animation on screen before advancing.
          // A successful direction awaiting its reverse never claims an unearned bar.
          await new Promise<void>((resolve) => window.setTimeout(resolve,
            after.bars > before.bars && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1050 : 600));
        }
        await advance(remainingQueue, index + 1);
      }
      return true;
    } catch (answerError) {
      setNotice(answerError instanceof Error ? answerError.message : "Could not save the result.");
      return false;
    } finally { gradingLock.current = false; setBusy(false); }
  }

  /**
   * Review → Learn. Only the card's phase changes (and a new Learning cycle starts): its
   * review grades, statistics and history stay exactly as they are.
   */
  async function sendBackToLearning(reason: "relearn" | "repeated-mistakes" = "relearn") {
    if (!card || busy || !inReview(card)) return;
    void flushPendingCorrection();
    setBusy(true); setNotice("");
    try {
      const updated = await saveAcquisition(card, enterLearning(readAcquisition(card.data), reason));
      patchLocalCard(card.id, () => updated);
      // A card sent to Learning must disappear from every remaining Review direction.
      const remaining = queue.filter((entry) => entry.cardId !== card.id);
      setQueue(remaining);
      await advance(remaining, index);
      window.dispatchEvent(new Event("heuresis:study-changed"));
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : "Could not send this card to Learning.");
    } finally { setBusy(false); }
  }

  async function flagCurrentCard() {
    if (!card || busy || readRedFlag(card)) return;
    setBusy(true); setNotice("");
    try {
      const saved = await flagForPractice(card.id, template?.id ?? null);
      patchLocalCard(card.id, (entry) => ({ ...entry, data: { ...entry.data, [RED_FLAG_KEY]: saved.data[RED_FLAG_KEY] } }));
      setNotice("Flagged. In Study, choose Review → Review red flags.");
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : "Could not flag this card.");
    } finally { setBusy(false); }
  }

  function selectGrade(grade: StudyGrade) {
    if (busy || correctionOpen || gradedMistake) return;
    if (appliedQuestion && (!appliedVerdict || (appliedVerdict.correct && grade === "again")
      || (!appliedVerdict.correct && (grade === "good" || grade === "easy")))) return;
    void answer(grade);
  }

  async function saveCorrection(id: string, attempt: string, explanation: string): Promise<void> {
    if (!card || !pack || !template || !sessionRef.current || !gradedMistake || !correctionOpen) {
      throw new Error("This review has changed. Open the explanation again.");
    }
    const status = await saveReviewCorrection({
      id, cardId: card.id, packId: pack.id, sessionId: sessionRef.current,
      templateId: template.id, grade: gradedMistake, attempt,
      referenceAnswer: answerValues().map((value) => typeof value === "string" ? value : value.value).filter(Boolean).join(" · "),
      explanation,
    });
    setCorrectionStatus(status);
    setCorrectionOpen(false);
  }

  const roundResults = results.slice(roundStart);
  const retryableThisRound = Array.from(new Map(roundResults.filter((entry) => entry.grade === "again" || entry.grade === "hard").map((entry) => [candidateKey(entry.cardId, entry.templateId ?? ""), entry])).values());

  async function retryMissed() {
    if (!pack || !retryableThisRound.length || busy || mode !== "review") return;
    setBusy(true); setNotice("");
    try {
      // Same session: practice marks already made for a card stay (the practice RPC toggles
      // per session and card, so marking again would remove them). Both directions of one
      // card are kept apart, and never right after the card just answered.
      const lastCard = results[results.length - 1]?.cardId;
      const nextQueue = spaceSameCards(retryableThisRound.map((entry) => ({ cardId: entry.cardId, templateId: entry.templateId, reasons: ["Missed or partial earlier in this session."], state: "needs-work" as KnowledgeState })), lastCard ? [lastCard] : []);
      setQueue(nextQueue);
      setRoundStart(results.length);
      await advance(nextQueue, 0);
    } catch (retryError) {
      setNotice(retryError instanceof Error ? retryError.message : "Could not start the retry.");
    } finally { setBusy(false); }
  }

  /** Ten more cards: the next recommendations (never this session's cards), or the next in the chosen order. */
  function moreItems(): QueueItem[] {
    if (recommended) {
      const exclude = new Set(results.map((entry) => candidateKey(entry.cardId, entry.templateId ?? "")));
      const directions = sessionTemplates.map((entry) => ({ templateId: entry.id, label: entry.name, front: entry.front, legacy: entry.id === legacyId }));
      const lastCard = results[results.length - 1]?.cardId;
      const answered = new Set(results.map((entry) => entry.cardId));
      const eligibleCards = cards.filter(cardHasCompletedSort).filter((entry) => {
        if (answered.has(entry.id)) return false;
        const grades = events?.filter((event) => event.cardId === entry.id) ?? null;
        const oldState = assessState(directionEvidence(entry, null, grades)).state;
        const progress = packCardProgress(appliedPack, entry, grades, oldState, progressDirectionIds);
        const now = Date.now();
        const directions = sessionTemplates.map((item) => item.id);
        return config.includeMastered && !config.masteredOnly
          ? reviewEligible(progress, grades, entry.stats.last_encountered_at, true, now, directions)
          : reviewEligibleForMode(progress, grades, entry.stats.last_encountered_at, config.masteredOnly, now, directions);
      });
      return recommendSession({ cards: eligibleCards, directions, events, size: MORE_SIZE, exclude, recent: lastCard ? [lastCard] : [] })
        .map((rec) => ({ cardId: rec.cardId, templateId: rec.templateId, reasons: rec.reasons, state: rec.state }));
    }
    return manualRest.slice(0, MORE_SIZE);
  }
  // Scored only at the end of a round: scoring every card on every keystroke would be wasteful.
  const moreQueue = useMemo(() => done && mode === "review" && !relatedReview ? moreItems() : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [done, results.length, manualRest, events, cards, mode, relatedReview, legacyId]);
  const moreAvailable = moreQueue.length > 0;

  async function continueWithMore() {
    if (!pack || busy) return;
    const next = moreQueue;
    if (!next.length) return;
    setBusy(true); setNotice("");
    try {
      setQueue(next);
      if (!recommended) setManualRest((current) => current.slice(next.length));
      setRoundStart(results.length);
      await advance(next, 0);
    } catch (moreError) {
      setNotice(moreError instanceof Error ? moreError.message : "Could not continue.");
    } finally { setBusy(false); }
  }

  async function setInterest(rank: number | null) {
    if (!card || busy) return;
    const previous = card.interest_rank;
    patchLocalCard(card.id, (entry) => ({ ...entry, interest_rank: rank, interesting: Boolean(rank && rank >= 4) }));
    setBusy(true); setNotice("");
    try { await setSortInterest(card.id, rank); }
    catch (saveError) {
      patchLocalCard(card.id, (entry) => ({ ...entry, interest_rank: previous, interesting: Boolean(previous && previous >= 4) }));
      setNotice(saveError instanceof Error ? saveError.message : "Could not save interest.");
    } finally { setBusy(false); }
  }

  async function toggleBadge(tag: HeuresisTag) {
    if (!card || busy) return;
    const badgeIds = new Set(card.tags.filter((entry) => entry.is_badge).map((entry) => entry.id));
    if (badgeIds.has(tag.id)) badgeIds.delete(tag.id); else badgeIds.add(tag.id);
    const preserved = card.tags.filter((entry) => !entry.is_badge);
    const selected = tags.filter((entry) => entry.is_badge && badgeIds.has(entry.id));
    const nextTags = [...preserved, ...selected];
    const previous = card.tags;
    patchLocalCard(card.id, (entry) => ({ ...entry, tags: nextTags }));
    setBusy(true); setNotice("");
    try { await setSortTags(card.id, nextTags.map((entry) => entry.id)); }
    catch (saveError) {
      patchLocalCard(card.id, (entry) => ({ ...entry, tags: previous }));
      setNotice(saveError instanceof Error ? saveError.message : "Could not save badges.");
    } finally { setBusy(false); }
  }

  async function nextSort() {
    if (!card || busy || unsavedDraft) return;
    setBusy(true); setNotice("");
    try {
      const data = await markCardSorted(card);
      patchLocalCard(card.id, (entry) => ({ ...entry, data, updated_at: new Date().toISOString() }));
      setIndex((value) => value + 1);
    } catch (saveError) {
      setNotice(saveError instanceof Error ? saveError.message : "Could not mark this card as sorted.");
    } finally { setBusy(false); }
  }

  function skipSort() {
    if (busy || unsavedDraft) return;
    setIndex((value) => value + 1);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || event.repeat) return;
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target?.matches("input,textarea,select,[contenteditable=true]"));
      if (editOpen) return; // Never trigger review shortcuts while editing card content.
      if (correctionOpen && !redesignReview) {
        if (event.key === "Escape" && !busy) { event.preventDefault(); setCorrectionOpen(false); }
        return; // Do not grade again or close the review while recording a correction.
      }
      if (gradedMistake) {
        if (redesignReview && target?.closest(".review-note-input")) {
          if (event.key === "Escape") { event.preventDefault(); target.blur(); }
          return; // Enter and Shift+Enter are handled in the textarea itself.
        }
        if (isStudy21 && event.key === "Escape" && (leftContextOpen || detailsOpen)) {
          event.preventDefault(); setLeftContextOpen(false); setDetailsOpen(false); rememberStudy21Details(false); return;
        }
        // Let focused buttons handle Enter themselves; otherwise Enter advances.
        if (target?.closest("button,[role=button]") && (event.key === "Enter" || event.key === " ")) return;
        if (!typing && !busy && event.key === "Enter") { event.preventDefault(); void advance(queue, index + 1); }
        return;
      }
      // Space/Enter on a focused button must activate that button, not reveal the card.
      if (target?.closest("button,[role=button]") && (event.key === " " || event.key === "Enter")) return;
      if (event.key === "Escape" && !typing) {
        event.preventDefault();
        if (whyOpen) { setWhyOpen(false); return; }
        if (isStudy21 && (leftContextOpen || detailsOpen)) { setLeftContextOpen(false); setDetailsOpen(false); rememberStudy21Details(false); return; }
        if (mode === "sort" && detailsOpen && !detailsPinned) { setDetailsOpen(false); return; }
        void closeSession().then(() => closeDesktopWindow());
        return;
      }
      if (typing || !card || busy || done) return;
      if (mode === "review") {
        // Applied requires an explicit answer. Do not accidentally reveal from Space
        // while the learner is choosing or ordering their answer.
        if (appliedQuestion && !revealed && (event.key === " " || event.key === "Enter")) return;
        if (!revealed && (event.key === " " || event.key === "Enter")) { event.preventDefault(); void reveal(); return; }
        const grades: Record<string, StudyGrade> = { "1": "again", "2": "hard", "3": "good", "4": "easy" };
        const grade = grades[event.key];
        if (revealed && grade) { event.preventDefault(); selectGrade(grade); return; }
        if (revealed && event.key === "Enter" && suggestion && !appliedQuestion) { event.preventDefault(); selectGrade(suggestion.grade); return; }
        if (isStudy21 && (event.key.toLowerCase() === "e" || event.key.toLowerCase() === "d")) {
          event.preventDefault();
          const language = event.key.toLowerCase() === "e";
          const next = language ? !leftContextOpen : !detailsOpen;
          preferredPanel.current = language ? "language" : "knowledge";
          if (language) { setLeftContextOpen(next); if (window.innerWidth < 1208) setDetailsOpen(false); }
          else { setDetailsOpen(next); if (window.innerWidth < 1208) setLeftContextOpen(false); }
          rememberStudy21Details(next);
        } else {
          if (event.key.toLowerCase() === "d") { event.preventDefault(); setDetailsOpen((value) => !value); }
          if (event.key.toLowerCase() === "e") { event.preventDefault(); if (isAndroidRuntime()) { setLeftContextOpen(false); setDetailsOpen((value) => !value); } else setLeftContextOpen((value) => !value); }
        }
      } else {
        if (/^[1-5]$/.test(event.key)) { event.preventDefault(); void setInterest(Number(event.key)); }
        else if (event.key === "ArrowRight" || event.key === "Enter") { event.preventDefault(); void nextSort(); }
        else if (event.key.toLowerCase() === "s") { event.preventDefault(); skipSort(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---------------------------------------------------------------------------
  // Summary in words
  // ---------------------------------------------------------------------------
  const summary = useMemo(() => {
    if (!done || !results.length) return null;
    const reviewed = new Set(results.map((item) => item.cardId)).size;
    const gained = results.reduce((sum, item) => sum + Math.max(0, item.barsAfter - item.barsBefore), 0);
    const lost = results.reduce((sum, item) => sum + Math.max(0, item.barsBefore - item.barsAfter), 0);
    const mastered = results.filter((item) => !item.masteredBefore && item.masteredAfter).length;
    return [
      reviewed + " cards reviewed",
      gained + " bars gained · " + lost + " bars lost",
      mastered + " cards newly Mastered",
    ];
  }, [done, results]);

  if (loading) return <div className="cosmos-state">Opening Heuresis…</div>;
  if (error || !pack) return <div className={`cosmos-state ${emptySelection ? "done" : "error"}`}><strong>{emptySelection ? (relatedReview ? "No related words to review." : mode === "sort" ? "Nothing to sort here." : "Nothing to review here.") : "Heuresis could not open."}</strong><p>{error || "Missing topic data."}</p><button onClick={() => void closeDesktopWindow()}>Close</button></div>;
  if (done || !card) {
    if (mode === "review") {
      if (routeProgress?.hasNext && !routeError) {
        return <div className="cosmos-state" role="status">Opening the next Review topic…</div>;
      }
      return <div className="cosmos-state done cosmos-summary">
        <strong>{relatedReview ? "Related review complete." : "Session complete."}</strong>
        {summary ? <div className="cosmos-summary-lines">{summary.map((line) => <p key={line}>{line}</p>)}</div> : <p>No cards were answered.</p>}
        {routeError ? <p role="alert">{routeError}</p> : null}
        <div className="cosmos-summary-actions">
          {retryableThisRound.length ? <button className="primary" disabled={busy} onClick={() => void retryMissed()}>{busy ? "Opening…" : `Retry ${plural(retryableThisRound.length, "missed or partial card")}`}</button> : null}
          <button disabled={busy} onClick={() => void closeSession().then(() => closeDesktopWindow())}>Done</button>
        </div>
      </div>;
    }
    return <div className="cosmos-state done"><strong>Sort pass complete.</strong><p>{queue.length} {queue.length === 1 ? "card" : "cards"} in this session.</p><button onClick={() => void closeSession().then(() => closeDesktopWindow())}>Return to Heuresis</button></div>;
  }

  const type = pack.cardType;
  const term = fieldByRole(type, "term") ?? type?.field_schema[0] ?? null;
  const reading = fieldByRole(type, "reading");
  const meaning = fieldByRole(type, "meaning") ?? type?.field_schema[1] ?? null;
  const englishReference = type?.field_schema.some((field) => field.key === "english_reference")
    ? fieldText(card.data, "english_reference").trim() : "";
  const frontKeys = mode === "review" ? (template?.front ?? []) : [];
  const backKeys = mode === "review" ? (template?.back ?? []) : [];
  const detailKeys = mode === "review" ? (template?.details ?? []) : [];
  const targetLocale = structuredWords ? targetSpeechLocale((reviewCollection ? languageFromCollection(reviewCollection) : null)
    ?? languageFromName(pack.title) ?? languageFromName(type?.name) ?? languageFromScript(fieldText(card.data, term?.key))) : null;
  const pronunciationAvailable = Boolean(targetLocale && canSpeak(targetLocale));
  const activeLearning = new Set(selectedActions[card.id] ?? []);
  const methodCounts = reviewMethodCounts(card, learningCounts[card.id]);
  const badges = tags.filter((tag) => tag.is_badge).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  const context = relatedReview ? relatedContext.find((row) => row.target_card_id === card.id) ?? null : null;
  const flagged = Boolean(readRedFlag(card));
  const flagSuggested = Boolean(gradedMistake && suggestRelearning(events?.filter((event) => event.cardId === card.id) ?? null));
  const flagAction = mode === "review" && revealed && card.retention === "learning" ? <button type="button"
    className={redesignReview ? "review-icon cosmos-red-flag" : "cosmos-card-modify cosmos-red-flag"}
    data-suggested={flagSuggested} aria-label={flagged ? "Red flag added" : "Add red flag"}
    title={flagged ? "Study → Review → Review red flags" : flagSuggested ? "Repeated misses. Add this card to Red flags" : "Add red flag"}
    aria-pressed={flagged} disabled={busy || flagged} onClick={() => void flagCurrentCard()}>
    <Flag size={15} aria-hidden="true" />
  </button> : null;
  const currentBars = mode === "review" && !relatedReview
    ? packCardProgress(appliedPack, card, events?.filter((entry) => entry.cardId === card.id) ?? null,
      assessState(directionEvidence(card, null, events)).state, progressDirectionIds) : null;

  const directionInfo21: DirectionInfo21 | undefined = isStudy21 && template ? (() => {
    const pair = sessionTemplates.length === 2 ? sessionTemplates.find(candidate => candidate.id !== template.id) : null;
    const stateName = (id: string) => {
      const state = assessState(directionEvidence(card, id, events, { includeUnattributed: id === legacyId })).state;
      return ({ "not-tried": "Not tried", "needs-work": "Needs work", developing: "Developing", holding: "Holding", strong: "Strong" } as Record<string, string>)[state] ?? state;
    };
    const counts = card.stats.by_template?.[template.id];
    const countText = counts
      ? ([["missed", counts.again], ["partial", counts.hard], ["recalled", counts.good], ["easy", counts.easy]] as const)
        .filter(([,value]) => (Number(value) || 0) > 0).map(([label,value]) => String(value) + " " + label).join(" · ") || "No results"
      : "No direction-specific results";
    const recent = (events ?? []).filter(event => event.cardId === card.id && event.templateId === template.id).sort((a,b) => b.at - a.at)[0];
    return { state: stateName(template.id), lastSeen: recent ? new Date(recent.at).toLocaleDateString() : "—",
      results: countText, otherWay: pair ? pair.name + " · " + stateName(pair.id) : "—" };
  })() : undefined;

  const fieldEntriesFor = (dimension: DimensionId) => (type?.field_schema ?? []).flatMap((field) => {
    if (field.key === "english_reference" || fieldDimension(field) !== dimension) return [];
    const value = fieldText(card.data, field.key);
    return value ? [{ key: field.key, label: field.label, value }] : [];
  });
  const blocksFor = (dimension: DimensionId) => blocks.filter((block) => block.dim === dimension);
  const countFor = (dimension: DimensionId) => fieldEntriesFor(dimension).length + blocksFor(dimension).length + (dimension === "neighbours" && structuredWords ? relatedRows.length : 0) + (dimension === "notes" && card.note?.trim() ? 1 : 0);
  const detailsTotal = dimensions.reduce((sum, dimension) => sum + countFor(dimension.id), 0);
  const detailsAvailable = mode === "sort" || revealed;

  const renderAddForm = (dimensionId: DimensionId, def: DimensionDef) => {
    // Review is recall-only: content can be added during Sort or in the card editor.
    if (mode === "review") return null;
    const showRelated = dimensionId === "neighbours" && structuredWords && !relatedReview;
    if (addingDim !== dimensionId) return <button className="cosmos-add" onClick={() => { if (unsavedDraft) { setNotice("Save or cancel what you are adding first."); return; } setAddingDim(dimensionId); }}><Plus size={13} /> Add to {def.label}</button>;
    return showRelated
      ? <div className="cosmos-word-editor"><input autoFocus placeholder="Word or expression" value={relatedTerm} onChange={(event) => setRelatedTerm(event.target.value)} /><input placeholder="Reading / pinyin" value={relatedReading} onChange={(event) => setRelatedReading(event.target.value)} /><textarea placeholder="Meaning" rows={3} value={relatedMeaning} onChange={(event) => setRelatedMeaning(event.target.value)} /><div className="cosmos-relation-types">{RELATION_TYPES.map((value) => <button key={value} className={relationType === value ? "selected" : ""} onClick={() => setRelationType(value)}>{relationLabel(value)}</button>)}</div><div className="cosmos-editor-actions"><button onClick={() => { setAddingDim(null); setRelatedTerm(""); setRelatedReading(""); setRelatedMeaning(""); }}>Cancel</button><button className="primary" disabled={busy} onClick={() => void saveRelated()}>Save</button></div></div>
      : <div className="cosmos-add-editor"><textarea autoFocus rows={4} value={addingText} onChange={(event) => setAddingText(event.target.value)} placeholder={appliedPack && dimensionId === "examples" ? "A situation…\n→ what follows" : `Add to ${def.label}`} /><div><button onClick={() => { setAddingDim(null); setAddingText(""); }}>Cancel</button><button className="primary" disabled={busy || !addingText.trim()} onClick={() => void saveTextBlock(dimensionId)}>Save</button></div></div>;
  };

  const renderDimension = (def: DimensionDef) => {
    const dimensionId = def.id;
    const entries = fieldEntriesFor(dimensionId);
    const dimensionBlocks = blocksFor(dimensionId);
    const showRelated = dimensionId === "neighbours" && structuredWords && !relatedReview;
    return <section className="cosmos-details-section" key={dimensionId} aria-label={def.label}>
      <header><h3>{def.label}</h3><span>{def.sub}</span><b>{countFor(dimensionId) || ""}</b></header>
      {dimensionId === "notes" && card.note?.trim() ? <article className="cosmos-field"><small>Card note</small><p>{card.note}</p></article> : null}
      {entries.map((entry) => <article className="cosmos-field" key={entry.key}><small>{entry.label}</small><p>{entry.value}{mode === "review" && revealed && pronunciationAvailable && type?.field_schema.find((field) => field.key === entry.key)?.role === "example" ? <button type="button" className="review-icon review-speak" aria-label="Hear example" title="Hear example" onClick={() => playAudio(entry.value)}><Volume2 size={16}/></button> : null}</p></article>)}
      {showRelated ? relatedRows.map((row) => <article className="cosmos-related" key={row.relation_id}><div><strong>{row.term}</strong>{row.reading ? <em>{row.reading}</em> : null}</div><span className={`relation-${row.relation_type}`}>{relationLabel(row.relation_type)}</span>{row.meaning ? <p>{row.meaning}</p> : null}{mode === "sort" ? <button title="Remove relation" onClick={() => void removeRelation(row)}><X size={11} /></button> : null}</article>) : null}
      {dimensionBlocks.map((block) => block.type === "image"
        ? <figure className="cosmos-image-block" key={block.id}>
            {signedImages[block.path] ? <img src={signedImages[block.path]} alt={block.caption || "Card reference"} /> : <div className="cosmos-image-loading">Loading image…</div>}
            {block.caption ? <figcaption>{block.caption}</figcaption> : null}
          </figure>
        : block.type === "example"
          ? <article className="cosmos-text-block cosmos-example-block" key={block.id}>
              <p>{block.source}{mode === "review" && revealed && pronunciationAvailable ? <button type="button" className="review-icon review-speak" aria-label="Hear example" title="Hear example" onClick={() => playAudio(block.source)}><Volume2 size={16}/></button> : null}</p>
              {block.reading ? <p className="cosmos-example-reading">{block.reading}</p> : null}
              {block.translation ? <p className="cosmos-example-translation">{block.translation}</p> : null}
              {mode === "sort" ? <button title="Remove example" onClick={() => void removeTextBlock(block.id)}><X size={11} /></button> : null}
            </article>
          : <article className="cosmos-text-block" key={block.id}><p>{block.text}</p>{mode === "sort" ? <button title="Remove" onClick={() => void removeTextBlock(block.id)}><X size={11} /></button> : null}</article>)}
      {renderAddForm(dimensionId, def)}
    </section>;
  };

  // Review uses both sides of the card again. Keep the material hidden until reveal,
  // but keep the panel shells visible so the layout never jumps between questions.
  const renderDetails = (side: "left" | "right" = "right") => {
    const split = mode === "review";
    const open = side === "left" ? leftContextOpen : detailsOpen;
    if (!open || (split && !revealed) || (!split && !detailsAvailable)) return null;
    if (isStudy21 && split) return <aside className={`cosmos-details cosmos-details-${side} study21-shared-details`}
      aria-label={side === "left" ? "Language details" : "Knowledge details"}>
      <button type="button" className="study21-shared-close" aria-label={side === "left" ? (appliedPack ? "Close Structure details" : "Close Language details") : "Close Knowledge details"}
        onClick={() => { if (side === "left") setLeftContextOpen(false); else setDetailsOpen(false); if (!(side === "left" ? detailsOpen : leftContextOpen)) rememberStudy21Details(false); }}>×</button>
      <SortEnrichmentPanel pack={pack} card={card} side={side === "left" ? "language" : "knowledge"} study21 readOnly
        directionInfo={side === "right" ? directionInfo21 : undefined} quickNote={card.note ?? ""}
        onChanged={() => undefined} onBlockedChange={() => undefined} />
    </aside>;
    const combinedAndroidDetails = split && side === "right" && isAndroidRuntime();
    const chosen = split
      ? dimensions.filter((def) => combinedAndroidDetails || (side === "left"
        ? ["examples", "neighbours", "components", "structure"].includes(def.id)
        : ["origin", "facts", "notes"].includes(def.id)))
      : dimensions;
    const filled = chosen.filter((def) => countFor(def.id) > 0 || (mode === "sort" && addingDim === def.id));
    const empty = mode === "sort" ? chosen.filter((def) => countFor(def.id) === 0 && addingDim !== def.id) : [];
    return <aside className={`cosmos-details cosmos-details-${side}`} aria-label={combinedAndroidDetails ? "Details: context and notes" : split ? (side === "left" ? "Examples and connections" : "Facts and notes") : "Card details"}>
      <header className="cosmos-details-head">
        <strong>{isStudy21 && split ? side === "left" ? "Language" : "Knowledge" : combinedAndroidDetails ? "Details" : !split ? "Details" : side === "left" ? "Examples & connections" : "Facts & notes"}</strong>
        {!split ? <button type="button" aria-pressed={detailsPinned} title={detailsPinned ? "Stays open for every card" : "Keep open for every card"}
          onClick={() => { const next = !detailsPinned; setDetailsPinned(next); try { localStorage.setItem(DETAILS_PIN_KEY, next ? "1" : "0"); } catch { /* preference only */ } }}><Pin size={14} fill={detailsPinned ? "currentColor" : "none"} /></button> : null}
        <button type="button" aria-label={side === "left" ? "Close examples and connections" : "Close facts and notes"}
          onClick={() => { if (side === "left") setLeftContextOpen(false); else setDetailsOpen(false); if (isStudy21 && !(side === "left" ? detailsOpen : leftContextOpen)) rememberStudy21Details(false); }}><PanelRightClose size={15} /></button>
      </header>
      <div className="cosmos-details-body">
        {split && !revealed
          ? <div className="cosmos-context-wait"><strong>After the answer</strong><p>Your examples, connections and notes appear here once you reveal the card.</p></div>
          : <>
            {filled.map(renderDimension)}
            {!filled.length ? <p className="cosmos-empty cosmos-details-empty">{mode === "review" ? "No saved context for this card." : "Nothing recorded yet. Add what helps you remember this card."}</p> : null}
            {split && revealed && side === "right" && pack && !isStudy21 ? <FormattingRuleList language={
              languageFromName(pack.title) ?? languageFromName(pack.cardType?.name)
              ?? languageFromScript(fieldText(card.data, term?.key)) ?? "en"} /> : null}
            {mode === "sort" && empty.length ? <div className="cosmos-details-empty"><span>Add</span>{empty.map((def) => <button key={def.id} type="button" onClick={() => { if (unsavedDraft) { setNotice("Save or cancel what you are adding first."); return; } setAddingDim(def.id); }}><Plus size={11} /> {def.label}</button>)}</div> : null}
          </>}
      </div>
    </aside>;
  };


  function playAudio(text: string, fieldKey?: string) {
    if (!pack) return;
    const spokenRole: ReviewSpeechRole = fieldKey === term?.key ? "term" : fieldKey === meaning?.key ? "meaning" : "other";
    const locale = spokenRole !== "meaning" && targetLocale ? targetLocale : reviewSpeechLanguage(text, pack.title + " " + (template?.name ?? ""), pack.cardType?.name ?? "", spokenRole);
    if (!speakReviewText(spokenRole === "term" ? writtenForm(text) : text, locale, () => { void markLearning(["hear"]); })) {
      setNotice("No voice installed for " + locale + " on this device.");
    }
  }

  const reviewCenterWidth = (() => {
    const bothSide = Math.min(368, Math.floor((reviewWidth - 628) / 2));
    const wide = bothSide >= 290;
    const singleSide = Math.min(368, reviewWidth - 524);
    const pushes = wide || singleSide >= 260;
    const panel = wide ? bothSide : Math.max(0, singleSide);
    return Math.max(260, reviewWidth - (pushes && leftContextOpen ? panel + 40 : 64)
      - (pushes && detailsOpen ? panel + 40 : 64));
  })();
  function reviewFontSize(text: string, meaningField: boolean): number {
    const length = Array.from(text).reduce((sum, ch) => sum + (/\p{Script=Han}/u.test(ch) ? 1.9 : 1), 0);
    const longest = Math.max(1, ...text.split(/\s+/).map(word => Array.from(word)
      .reduce((sum, ch) => sum + (/\p{Script=Han}/u.test(ch) ? 1.9 : 1), 0)));
    const base = meaningField ? length <= 36 ? 40 : length <= 70 ? 31 : 25
      : length <= 14 ? 104 : length <= 22 ? 88 : length <= 34 ? 66 : length <= 52 ? 52 : 42;
    return Math.max(28, Math.min(base, Math.floor(Math.max(200, reviewCenterWidth - 110) / (longest * (meaningField ? .55 : .57)))));
  }

  const renderReviewCore = () => {
    const configuredPromptKeys = frontKeys.length ? frontKeys : [term?.key, reading?.key].filter(Boolean) as string[];
    const chineseRecognition = template && pack && templateDirection(pack, template) === "recognition"
      && /\p{Script=Han}/u.test(fieldText(card.data, term?.key));
    // A Chinese character-recognition prompt must not leak its pronunciation.
    const promptKeys = chineseRecognition ? configuredPromptKeys.filter((key) => key !== reading?.key) : configuredPromptKeys;
    const recap = revealed ? [...promptKeys, ...(chineseRecognition && reading?.key ? [reading.key] : [])]
      .filter((key) => fieldText(card.data, key)) : [];
    const keys = revealed ? [...new Set([...backKeys, ...detailKeys])] : promptKeys;
    const fallbackKeys = revealed ? [meaning?.key].filter(Boolean) as string[] : [term?.key, reading?.key].filter(Boolean) as string[];
    const used = (keys.length ? keys : fallbackKeys).filter((key) => (!revealed || !recap.includes(key)) && (!isStudy21 || !revealed || !["example", "example_reading", "example_translation"].includes(type?.field_schema.find(field => field.key === key)?.role ?? "")));
    const spokenPrompt = reviewSpokenPrompt(promptKeys, card.data, reading?.key);
    const canListen = Boolean(spokenPrompt) && canSpeak(reviewSpeechLanguage(spokenPrompt?.text ?? "", pack.title + " " + (template?.name ?? ""), pack.cardType?.name ?? "", spokenPrompt?.key === term?.key ? "term" : spokenPrompt?.key === meaning?.key ? "meaning" : "other"));
    const chineseTerm = fieldText(card.data, term?.key);
    const expected = answerValues().map((item) => typeof item === "string" ? item : item.value);
    const enteredHan = /\p{Script=Han}/u.test(typed);
    const comparison = suggestion?.matched ?? (
      enteredHan ? expected.find((value) => /\p{Script=Han}/u.test(value))
        : expected.find((value) => !/\p{Script=Han}/u.test(value))
    ) ?? expected[0] ?? "";
    const difference = typed.trim() && comparison ? mistakeDifference(typed.trim(), comparison) : null;

    const renderField = (key: string, position: number, recapField: boolean) => {
      const value = fieldText(card.data, key);
      if (!value) return null;
      const field = type?.field_schema.find((entry) => entry.key === key);
      const rule = !recapField && !recap.length && position > 0 && field?.role === "meaning";
      const termToPlay = revealed && pronunciationAvailable && (key === term?.key || field?.role === "example");
      return <div className={`cosmos-core-field role-${field?.role ?? "extra"}${recapField ? " is-recap" : ""}${redesignReview && !isWordSized(value) ? ` is-sentence${isGloss(value) ? " is-gloss" : ""}` : ""}`} key={`${recapField ? "q" : "a"}-${key}`}
        style={isStudy21 && (field?.role === "term" || field?.role === "meaning") ? { fontSize: Math.min(recapField ? 50 : 104, reviewFontSize(value, field.role === "meaning")) } : undefined}>
        {rule ? <i className="cosmos-rule" /> : null}
        <span data-hl={revealed ? "" : undefined} lang={field?.role === "meaning" || field?.role === "example_translation" ? "en" :
          languageFromScript(value) ?? languageFromName(pack.title) ?? "en"}>{value}</span>
        {termToPlay ? <button type="button" className="review-icon review-speak" aria-label={key === term?.key ? "Hear term" : "Hear example"} title={key === term?.key ? "Hear term" : "Hear example"} onClick={() => playAudio(value, key)}><Volume2 size={16}/></button> : null}
      </div>;
    };

    return <div className={revealed ? "cosmos-card-copy revealed" : "cosmos-card-copy"}>
      {!revealed && method === "hear" && canListen ? <div className="cosmos-audio-question">
        {!redesignReview ? <strong>Listening question</strong> : null}
        {redesignReview ? <button type="button" onClick={() => spokenPrompt && playAudio(spokenPrompt.text, spokenPrompt.key)} aria-label="Play question" title="Play question"><Play size={28}/></button> : null}
        <p>{redesignReview ? "Listen, then answer." : "Listen first; the written prompt appears after reveal."}</p>
        {!redesignReview ? <button type="button" onClick={() => spokenPrompt && playAudio(spokenPrompt.text, spokenPrompt.key)} aria-label="Play question">▶ Play / replay</button> : null}
      </div> : <>
        {recap.map((key, position) => renderField(key, position, true))}
        {recap.length && used.some((key) => fieldText(card.data, key)) ? <i className="cosmos-rule cosmos-answer-rule" aria-hidden="true" /> : null}
        {used.map((key, position) => renderField(key, position, false))}
        {englishReference ? <div className="cosmos-english-reference" lang="en">{englishReference}</div> : null}
      </>}
      {revealed && pronunciationAvailable && chineseTerm && ![...recap, ...used].includes(term?.key ?? "") ? <button type="button" className="cosmos-audio-answer" onClick={() => playAudio(chineseTerm, term?.key)}>▶ Hear term</button> : null}
      {revealed && context ? <div className="cosmos-related-context"><small>From</small><span>{context.source_term || "source card"}{context.source_reading ? ` · ${context.source_reading}` : ""} · {relationLabel(context.relation_type)}</span></div> : null}
      {!revealed ? isStudy21 ? <ReviewMethod21 value={method} onChange={setMethod} canListen={canListen} /> : <div className="cosmos-recall-methods" role="group" aria-label="Answer by">
        {!redesignReview ? <span>Answer by</span> : null}
        {([["think","Think"],["type","Type"],["handwrite","Write"],["say","Say"],["hear","Hear"]] as const)
          .map(([value,label]) =>
          <button key={value} type="button" aria-pressed={method === value} disabled={value === "hear" && !canListen}
            title={value === "hear" && !canListen ? "No voice installed for this card’s language on this device" : undefined}
            onClick={() => setMethod(value)}>{label}{!redesignReview ? ` · ${methodCounts[value]}×` : null}</button>)}
      </div> : null}
      {!revealed && method === "type" ? <textarea autoFocus className="cosmos-inline-typing" value={typed} onChange={(event) => setTyped(event.target.value)}
        autoCorrect="off" autoCapitalize="none" spellCheck={false} autoComplete="off" enterKeyHint="done"
        placeholder={redesignReview ? "your answer" : "Type your answer here…"} aria-label="Your typed answer" rows={redesignReview ? 1 : 2}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); void reveal(); } }} /> : null}
      {!revealed && (method === "say" || method === "hear") ? <button type="button" className="cosmos-said-button" aria-pressed={saidAnswer}
        onClick={() => setSaidAnswer((value) => !value)}>{redesignReview ? <span className="review-said-dot" aria-hidden="true"/> : null}{saidAnswer ? "Said aloud" : redesignReview ? "I said it aloud" : "Said aloud"}</button> : null}
      {method === "handwrite" ? <div className={revealed ? "cosmos-handwrite-compare" : "cosmos-handwrite-entry"}>
        <ReviewAnswerPad key={`${card.id}:${template?.id ?? ""}:${index}`} revealed={revealed} cells={PAD_CELLS} onHasWritingChange={setHasWriting} />
        {revealed ? <div className="cosmos-handwrite-reference"><strong>Answer</strong><div>{backKeys.map((key) => fieldText(card.data,key)).filter(Boolean).join(" · ") || fieldText(card.data,meaning?.key)}</div></div> : null}
      </div> : null}
      {revealed && method === "type" && typed.trim() && difference ? <div className="cosmos-typed-compare">
        <div><strong>Yours</strong><p>{difference.before.map((part,i) => <mark key={i} data-kind={part.kind}>{part.text}</mark>)}</p></div>
        <div><strong>Reference answer</strong><p>{difference.after.map((part,i) => <mark key={i} data-kind={part.kind}>{part.text}</mark>)}</p></div>
        {!redesignReview ? <small>Differences are visual only; valid alternatives may differ.</small> : null}
      </div> : null}
      {!revealed && !redesignReview ? <button className="cosmos-inline-reveal" disabled={busy} onClick={() => void reveal()}>Reveal answer <kbd>Space</kbd></button> : null}
    </div>;
  };

  const sentenceCard = !isWordSized(fieldText(card.data, term?.key));
  const sentenceRatings: Record<StudyGrade, string> = { again: "Meaning lost or incorrect", hard: "Partly right; major slips", good: "Meaning and grammar correct", easy: "Accurate and natural, immediately" };
  // An Applied question is about the card, not a direction: name the kind of knowledge instead.
  const directionName = appliedQuestion && card ? KIND_INFO[knowledgeKind(card.data, pack.cardType)].label : template?.name ?? "";
  // Read from the current topic’s collection, not the Review all filter or card text.
  const reviewLanguage = reviewCollection ? languageName(languageFromCollection(reviewCollection)) ?? reviewCollection.title : null;
  return <main ref={cosmosShellRef} className={isStudy21 ? "cosmos-shell study21 study21--review" : "cosmos-shell"} data-mode={redesignReview ? "review" : mode === "review" ? "related" : "sort"}>
    {redesignReview ? <PageWallpaper wallpaper={reviewWallpaper} fixed /> : null}
    {isStudy21 ? <div className="study21-progress-edge" aria-hidden="true"><i style={{ width: Math.min(100, (routeProgress ? routeProgress.before + index + (revealed ? 1 : 0) : index + (revealed ? 1 : 0)) / ((routeProgress?.total ?? queue.length) || 1) * 100) + "%" }}/></div> : null}
    {redesignReview ? <header className="cosmos-topbar">
      <div className="review-top-brand"><span className="review-chip">Review</span><span className="review-top-topic">{pack.title}</span></div>
      <div className="review-top-progress">
        <span>{routeProgress ? Math.min(routeProgress.total,routeProgress.before+index+1) : index+1} of {routeProgress?.total ?? queue.length}</span>
        <span className="review-top-track" aria-hidden="true"><i style={{width:`${Math.min(100,(routeProgress ? routeProgress.before + index + (revealed ? 1 : 0) : index + (revealed ? 1 : 0)) / (routeProgress?.total ?? queue.length) * 100)}%`}} /></span>
      </div>
      <div className="review-top-tools" role="group" aria-label="Review tools">
        {isStudy21 ? <button type="button" className="study21-review-details" disabled={!revealed} title={revealed ? "Details" : "After the reveal"} aria-expanded={leftContextOpen || detailsOpen} onClick={() => {const open = !(leftContextOpen || detailsOpen);setLeftContextOpen(open && (window.innerWidth >= 1208 || preferredPanel.current === "language"));setDetailsOpen(open && (window.innerWidth >= 1208 || preferredPanel.current === "knowledge"));rememberStudy21Details(open);}}><PanelLeftOpen size={16}/> Details <small>{detailsTotal}</small></button> : !isAndroidRuntime() ? <>
          <button type="button" className="review-icon" disabled={!revealed} aria-label="Context (E)" title="Context (E)"
            aria-pressed={leftContextOpen} onClick={() => setLeftContextOpen(value=>!value)}>
            {leftContextOpen ? <PanelLeftClose size={17}/> : <PanelLeftOpen size={17}/>}</button>
          <button type="button" className="review-icon" disabled={!revealed} aria-label="Notes (D)" title="Notes (D)"
            aria-pressed={detailsOpen} onClick={() => setDetailsOpen(value=>!value)}>
            {detailsOpen ? <PanelRightClose size={17}/> : <PanelRightOpen size={17}/>}</button>
        </> : null}
        <span className="review-top-separator" aria-hidden="true"/>
        {item?.reasons.length ? <button type="button" className="review-icon" aria-label="Why this card"
          title="Why this card" aria-expanded={whyOpen} onClick={()=>setWhyOpen(value=>!value)}><CircleHelp size={17}/></button> : null}
        <button type="button" className="cosmos-close" aria-label="Close" title={isStudy21 ? "Close" : "Close (Esc)"} onClick={() => void closeSession().then(() => closeDesktopWindow())}><X size={18}/></button>
      </div>
    </header> : <header className="cosmos-topbar"><div className="cosmos-title"><strong>Heuresis</strong><span>· {pack.title}</span></div>
      <div className="cosmos-modes"><span>{relatedReview ? "Related review" : mode === "sort" ? "Legacy Sort" : "Review"}</span></div>
      {mode === "review" && directionName ? <span className="cosmos-mode-note">{directionName}{currentBars ? ` · ${currentBars.mastered ? "Mastered" : currentBars.bars === 4 ? "Known" : currentBars.bars + "/4 bars"}` : ""}
        {sessionTemplates.length > 1 && !revealed && !currentBars?.pendingDirections?.length ? <button type="button" className="cosmos-extra-toggle" disabled={busy}
          onClick={() => setQueue((items) => items.map((entry, position) => position === index
            ? { ...entry, templateId: sessionTemplates[(sessionTemplates.findIndex((candidate) => candidate.id === entry.templateId) + 1) % sessionTemplates.length].id }
            : entry))}>Switch direction</button> : null}
      </span> : <span className="cosmos-mode-note">{mode === "sort" ? "organisation · priority · badges" : ""}</span>}
      <span className="cosmos-spacer" />
      {mode === "review" && revealed ? <div className="cosmos-panel-toggles" role="group" aria-label="Review side panels">
        <button type="button" aria-pressed={leftContextOpen} disabled={!revealed} onClick={() => setLeftContextOpen((value) => !value)} title={revealed ? "Show or hide examples and connections (E)" : "Available after reveal"}>
          {leftContextOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />} Context</button>
        <button type="button" aria-pressed={detailsOpen} disabled={!revealed} onClick={() => setDetailsOpen((value) => !value)} title={revealed ? "Show or hide facts and notes (D)" : "Available after reveal"}>
          {detailsOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />} Notes</button>
      </div> : null}

      {item?.reasons.length ? <button type="button" className="cosmos-why" aria-expanded={whyOpen} onClick={() => setWhyOpen((value) => !value)} title="Why this card?"><CircleHelp size={15} /> Why?</button> : null}
      <span className="cosmos-count">{routeProgress
        ? `${Math.min(routeProgress.total, routeProgress.before + index + 1)} / ${routeProgress.total}`
        : `${index + 1} / ${queue.length}`}</span>
      <button className="cosmos-close" aria-label="Close" onClick={() => void closeSession().then(() => closeDesktopWindow())}><X size={18} /></button>
    </header>}
    {whyOpen && item?.reasons.length ? <div className="cosmos-why-panel" role="dialog" aria-label="Why this card was recommended">
      <strong>Why this card</strong>
      <ul>{item.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
      <small>{redesignReview ? "Chosen for what is most useful now. Nothing here is due." : "The selection follows your chosen ordering and filters. Cards have no compulsory review deadlines."}</small>
    </div> : null}
    {!redesignReview ? <div className="cosmos-progress"><i style={{ width: `${Math.min(100, ((routeProgress
      ? routeProgress.before + index + (revealed ? 1 : 0)
      : index + (revealed || mode === "sort" ? 1 : 0))
      / (routeProgress?.total ?? queue.length)) * 100)}%` }} /></div> : null}
    {isStudy21 && revealed ? <nav className="study21-review-tabs" aria-label="Details panels">{!leftContextOpen ? <button type="button" onClick={() => {preferredPanel.current = "language";setLeftContextOpen(true);if (window.innerWidth < 1208) setDetailsOpen(false);rememberStudy21Details(true);}}>{appliedPack ? "STRUCTURE" : "LANGUAGE"} · {detailsTotal}</button> : null}{!detailsOpen ? <button type="button" onClick={() => {preferredPanel.current = "knowledge";setDetailsOpen(true);if (window.innerWidth < 1208) setLeftContextOpen(false);rememberStudy21Details(true);}}>KNOWLEDGE</button> : null}</nav> : null}
    {isStudy21 && revealed && window.innerWidth < 780 && (leftContextOpen || detailsOpen) ? <button type="button" className="study21-review-scrim" aria-label="Close details" onClick={() => {setLeftContextOpen(false);setDetailsOpen(false);rememberStudy21Details(false);}}/> : null}
    <section className="cosmos-stage"><div className={`cosmos-work ${mode === "review" ? "cosmos-review-columns" : ""}`} data-left={leftContextOpen && revealed ? "open" : "closed"} data-right={detailsOpen && revealed ? "open" : "closed"} data-details={detailsOpen && detailsAvailable ? "open" : "closed"}>
      {mode === "review" ? renderDetails("left") : null}
      <article ref={reviewCardRef} className="cosmos-card" data-card-id={card.id} data-template-id={template?.id ?? ""}>
        {masteryMoment === card.id ? <div className="cosmos-mastery-moment" role="status" aria-live="polite">
          <span className="cosmos-mastery-seal" aria-hidden="true"><Check size={30} strokeWidth={1.6}/></span>
          <strong>Mastered</strong><small>Card complete</small>
        </div> : null}
        {redesignReview ? <header className="review-card-head">
          <span className="review-kicker">{reviewLanguage || "Review"}</span>
          <span className="review-head-dot" aria-hidden="true"/>
          <span className="review-direction">{directionName}
            {sessionTemplates.length > 1 && !revealed && !appliedQuestion && !currentBars?.pendingDirections?.length ? <button type="button" className="review-icon"
              disabled={busy} aria-label="Switch direction" title="Switch direction"
              onClick={() => setQueue(items=>items.map((entry,position)=>position===index
                ? {...entry,templateId:sessionTemplates[(sessionTemplates.findIndex(candidate=>candidate.id===entry.templateId)+1)%sessionTemplates.length].id}
                : entry))}><ArrowLeftRight size={14}/></button> : null}
          </span>
          <span className="review-head-spacer"/>
          {revealed && currentBars ? <ReviewCardStatus progress={currentBars} study21={isStudy21}
            historyAvailable={events !== null}
            change={gradeFeedback?.cardId === card.id && gradeFeedback.templateId === template?.id ? gradeFeedback : null} /> : null}
          {redesignReview && isAndroidRuntime() && revealed ? <button type="button" className="review-card-details"
            aria-label="Details: examples, connections, facts and notes" aria-expanded={detailsOpen}
            onClick={() => { setLeftContextOpen(false); setDetailsOpen((value) => !value); }}>
            {detailsOpen ? <PanelRightClose size={16}/> : <PanelRightOpen size={16}/>} Details{detailsTotal ? <b>{detailsTotal}</b> : null}
          </button> : null}
          {flagAction}
          {revealed ? <button type="button" className="review-icon" aria-label="Modify this card" title="Modify this card"
            disabled={busy} onClick={()=>setEditOpen(true)}><Pencil size={15}/></button> : null}
        </header> : null}
        {!redesignReview ? flagAction : null}
        {mode === "review" && reviewLanguage && !redesignReview ? <span className="cosmos-review-language" aria-label={`Language: ${reviewLanguage}`} title={`${reviewLanguage} · ${pack.title}`}>{reviewLanguage}</span> : null}
        {mode === "sort" ? <button type="button" className="cosmos-details-toggle" disabled={!detailsAvailable} aria-expanded={detailsOpen && detailsAvailable}
          title={detailsAvailable ? (appliedPack ? "Key features, cases, what it is confused with, source and notes (D)" : "Examples, related words, parts, grammar, origin, facts and notes (D)") : "Available after you show the answer"}
          onClick={() => setDetailsOpen((value) => !value)}>{detailsOpen && detailsAvailable ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />} Details{detailsTotal ? <b>{detailsTotal}</b> : null}</button> : null}
        {(mode === "sort" || (revealed && !redesignReview)) ? <button type="button" className="cosmos-card-modify"
          onClick={() => setEditOpen(true)} disabled={busy} title="Modify this card without grading it">
          <Pencil size={13} aria-hidden="true" /> Modify
        </button> : null}
        <div className="cosmos-nucleus">{mode === "review" ? appliedQuestion ? <AppliedReviewQuestion
          stage={appliedCurve ? STAGE_INFO[stageOf(appliedCurve.rung)].label : undefined}
          exercise={appliedQuestion} revealed={revealed} verdict={appliedVerdict} choiceId={appliedChoice}
          tileIds={appliedTiles} written={appliedWritten} covered={appliedCovered}
          onChoice={setAppliedChoice} onTiles={setAppliedTiles} onWritten={setAppliedWritten} onCovered={setAppliedCovered}/>
          : renderReviewCore() : <div className="cosmos-card-copy revealed"><div className="cosmos-core-field role-term"><span>{fieldText(card.data, term?.key) || "Untitled"}</span></div>{reading ? <div className="cosmos-core-field role-reading"><span>{fieldText(card.data, reading.key)}</span></div> : null}<i className="cosmos-rule" />{meaning ? <div className="cosmos-core-field role-meaning"><span>{fieldText(card.data, meaning.key)}</span></div> : null}{englishReference ? <div className="cosmos-english-reference" lang="en">{englishReference}</div> : null}</div>}</div>
        {redesignReview ? <footer className="cosmos-review-foot">
          {!revealed ? appliedQuestion ? <div className="applied-review-footer">
              <button type="button" disabled={busy} onClick={() => void reveal(true)}>I don't know</button>
              <button type="button" className="primary" disabled={busy || !appliedInputReady()}
                onClick={() => void reveal()}>{appliedQuestion.format === "judge" ? "Show checklist" : "Check answer"}</button>
            </div> : <button type="button" className="review-reveal" title={isStudy21 ? "Reveal" : "Reveal (Space)"} disabled={busy}
            onClick={() => void reveal()}>Reveal</button>
          : gradedMistake ? <div className="review-missed" data-grade={gradedMistake} role="status">
              <div className="review-missed-line">
                <span className="review-missed-dot" aria-hidden="true"/>
                <span className="review-missed-label">{RESULT_LABEL[gradedMistake]}</span>
                <span className="review-missed-grow"/>
                <button type="button" className={suggestRelearning((events??[]).filter(event=>event.cardId===card.id)) ? "review-text-btn suggested" : "review-text-btn"}
                  disabled={busy}
                  title={suggestRelearning((events??[]).filter(event=>event.cardId===card.id)) ? "Missed several times recently" : "Relearn this card"}
                  onClick={() => void sendBackToLearning(suggestRelearning((events??[]).filter(event=>event.cardId===card.id)) ? "repeated-mistakes" : "relearn")}>
                  {suggestRelearning((events??[]).filter(event=>event.cardId===card.id)) ? "Return to Learn" : "Relearn"}</button>
                <button type="button" className="review-next" disabled={busy} onClick={() => void advance(queue,index+1)}>Next</button>
              </div>
              {lastCorrection ? <p className="review-last-note" title={lastCorrection.explanation}><span>Last time</span><em>{lastCorrection.explanation}</em></p> : null}
              {missNoteAdded ? <div className="review-note-added"><Check size={14} aria-hidden="true"/>
                <p>{missNote}</p><button type="button" className="review-text-btn" onClick={()=>{setMissNoteAdded(false);window.requestAnimationFrame(()=>{noteInputRef.current?.focus();noteInputRef.current?.setSelectionRange(missNote.length,missNote.length);});}}>Edit</button></div>
              : <textarea ref={noteInputRef} className="review-note-input" rows={1} maxLength={3000}
                  aria-label="What went wrong?" placeholder="What went wrong? Enter to add (optional)"
                  value={missNote} onChange={(event)=>{ const text=event.target.value;setMissNote(text);if(pendingCorrectionRef.current)pendingCorrectionRef.current.explanation=text; }}
                  onKeyDown={(event)=>{
                    if(event.key==="Escape"){event.preventDefault();event.stopPropagation();event.currentTarget.blur();}
                    else if(event.key==="Enter"&&!event.shiftKey&&!event.nativeEvent.isComposing){
                      event.preventDefault();event.stopPropagation();event.currentTarget.blur();
                      if(isStudy21){void advance(queue,index+1);}else if(missNote.trim())setMissNoteAdded(true);
                    }
                  }}/>}
            </div>
          : appliedQuestion ? <div className="applied-review-footer">
              {appliedQuestion.format === "judge" && !appliedVerdict ? <button type="button" className="primary"
                disabled={busy} onClick={confirmAppliedSelfCheck}>Confirm self-check</button> : <>
                <p className="applied-review-footer-note">{appliedVerdict?.correct ? "Correct · choose how easily you recalled it" : "Not yet correct · use Again or Hard"}</p>
                {(() => {
                  // Each grade shows when the card would come back: the curve made visible.
                  const next = appliedCurve ? previewNext(appliedCurve) : null;
                  const gradeButton = (grade: StudyGrade, label: string, primary = false) => <button type="button" key={grade} data-grade={grade}
                    className={`${primary ? "primary " : ""}applied-grade`} disabled={busy} onClick={() => selectGrade(grade)}>
                    <span>{label}</span>{next ? <small>{grade === "again" ? "again today" : formatGap(next[grade])}</small> : null}</button>;
                  return appliedVerdict?.correct
                    ? <>{gradeButton("hard", "Hard")}{gradeButton("good", "Good", true)}{gradeButton("easy", "Easy")}</>
                    : <>{gradeButton("again", "Again", true)}{gradeButton("hard", "Hard")}</>;
                })()}
              </>}
            </div>
          : <>
              {suggestion ? <p className="cosmos-suggestion" role="status">Looks like <b>{RESULT_LABEL[suggestion.grade]}</b> — {suggestion.reason} Your call.</p> : null}
              {sentenceCard && !suggestion ? <p className="cosmos-suggestion">Judge the meaning and the grammar, not the exact wording.</p> : null}
              <div className="review-ratings" role="group" aria-label="How did it go?">
                {RESULT_ORDER.map((grade,position)=><button key={grade} type="button" data-grade={grade}
                  className={suggestion?.grade===grade?"is-suggested":""} disabled={busy} title={RESULT_HINT[grade]}
                  onClick={()=>selectGrade(grade)}>
                  <span className="review-rating-head">{RESULT_LABEL[grade]}<kbd>{position+1}</kbd></span>
                  <span className="review-rating-hint">{sentenceCard?sentenceRatings[grade]:RESULT_HINT[grade]}</span>
                </button>)}
              </div>
              <div className="review-links"><button type="button" disabled={busy} onClick={()=>void sendBackToLearning()}>Relearn</button>
                <span aria-hidden="true">·</span><button type="button" onClick={()=>setConnectionsOpen(true)}>Connections</button>
              </div>
            </>}
          {/* Portalled: the card's backdrop-filter would otherwise trap this fixed overlay inside the card. */}{connectionsOpen ? createPortal(<ConnectionsPanel pack={pack} card={card} onClose={() => setConnectionsOpen(false)} />, document.body) : null}
        </footer> : mode === "review" ? <footer className="cosmos-review-foot">{revealed ? <>
          {suggestion ? <p className="cosmos-suggestion" role="status">Suggested: <b>{RESULT_LABEL[suggestion.grade]}</b> — {suggestion.reason} You decide.</p> : null}
          {sentenceCard ? <p className="cosmos-suggestion">For sentences, judge meaning and grammar, not just exact wording.</p> : null}
          {gradedMistake ? <div className="cosmos-mistake-followup" role="status">
            <div className="cosmos-mistake-confirm">
              <span className="cosmos-mistake-dot" aria-hidden="true"/>
              <strong>{RESULT_LABEL[gradedMistake]} recorded</strong>
              <span>The result is saved. Add a note only if it would help.</span>
            </div>
            {correctionOpen ? <ReviewCorrectionPanel
              key={card.id + ":" + index}
              initialAttempt={method === "type" ? typed : ""}
              referenceAnswer={answerValues().map((value) => typeof value === "string" ? value : value.value).filter(Boolean).join(" · ")}
              onSave={saveCorrection}
              onCancel={() => setCorrectionOpen(false)}/>
            : <>
              <div className="cosmos-mistake-choices">
                {correctionStatus ? <span className="cosmos-note-saved">
                  {correctionStatus === "synced" ? "Explanation saved" : "Saved on this device · sync pending"}
                </span> : <button type="button" className="cosmos-why-note"
                  onClick={() => setCorrectionOpen(true)}>Why wrong?</button>}
                {suggestRelearning((events ?? []).filter((event) => event.cardId === card.id))
                  ? <button type="button" className="cosmos-relearn-suggested" disabled={busy}
                    title="Missed or partly recalled at least twice in its last five reviews. Learn rebuilds it with five exercises; its review history is kept."
                    onClick={() => void sendBackToLearning("repeated-mistakes")}>Missed repeatedly · Return to Learn</button>
                  : <button type="button" className="cosmos-extra-toggle" disabled={busy} onClick={() => void sendBackToLearning()}>Relearn</button>}
                <button type="button" className="cosmos-continue" disabled={busy}
                  onClick={() => void advance(queue, index + 1)}>Next <span aria-hidden="true">→</span></button>
              </div>
              {!correctionStatus && <PreviousReviewCorrection cardId={card.id} templateId={template?.id ?? null}/>}
            </>}
          </div> : <div className="cosmos-results" role="group" aria-label="How well did you recall it?">{RESULT_ORDER.map((grade, position) => <button key={grade} disabled={busy}
            className={suggestion?.grade === grade ? "is-suggested" : ""}
            title={RESULT_HINT[grade]} onClick={() => selectGrade(grade)}>
            <b>{RESULT_LABEL[grade]}</b><small>{position + 1}</small><span>{sentenceCard ? sentenceRatings[grade] : RESULT_HINT[grade]}</span></button>)}</div>}
          {!gradedMistake && <div className="cosmos-secondary-actions">
            <button type="button" className="cosmos-extra-toggle" disabled={busy} onClick={() => void sendBackToLearning()}>Relearn</button>
            <button type="button" className="cosmos-extra-toggle" onClick={() => setConnectionsOpen(true)}>Connections</button>
          </div>}
          {connectionsOpen ? createPortal(<ConnectionsPanel pack={pack} card={card} onClose={() => setConnectionsOpen(false)} />, document.body) : null}
        </> : <span>Attempt the answer before revealing it. {SINGLE_WINDOW ? "" : "Use Space to reveal; 1–4 to rate."}</span>}</footer> : <footer className="cosmos-sort-foot"><div className="cosmos-interest"><span>INTEREST</span>{[1,2,3,4,5].map((rank) => <button key={rank} aria-pressed={card.interest_rank === rank} disabled={busy} onClick={() => void setInterest(card.interest_rank === rank ? null : rank)}>{rank}</button>)}</div><div className="cosmos-badges"><span>BADGES</span>{badges.map((tag) => <button key={tag.id} aria-pressed={card.tags.some((entry) => entry.id === tag.id)} disabled={busy} onClick={() => void toggleBadge(tag)}>{tag.name}{tag.shortcut ? <small>{tag.shortcut}</small> : null}</button>)}</div><div className="cosmos-sort-actions"><button disabled={busy} onClick={skipSort}><SkipForward size={14} /> Skip <small>S</small></button><button className="primary" disabled={busy} onClick={() => void nextSort()}>Apply + next <small>→</small></button></div></footer>}
        {redesignReview && revealed && !appliedQuestion ? <FormattingRail rootRef={reviewCardRef} cardId={card.id}
          language={languageFromName(pack.title) ?? languageFromName(pack.cardType?.name)
            ?? languageFromScript(fieldText(card.data, term?.key))}
          textVersion={JSON.stringify(card.data) + ":" + revealed}
          onOpenFormatting={() => setDetailsOpen(true)} /> : null}
      </article>
      {mode === "review" ? renderDetails("right") : renderDetails()}
    </div>{notice ? <div className="cosmos-notice">{notice}</div> : null}{noteToast ? <div className="review-toast" role="status">{noteToast}</div> : null}</section>
    {editOpen && card ? <ReviewCardEditor key={card.id} pack={pack} card={card}
      onRelationsChanged={() => { void listRelatedCatalogue(pack.id, card.id).then(setRelatedRows).catch(() => undefined); }}
      onClose={() => setEditOpen(false)}
      onSaved={(updated) => {
        patchLocalCard(card.id, () => updated);
        setSuggestion(null); // Any suggestion based on the previous reference answer is stale.
        setEditOpen(false);
        setNotice("Card updated.");
      }} /> : null}
  </main>;
}
