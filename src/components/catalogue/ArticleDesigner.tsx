import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import {
  AlignCenter, AlignJustify, AlignLeft, ArrowDown, ArrowLeft, ArrowUp, Bold, BookOpenCheck, ChevronDown, ChevronsDown, ChevronsUp,
  Columns2, Copy, Crop, Eye, FileDown, Heading, ImagePlus, Info, Italic, List, ListOrdered, ListPlus, Minus, MoreHorizontal, PanelLeft,
  Lightbulb, MessageSquare, Scale, Pencil, Table as TableIcon, BookOpen, CheckCircle, Plus, Quote, Redo2, Rows3, Square, Trash2, Type, Undo2, X,
} from "lucide-react";
import {
  BLOCK_LABELS, COLOUR_PRESETS, LIMITS, PAGE_HEIGHT_PX, PAGE_WIDTH_PX, TYPOGRAPHY_PRESETS, articleTitle, continuesPage, deletePage, deletePagesPreservingContents, duplicatePage, findBlock,
  insertBlock, insertPage, isCoverPage, pageHasContent, movePage, newBlock, newPage, pageNavigationName, removeBlock, stableJson, uid, updateBlock, withPageFlow,
  type Block, type BlockType, type CatalogueArticle, type ImageRef, type Spacing,
} from "../../lib/catalogue/model";
import { COMPOSITIONS, compositionBlocks, type CompositionId } from "../../lib/catalogue/compositions";
import { coverFrameAspect } from "../../lib/catalogue/presets";
import { blocksFromClipboard, blocksToClipboard, blocksToText, copySpan, deleteSpan, isFixed, kindOf, pasteBlocks, turnInto, withNewIds, type BlockKind, type WritingPlace } from "../../lib/catalogue/editBlocks";
import { uploadCatalogueImage } from "../../lib/catalogue/media";
import { canMoveBlock, continuationOf, gatherText, joinWithPrevious, keepContinuations, moveBlock, moveBlockToPage, withContinuation, type TextPlace } from "../../lib/catalogue/textFlow";
import { ConflictError, catalogueError, createArticle, fetchArticle, updateArticle, type ArticlePatch } from "../../lib/catalogue/store";
import { CALLOUTS, CALLOUT_VARIANTS, editorToMarkdown, inlinePlain, markdownToEditorHtml, type CalloutVariant } from "../../lib/noteFormat";
import { Portal, useConfirm } from "../workspace/ui";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { ArticlePageView, ContentsLinks, DesignerContext, type DesignerApi } from "./ArticlePage";
import { FieldReveal, type FieldRevealApi, type OptionalField } from "./ArticlePage";
import { ArticleReader } from "./ArticleReader";
import { useCatalogue } from "./CatalogueData";
import { ExportDialog } from "./ExportDialog";
import { ImageDialog } from "./ImageDialog";
import { caretAfterChange, caretAtEdge, caretOffset, caretOnEdgeLine, caretRect, enterField, isBlankField, liveFields, placeCaret, placeCaretAtOffset, splitAroundSelection, splitAtCaret, type CaretSplit } from "./editing";
import { imageRefFrom } from "./CreateArticleDialog";
import { cellAtCaret, changeTable, insertTable, type TableAction } from "./tableTools";
import { useSpan } from "./useSpan";
import { clearDesignerNotice, peekDesignerNotice } from "./notices";
import { Dialog, Field, Menu, PageThumb, Segmented, ZoomControl, formatDate, type MenuItem } from "./parts";
import { fitOnePage, pageOverflowPx, prepareArticle } from "./stage";
import { useFullScreenSurface } from "./surface";
import { commitTyping, measuringAsPrinted, showCaret, textOf, usePageFlow } from "./usePageFlow";
import { showHeading, usePlace, useZoom, type Spot } from "./usePlace";
import { VolumeDialog } from "./VolumeView";
import { PenLine, Tags } from "lucide-react";
import { LINES_RANGE, PAGES_FORMAT, SHEET_LOOKS, articleIndents, pagesFormat, sheetLook, withParagraphIndent, withSheetLook, type DetailItem, type SheetLook } from "../../lib/catalogue/model";
import { SaveTemplateButton } from "./DidacticaCreate";

type SaveState = "saved" | "unsaved" | "saving" | "offline" | "error" | "conflict";
const CONTENT_KEYS = ["title", "subtitle", "author", "subject_id", "folder_id", "volume_id", "volume_order", "status", "published_at",
  "typography_preset", "colour_preset", "page_numbers", "running_header", "cover", "pages"] as const;
/** How long to wait before a failed save is tried again. */
const SAVE_RETRY_MS = [3000, 8000, 20000, 60000];
const HISTORY_STEPS = 400;
/** Copied text for other programs: without the signs of the Catalogue's own format. */
function plainCopy(markdown: string) {
  return markdown.split("\n").map((line) => inlinePlain(line).replace(/^\{table:\w+\}$/, "").replace(/^#{1,3} /, "").replace(/^([ \t]*(?:\d+|[-*•])?)\\(?=[.)#>|:_\s-])/, "$1")).filter((line) => !/^\|(?: --- \|)+$/.test(line)).join("\n");
}
/** A heading, quotation or caption without a word in it. */
function holdsNothing(block: Block) {
  if (block.type === "heading") return block.level !== "opening" && !block.kicker.trim() && !block.intro.trim();
  return (block.type === "quote" && !block.attribution.trim()) || (block.type === "caption" && !block.source.trim());
}
function caretInEmptyLastLine(field: HTMLElement) {
  const last = field.lastElementChild;
  const node = window.getSelection()?.anchorNode;
  return Boolean(last && node && last.tagName === "P" && !(last.textContent ?? "").trim() && !last.querySelector("img, table") && last.contains(node));
}
/** The text before and after the caret, divided within its line. */
function splitWithinText(field: HTMLElement): { before: string; after: string } | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !field.contains(selection.getRangeAt(0).startContainer)) return null;
  const range = selection.getRangeAt(0);
  const part = (which: "before" | "after") => {
    const piece = document.createRange();
    piece.selectNodeContents(field);
    if (which === "before") piece.setEnd(range.startContainer, range.startOffset); else piece.setStart(range.endContainer, range.endOffset);
    const holder = document.createElement("div");
    holder.append(piece.cloneContents());
    return editorToMarkdown(holder, true);
  };
  return { before: part("before"), after: part("after") };
}
/** The block that follows another one, on the same page or at the top of a page that continues it. */
function nextBlockId(article: CatalogueArticle, blockId: string): string | null {
  const place = findBlock(article.pages, blockId);
  if (!place) return null;
  return (place.page.blocks[place.index + 1] ?? (continuesPage(article.pages, place.pageIndex + 1) ? article.pages[place.pageIndex + 1].blocks[0] : undefined))?.id ?? null;
}
/** The first block that differs between two versions of an article (blocks are replaced, never changed in place). */
function changedBlock(from: CatalogueArticle, to: CatalogueArticle): string | null {
  const before = new Map(from.pages.flatMap((page) => page.blocks.map((block) => [block.id, block] as const)));
  for (const page of to.pages) for (const block of page.blocks) if (before.get(block.id) !== block) return block.id;
  return null;
}
const draftKey = (userId: string, id: string) => `heuresis.catalogue.draft.v1:${userId}:${id}`;
/** format: the page format of the version that wrote the draft (absent before Didactica). */
type LocalDraft = { article: CatalogueArticle; base: string; savedAt: string; format?: number };

function contentPatch(base: CatalogueArticle, current: CatalogueArticle): ArticlePatch {
  const patch: Record<string, unknown> = {};
  for (const key of CONTENT_KEYS) if (stableJson(base[key]) !== stableJson(current[key])) patch[key] = current[key];
  return patch as ArticlePatch;
}
function readDraft(userId: string, id: string): LocalDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(userId, id));
    const parsed = raw ? JSON.parse(raw) as LocalDraft : null;
    return parsed?.article?.id === id ? parsed : null;
  } catch { return null; }
}
function writeDraft(userId: string, article: CatalogueArticle, base: string) {
  try { localStorage.setItem(draftKey(userId, article.id), JSON.stringify({ article, base, savedAt: new Date().toISOString(), format: PAGES_FORMAT } satisfies LocalDraft)); }
  catch { /* storage full or unavailable: the server save still runs */ }
}
/**
 * A draft written by a version that predates the article's format could not show some of
 * its blocks (it dropped them on opening), so applying it would remove them.
 */
function draftLosesBlocks(draft: LocalDraft, server: CatalogueArticle) {
  return (draft.format ?? 1) < pagesFormat(server.pages);
}
function clearDraft(userId: string, id: string) {
  try { localStorage.removeItem(draftKey(userId, id)); } catch { /* optional */ }
}

const BLOCK_ICONS: Record<BlockType, ReactNode> = {
  text: <Type size={15} />, heading: <Heading size={15} />, image: <ImagePlus size={15} />, "image-text": <Columns2 size={15} />,
  contents: <ListOrdered size={15} />, quote: <Quote size={15} />, divider: <Minus size={15} />, caption: <Rows3 size={15} />, cover: <BookOpenCheck size={15} />,
  details: <Tags size={15} />, unknown: <Info size={15} />,
};
type AddableBlock = BlockType | "table" | "subheading" | "space" | "lines" | `callout-${CalloutVariant}`;
type PageAction = "before" | "after" | "duplicate" | "up" | "down" | "delete" | "rename" | "own" | "continue";
/** How a page begins: on its own, as the continuation of the page before it, or as the first page. */
type PageStart = "own" | "flow" | "first";
function pageStart(pages: CatalogueArticle["pages"], index: number): PageStart {
  return index < 1 || isCoverPage(pages[index]) || isCoverPage(pages[index - 1]) ? "first" : continuesPage(pages, index) ? "flow" : "own";
}
const CALLOUT_ICONS: Record<CalloutVariant, ReactNode> = { example: <BookOpen size={15} />, rule: <Scale size={15} />, comment: <MessageSquare size={15} />, correction: <CheckCircle size={15} />, tip: <Lightbulb size={15} /> };
/** Three columns, the heading and two rows. */
const EMPTY_TABLE = ["|  |  |  |", "| --- | --- | --- |", "|  |  |  |", "|  |  |  |"].join("\n");
const ADDABLE: AddableBlock[] = ["text", "heading", "subheading", "table", "image", "image-text", "contents", "quote", "divider", "space", "lines", "caption", "details", "cover"];
const ADDABLE_NAMES: Partial<Record<AddableBlock, string>> = { table: "Table", space: "Space", subheading: "Subheading", lines: "Writing lines" };
function addableLabel(type: AddableBlock) { return ADDABLE_NAMES[type] ?? BLOCK_LABELS[type as BlockType]; }
function addableIcon(type: AddableBlock) {
  return type === "table" ? <TableIcon size={14} /> : type === "space" ? <Rows3 size={14} /> : type === "subheading" ? <Heading size={14} /> : type === "lines" ? <PenLine size={14} /> : BLOCK_ICONS[type as BlockType];
}

type ImageTarget = { kind: "block"; blockId: string } | { kind: "cover" };

/**
 * Saves still running for an article whose designer has closed. Opening the article
 * again waits for them, so the designer never starts from an older revision (which
 * would make its next save look like a change from another device).
 */
const pendingSaves = new Map<string, Promise<void>>();

export function ArticleDesigner({ articleId }: { articleId: string }) {
  const [ready, setReady] = useState(() => !pendingSaves.has(articleId));
  useEffect(() => {
    if (ready) return;
    let live = true;
    void (async () => {
      while (pendingSaves.has(articleId)) await pendingSaves.get(articleId)!.catch(() => undefined);
      if (live) setReady(true);
    })();
    return () => { live = false; };
  }, [articleId, ready]);
  if (!ready) return <Portal><div className="ct-studio" role="dialog" aria-modal="true" aria-label="Article Designer">
    <div className="ct-studio-missing"><div className="ct-busy" role="status"><span className="ws-spinner" /> Saving your last changes…</div></div>
  </div></Portal>;
  return <DesignerStudio articleId={articleId} />;
}

function DesignerStudio({ articleId }: { articleId: string }) {
  const catalogue = useCatalogue();
  const workspace = useWorkspace();
  // Saving must not depend on the context's identity (it changes after every save).
  const catalogueRef = useRef(catalogue);
  catalogueRef.current = catalogue;
  const initial = catalogue.articleById.get(articleId) ?? null;
  const [article, setArticle] = useState<CatalogueArticle | null>(initial);
  const articleRef = useRef<CatalogueArticle | null>(initial);
  const serverRef = useRef<CatalogueArticle | null>(initial);
  const history = useRef<CatalogueArticle[]>([]);
  const future = useRef<CatalogueArticle[]>([]);
  const lastEdit = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const [, setHistoryVersion] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Null means normal editing; an empty array means selection mode is active.
  const [batchIds, setBatchIds] = useState<string[] | null>(null);
  const batchMode = batchIds !== null;
  const [resetKey, setResetKey] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState("");
  const [overflow, setOverflow] = useState<Record<string, number>>({});
  const [fitScale, setFitScale] = useState(0.8);
  const [railOpen, setRailOpen] = useState(() => window.innerWidth > 1100);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [imageTarget, setImageTarget] = useState<ImageTarget | null>(null);
  const [notice, setNotice] = useState<string[] | null>(() => peekDesignerNotice(articleId));
  const [flowing, setFlowing] = useState(false);
  const [toolbar, setToolbar] = useState<{ top: number; left: number; docked: boolean } | null>(null);
  // Optional fields asked for from the toolbar (block id + field); an empty one hides again
  // once its block is left.
  const [revealed, setRevealed] = useState<string[]>([]);
  useEffect(() => { setRevealed((keys) => keys.filter((key) => key.startsWith(`${selectedId}:`))); }, [selectedId]);
  useEffect(() => {
    const id = startedText.current;
    if (!id || selectedId === id) return;
    if (selectedId === null && document.activeElement?.closest("[data-block-id]")?.getAttribute("data-block-id") === id) return;
    startedText.current = null;
    const current = articleRef.current;
    const block = current && findBlock(current.pages, id)?.block;
    const before = history.current[history.current.length - 1];
    if (!current || block?.type !== "text" || block.content.trim()) return;
    // Nothing was written: it is as if the page had not been pressed.
    if (before && !findBlock(before.pages, id) && future.current.length === 0) history.current.pop();
    const pages = removeBlock(current.pages, id);
    articleRef.current = { ...current, pages: before && JSON.stringify(before.pages) === JSON.stringify(pages) ? before.pages : pages };
    setArticle(articleRef.current);
    setHistoryVersion((value) => value + 1);
    scheduleSaveRef.current();
  }, [selectedId]);
  const fieldReveal = useMemo<FieldRevealApi>(() => ({ shown: (blockId, field) => revealed.includes(`${blockId}:${field}`) }), [revealed]);
  const revealField = (blockId: string, field: OptionalField) => {
    setRevealed((keys) => keys.includes(`${blockId}:${field}`) ? keys : [...keys, `${blockId}:${field}`]);
    window.requestAnimationFrame(() => {
      const element = canvasRef.current?.querySelector<HTMLElement>(`.ct-live-page [data-block-id="${blockId}"]`);
      const target = element?.querySelector<HTMLElement>(FIELD_SELECTORS[field]);
      if (target) { target.focus(); placeCaret(target, true); }
    });
  };
  const [addMenu, setAddMenu] = useState<{ pageId: string; index: number; quick?: { x: number; y: number; source: HTMLElement }; split?: CaretSplit } | null>(null);
  const [volumeDialog, setVolumeDialog] = useState(false);
  const [layoutMenu, setLayoutMenu] = useState<{ index: number } | null>(null);
  const [pageContext, setPageContext] = useState<{ pageId: string; x: number; y: number } | null>(null);
  const [pageRename, setPageRename] = useState<{ pageId: string; name: string } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewStart, setPreviewStart] = useState<Spot | null>(null);
  const [currentPage, setCurrentPage] = useState<string | null>(null);
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>([]);
  const previewingRef = useRef(false);
  previewingRef.current = previewing;
  const [confirmElement, confirm] = useConfirm();
  const canvasRef = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<number | null>(null);
  const draftTimer = useRef<number | null>(null);
  /** A device draft from an older version, set aside because applying it would remove blocks. */
  const [olderDraft, setOlderDraft] = useState<LocalDraft | null>(null);
  const saving = useRef(false);
  const again = useRef(false);
  const retryTimer = useRef<number | null>(null);
  const failedSaves = useRef(0);
  const noteEditRef = useRef<() => void>(() => undefined);
  const scheduleSaveRef = useRef<() => void>(() => undefined);
  /** A text begun by pressing the empty part of a page; it goes away again when nothing is written. */
  const startedText = useRef<string | null>(null);
  /** The message that offers to undo the latest change; it goes away with the next change. */
  const undoNote = useRef<number | null>(null);
  const deferred = useDeferredValue(article);
  const { zoom, setZoom, scale } = useZoom({ scroller: canvasRef, article: initial, mode: "design", userId: catalogue.userId, fit: fitScale });
  // The article opens where it was left, whether it was being read or edited then.
  const { spot } = usePlace({ scroller: canvasRef, article, mode: "design", userId: catalogue.userId, scale });
  const labels = article ? catalogue.labelFor(article) : { kicker: "", runningTitle: "" };

  // ------------------------------------------------------------------ saving
  const saveNow = useCallback(async () => {
    const current = articleRef.current;
    const base = serverRef.current;
    if (!current || !base) return;
    if (saving.current) { again.current = true; return; }
    const patch = contentPatch(base, current);
    if (!Object.keys(patch).length) { setSaveState(navigator.onLine ? "saved" : "offline"); clearDraft(catalogueRef.current.userId, current.id); return; }
    saving.current = true;
    if (retryTimer.current) { window.clearTimeout(retryTimer.current); retryTimer.current = null; }
    // While a failed save is tried again, the message about it stays where it is.
    setSaveState((state) => state === "error" ? state : "saving");
    const job = (async () => { try {
      const saved = await updateArticle(base, patch);
      serverRef.current = saved;
      const latest = articleRef.current ?? current;
      articleRef.current = { ...latest, updated_at: saved.updated_at };
      setArticle(articleRef.current);
      catalogueRef.current.articleSaved(saved);
      const clean = !Object.keys(contentPatch(saved, articleRef.current)).length;
      if (clean) clearDraft(catalogueRef.current.userId, current.id);
      setSaveState(clean ? (navigator.onLine ? "saved" : "offline") : "unsaved");
      setSaveError("");
      failedSaves.current = 0;
    } catch (error) {
      if (error instanceof ConflictError) setSaveState("conflict");
      else {
        setSaveState("error"); setSaveError(catalogueError(error));
        // Try again without being asked: soon at first, then less often.
        const wait = SAVE_RETRY_MS[Math.min(failedSaves.current, SAVE_RETRY_MS.length - 1)];
        failedSaves.current += 1;
        retryTimer.current = window.setTimeout(() => { retryTimer.current = null; void saveNow(); }, wait);
      }
    } })();
    const tracked: Promise<void> = job.finally(() => { if (pendingSaves.get(current.id) === tracked) pendingSaves.delete(current.id); });
    pendingSaves.set(current.id, tracked);
    try {
      await tracked;
    } finally {
      saving.current = false;
      if (again.current) { again.current = false; void saveNow(); }
    }
  }, []);

  useEffect(() => {
    const onOnline = () => { if (retryTimer.current) void saveNow(); };
    window.addEventListener("online", onOnline);
    return () => { window.removeEventListener("online", onOnline); if (retryTimer.current) window.clearTimeout(retryTimer.current); };
  }, [saveNow]);

  const scheduleSave = useCallback(() => {
    setSaveState((state) => state === "conflict" || state === "error" ? state : "unsaved");
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { saveTimer.current = null; void saveNow(); }, 900);
    if (draftTimer.current) window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      draftTimer.current = null;
      if (articleRef.current && serverRef.current) writeDraft(catalogue.userId, articleRef.current, serverRef.current.updated_at);
    }, 300);
  }, [catalogue.userId, saveNow]);

  scheduleSaveRef.current = scheduleSave;

  // ------------------------------------------------------------------ changes and history
  const dismissToast = workspace.dismissToast;
  const forgetUndoNote = useCallback(() => {
    if (undoNote.current !== null) dismissToast(undoNote.current);
    undoNote.current = null;
  }, [dismissToast]);
  const apply = useCallback((update: (current: CatalogueArticle) => CatalogueArticle, kind: "typing" | "change" = "change", key = "") => {
    const current = articleRef.current;
    if (!current) return;
    let next = update(current);
    if (next === current) return;
    const pages = keepContinuations(current.pages, next.pages);
    // A text that was put together again must be drawn again.
    if (pages !== next.pages) { next = { ...next, pages }; setResetKey((value) => value + 1); }
    forgetUndoNote();
    // The text fields decide where a step ends (see TypingSteps); a pause always ends it.
    const now = Date.now();
    const coalesce = kind === "typing" && lastEdit.current.key === key && now - lastEdit.current.at < 1600;
    if (!coalesce) {
      history.current.push(current);
      if (history.current.length > HISTORY_STEPS) history.current.shift();
      future.current = [];
      setHistoryVersion((value) => value + 1);
    }
    lastEdit.current = { key: kind === "typing" ? key : "", at: now };
    noteEditRef.current();
    articleRef.current = next;
    setArticle(next);
    scheduleSave();
  }, [forgetUndoNote, scheduleSave]);

  /** Replace the content wholesale (undo, redo, flow, reload) and let every field re-read it. */
  const replaceContent = useCallback((next: CatalogueArticle, record = true) => {
    const current = articleRef.current;
    if (!current) return;
    forgetUndoNote();
    if (record) { history.current.push(current); future.current = []; }
    noteEditRef.current();
    articleRef.current = { ...next, updated_at: current.updated_at };
    setArticle(articleRef.current);
    setResetKey((value) => value + 1);
    setHistoryVersion((value) => value + 1);
    lastEdit.current = { key: "", at: 0 };
    scheduleSave();
  }, [forgetUndoNote, scheduleSave]);

  const flushEditing = () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.isContentEditable) active.blur();
  };
  /**
   * Undo and redo while typing: the typed text is committed first, then the caret comes
   * back to the same field at the same place, so the next keystrokes are not lost.
   */
  const keepCaretThrough = (change: () => void) => {
    const active = document.activeElement;
    const field = active instanceof HTMLElement && active.isContentEditable && active.closest(".ct-live-page") ? active : null;
    const blockId = field?.closest<HTMLElement>("[data-block-id]")?.dataset.blockId;
    const label = field?.getAttribute("aria-label");
    const offset = field ? caretOffset(field) : null;
    const text = field?.textContent ?? "";
    flushEditing();
    const from = articleRef.current;
    change();
    // Taking back something out of view shows where it happened.
    const changed = from && articleRef.current ? changedBlock(from, articleRef.current) : null;
    if (changed && changed !== blockId) window.requestAnimationFrame(() => {
      canvasRef.current?.querySelector(`.ct-live-page [data-block-id="${changed}"]`)?.scrollIntoView({ block: "nearest" });
    });
    if (!blockId || !label) return;
    window.requestAnimationFrame(() => {
      const again = Array.from(canvasRef.current?.querySelectorAll<HTMLElement>(`.ct-live-page [data-block-id] .ap-editable`) ?? [])
        .find((element) => element.closest<HTMLElement>("[data-block-id]")?.dataset.blockId === blockId && element.getAttribute("aria-label") === label);
      if (!again) return;
      again.focus({ preventScroll: true });
      if (offset === null) placeCaret(again, true); else placeCaretAtOffset(again, caretAfterChange(text, again.textContent ?? "", offset));
    });
  };
  const undo = useCallback(() => keepCaretThrough(() => {
    const previous = history.current.pop();
    if (!previous || !articleRef.current) return;
    future.current.push(articleRef.current);
    replaceContent(previous, false);
  }), [replaceContent]);
  const redo = useCallback(() => keepCaretThrough(() => {
    const next = future.current.pop();
    if (!next || !articleRef.current) return;
    history.current.push(articleRef.current);
    replaceContent(next, false);
  }), [replaceContent]);

  // ------------------------------------------------------------------ pages that flow
  const flowingRef = useRef(false);
  const pageFlow = usePageFlow({
    canvasRef, articleRef, labels, paused: () => flowingRef.current || previewingRef.current,
    // The new page breaks belong to the change that made them necessary, so one Undo takes back both.
    amend: (pages, record) => {
      const current = articleRef.current;
      if (!current) return;
      if (record) { history.current.push(current); future.current = []; lastEdit.current = { key: "", at: 0 }; }
      articleRef.current = { ...current, pages };
      flushSync(() => { setArticle(articleRef.current); setResetKey((value) => value + 1); if (record) setHistoryVersion((value) => value + 1); });
      scheduleSave();
    },
  });
  const { settle, sort: sortOverflow, accept: acceptPages } = pageFlow;
  noteEditRef.current = pageFlow.noteEdit;

  /** A message about the latest change, with an Undo that takes back exactly that change. */
  const undoableToast = (message: string) => {
    forgetUndoNote();
    undoNote.current = workspace.toast(message, { action: { label: "Undo", run: undo } });
  };
  // The keyboard belongs to the designer from the first moment: a new article is ready for
  // its title, an existing one for reading with the arrows, Space and Page Down.
  useFullScreenSurface(article !== null, () => {
    const title = initial && !initial.title.trim() && window.innerWidth >= 700
      ? canvasRef.current?.querySelector<HTMLElement>(".ct-live-page .ap-title.ap-editable") : null;
    if (title) { title.focus({ preventScroll: true }); placeCaret(title, true); }
    else canvasRef.current?.focus({ preventScroll: true });
  });

  // ------------------------------------------------------------------ opening
  useEffect(() => {
    if (!initial) return;
    const draft = readDraft(catalogue.userId, initial.id);
    if (draft && draftLosesBlocks(draft, initial)) {
      // Never applied: it would remove blocks the older version could not show (see the bar below).
      setOlderDraft(draft);
    } else if (draft && Object.keys(contentPatch(initial, draft.article)).length) {
      if (draft.base === initial.updated_at) {
        articleRef.current = { ...draft.article, updated_at: initial.updated_at };
        acceptPages();
        setArticle(articleRef.current);
        setResetKey((value) => value + 1);
        scheduleSave();
        workspace.toast("Unsaved changes from your last session were restored.");
      } else {
        workspace.toast("This device has an older unsaved version of this article.", {
          action: { label: "Restore it", run: () => replaceContent({ ...draft.article }) },
        });
      }
    }
    // Make sure the latest revision from another device is being edited.
    if (navigator.onLine) void fetchArticle(catalogue.userId, initial.id).then((latest) => {
      if (!latest || !serverRef.current || latest.updated_at === serverRef.current.updated_at) return;
      const local = articleRef.current;
      if (local && Object.keys(contentPatch(serverRef.current, local)).length) return; // local edits win the next save conflict check
      serverRef.current = latest;
      articleRef.current = latest;
      acceptPages();
      setArticle(latest);
      setResetKey((value) => value + 1);
      catalogue.articleSaved(latest);
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Leaving: flush the field being typed in and save at once (the device copy stays until it is stored).
  const saveRef = useRef(saveNow);
  saveRef.current = saveNow;
  useEffect(() => {
    const userId = catalogueRef.current.userId;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // The field being typed in commits its words a moment after the last keystroke. Before
    // the page goes away (refresh, closing the window, switching away on a phone), commit
    // them now, keeping the caret where it is, so the device copy has every word.
    const keepOnDevice = () => {
      commitTyping(canvasRef.current);
      if (articleRef.current && serverRef.current) writeDraft(userId, articleRef.current, serverRef.current.updated_at);
    };
    const onHidden = () => {
      if (document.visibilityState !== "hidden") return;
      keepOnDevice();
      void saveRef.current();
    };
    window.addEventListener("beforeunload", keepOnDevice);
    window.addEventListener("pagehide", keepOnDevice);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      clearDesignerNotice(articleId);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("beforeunload", keepOnDevice);
      window.removeEventListener("pagehide", keepOnDevice);
      document.removeEventListener("visibilitychange", onHidden);
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      if (draftTimer.current) window.clearTimeout(draftTimer.current);
      if (articleRef.current && serverRef.current && Object.keys(contentPatch(serverRef.current, articleRef.current)).length) {
        writeDraft(userId, articleRef.current, serverRef.current.updated_at);
        void saveRef.current();
      }
    };
  }, [articleId]);

  // ------------------------------------------------------------------ layout: scale and overflow
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => setFitScale(Math.max(0.3, Math.min(1.25, (canvas.clientWidth - (window.innerWidth < 700 ? 24 : 96)) / PAGE_WIDTH_PX)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [article !== null]);

  const measureOverflow = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const next: Record<string, number> = {};
    measuringAsPrinted(canvas, () => {
      for (const page of Array.from(canvas.querySelectorAll<HTMLElement>(".ct-page-slot > .ap-page"))) {
        const px = pageOverflowPx(page);
        if (px > 1) next[page.dataset.pageId ?? ""] = px;
      }
    });
    // A page that has just become too full is laid out at once; only the others are pointed out.
    const stay = sortOverflow(Object.keys(next));
    for (const id of Object.keys(next)) if (!stay.has(id)) delete next[id];
    setOverflow((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
  }, [sortOverflow]);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => { measureOverflow(); settle(); });
    return () => cancelAnimationFrame(frame);
  }, [article, measureOverflow, resetKey, settle]);
  useEffect(() => {
    const onFonts = () => measureOverflow();
    document.fonts?.addEventListener?.("loadingdone", onFonts);
    const timer = window.setTimeout(measureOverflow, 600);
    return () => { document.fonts?.removeEventListener?.("loadingdone", onFonts); window.clearTimeout(timer); };
  }, [measureOverflow]);

  // ------------------------------------------------------------------ the selected block's toolbar
  // A calm contextual strip just above the selected block (or just below it when there is no room
  // above), so it does not sit on the text being edited. On narrow screens it is docked at the bottom.
  const placeToolbar = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !selectedId) { setToolbar(null); return; }
    const element = canvas.querySelector<HTMLElement>(`.ct-page-slot [data-block-id="${selectedId}"]`);
    if (!element) { setToolbar(null); return; }
    // Phones: docked at the bottom of the screen. Desktop: in its own row above the pages,
    // where it never covers the text being written and never moves with the selection.
    const docked = window.innerWidth < 760;
    setToolbar((current) => current && current.docked === docked ? current : { top: 0, left: 0, docked });
  }, [selectedId]);
  useLayoutEffect(() => { placeToolbar(); }, [placeToolbar, article, scale, overflow]);
  // Once the toolbar exists its real height is known (it may wrap), so place it again.
  const toolbarShown = toolbar !== null;
  useLayoutEffect(() => { if (toolbarShown) placeToolbar(); }, [toolbarShown, placeToolbar]);
  // The page in view (or holding the selected block) is marked in the page list.
  const findCurrentPage = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const line = canvas.getBoundingClientRect().top + canvas.clientHeight * 0.35;
    const slots = Array.from(canvas.querySelectorAll<HTMLElement>(".ct-page-slot"));
    const slot = slots.find((item) => item.getBoundingClientRect().bottom >= line) ?? slots[slots.length - 1];
    if (slot?.dataset.slot) setCurrentPage(slot.dataset.slot);
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    let frame = 0;
    const schedule = () => { window.cancelAnimationFrame(frame); frame = window.requestAnimationFrame(() => { placeToolbar(); findCurrentPage(); }); };
    window.addEventListener("resize", schedule);
    canvas?.addEventListener("scroll", schedule, { passive: true });
    schedule();
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener("resize", schedule); canvas?.removeEventListener("scroll", schedule); };
  }, [placeToolbar, findCurrentPage]);
  useEffect(() => {
    const pageId = selectedId && articleRef.current ? findBlock(articleRef.current.pages, selectedId)?.page.id : null;
    if (pageId) setCurrentPage(pageId);
  }, [selectedId]);
  useEffect(() => {
    if (!currentPage) return;
    document.querySelector<HTMLElement>(`.ct-rail li[data-page="${currentPage}"]`)?.scrollIntoView({ block: "nearest" });
  }, [currentPage]);

  // ------------------------------------------------------------------ operations
  const patchBlock = useCallback((id: string, patch: Partial<Block>, kind: "typing" | "change" = "change") =>
    apply((current) => ({ ...current, pages: updateBlock(current.pages, id, patch) }), kind, `block:${id}:${Object.keys(patch).join(",")}`), [apply]);
  const patchArticle = useCallback((patch: Partial<CatalogueArticle>, kind: "typing" | "change" = "change") =>
    apply((current) => ({ ...current, ...patch }), kind, `article:${Object.keys(patch).join(",")}`), [apply]);
  const headingAtCaretRef = useRef<(blockId: string) => void>(() => undefined);
  const openEntry = useCallback((entry: { key: string; title: string }) => {
    showHeading(canvasRef.current, entry);
  }, []);
  const requestImage = useCallback((blockId: string) => setImageTarget({ kind: "block", blockId }), []);

  const requestAddBelow = useCallback((blockId: string) => {
    const current = articleRef.current;
    const location = current && findBlock(current.pages, blockId);
    if (location && !isCoverPage(location.page)) setAddMenu({ pageId: location.page.id, index: location.index + 1 });
  }, []);

  const api = useMemo<DesignerApi>(() => ({
    selectedId: batchMode ? null : selectedId, select: (id) => { if (!batchMode) setSelectedId(id); },
    patchBlock, patchArticle, requestImage, requestAddBelow: batchMode ? undefined : requestAddBelow, resetKey,
    endStep: () => { lastEdit.current = { key: "", at: 0 }; },
    headingAtCaret: (blockId) => headingAtCaretRef.current(blockId),
  }), [patchArticle, patchBlock, requestImage, requestAddBelow, resetKey, selectedId, batchMode]);

  // Selection is a visual editor affordance only; it never changes printed layout or saved content.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !batchMode) return;
    const ids = new Set(batchIds);
    const elements = Array.from(canvas.querySelectorAll<HTMLElement>(".ct-live-page [data-block-id]"))
      .filter((element) => ids.has(element.dataset.blockId ?? ""));
    elements.forEach((element) => element.setAttribute("data-batch-selected", "true"));
    return () => elements.forEach((element) => element.removeAttribute("data-batch-selected"));
  }, [article, batchIds, batchMode]);

  function toggleBatchMode() {
    flushEditing();
    if (batchMode) { setBatchIds(null); setSelectedId(null); return; }
    const first = selectedId && articleRef.current ? findBlock(articleRef.current.pages, selectedId) : null;
    setBatchIds(first && !isCoverPage(first.page) ? [first.block.id] : []);
    setSelectedId(null);
  }

  function chooseBatchBlock(id: string, range: boolean) {
    const current = articleRef.current;
    const hit = current && findBlock(current.pages, id);
    if (!current || !hit || isCoverPage(hit.page)) return;
    setCurrentPage(hit.page.id);
    setBatchIds((previous) => {
      if (!previous) return previous;
      const same = previous.filter((item) => hit.page.blocks.some((block) => block.id === item));
      const anchor = same[same.length - 1];
      if (range && anchor) {
        const from = hit.page.blocks.findIndex((block) => block.id === anchor);
        const ids = hit.page.blocks.slice(Math.min(from, hit.index), Math.max(from, hit.index) + 1).map((block) => block.id);
        return [...new Set([...same, ...ids])];
      }
      return same.includes(id) ? same.filter((item) => item !== id) : [...same, id];
    });
  }

  function moveBatch(direction: -1 | 1, acrossPages: boolean) {
    if (!batchIds?.length) return;
    flushEditing();
    const current = articleRef.current;
    if (!current) return;
    const ids = new Set(batchIds);
    const sourceIndex = current.pages.findIndex((page) => page.blocks.some((block) => ids.has(block.id)));
    const source = current.pages[sourceIndex];
    if (!source || isCoverPage(source)) return;
    const moving = source.blocks.filter((block) => ids.has(block.id));
    if (!moving.length) return;
    let pages = [...current.pages];
    let destinationId = source.id;
    if (acrossPages) {
      const targetIndex = sourceIndex + direction;
      if (targetIndex < 0 || (targetIndex === pages.length && pages.length >= LIMITS.pages)) return;
      if (targetIndex === pages.length) pages.push(newPage());
      const target = pages[targetIndex];
      if (!target || isCoverPage(target)) return;
      if (target.blocks.length + moving.length > LIMITS.blocksPerPage) {
        workspace.toast("Too many blocks on the destination page.", { tone: "error" });
        return;
      }
      pages[sourceIndex] = { ...source, blocks: source.blocks.filter((block) => !ids.has(block.id)) };
      // At the top of the next page the blocks begin it on purpose, unless a text from this page still goes on there.
      const further = target.blocks[0]?.type === "text" && target.blocks[0].continued ? 1 : 0;
      pages[targetIndex] = { ...target, blocks: direction < 0 ? [...target.blocks, ...moving] : [...target.blocks.slice(0, further), ...moving, ...target.blocks.slice(further)] };
      if (direction > 0 && !further) pages = withPageFlow(pages, target.id, false);
      destinationId = target.id;
    } else {
      const blocks = [...source.blocks];
      // Walk towards the movement so every selected run advances by one position, without reversing it.
      const start = direction < 0 ? 1 : blocks.length - 2;
      for (let index = start; index >= 0 && index < blocks.length; index -= direction) {
        const target = index + direction;
        if (ids.has(blocks[index].id) && !ids.has(blocks[target].id)) {
          [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
        }
      }
      if (blocks.every((block, index) => block === source.blocks[index])) return;
      pages[sourceIndex] = { ...source, blocks };
    }
    apply((latest) => ({ ...latest, pages }));
    setBatchIds(moving.map((block) => block.id));
    setCurrentPage(destinationId);
    if (acrossPages) {
      window.requestAnimationFrame(() => {
        const element = Array.from(canvasRef.current?.querySelectorAll<HTMLElement>(".ct-live-page [data-block-id]") ?? [])
          .find((item) => item.dataset.blockId === moving[0].id);
        if (element) element.scrollIntoView({ block: "center", behavior: "smooth" });
        else scrollToPage(destinationId);
      });
      undoableToast(`${moving.length} ${moving.length === 1 ? "block" : "blocks"} moved to the ${direction < 0 ? "previous" : "next"} page.`);
    }
  }

  const addBlock = (type: AddableBlock, pageId: string, index: number, split?: CaretSplit) => {
    setAddMenu(null);
    let current = articleRef.current;
    if (!current) return;
    if (type === "cover") {
      const pageIndex = current.pages.findIndex((page) => page.id === pageId);
      const page = current.pages[pageIndex];
      const cover = newBlock("cover");
      const pages = page && !page.blocks.length ? current.pages.map((item) => item.id === pageId ? { ...item, blocks: [cover] } : item)
        : insertPage(current.pages, Math.max(0, pageIndex), newPage([cover]));
      apply((article) => ({ ...article, pages }));
      setSelectedId(cover.id);
      return;
    }
    if (type === "table") {
      // A table is part of a text: of the one at the caret, or of a new one.
      setAddMenu(null);
      flushEditing();
      const latest = articleRef.current;
      const own = split && latest ? findBlock(latest.pages, split.blockId)?.block : null;
      const text = { ...newBlock("text"), content: `${EMPTY_TABLE}\n` } as Block;
      const target = own?.type === "text" ? own.id : text.id;
      if (!latest) return;
      const pages = split && own?.type === "text"
        ? updateBlock(latest.pages, own.id, { content: [...(split.before ? [split.before] : []), EMPTY_TABLE, split.after].join("\n") })
        : insertBlock(latest.pages, pageId, index, text);
      flushSync(() => replaceContent({ ...latest, pages }));
      const field = canvasRef.current?.querySelector<HTMLElement>(`.ct-live-page [data-block-id="${target}"] .ap-text-body.ap-editable`);
      const cell = field ? Array.from(field.querySelectorAll<HTMLElement>("table")).find((table) => Array.from(table.querySelectorAll("th")).every((item) => !(item.textContent ?? "").trim()))?.querySelector<HTMLElement>("th") : null;
      if (field && cell) { field.focus({ preventScroll: true }); placeCaret(cell, false); showCaret(canvasRef.current); }
      return;
    }
    flushEditing();
    const block: Block = type === "space" ? { ...newBlock("divider"), style: "space", spaceBefore: "none" } as Block : type === "subheading" ? { ...newBlock("heading"), level: "subheading" } as Block : type.startsWith("callout-") ? { ...newBlock("text"), callout: type.slice(8) as CalloutVariant, align: "left" } as Block : newBlock(type as BlockType);
    current = articleRef.current ?? current; // the field just committed its last words
    // A text that goes on on the next page is one text: what follows the caret comes along.
    const further = split ? continuationOf(current.pages, split.blockId) : null;
    if (split && further) {
      split = { ...split, ...withContinuation(split, further.block) };
      current = { ...current, pages: current.pages.map((page) => page.id === further.page.id ? { ...page, blocks: page.blocks.slice(1) } : page) };
    }
    const at = split ? findBlock(current.pages, split.blockId) : null;
    if (split && at && at.block.type === "text") {
      // Chosen at the caret: the new block goes where the caret's line is, and the text
      // after it continues in a text block of the same kind below. An empty text block
      // simply becomes the chosen block.
      const source = at.block;
      const rest: Block | null = split.before && split.after ? {
        ...newBlock("text"), content: split.after, columns: source.columns, align: source.align,
        ...(source.callout ? { callout: source.callout, ...(source.calloutLabel ? { calloutLabel: source.calloutLabel } : {}) } : {}),
      } as Block : null;
      const replacement: Block[] = !split.before && !split.after ? [block]
        : !split.before ? [block, { ...source, content: split.after }]
          : [{ ...source, content: split.before }, block, ...(rest ? [rest] : [])];
      replaceContent({ ...current, pages: current.pages.map((page) => page.id !== at.page.id ? page
        : { ...page, blocks: [...page.blocks.slice(0, at.index), ...replacement, ...page.blocks.slice(at.index + 1)] }) });
    } else apply((article) => ({ ...article, pages: insertBlock(article.pages, pageId, index, block) }));
    setSelectedId(block.id);
    if (type === "image" || type === "image-text") setImageTarget({ kind: "block", blockId: block.id });
    else window.requestAnimationFrame(() => {
      const target = canvasRef.current?.querySelector<HTMLElement>(`[data-block-id="${block.id}"] ${type.startsWith("callout-") || type === "text" ? ".ap-text-body.ap-editable" : type === "heading" || type === "subheading" ? ".ap-section-title.ap-editable" : ".ap-editable"}`);
      if (target) { target.focus(); return; }
      // A divider or a space has nothing to type in: writing continues in the text after it.
      const element = canvasRef.current?.querySelector<HTMLElement>(`.ct-live-page [data-block-id="${block.id}"]`);
      const next = element ? liveFields(canvasRef.current).find((field) => !element.contains(field) && Boolean(element.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING)) : null;
      if (next) { next.focus(); placeCaret(next, false); }
    });
  };

  const selected = article && selectedId ? findBlock(article.pages, selectedId) : null;

  /** One place up or down, also across a page the app added. A text divided over pages moves whole. */
  function moveSelected(blockId: string, delta: -1 | 1) {
    const current = articleRef.current;
    const hit = current && findBlock(current.pages, blockId);
    if (!current || !hit || isCoverPage(hit.page) || !canMoveBlock(current.pages, blockId, delta)) return;
    const { id } = gatherText(current.pages, blockId);
    apply((latest) => ({ ...latest, pages: moveBlock(latest.pages, blockId, delta) }));
    setResetKey((value) => value + 1);
    setSelectedId(id);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => canvasRef.current?.querySelector(`.ct-live-page [data-block-id="${id}"]`)?.scrollIntoView({ block: "nearest" })));
  }

  async function removeSelected() {
    if (!selected) return;
    flushEditing();
    apply((current) => ({ ...current, pages: removeBlock(current.pages, selected.block.id) }));
    setSelectedId(null);
    undoableToast(`${BLOCK_LABELS[selected.block.type]} removed.`);
  }

  function duplicateSelected() {
    if (!selected) return;
    flushEditing();
    // A text divided over pages is copied whole.
    const gathered = articleRef.current ? gatherText(articleRef.current.pages, selected.block.id) : null;
    const current = gathered && findBlock(gathered.pages, gathered.id);
    if (!current) return;
    const copy = { ...structuredClone(current.block), id: uid() };
    if (copy.type === "text") { delete copy.continued; delete copy.seam; }
    apply((article) => ({ ...article, pages: insertBlock(gathered.pages, current.page.id, current.index + 1, copy) }));
    setResetKey((value) => value + 1);
    setSelectedId(copy.id);
  }

  async function pageAction(action: PageAction, pageId: string) {
    const current = articleRef.current;
    if (!current) return;
    const index = current.pages.findIndex((page) => page.id === pageId);
    if (index < 0) return;
    if (action === "rename") { setPageRename({ pageId, name: current.pages[index].name ?? pageNavigationName(current.pages[index]) }); return; }
    if (action === "delete") {
      const page = current.pages[index];
      const asked = pageHasContent(page);
      if (asked && !await confirm({ title: `Delete page ${index + 1}?`, body: "Its body content is removed, but your table of contents and outline are kept. You can undo this.", confirmLabel: "Delete page", danger: true })) return;
      flushEditing();
      apply((article) => ({ ...article, pages: deletePage(article.pages, pageId) }));
      if (!asked) undoableToast(`Page ${index + 1} deleted.`);
      return;
    }
    if (action === "before" || action === "after") {
      const page = newPage();
      apply((article) => ({ ...article, pages: insertPage(article.pages, action === "before" ? index : index + 1, page) }));
      window.requestAnimationFrame(() => scrollToPage(page.id));
      return;
    }
    if (action === "own" || action === "continue") { apply((article) => ({ ...article, pages: withPageFlow(article.pages, pageId, action === "continue") })); return; }
    if (action === "duplicate") { apply((article) => ({ ...article, pages: duplicatePage(article.pages, pageId) })); return; }
    apply((article) => ({ ...article, pages: movePage(article.pages, pageId, index + (action === "up" ? -1 : 1)) }));
  }

  function selectRailPage(pageId: string, additive: boolean) {
    setSelectedId(null);
    setBatchIds(null);
    setSelectedPageIds((previous) => {
      if (!additive) return [pageId];
      const ids = previous.filter((id) => articleRef.current?.pages.some((page) => page.id === id));
      return ids.includes(pageId) ? ids.filter((id) => id !== pageId) : [...ids, pageId];
    });
    if (!additive) { setCurrentPage(pageId); scrollToPage(pageId); }
  }

  async function deleteSelectedPages() {
    const ids = new Set(selectedPageIds);
    const count = articleRef.current?.pages.filter((page) => ids.has(page.id)).length ?? 0;
    if (count < 2) return;
    if (!await confirm({ title: `Delete ${count} selected pages?`, body: "Their body content is removed, but your table of contents and outline are kept. You can undo this.", confirmLabel: "Delete pages", danger: true })) return;
    flushEditing();
    apply((current) => ({ ...current, pages: deletePagesPreservingContents(current.pages, ids) }));
    setSelectedPageIds([]);
  }

  function scrollToPage(pageId: string) {
    const element = canvasRef.current?.querySelector<HTMLElement>(`.ct-page-slot[data-slot="${pageId}"]`);
    element?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  /**
   * Lays out the pages again from one page onwards (a page that was too full when the article
   * was opened, another typeface); true when everything now fits on its page.
   */
  async function flow(fromIndex: number, options: { message?: string; record?: boolean } = {}): Promise<boolean> {
    const current = articleRef.current;
    if (!current || flowing) return false;
    commitTyping(canvasRef.current);
    flowingRef.current = true;
    setFlowing(true);
    try {
      await prepareArticle(articleRef.current ?? current);
      const before = articleRef.current?.pages.length ?? 0;
      const result = settle({ from: fromIndex, record: options.record ?? true });
      if (result.changed) {
        const added = (articleRef.current?.pages.length ?? before) - before;
        undoableToast(options.message ?? (added > 0 ? `Content moved onward; ${added} ${added === 1 ? "page was" : "pages were"} added.` : "Content moved to the following page."));
      }
      if (result.unresolved.length) workspace.toast(`Page ${result.unresolved.map((index) => index + 1).join(", ")} still has a block taller than the page. Make that image smaller or choose another proportion.`, { tone: "error" });
      return result.ok;
    } catch (error) {
      workspace.toast(catalogueError(error), { tone: "error" });
      return false;
    } finally { flowingRef.current = false; setFlowing(false); }
  }

  /** Lays out a one-page sheet again (another look, tighter spacing); the caret stays with its words. */
  async function refit(change: (current: CatalogueArticle) => CatalogueArticle) {
    if (!articleRef.current || flowing) return;
    commitTyping(canvasRef.current);
    flowingRef.current = true;
    setFlowing(true);
    try {
      const fitted = await fitOnePage(change(articleRef.current));
      pageFlow.keepingCaret(() => flushSync(() => replaceContent({ ...articleRef.current!, pages: fitted.article.pages })));
    } catch (error) {
      workspace.toast(catalogueError(error), { tone: "error" });
    } finally { flowingRef.current = false; setFlowing(false); }
  }
  /** A one-page sheet in another look: laid out again, on one page wherever it fits. */
  const changeLook = async (look: SheetLook) => {
    if (articleRef.current && sheetLook(articleRef.current) !== look) await refit((current) => withSheetLook(current, look));
  };
  /** A one-page sheet that became too long: tighter spacing first, and only then a second page. */
  const fitSheet = async (fromIndex: number) => {
    const current = articleRef.current;
    if (!current) return;
    if (!sheetLook(current) || current.pages.length > 1) await flow(fromIndex); else await refit((article) => article);
  };

  function addPageWithLayout(id: CompositionId, index: number) {
    setLayoutMenu(null);
    const blocks = compositionBlocks(id);
    const page = newPage(blocks);
    apply((current) => ({ ...current, pages: insertPage(current.pages, index, page) }));
    setSelectedId(blocks[0]?.id ?? null);
    window.requestAnimationFrame(() => scrollToPage(page.id));
  }

  /** Puts the caret at a place in a text block and goes on writing there. */
  const writeAt = (place: TextPlace) => {
    const field = canvasRef.current?.querySelector<HTMLElement>(`.ct-live-page [data-block-id="${place.blockId}"] .ap-text-body.ap-editable`);
    if (!field) return;
    pageFlow.returnCaret({ blockId: place.blockId, label: field.getAttribute("aria-label") ?? "", field, rich: true, lines: [{ line: 0, offset: 0 }, { line: 0, offset: 0 }], places: [{ ...place }, { ...place }] });
  };

  /** Goes on writing at a place in a text or a heading. */
  const writeIn = (place: WritingPlace | null) => {
    const block = place && articleRef.current ? findBlock(articleRef.current.pages, place.blockId)?.block : null;
    if (!place || !block) { canvasRef.current?.focus({ preventScroll: true }); return; }
    if (block.type === "text") { writeAt(place); return; }
    const lines: [{ line: number; offset: number }, { line: number; offset: number }] = [{ line: -1, offset: place.offset }, { line: -1, offset: place.offset }];
    const label = block.type === "heading" ? (block.level === "subheading" ? "Subheading" : "Heading") : block.type === "quote" ? "Quotation" : "";
    pageFlow.returnCaret({ blockId: place.blockId, label, field: document.createElement("div"), rich: false, lines, places: null });
  };
  /** A change of whole blocks: one step for Undo, drawn at once, with the caret where writing goes on. */
  const changeBlocks = (next: { pages: CatalogueArticle["pages"]; place: WritingPlace | null } | null, record = true) => {
    const current = articleRef.current;
    if (!current || !next || next.pages === current.pages) return;
    flushSync(() => replaceContent({ ...current, pages: keepContinuations(current.pages, next.pages) }, record));
    writeIn(next.place);
  };
  const endTyping = () => { commitTyping(canvasRef.current); lastEdit.current = { key: "", at: 0 }; };

  /** The paragraph at the caret becomes a heading or a quotation; those become text again. */
  const convert = (blockId: string, kind: BlockKind, record = true) => {
    commitTyping(canvasRef.current);
    const field = canvasRef.current?.querySelector<HTMLElement>(`.ct-live-page [data-block-id="${blockId}"] .ap-text-body.ap-editable`) ?? null;
    const latest = articleRef.current;
    if (!latest) return;
    const { pages, id } = gatherText(latest.pages, blockId);
    const split = field && kind !== "text" ? splitAroundSelection(field) ?? undefined : undefined;
    const further = split ? continuationOf(latest.pages, blockId) : null;
    // A text that goes on on the next page: what follows the paragraph comes along.
    const rest = split && further ? withContinuation({ before: split.lines, after: split.after }, further.block) : null;
    changeBlocks(turnInto(split && !further ? latest.pages : pages, split ? blockId : id, kind, split ? { before: split.before, lines: rest?.before ?? split.lines, after: rest?.after ?? split.after } : undefined), record);
  };
  headingAtCaretRef.current = (blockId) => convert(blockId, "heading", false);

  // ------------------------------------------------------------------ text over several blocks, and the clipboard
  const contentOfBlock = useCallback((blockId: string) => textOf(articleRef.current)(blockId), []);
  const span = useSpan({ canvasRef, contentOf: contentOfBlock, enabled: article !== null && !batchMode });
  /** The blocks a copy takes: the selected stretch, the chosen blocks, or the one block that is selected. */
  const blocksToCopy = (): Block[] => {
    const current = articleRef.current;
    if (!current) return [];
    const edges = span.edges();
    if (edges) return copySpan(current.pages, edges.start, edges.end);
    const ids = new Set(batchIds ?? (selectedId ? [gatherText(current.pages, selectedId).id] : []));
    const pages = !batchIds && selectedId ? gatherText(current.pages, selectedId).pages : current.pages;
    return withNewIds(pages.flatMap((page) => page.blocks.filter((block) => ids.has(block.id) && !isFixed(block))));
  };
  const deleteSelection = (): WritingPlace | null => {
    const edges = span.edges();
    const current = articleRef.current;
    if (!edges || !current) return null;
    const next = deleteSpan(current.pages, edges.start, edges.end);
    span.end();
    changeBlocks(next);
    return next.place;
  };
  const deleteBatch = () => {
    if (!batchIds?.length) return;
    const ids = new Set(batchIds);
    apply((current) => ({ ...current, pages: current.pages.map((page) => page.blocks.some((block) => ids.has(block.id)) ? { ...page, blocks: page.blocks.filter((block) => !ids.has(block.id) || isFixed(block)) } : page) }));
    setBatchIds([]);
    undoableToast(`${ids.size} ${ids.size === 1 ? "block" : "blocks"} deleted.`);
  };
  /** Copies go right below the last of the chosen blocks, and are chosen then. */
  const duplicateBatch = () => {
    const current = articleRef.current;
    if (!current || !batchIds?.length) return;
    const ids = new Set(batchIds);
    const page = current.pages.find((item) => item.blocks.some((block) => ids.has(block.id)));
    const copies = withNewIds(page?.blocks.filter((block) => ids.has(block.id) && !isFixed(block)) ?? []);
    if (!page || !copies.length) return;
    const last = page.blocks.reduce((found, block, index) => (ids.has(block.id) ? index : found), -1);
    apply((latest) => ({ ...latest, pages: latest.pages.map((item) => item.id === page.id ? { ...item, blocks: [...item.blocks.slice(0, last + 1), ...copies, ...item.blocks.slice(last + 1)] } : item) }));
    setBatchIds(copies.map((block) => block.id));
  };
  const removeCopied = () => {
    if (span.isSpanning()) deleteSelection();
    else if (batchIds?.length) deleteBatch();
    else if (selectedId) void removeSelected();
  };
  /** Puts blocks where writing or the selection is: at the caret, below the selected block, or at the end of the page in view. */
  const placeBlocks = (blocks: Block[]) => {
    const active = document.activeElement;
    const field = active instanceof HTMLElement && active.matches(".ct-live-page .ap-text > .ap-text-body.ap-editable") ? active : null;
    if (field) {
      endTyping();
      const blockId = field.closest<HTMLElement>("[data-block-id]")?.dataset.blockId ?? "";
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) { document.execCommand("delete"); commitTyping(canvasRef.current); }
      const parts = splitWithinText(field);
      const latest = articleRef.current;
      if (!latest || !parts) return;
      const further = continuationOf(latest.pages, blockId);
      const pages = further ? latest.pages.map((page) => page.id === further.page.id ? { ...page, blocks: page.blocks.slice(1) } : page) : latest.pages;
      changeBlocks(pasteBlocks(pages, blockId, further ? { ...parts, ...withContinuation({ before: parts.before, after: parts.after || " " }, further.block) } : parts, blocks));
      return;
    }
    const current = articleRef.current;
    if (!current) return;
    const anchor = selectedId ?? active?.closest<HTMLElement>(".ct-live-page [data-block-id]")?.dataset.blockId;
    const gathered = anchor ? gatherText(current.pages, anchor) : null;
    const at = gathered ? findBlock(gathered.pages, gathered.id) : null;
    const pages = gathered?.pages ?? current.pages;
    const page = at && !isCoverPage(at.page) ? at.page : pages.find((item) => item.id === currentPage && !isCoverPage(item)) ?? [...pages].reverse().find((item) => !isCoverPage(item));
    if (!page) return;
    const index = at && page === at.page ? at.index + 1 : page.blocks.length;
    changeBlocks({ pages: pages.map((item) => item.id === page.id ? { ...item, blocks: [...item.blocks.slice(0, index), ...blocks, ...item.blocks.slice(index)] } : item), place: null });
    setSelectedId(blocks[blocks.length - 1].id);
  };
  /** Pictures from the clipboard or dropped on a page: stored first, then placed (or put into an empty frame). */
  const placePictures = async (files: File[], frame: string | null) => {
    const pictures = files.filter((file) => file.type.startsWith("image/"));
    if (!pictures.length) { workspace.toast("Only pictures can be put on a page.", { tone: "error" }); return; }
    const note = workspace.toast(pictures.length === 1 ? "Adding the picture…" : `Adding ${pictures.length} pictures…`);
    try {
      const refs: ImageRef[] = [];
      for (const file of pictures) {
        const stored = await uploadCatalogueImage(catalogue.userId, file);
        const name = /^image\.\w+$/i.test(file.name) ? "" : file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").slice(0, 120);
        refs.push({ ...imageRefFrom(stored, name, { provider: "upload" }), aspect: "original" });
      }
      const target = frame && articleRef.current ? findBlock(articleRef.current.pages, frame)?.block : null;
      const [first, ...others] = refs;
      if (target && "image" in target && !target.image) { patchBlock(target.id, { image: first } as Partial<Block>); if (others.length) placeBlocks(others.map((image) => ({ ...newBlock("image"), image } as Block))); }
      else placeBlocks(refs.map((image) => ({ ...newBlock("image"), image } as Block)));
      setResetKey((value) => value + 1);
    } catch (error) { workspace.toast(navigator.onLine ? catalogueError(error) : "Pictures can be added when you are online again.", { tone: "error" }); }
    finally { workspace.dismissToast(note); }
  };
  const clipboard = useRef({ blocksToCopy, removeCopied, placeBlocks, placePictures, deleteSelection });
  clipboard.current = { blocksToCopy, removeCopied, placeBlocks, placePictures, deleteSelection };
  useEffect(() => {
    const here = () => !previewingRef.current && !document.querySelector(".ws-dialog-backdrop");
    /** Whether the browser copies text of its own accord: a selection within one field. */
    const inField = () => { const active = document.activeElement; return active instanceof HTMLElement && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)); };
    const onCopy = (event: ClipboardEvent) => {
      if (!here() || inField() || !event.clipboardData) return;
      const blocks = clipboard.current.blocksToCopy();
      if (!blocks.length) return;
      event.preventDefault();
      const text = blocksToText(blocks);
      event.clipboardData.setData("text/plain", plainCopy(text));
      event.clipboardData.setData("text/html", blocksToClipboard(blocks, markdownToEditorHtml(text, true)));
      if (event.type === "cut") clipboard.current.removeCopied();
    };
    const onPaste = (event: ClipboardEvent) => {
      if (!here() || !event.clipboardData) return;
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select") || !document.querySelector(".ct-studio")) return;
      const html = event.clipboardData.getData("text/html");
      const text = event.clipboardData.getData("text/plain");
      const files = Array.from(event.clipboardData.files);
      const field = target?.closest<HTMLElement>(".ct-live-page .ap-editable");
      if (files.some((file) => file.type.startsWith("image/")) && !text.trim()) {
        event.preventDefault(); event.stopPropagation();
        void clipboard.current.placePictures(files, null);
        return;
      }
      const blocks = blocksFromClipboard(html);
      // One piece of plain text goes into the line like any other text.
      const simple = blocks?.length === 1 && blocks[0].type === "text" && !blocks[0].callout;
      if (span.isSpanning()) {
        event.preventDefault(); event.stopPropagation();
        clipboard.current.deleteSelection();
        if (blocks && !simple) clipboard.current.placeBlocks(blocks);
        else document.execCommand("insertText", false, text);
        return;
      }
      if (blocks && (!field || (!simple && field.matches(".ap-text > .ap-text-body")))) { event.preventDefault(); event.stopPropagation(); clipboard.current.placeBlocks(blocks); }
    };
    window.addEventListener("copy", onCopy, true);
    window.addEventListener("cut", onCopy, true);
    window.addEventListener("paste", onPaste, true);
    return () => { window.removeEventListener("copy", onCopy, true); window.removeEventListener("cut", onCopy, true); window.removeEventListener("paste", onPaste, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------------ keyboard
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || previewing || document.querySelector(".ws-dialog-backdrop")) return;
      const mod = event.ctrlKey || event.metaKey;
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)));
      if (span.isSpanning()) {
        if (["Shift", "Control", "Meta", "Alt", "CapsLock"].includes(event.key)) return;
        if (mod && ["KeyC", "KeyX", "KeyV", "KeyS"].includes(event.code)) { if (event.code === "KeyS") { event.preventDefault(); void saveNow(); } return; }
        event.preventDefault();
        event.stopPropagation();
        if (mod && event.code === "KeyA") { span.selectAll(); return; }
        if (event.key === "Delete" || event.key === "Backspace") { deleteSelection(); return; }
        if (!mod && !event.altKey && event.key.length === 1) { if (deleteSelection()) document.execCommand("insertText", false, event.key); return; }
        // Any other key leaves the selection, with the caret at its end (or its beginning).
        const edges = span.edges();
        span.end();
        const edge = edges && (event.key === "ArrowLeft" || event.key === "ArrowUp" ? edges.start : edges.end);
        if (edge && edge.offset !== null) writeIn({ blockId: edge.blockId, offset: edge.offset }); else canvasRef.current?.focus({ preventScroll: true });
        if (mod && event.code === "KeyZ") { if (event.shiftKey) redo(); else undo(); }
        return;
      }
      if (mod && !event.altKey && !event.shiftKey && event.code === "KeyA" && !batchMode) {
        // The first time the text of the field, the second time the whole article.
        const field = target?.closest<HTMLElement>(".ct-live-page .ap-editable");
        const selection = window.getSelection();
        const all = field ? isBlankField(field) || (selection?.rangeCount && selection.toString().replace(/\s/g, "").length >= (field.innerText ?? "").replace(/\s/g, "").length) : !typing && Boolean(target === document.body || canvasRef.current?.contains(target));
        if (all) { event.preventDefault(); commitTyping(canvasRef.current); setSelectedId(null); span.selectAll(); return; }
      }
      if (mod && !event.altKey && !event.shiftKey && event.code === "KeyZ" && target?.closest<HTMLElement>(".ap-editable")?.dataset.autolist === "true") {
        event.preventDefault();
        target.closest(".ap-editable")?.dispatchEvent(new Event("ap-revert-list"));
        return;
      }
      if (mod && !event.altKey && event.code === "KeyZ") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
      if (mod && !event.altKey && event.code === "KeyY") { event.preventDefault(); redo(); return; }
      if (mod && event.code === "KeyS") { event.preventDefault(); void saveNow(); return; }
      if (event.key === "Escape") {
        if (typing && target) { target.blur(); canvasRef.current?.focus({ preventScroll: true }); event.preventDefault(); return; }
        if (batchMode) { setBatchIds(null); setSelectedId(null); event.preventDefault(); return; }
        if (selectedId) { setSelectedId(null); event.preventDefault(); }
        return;
      }
      // Plain arrows belong to block selection only, not text editing, the page
      // rail, or menus. Keep the existing Alt shortcuts as an alternative.
      const arrow = event.key === "ArrowUp" || event.key === "ArrowDown";
      const menuOpen = Boolean(addMenu || layoutMenu || pageContext || target?.closest('[role="menu"], [role="dialog"]:not(.ct-studio)'));
      const blockKeys = !typing && !menuOpen && Boolean(
        target === document.body || target === document.documentElement || target === canvasRef.current ||
        (target?.closest(".ct-live-page [data-block-id]") && !target.closest("button, a, [role=button]")) ||
        (batchMode && target?.closest('[aria-label="Selected blocks"], [aria-label="Select blocks"]'))
      );
      const plain = !mod && !event.altKey && !event.shiftKey;
      const altArrow = !typing && !menuOpen && !mod && event.altKey && arrow;
      if (batchMode) {
        if (batchIds?.length && !typing && !menuOpen && plain && event.key === "Delete") { event.preventDefault(); deleteBatch(); return; }
        if (batchIds?.length && !typing && !menuOpen && mod && !event.shiftKey && event.code === "KeyD") { event.preventDefault(); duplicateBatch(); return; }
        if (batchIds?.length && ((blockKeys && plain && arrow) || altArrow)) {
          event.preventDefault();
          moveBatch(event.key === "ArrowUp" ? -1 : 1, event.altKey && event.shiftKey);
        }
        return;
      }
      const editable = target?.closest<HTMLElement>(".ct-canvas .ct-live-page .ap-editable");
      const blockId = editable?.closest<HTMLElement>("[data-block-id]")?.dataset.blockId ?? (!typing ? selectedId : null);
      const location = blockId && articleRef.current ? findBlock(articleRef.current.pages, blockId) : null;
      // Writing runs from one field to the next as in a document: the arrows leave a field
      // at its first or last line, Enter at the end of a title or heading continues in the
      // text below it, and Backspace in an empty text block removes that block.
      if (editable && location && !mod && !event.altKey) {
        const block = editable.closest<HTMLElement>("[data-block-id]");
        if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !event.shiftKey) {
          const direction = event.key === "ArrowDown" ? 1 : -1;
          if (caretOnEdgeLine(editable, direction)) {
            const fields = liveFields(canvasRef.current);
            const next = fields[fields.indexOf(editable) + direction];
            if (next) { event.preventDefault(); enterField(next, direction, caretRect()?.left ?? null); return; }
          }
        }
        // Left and Right go on from one field to the next as well.
        if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && !event.shiftKey) {
          const direction = event.key === "ArrowRight" ? 1 : -1;
          if (caretAtEdge(editable, direction)) {
            const fields = liveFields(canvasRef.current);
            const next = fields[fields.indexOf(editable) + direction];
            if (next) { event.preventDefault(); next.focus(); placeCaret(next, direction < 0); showCaret(canvasRef.current); return; }
          }
        }
        const plainField = editable.getAttribute("contenteditable") === "plaintext-only";
        const singleLine = plainField && editable.getAttribute("aria-multiline") !== "true";
        // From a title, a heading or a caption, Tab goes on to the next field of the pages.
        if (event.key === "Tab" && plainField) {
          event.preventDefault();
          const fields = liveFields(canvasRef.current);
          const next = fields[fields.indexOf(editable) + (event.shiftKey ? -1 : 1)];
          if (next) { next.focus(); placeCaret(next, event.shiftKey); }
          return;
        }
        if (event.key === "Enter" && !event.shiftKey && singleLine && !event.repeat) {
          event.preventDefault();
          const following = location.page.blocks[location.index + 1];
          if (editable.matches(".ap-title, .ap-section-title") && !isCoverPage(location.page)) {
            // As in a document, a new empty paragraph starts under the heading: at the top of
            // the plain text that follows, or in a new text block when none follows.
            if (following?.type !== "text" || following.callout) { addBlock("text", location.page.id, location.index + 1); return; }
            flushEditing();
            const latest = articleRef.current;
            const target = latest && findBlock(latest.pages, following.id)?.block;
            if (latest && target?.type === "text" && target.content) replaceContent({ ...latest, pages: updateBlock(latest.pages, following.id, { content: `\n${target.content}` }) });
            window.requestAnimationFrame(() => {
              const text = canvasRef.current?.querySelector<HTMLElement>(`.ct-live-page [data-block-id="${following.id}"] .ap-text-body.ap-editable`);
              if (text) { text.focus(); placeCaret(text, false); }
            });
            return;
          }
          const fields = liveFields(canvasRef.current);
          const next = fields[fields.indexOf(editable) + 1];
          if (next) { next.focus(); placeCaret(next, false); }
          return;
        }
        if (event.key === "Backspace" && !event.shiftKey && location.block.type === "text" && editable.matches(".ap-text-body")
          && isBlankField(editable) && window.getSelection()?.isCollapsed && !isCoverPage(location.page)) {
          event.preventDefault();
          const previous = liveFields(canvasRef.current).filter((field) => !block?.contains(field)
            && Boolean(field.compareDocumentPosition(editable) & Node.DOCUMENT_POSITION_FOLLOWING)).pop();
          const removedId = location.block.id;
          apply((current) => ({ ...current, pages: removeBlock(current.pages, removedId) }));
          setSelectedId(null);
          if (previous) window.requestAnimationFrame(() => { if (previous.isConnected) { previous.focus(); placeCaret(previous, true); showCaret(canvasRef.current); } });
          return;
        }
        // An emptied heading, quotation or caption goes away as well.
        if (event.key === "Backspace" && !event.shiftKey && plainField && isBlankField(editable) && !isCoverPage(location.page) && holdsNothing(location.block)) {
          event.preventDefault();
          const fields = liveFields(canvasRef.current);
          const previous = fields[fields.indexOf(editable) - 1];
          const removedId = location.block.id;
          endTyping();
          apply((current) => ({ ...current, pages: removeBlock(current.pages, removedId) }));
          setSelectedId(null);
          if (previous) window.requestAnimationFrame(() => { if (previous.isConnected) { previous.focus(); placeCaret(previous, true); showCaret(canvasRef.current); } });
          return;
        }
        // Enter on an empty last line leaves an example, a rule or a tip: writing goes on below it.
        if (event.key === "Enter" && !event.shiftKey && !event.repeat && location.block.type === "text" && location.block.callout && editable.matches(".ap-text-body")
          && window.getSelection()?.isCollapsed && editable.children.length > 1 && caretInEmptyLastLine(editable)) {
          event.preventDefault();
          editable.lastElementChild?.remove();
          editable.dispatchEvent(new InputEvent("input", { bubbles: true }));
          endTyping();
          const latest = articleRef.current;
          const own = latest && findBlock(latest.pages, location.block.id);
          if (!latest || !own) return;
          const below = own.page.blocks[own.index + 1];
          if (below?.type === "text" && !below.callout) changeBlocks({ pages: updateBlock(latest.pages, below.id, { content: `\n${below.content}` }), place: { blockId: below.id, offset: 0 } });
          else { const text = newBlock("text"); changeBlocks({ pages: insertBlock(latest.pages, own.page.id, own.index + 1, text), place: { blockId: text.id, offset: 0 } }); }
          return;
        }
        // Backspace before the first word joins the text above, Delete after the last word the
        // text below, also from one page to the next.
        if ((event.key === "Backspace" || event.key === "Delete") && !event.shiftKey && editable.matches(".ap-text > .ap-text-body") && !isCoverPage(location.page)) {
          const back = event.key === "Backspace";
          if (caretAtEdge(editable, back ? -1 : 1) && !(back && editable.firstElementChild?.matches("ul, ol, table, blockquote"))) {
            commitTyping(canvasRef.current);
            const latest = articleRef.current;
            const next = latest && !back ? nextBlockId(latest, location.block.id) : null;
            const joined = latest ? joinWithPrevious(latest.pages, back ? location.block.id : next ?? "") : null;
            if (latest && joined) {
              event.preventDefault();
              flushSync(() => replaceContent({ ...latest, pages: joined.pages }));
              const place = back ? joined.place : { blockId: location.block.id, offset: Math.min(joined.place.offset, textOf(articleRef.current)(location.block.id)?.length ?? 0) };
              writeAt(place);
            } else if (back) {
              // Something else stands above: the caret goes there, and nothing is removed unseen.
              const fields = liveFields(canvasRef.current);
              const previous = fields[fields.indexOf(editable) - 1];
              if (previous && location.index > 0) { event.preventDefault(); previous.focus(); placeCaret(previous, true); }
            }
            return;
          }
        }
      }
      if (location && !isCoverPage(location.page) && !event.repeat && !event.altKey) {
        if (mod && event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          // The new block goes just below the caret's line, not after the whole text block.
          const split = editable && location.block.type === "text" && editable.matches(".ap-text-body") && !isBlankField(editable)
            ? splitAtCaret(editable, location.block.id, "below") : null;
          addBlock("text", location.page.id, location.index + 1, split ?? undefined);
          return;
        }
        // Plain slash at the start of a line; Ctrl+/ works anywhere. Ordinary
        // slashes in dates, fractions, URLs and text are never consumed.
        if (editable && event.key === "/") {
          const selection = window.getSelection();
          const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
          if (range && editable.contains(range.startContainer) && selection?.isCollapsed) {
            const prefix = range.cloneRange();
            prefix.selectNodeContents(editable);
            prefix.setEnd(range.startContainer, range.startOffset);
            // The caret's own line: on a new, empty line the caret sits in the paragraph
            // element itself rather than in a text node.
            const start = range.startContainer;
            const line = (start instanceof Element ? start : start.parentElement)?.closest("p,li,h2,h3,h4,div");
            const atLineStart = !prefix.toString().trim() || Boolean(line && line !== editable && line.parentElement && (() => {
              const before = range.cloneRange(); before.selectNodeContents(line); before.setEnd(range.startContainer, range.startOffset);
              return !before.toString().trim();
            })());
            if (mod || atLineStart) {
              event.preventDefault();
              const rect = caretRect();
              const fallback = editable.getBoundingClientRect();
              const x = rect ? rect.left : fallback.left;
              const y = rect ? rect.bottom : fallback.bottom;
              // The chosen block is placed at the caret's line (see addBlock).
              const split = !mod && location.block.type === "text" && editable.matches(".ap-text-body")
                ? splitAtCaret(editable, location.block.id, "at") : null;
              setAddMenu({ pageId: location.page.id, index: location.index + 1, quick: { x, y, source: editable }, ...(split ? { split } : {}) });
              return;
            }
          }
        }
      }
      if (typing || !selectedId) return;
      // Removing a whole block takes the Delete key: Backspace, pressed to correct a letter
      // just after Escape, does nothing here.
      if (event.key === "Delete") { event.preventDefault(); void removeSelected(); return; }
      if (event.key === "Backspace") { event.preventDefault(); return; }
      if (mod && !event.shiftKey && event.code === "KeyD" && selected && !isFixed(selected.block)) { event.preventDefault(); duplicateSelected(); return; }
      if (blockKeys && plain && event.key === "Enter") {
        const field = Array.from(canvasRef.current?.querySelectorAll<HTMLElement>(".ct-live-page [data-block-id]") ?? [])
          .find((element) => element.dataset.blockId === selectedId)?.querySelector<HTMLElement>(".ap-editable");
        if (field) { event.preventDefault(); field.focus(); }
        return;
      }
      if (blockKeys && plain && arrow) {
        // Plain arrows go to the block above or below; only Alt+arrows move the block.
        event.preventDefault();
        const order = articleRef.current?.pages.flatMap((page) => page.blocks.map((item) => item.id)) ?? [];
        const neighbour = order[order.indexOf(selectedId) + (event.key === "ArrowUp" ? -1 : 1)];
        if (neighbour) {
          setSelectedId(neighbour);
          canvasRef.current?.querySelector(`.ct-live-page [data-block-id="${neighbour}"]`)?.scrollIntoView({ block: "nearest" });
        }
        return;
      }
      if (altArrow && !event.shiftKey) {
        const delta = event.key === "ArrowUp" ? -1 : 1;
        event.preventDefault();
        moveSelected(selectedId, delta);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  useEffect(() => {
    // The browser's own undo would fight the designer's history inside text fields.
    const onBeforeInput = (event: InputEvent) => {
      if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
        event.preventDefault();
        if (previewingRef.current) return;
        if (event.inputType === "historyUndo") undo(); else redo();
      }
    };
    window.addEventListener("beforeinput", onBeforeInput as EventListener, true);
    return () => window.removeEventListener("beforeinput", onBeforeInput as EventListener, true);
  }, [redo, undo]);

  // ------------------------------------------------------------------ rendering
  if (!article) return <Portal><div className="ct-studio" role="dialog" aria-modal="true" aria-label="Article Designer">
    <div className="ct-studio-missing"><p>This article is no longer in the Catalogue. It may have been deleted on another device.</p>
      <button type="button" className="ws-button" onClick={() => catalogue.navigate({ view: "library" })}>Back to Catalogue</button></div>
  </div></Portal>;

  const back = () => {
    settle({ whole: true });
    flushEditing();
    const from = catalogue.route.view === "design" ? catalogue.route.from : undefined;
    catalogue.returnTo(from ?? { view: "library" });
  };
  // Preview shows exactly what is on screen (saved or not) and closes back into the designer.
  const preview = () => { settle({ whole: true }); flushEditing(); canvasRef.current?.focus({ preventScroll: true }); setSelectedId(null); setBatchIds(null); setPreviewStart(spot.current ? { ...spot.current } : null); setPreviewing(true); };
  const saveLabel = { saved: "Saved", unsaved: "Unsaved changes", saving: "Saving…", offline: "Saved on this device", error: "Not saved yet", conflict: "Changed elsewhere" }[saveState];
  const overflowPages = article.pages.map((page, index) => ({ page, index, px: overflow[page.id] ?? 0 })).filter((item) => item.px > 0);
  const selectedPages = article.pages.filter((page) => selectedPageIds.includes(page.id));
  const blockForImage = imageTarget?.kind === "block" ? findBlock(article.pages, imageTarget.blockId)?.block ?? null : null;

  const batchSourceIndex = article.pages.findIndex((page) => page.blocks.some((block) => batchIds?.includes(block.id)));
  const batchSource = article.pages[batchSourceIndex];
  const batchCount = batchSource?.blocks.filter((block) => batchIds?.includes(block.id)).length ?? 0;
  const previousPage = article.pages[batchSourceIndex - 1];
  const nextPage = article.pages[batchSourceIndex + 1];
  const batchAllPage = batchSource ?? article.pages.find((page) => page.id === currentPage);
  const look = sheetLook(article);
  const topBar = <header className="ct-studio-bar">
    <button type="button" className="ct-bar-back" onClick={back} aria-label="Back to Catalogue"><ArrowLeft size={17} /><span>Catalogue</span></button>
    <button type="button" className={`ws-icon-button ct-rail-toggle ${railOpen ? "is-on" : ""}`} aria-label={railOpen ? "Hide pages" : "Show pages"} aria-pressed={railOpen} onClick={() => setRailOpen((value) => !value)}><PanelLeft size={16} /></button>
    <input className="ct-bar-title" value={article.title} maxLength={200} placeholder="Untitled article" aria-label="Article title"
      onChange={(event) => patchArticle({ title: event.target.value }, "typing")} />
    <span className={`ct-save is-${saveState}`} role="status" title={saveError || undefined}>{saveLabel}</span>
    <span className="ct-bar-group">
      <button type="button" className="ws-icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.current.length} onClick={undo}><Undo2 size={16} /></button>
      <button type="button" className="ws-icon-button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!future.current.length} onClick={redo}><Redo2 size={16} /></button>
    </span>
    <button type="button" className={`ws-button is-small ct-bar-button ${batchMode ? "is-primary" : ""}`} aria-pressed={batchMode} aria-label="Select blocks" title="Select several blocks to move, copy or delete them together" onClick={toggleBatchMode}><List size={14} /><span>Select blocks</span></button>
    <span className="ct-bar-spacer" />
    {look ? <label className="ct-preset-select ct-look-select" title="Look of this one-page sheet">
      <span className="ct-sr">Look</span>
      <select aria-label="Look" value={look} disabled={flowing} onChange={(event) => void changeLook(event.target.value as SheetLook)}>
        {SHEET_LOOKS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select><ChevronDown size={13} aria-hidden="true" />
    </label> : <>
    <label className="ct-preset-select" title="Typography">
      <span className="ct-sr">Typography</span>
      <select aria-label="Typography preset" value={article.typography_preset} onChange={(event) => {
        const preset = event.target.value as CatalogueArticle["typography_preset"];
        patchArticle({ typography_preset: preset });
        // Another type size changes how much fits: divided text is joined and the pages laid out again.
        // It is one step with the choice itself, so one Undo gives back both.
        void flow(0, { record: false, message: `Pages laid out again for ${TYPOGRAPHY_PRESETS.find((item) => item.id === preset)?.label ?? preset}.` });
      }}>
        {TYPOGRAPHY_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
      </select><ChevronDown size={13} aria-hidden="true" />
    </label>
    <div className="ct-swatches" role="radiogroup" aria-label="Colour preset">
      {COLOUR_PRESETS.map((preset) => <button key={preset.id} type="button" role="radio" aria-checked={article.colour_preset === preset.id}
        aria-label={preset.label} title={preset.label} className={article.colour_preset === preset.id ? "is-on" : ""}
        style={{ background: preset.paper, color: preset.ink, borderColor: preset.accent }} onClick={() => patchArticle({ colour_preset: preset.id })}>
        <span style={{ background: preset.ink }} /></button>)}
    </div>
    </>}
    <button type="button" className={`ws-icon-button ${detailsOpen ? "is-on" : ""}`} aria-label="Article details" title="Details" aria-pressed={detailsOpen} onClick={() => setDetailsOpen((value) => !value)}><Info size={16} /></button>
    <button type="button" className="ws-button is-small ct-bar-button" onClick={preview}><Eye size={14} /><span>Preview</span></button>
    <button type="button" className="ws-button is-small ct-bar-button" onClick={() => { settle({ whole: true }); flushEditing(); setExporting(true); }}><FileDown size={14} /><span>Export PDF</span></button>
  </header>;

  const blockToolbar = !batchMode && selected && toolbar ? <BlockToolbar block={selected.block} pageIndex={selected.pageIndex} pageCount={article.pages.length}
    position={toolbar}
    onPatch={(patch) => patchBlock(selected.block.id, patch)}
    onConvert={(kind) => convert(selected.block.id, kind)}
    onTable={(action) => {
      const field = canvasRef.current?.querySelector<HTMLElement>(`.ct-live-page [data-block-id="${selected.block.id}"] .ap-text-body.ap-editable`);
      if (!field) return;
      if (document.activeElement !== field) { field.focus({ preventScroll: true }); placeCaret(field, true); }
      endTyping();
      if (action) changeTable(field, action); else insertTable(field);
      endTyping();
    }}
    canMove={{ up: !isCoverPage(selected.page) && canMoveBlock(article.pages, selected.block.id, -1), down: !isCoverPage(selected.page) && canMoveBlock(article.pages, selected.block.id, 1) }}
    onMove={(delta) => moveSelected(selected.block.id, delta)}
    onMovePage={(direction) => {
      flushEditing();
      const id = articleRef.current ? gatherText(articleRef.current.pages, selected.block.id).id : selected.block.id;
      apply((current) => ({ ...current, pages: moveBlockToPage(current.pages, id, direction) }));
      setSelectedId(id);
    }}
    onDelete={() => void removeSelected()}
    onDuplicate={duplicateSelected}
    onImage={() => setImageTarget({ kind: "block", blockId: selected.block.id })}
    onAdd={() => setAddMenu({ pageId: selected.page.id, index: selected.index + 1 })}
    fields={optionalFields(selected.block, article, selected.pageIndex).filter(({ field }) => !fieldReveal.shown(selected.block.id, field))}
    onReveal={(field) => revealField(selected.block.id, field)}
    onClose={() => setSelectedId(null)} /> : null;

  return <DesignerContext.Provider value={api}><FieldReveal.Provider value={fieldReveal}><ContentsLinks.Provider value={openEntry}><Portal>
    <div className={`ct-studio ${railOpen ? "has-rail" : ""} ${detailsOpen ? "has-details" : ""}`} role="dialog" aria-modal="true" aria-label="Article Designer" {...(previewing ? { inert: "" } as object : {})}>
      {confirmElement}
      {topBar}
      {batchMode ? <>
        <style>{`
          .ct-canvas.is-batch-select .ct-live-page .ap-block,
          .ct-canvas.is-batch-select .ct-live-page .ap-editable { cursor: pointer; user-select: none; }
          .ct-canvas.is-batch-select .ct-live-page .ap-block[data-batch-selected="true"]::after {
            border-color: var(--ap-accent); border-width: 2px; background: color-mix(in srgb, var(--ap-accent) 7%, transparent);
          }
        `}</style>
        <div className="ct-notice" role="toolbar" aria-label="Selected blocks" style={{ flexWrap: "wrap", gap: 6 }}>
          <span role="status" style={{ flex: "1 1 140px" }}>{batchCount ? `${batchCount} selected · Page ${batchSourceIndex + 1}` : "Click blocks on a page to select them"}</span>
          <button type="button" className="ws-button is-small" disabled={!batchAllPage || isCoverPage(batchAllPage) || !batchAllPage.blocks.length} onClick={() => { if (batchAllPage) setBatchIds(batchAllPage.blocks.map((block) => block.id)); }}>Select all on page</button>
          <button type="button" className="ws-button is-small" disabled={!batchCount} aria-label="Move selected blocks up" title="Move up (↑ when selected)" onClick={() => moveBatch(-1, false)}><ArrowUp size={14} /></button>
          <button type="button" className="ws-button is-small" disabled={!batchCount} aria-label="Move selected blocks down" title="Move down (↓ when selected)" onClick={() => moveBatch(1, false)}><ArrowDown size={14} /></button>
          <button type="button" className="ws-button is-small" disabled={!batchCount || !previousPage || isCoverPage(previousPage)} title="Alt+Shift+↑" onClick={() => moveBatch(-1, true)}><ChevronsUp size={14} /> Previous page</button>
          <button type="button" className="ws-button is-small" disabled={!batchCount || (nextPage ? isCoverPage(nextPage) : article.pages.length >= LIMITS.pages)} title="Alt+Shift+↓" onClick={() => moveBatch(1, true)}><ChevronsDown size={14} /> {nextPage ? "Next page" : "New page"}</button>
          <button type="button" className="ws-button is-small" disabled={!batchCount} title="Ctrl+D" onClick={duplicateBatch}><Copy size={14} /> Duplicate</button>
          <button type="button" className="ws-button is-small" disabled={!batchCount} title="Delete" onClick={deleteBatch}><Trash2 size={14} /> Delete</button>
          <button type="button" className="ws-button is-small" disabled={!batchCount} onClick={() => setBatchIds([])}>Clear</button>
          <button type="button" className="ws-button is-small" onClick={toggleBatchMode}>Done</button>
        </div>
      </> : null}
      {olderDraft ? <div className="ct-notice is-error" role="alert">
        <p>This device has unsaved changes made with an older version of Heuresis, which could not show every block of this article. They were not applied, so nothing was removed.</p>
        <span className="ct-row">
          <button type="button" className="ws-button is-small is-primary" onClick={() => void (async () => {
            const copy = await createArticle({ ...olderDraft.article, id: crypto.randomUUID(), title: `${articleTitle(olderDraft.article)} (older version)`, status: "draft", published_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
            catalogue.articleSaved(copy);
            clearDraft(catalogue.userId, article.id);
            setOlderDraft(null);
            workspace.toast("The older changes were saved as a separate article.");
          })().catch((cause) => workspace.toast(catalogueError(cause), { tone: "error" }))}>Keep them as a separate article</button>
          <button type="button" className="ws-button is-small" onClick={() => { clearDraft(catalogue.userId, article.id); setOlderDraft(null); }}>Discard them</button>
        </span>
      </div> : null}
      {notice ? <div className="ct-notice" role="status">
        <div>{notice.map((line) => <p key={line}>{line}</p>)}</div>
        <button type="button" className="ws-icon-button" aria-label="Dismiss" onClick={() => { setNotice(null); clearDesignerNotice(article.id); }}><X size={15} /></button>
      </div> : null}
      {saveState === "conflict" ? <ConflictBar article={article} onLoadTheirs={async () => {
        const latest = await fetchArticle(catalogue.userId, article.id);
        if (!latest) { workspace.toast("The other version could not be loaded.", { tone: "error" }); return; }
        serverRef.current = latest; articleRef.current = latest; history.current = []; future.current = []; acceptPages();
        setArticle(latest); setResetKey((value) => value + 1); setSaveState("saved"); clearDraft(catalogue.userId, latest.id);
        catalogue.articleSaved(latest);
      }} onKeepCopy={async () => {
        const mine = articleRef.current;
        if (!mine) return;
        const copy = await createArticle({ ...mine, id: crypto.randomUUID(), title: `${articleTitle(mine)} (my version)`, status: "draft", published_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
        catalogue.articleSaved(copy);
        workspace.toast("Your version was saved as a separate article.");
        const latest = await fetchArticle(catalogue.userId, article.id);
        if (latest) { serverRef.current = latest; articleRef.current = latest; acceptPages(); setArticle(latest); setResetKey((value) => value + 1); setSaveState("saved"); clearDraft(catalogue.userId, latest.id); catalogue.articleSaved(latest); }
      }} /> : null}
      {saveState === "error" ? <div className="ct-notice is-error" role="alert"><p>{saveError || "The article could not be saved."} Your changes are kept on this device, and saving is tried again by itself.</p>
        <button type="button" className="ws-button is-small" onClick={() => void saveNow()}>Try now</button></div> : null}
      <div className="ct-studio-body">
        {railOpen ? <aside className="ct-rail" aria-label="Pages" onKeyDown={(event) => { if (event.key === "Escape") setSelectedPageIds([]); }}>
          {selectedPages.length > 1 ? <div className="ct-row" style={{ flexWrap: "wrap", justifyContent: "center", marginBottom: 10 }}>
            <span className="ct-rail-number" aria-live="polite">{selectedPages.length} selected</span>
            <button type="button" className="ws-icon-button" aria-label="Delete selected pages" title="Delete selected pages" onClick={() => void deleteSelectedPages()}><Trash2 size={15} /></button>
            <button type="button" className="ws-icon-button" aria-label="Clear page selection" title="Clear selection" onClick={() => setSelectedPageIds([])}><X size={15} /></button>
          </div> : null}
          <ol>
            {(deferred ?? article).pages.map((page, index) => <li key={page.id} data-page={page.id} className={`${overflow[page.id] ? "has-overflow" : ""} ${(selectedPages.length ? selectedPageIds.includes(page.id) : page.id === currentPage) ? "is-current" : ""}`}
              onContextMenu={(event) => { event.preventDefault(); setCurrentPage(page.id); scrollToPage(page.id); setPageContext({ pageId: page.id, x: event.currentTarget.getBoundingClientRect().right + 8, y: event.clientY }); }}
              draggable onDragStart={(event) => { event.dataTransfer.setData("text/x-heuresis-page", page.id); event.dataTransfer.effectAllowed = "move"; }}
              onDragOver={(event) => { if (event.dataTransfer.types.includes("text/x-heuresis-page")) { event.preventDefault(); event.currentTarget.classList.add("is-drop"); } }}
              onDragLeave={(event) => event.currentTarget.classList.remove("is-drop")}
              onDrop={(event) => { event.preventDefault(); event.currentTarget.classList.remove("is-drop"); const id = event.dataTransfer.getData("text/x-heuresis-page"); if (id && id !== page.id) apply((current) => ({ ...current, pages: movePage(current.pages, id, index) })); }}>
              <button type="button" className="ct-rail-page" onClick={(event) => selectRailPage(page.id, event.ctrlKey || event.metaKey)} aria-pressed={selectedPageIds.includes(page.id)} aria-label={`Page ${index + 1}`} title={pageNavigationName(page) || `Page ${index + 1}`} aria-current={page.id === currentPage ? "page" : undefined}>
                <PageThumb article={deferred ?? article} page={page} pageIndex={index} width={104} kicker={labels.kicker} runningTitle={labels.runningTitle} />
              </button>
              <span className="ct-rail-number">{index + 1}{overflow[page.id] ? <i title="Content runs past the margin">!</i> : null}</span>
              {pageNavigationName(page) ? <button type="button" className="ct-rail-name" title={pageNavigationName(page)} onClick={(event) => selectRailPage(page.id, event.ctrlKey || event.metaKey)}>{pageNavigationName(page)}</button> : null}
              <div className="ct-menu"><button type="button" className="ws-icon-button ct-menu-trigger" aria-label={`Page ${index + 1} actions`} aria-haspopup="menu" aria-expanded={pageContext?.pageId === page.id} onClick={(event) => { event.stopPropagation(); const row = event.currentTarget.closest("li")?.getBoundingClientRect() ?? event.currentTarget.getBoundingClientRect(); setPageContext({ pageId: page.id, x: row.right + 8, y: event.currentTarget.getBoundingClientRect().top }); }}><MoreHorizontal size={16} /></button></div>
            </li>)}
          </ol>
          <button type="button" className="ct-rail-add" onClick={() => setLayoutMenu({ index: article.pages.length })}><Plus size={14} /> Add Page</button>
        </aside> : null}
        <div className="ct-format-bar">{toolbar && !toolbar.docked ? blockToolbar : batchMode ? null : <span className="ct-format-hint">Select a block to format it</span>}</div>
        <div className={`ct-canvas ${batchMode ? "is-batch-select" : ""} ${span.spanning ? "is-spanning" : ""}`} ref={canvasRef} tabIndex={-1}
          onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } }}
          onDrop={(event) => {
            if (!event.dataTransfer.files.length) return;
            event.preventDefault();
            const block = (event.target as HTMLElement).closest<HTMLElement>(".ct-live-page [data-block-id]")?.dataset.blockId ?? null;
            const slot = (event.target as HTMLElement).closest<HTMLElement>(".ct-page-slot")?.dataset.slot;
            // Below the block it was dropped on, otherwise at the end of that page.
            flushEditing();
            flushSync(() => { setSelectedId(block); if (slot) setCurrentPage(slot); });
            void clipboard.current.placePictures(Array.from(event.dataTransfer.files), block);
          }}
          onMouseDownCapture={(event) => {
            if (batchMode && (event.target as HTMLElement).closest(".ct-live-page [data-block-id]")) { event.preventDefault(); event.stopPropagation(); }
          }}
          onClickCapture={(event) => {
            if (!batchMode) return;
            const block = (event.target as HTMLElement).closest<HTMLElement>(".ct-live-page [data-block-id]");
            if (!block?.dataset.blockId) return;
            event.preventDefault(); event.stopPropagation();
            chooseBatchBlock(block.dataset.blockId, event.shiftKey);
          }}
          onMouseDown={(event) => {
            const target = event.target as HTMLElement;
            if (target === event.currentTarget || target.classList.contains("ct-page-column")) { setSelectedId(null); return; }
            // A click in the empty part of a page below its last block continues the writing
            // there: the caret goes to the end of that block's text, as in a document.
            if (batchMode || !(target.classList.contains("ap-content") || target.classList.contains("ct-live-page"))) return;
            const blocks = target.closest(".ct-live-page")?.querySelectorAll<HTMLElement>(".ap-content > [data-block-id]");
            const last = blocks?.[blocks.length - 1];
            if (!last || event.clientY <= last.getBoundingClientRect().bottom) return;
            const field = last.matches(".ap-text, .ap-image-text") ? last.querySelector<HTMLElement>(".ap-text-body.ap-editable") : null;
            if (field && !last.dataset.callout) { event.preventDefault(); field.focus(); placeCaret(field, true); return; }
            // After a picture, a quotation, a heading or a box, writing goes on in a new text.
            const page = articleRef.current?.pages.find((item) => item.id === last.closest<HTMLElement>(".ct-page-slot")?.dataset.slot);
            if (!page || isCoverPage(page) || look) return;
            event.preventDefault();
            commitTyping(canvasRef.current);
            const text = newBlock("text");
            startedText.current = text.id;
            changeBlocks({ pages: insertBlock(articleRef.current!.pages, page.id, page.blocks.length, text), place: { blockId: text.id, offset: 0 } });
          }}>
          <div className="ct-page-column">
            {article.pages.map((page, index) => {
              const extra = overflow[page.id] ?? 0;
              return <div key={page.id} className="ct-page-block">
                <div className={`ct-page-slot ${extra ? "has-overflow" : ""}`} data-slot={page.id}
                  style={{ width: PAGE_WIDTH_PX * scale, height: (PAGE_HEIGHT_PX + extra + (extra ? 24 : 0)) * scale }}>
                  <ArticlePageView article={article} page={page} pageIndex={index} pageCount={article.pages.length}
                    kicker={labels.kicker} runningTitle={labels.runningTitle} mode="edit"
                    className="ct-live-page" scale={scale} />
                  {extra ? <div className="ct-overflow-band" style={{ top: PAGE_HEIGHT_PX * scale, height: (extra + 24) * scale }} aria-hidden="true" /> : null}
                </div>
                {extra ? <div className="ct-overflow-note" role="alert">
                  <span>The content of page {index + 1} runs {(extra / (96 / 2.54)).toFixed(1)} cm past the bottom margin.</span>
                  <button type="button" className="ws-button is-small is-primary" disabled={flowing} onMouseDown={(event) => event.preventDefault()} onClick={() => void fitSheet(index)}>
                    {flowing ? "Moving…" : look && article.pages.length === 1 ? "Fit on one page" : "Move overflow to next page"}</button>
                </div> : null}
                <div className="ct-page-tools" style={{ width: PAGE_WIDTH_PX * scale }}>
                  <button type="button" className="ct-add-block" onClick={() => setAddMenu({ pageId: page.id, index: page.blocks.length })}><Plus size={14} /> Add block</button>
                  <span>Page {index + 1}{isCoverPage(page) ? " · cover" : ""}</span>
                  <PageMenu index={index} count={article.pages.length} start={pageStart(article.pages, index)} onAction={(action) => void pageAction(action, page.id)} />
                </div>
              </div>;
            })}
            <button type="button" className="ct-add-page" onClick={() => setLayoutMenu({ index: article.pages.length })}><Plus size={15} /> Add Page</button>
          </div>
        </div>
        {detailsOpen ? <DetailsPanel article={article} onPatch={(patch) => patchArticle(patch)} onClose={() => setDetailsOpen(false)}
          onCover={() => setImageTarget({ kind: "cover" })} onNewVolume={() => setVolumeDialog(true)}
          onDelete={async () => {
            if (!await confirm({ title: "Delete this article?", body: "It moves to Deleted articles, where it can be restored. The Notebook is not affected.", confirmLabel: "Delete article", danger: true })) return;
            if (saveTimer.current) window.clearTimeout(saveTimer.current);
            await saveNow();
            await catalogue.removeArticle(serverRef.current ?? article);
            clearDraft(catalogue.userId, article.id);
            const from = catalogue.route.view === "design" ? catalogue.route.from : undefined;
            catalogue.returnTo(from?.view === "read" ? from.from ?? { view: "library" } : from ?? { view: "library" });
          }} /> : null}
      </div>
      <ZoomControl zoom={zoom} scale={scale} onZoom={setZoom} />
      {overflowPages.length && !flowing ? <button type="button" className="ct-overflow-pill" onClick={() => scrollToPage(overflowPages[0].page.id)}>
        {overflowPages.length === 1 ? `Page ${overflowPages[0].index + 1} overflows` : `${overflowPages.length} pages overflow`}</button> : null}
      {toolbar?.docked ? blockToolbar : null}
      {pageContext ? <div className="ct-page-context-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPageContext(null); }} onContextMenu={(event) => { event.preventDefault(); setPageContext(null); }} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setPageContext(null); } }}>
        <div className="ct-menu-list ct-page-context" role="menu" aria-label="Page actions" style={{ left: Math.max(4, Math.min(pageContext.x, window.innerWidth - 232)), top: Math.max(4, Math.min(pageContext.y, window.innerHeight - 310)) }}>
          {pageMenuItems(article.pages.findIndex((page) => page.id === pageContext.pageId), article.pages.length, pageStart(article.pages, article.pages.findIndex((page) => page.id === pageContext.pageId)), (action) => { const id = pageContext.pageId; setPageContext(null); void pageAction(action, id); }).map((item, index) => item === "divider" ? <hr key={index} /> : <button type="button" role="menuitem" key={item.label} autoFocus={index === 0} disabled={item.disabled} className={item.danger ? "is-danger" : ""} onClick={item.run}>{item.icon}{item.label}</button>)}
        </div>
      </div> : null}
      {pageRename ? <Dialog title="Rename page" onClose={() => setPageRename(null)} actions={<><button type="button" className="ws-button" onClick={() => setPageRename(null)}>Cancel</button><button type="submit" form="ct-page-rename-form" className="ws-button is-primary">Save name</button></>}>
        <form id="ct-page-rename-form" onSubmit={(event) => { event.preventDefault(); const { pageId, name } = pageRename; apply((current) => ({ ...current, pages: current.pages.map((page) => page.id === pageId ? { ...page, name: name.trim() || undefined } : page) })); setPageRename(null); }}>
          <Field label="Page name" hint="Leave blank to use the first heading or contents title. This name is for navigation only."><input autoFocus value={pageRename.name} maxLength={LIMITS.name} onChange={(event) => setPageRename({ ...pageRename, name: event.target.value })} /></Field>
        </form>
      </Dialog> : null}
      {addMenu ? <AddBlockMenu quick={addMenu.quick} onPick={(type) => addBlock(type, addMenu.pageId, addMenu.index, addMenu.split)} onClose={() => {
        const source = addMenu.quick?.source;
        setAddMenu(null);
        if (source?.isConnected) window.requestAnimationFrame(() => source.focus());
      }} /> : null}
      {layoutMenu ? <PageLayoutMenu onPick={(id) => addPageWithLayout(id, layoutMenu.index)} onClose={() => setLayoutMenu(null)} /> : null}
      {imageTarget ? <ImageDialog
        initial={imageTarget.kind === "cover" ? article.cover : blockForImage && "image" in blockForImage ? blockForImage.image : null}
        lockedAspect={blockForImage?.type === "cover" ? coverFrameAspect(article.typography_preset, blockForImage.style) : imageTarget.kind === "cover" ? 1 / 1.414 : undefined}
        showCaption={blockForImage?.type === "image" || blockForImage?.type === "image-text"}
        defaultAspect={(blockForImage?.type === "image" || blockForImage?.type === "image-text") && !blockForImage.image ? blockForImage.frame : undefined}
        caption={blockForImage && (blockForImage.type === "image" || blockForImage.type === "image-text") ? blockForImage.caption : ""}
        title={imageTarget.kind === "cover" ? "Library cover" : undefined}
        onClose={() => setImageTarget(null)}
        onApply={(image: ImageRef, caption?: string) => {
          if (imageTarget.kind === "cover") patchArticle({ cover: image });
          else patchBlock(imageTarget.blockId, caption !== undefined ? { image, caption } as Partial<Block> : { image } as Partial<Block>);
          setImageTarget(null);
          setResetKey((value) => value + 1);
        }} /> : null}
      {exporting ? <ExportDialog articles={[article]} title={articleTitle(article)} onClose={() => setExporting(false)}
        onFixOverflow={(_, first) => void flow(first)} /> : null}
      {volumeDialog ? <VolumeDialog volume={null} subjectId={article.subject_id} onClose={() => setVolumeDialog(false)}
        onSaved={(volume) => patchArticle({ volume_id: volume.id, subject_id: volume.subject_id ?? article.subject_id })} /> : null}
    </div>
    {previewing ? <DesignerContext.Provider value={null}>
      <ArticleReader articleId={article.id} preview={{ article, start: previewStart, onClose: () => setPreviewing(false) }} />
    </DesignerContext.Provider> : null}
  </Portal></ContentsLinks.Provider></FieldReveal.Provider></DesignerContext.Provider>;
}

// ---------------------------------------------------------------------------
/** Page layouts: a new page that already holds a good composition (picture frames stay empty until filled). */
function PageLayoutMenu({ onPick, onClose }: { onPick: (id: CompositionId) => void; onClose: () => void }) {
  return <div className="ws-dialog-backdrop ct-add-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="ct-add-menu ct-layout-menu" role="dialog" aria-modal="true" aria-label="New page" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
      <h2>New page</h2>
      <div>{COMPOSITIONS.map((item, index) => <button key={item.id} type="button" autoFocus={index === 0} onClick={() => onPick(item.id)}>
        <span className={`ct-layout-sketch is-${item.id}`} aria-hidden="true"><i /><i /><i /></span>
        <span><strong>{item.label}</strong><small>{item.description}</small></span>
      </button>)}</div>
    </div>
  </div>;
}

function ConflictBar({ onLoadTheirs, onKeepCopy }: { article: CatalogueArticle; onLoadTheirs: () => Promise<void>; onKeepCopy: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const run = (job: () => Promise<void>) => { setBusy(true); void job().finally(() => setBusy(false)); };
  return <div className="ct-notice is-error" role="alert">
    <p>This article was changed on another device. Your edits were not saved over that version and are kept here.</p>
    <span className="ct-row">
      <button type="button" className="ws-button is-small is-primary" disabled={busy} onClick={() => run(onKeepCopy)}>Save mine as a separate article</button>
      <button type="button" className="ws-button is-small" disabled={busy} onClick={() => run(onLoadTheirs)}>Discard mine and open the other version</button>
    </span>
  </div>;
}

function pageMenuItems(index: number, count: number, start: PageStart, onAction: (action: PageAction) => void): MenuItem[] {
  return [
    { label: "Rename page", icon: <Pencil size={14} />, run: () => onAction("rename") },
    { label: "Add page after", icon: <Plus size={14} />, run: () => onAction("after") },
    { label: "Insert page before", icon: <Plus size={14} />, run: () => onAction("before") },
    { label: "Duplicate page", icon: <Copy size={14} />, run: () => onAction("duplicate") },
    ...(start === "own" ? [{ label: "Continue from page before", icon: <ChevronsUp size={14} />, run: () => onAction("continue") }]
      : start === "flow" ? [{ label: "Always start on a new page", icon: <ChevronsDown size={14} />, run: () => onAction("own") }] : []),
    "divider",
    { label: "Move page up", icon: <ArrowUp size={14} />, disabled: index === 0, run: () => onAction("up") },
    { label: "Move page down", icon: <ArrowDown size={14} />, disabled: index >= count - 1, run: () => onAction("down") },
    "divider",
    { label: "Delete page", icon: <Trash2 size={14} />, danger: true, run: () => onAction("delete") },
  ];
}
function PageMenu({ index, count, start, onAction }: { index: number; count: number; start: PageStart; onAction: (action: PageAction) => void }) {
  return <Menu label={`Page ${index + 1} actions`} items={pageMenuItems(index, count, start, onAction)} />;
}

function AddBlockMenu({ onPick, onClose, quick }: { onPick: (type: AddableBlock) => void; onClose: () => void; quick?: { x: number; y: number } }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const quickList = useRef<HTMLDivElement>(null);
  useEffect(() => { if (quick) quickList.current?.querySelector(".is-active")?.scrollIntoView({ block: "nearest" }); }, [active, query, quick]);
  const items = [
    ...ADDABLE.map((type) => ({ type, label: addableLabel(type), icon: addableIcon(type) })),
    ...CALLOUT_VARIANTS.map((variant) => ({ type: `callout-${variant}` as AddableBlock, label: CALLOUTS[variant], icon: CALLOUT_ICONS[variant] })),
  ].filter((item) => item.label.toLowerCase().includes(query.trim().toLowerCase()));
  if (quick) return <div className="ws-dialog-backdrop ct-quick-block-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="ct-quick-block" role="dialog" aria-modal="true" aria-label="Quick add block" style={{ left: Math.max(8, Math.min(quick.x, window.innerWidth - 250)), top: Math.max(8, Math.min(quick.y + 6, window.innerHeight - 320)) }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
        else if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setActive((value) => items.length ? (value + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length : 0); }
        else if (event.key === "Enter" && items[active]) { event.preventDefault(); onPick(items[active].type); }
      }}>
      <input autoFocus aria-label="Find a block" placeholder="Find a block…" value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} />
      <div ref={quickList} className="ct-quick-block-items">
        {items.map((item, index) => <button key={item.type} type="button" className={index === active ? "is-active" : ""} onMouseEnter={() => setActive(index)} onClick={() => onPick(item.type)}>{item.icon}<span>{item.label}</span></button>)}
        {!items.length ? <span className="ct-quiet">No matching blocks</span> : null}
      </div>
    </div>
  </div>;
  return <div className="ws-dialog-backdrop ct-add-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="ct-add-menu" role="dialog" aria-modal="true" aria-label="Add block" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
      <h2>Add block</h2>
      <div>{ADDABLE.map((type, index) => <button key={type} type="button" autoFocus={index === 0} onClick={() => onPick(type)}>
        {addableIcon(type)}<span>{addableLabel(type)}</span></button>)}</div>
      <h3 className="ct-callout-menu-title">Callouts</h3>
      <div>{CALLOUT_VARIANTS.map((variant) => <button key={variant} type="button" onClick={() => onPick(`callout-${variant}`)}>{CALLOUT_ICONS[variant]}<span>{CALLOUTS[variant]}</span></button>)}</div>
    </div>
  </div>;
}

function textCommand(blockId: string, command: "bold" | "italic" | "subheading" | "ul" | "ol") {
  const selection = window.getSelection();
  const field = document.querySelector<HTMLElement>(`.ct-canvas [data-block-id="${blockId}"] :is(.ap-text-body, .ap-standfirst).ap-editable`);
  if (!selection || !field) return;
  const withinField = field.contains(selection.anchorNode) && field.contains(selection.focusNode);
  const range = withinField && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : document.createRange();
  if (!withinField) { range.selectNodeContents(field); range.collapse(false); }
  if (document.activeElement !== field || !withinField) {
    field.focus({ preventScroll: true });
    selection.removeAllRanges();
    selection.addRange(range);
  }
  if (command === "bold" || command === "italic") document.execCommand(command);
  else if (command === "ul") document.execCommand("insertUnorderedList");
  else if (command === "ol") document.execCommand("insertOrderedList");
  else {
    const start = range.startContainer;
    const anchor = start instanceof Element ? start : start.parentElement;
    const inHeading = anchor?.closest("h3");
    document.execCommand("formatBlock", false, inHeading ? "<p>" : "<h3>");
  }
}

const FIELD_SELECTORS: Record<OptionalField, string> = {
  kicker: ".ap-kicker.ap-editable", subtitle: ".ap-subtitle.ap-editable", author: ".ap-byline.ap-editable", intro: ".ap-standfirst.ap-editable",
  caption: ".ap-caption-text.ap-editable", attribution: ".ap-quote-source.ap-editable", source: ".ap-caption-source.ap-editable",
};
/** The optional fields of a block that are still empty, as the toolbar offers them. */
function optionalFields(block: Block, article: CatalogueArticle, pageIndex: number): { field: OptionalField; label: string }[] {
  const out: { field: OptionalField; label: string }[] = [];
  const add = (field: OptionalField, label: string, empty: boolean) => { if (empty) out.push({ field, label }); };
  const coverIndex = article.pages.findIndex(isCoverPage);
  if (block.type === "cover" || (block.type === "heading" && block.level === "opening" && !(coverIndex >= 0 && coverIndex < pageIndex))) {
    add("kicker", "Label", !block.kicker.trim());
    add("subtitle", "Subtitle", !article.subtitle.trim());
    add("author", "Author", !article.author.trim());
    if (block.type === "heading") add("intro", "Introduction", !block.intro.trim());
  } else if (block.type === "heading" && block.level !== "opening") {
    add("kicker", "Label", !block.kicker.trim());
    add("intro", "Introduction", !block.intro.trim());
  } else if ((block.type === "image" || block.type === "image-text") && block.image) add("caption", "Caption", !block.caption.trim());
  else if (block.type === "quote") add("attribution", "Attribution", !block.attribution.trim());
  else if (block.type === "caption") add("source", "Source", !block.source.trim());
  return out;
}

/** What the caret stands in, for the buttons of the toolbar. */
type FormatState = { bold: boolean; italic: boolean; subheading: boolean; ul: boolean; ol: boolean; table: boolean };
const NO_FORMAT: FormatState = { bold: false, italic: false, subheading: false, ul: false, ol: false, table: false };
function useFormatState(blockId: string): FormatState {
  const [state, setState] = useState(NO_FORMAT);
  useEffect(() => {
    const look = () => {
      const active = document.activeElement;
      const field = active instanceof HTMLElement && active.isContentEditable && active.matches(".ap-text-body, .ap-standfirst") && active.closest<HTMLElement>("[data-block-id]")?.dataset.blockId === blockId ? active : null;
      const anchor = window.getSelection()?.anchorNode;
      const element = anchor instanceof Element ? anchor : anchor?.parentElement;
      const next = field && element && field.contains(element) ? {
        bold: document.queryCommandState("bold") && !element.closest("h2, h3, h4, th"), italic: document.queryCommandState("italic"),
        subheading: Boolean(element.closest("h2, h3, h4")), ul: element.closest("ul, ol")?.tagName === "UL", ol: element.closest("ul, ol")?.tagName === "OL", table: Boolean(cellAtCaret(field)),
      } : NO_FORMAT;
      setState((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    };
    look();
    document.addEventListener("selectionchange", look);
    // Bold switched on before the next letter changes no selection.
    const later = () => window.setTimeout(look, 0);
    document.addEventListener("keyup", later);
    document.addEventListener("click", later);
    return () => { document.removeEventListener("selectionchange", look); document.removeEventListener("keyup", later); document.removeEventListener("click", later); };
  }, [blockId]);
  return state;
}

function BlockToolbar({ block, pageIndex, pageCount, canMove, position, onPatch, onConvert, onTable, onMove, onMovePage, onDelete, onDuplicate, onImage, onAdd, fields, onReveal, onClose }: {
  block: Block; pageIndex: number; pageCount: number; canMove: { up: boolean; down: boolean }; position: { top: number; left: number; docked: boolean };
  onPatch: (patch: Partial<Block>) => void; onConvert: (kind: BlockKind) => void; onTable: (action: TableAction | null) => void; onMove: (delta: -1 | 1) => void; onMovePage: (direction: -1 | 1) => void;
  onDelete: () => void; onDuplicate: () => void; onImage: () => void; onAdd: () => void;
  fields: { field: OptionalField; label: string }[]; onReveal: (field: OptionalField) => void; onClose: () => void;
}) {
  const keep = (event: React.MouseEvent) => event.preventDefault();
  const format = (command: Parameters<typeof textCommand>[1]) => () => textCommand(block.id, command);
  const state = useFormatState(block.id);
  const tool = (on: boolean) => ({ className: on ? "is-on" : "", "aria-pressed": on });
  const tableItem = (label: string, action: TableAction, danger = false) => ({ label, danger, run: () => onTable(action) });
  const textTools = <span className="ct-tool-group">
    <button type="button" aria-label="Bold" title="Bold (Ctrl+B)" {...tool(state.bold)} onClick={format("bold")}><Bold size={15} /></button>
    <button type="button" aria-label="Italic" title="Italic (Ctrl+I)" {...tool(state.italic)} onClick={format("italic")}><Italic size={15} /></button>
    <button type="button" aria-label="Subheading" title="Subheading in the text (## )" {...tool(state.subheading)} onClick={format("subheading")}><Heading size={15} /></button>
    <button type="button" aria-label="Bulleted list" title="Bulleted list (- )" {...tool(state.ul)} onClick={format("ul")}><List size={15} /></button>
    <button type="button" aria-label="Numbered list" title="Numbered list (1. )" {...tool(state.ol)} onClick={format("ol")}><ListOrdered size={15} /></button>
    {block.type !== "text" ? null : state.table ? <Menu label="Change the table" align="left" className="ct-table-menu" trigger={<TableIcon size={15} />} items={[
      tableItem("Row above", "row-above"), tableItem("Row below", "row-below"), tableItem("Column left", "column-left"), tableItem("Column right", "column-right"), "divider",
      tableItem("Delete row", "delete-row"), tableItem("Delete column", "delete-column"), tableItem("Delete table", "delete-table", true),
    ]} /> : <button type="button" aria-label="Table" title="Insert a table" onClick={() => onTable(null)}><TableIcon size={15} /></button>}
  </span>;
  let specific: ReactNode = null;
  switch (block.type) {
    case "text":
      specific = <>
        {textTools}
        <Segmented label="Columns" value={block.columns} onChange={(columns) => onPatch({ columns })} options={[
          { value: 1, label: <Square size={14} />, title: "One column" }, { value: 2, label: <Columns2 size={14} />, title: "Two columns" }]} />
        <Segmented label="Alignment" value={block.align} onChange={(align) => onPatch({ align })} options={[
          { value: "justify", label: <AlignJustify size={14} />, title: "Justified" }, { value: "left", label: <AlignLeft size={14} />, title: "Ragged right" }]} />
        <button type="button" className={`ct-tool-text ${block.dropCap ? "is-on" : ""}`} aria-pressed={block.dropCap} onMouseDown={keep} onClick={() => onPatch({ dropCap: !block.dropCap })} title="Large initial letter">Initial</button>
      </>;
      break;
    case "heading":
      specific = <>
        {/* No text formatting buttons here: they acted on the heading's introduction, not on the
            heading, and moved the caret into it. Ctrl+B and Ctrl+I still work in the introduction. */}
        <Segmented label="Alignment" value={block.align} onChange={(align) => onPatch({ align })} options={[
          { value: "left", label: <AlignLeft size={14} />, title: "Left" }, { value: "center", label: <AlignCenter size={14} />, title: "Centred" }]} />
      </>;
      break;
    case "image":
      specific = <>
        <button type="button" className="ct-tool-text" onClick={onImage}><Crop size={14} /> {block.image ? "Adjust image" : "Add image"}</button>
        <Segmented label="Size" value={block.size} onChange={(size) => onPatch({ size, bleed: size === "full" ? block.bleed : false })} options={[
          { value: "full", label: "Full" }, { value: "wide", label: "¾" }, { value: "half", label: "½" }, { value: "third", label: "⅓" }]} />
        {block.size !== "full" ? <Segmented label="Placement" value={block.placement} onChange={(placement) => onPatch({ placement })} options={[
          { value: "left", label: <AlignLeft size={14} />, title: "Left" }, { value: "center", label: <AlignCenter size={14} />, title: "Centre" }, { value: "right", label: <AlignLeft size={14} style={{ transform: "scaleX(-1)" }} />, title: "Right" }]} />
          : <button type="button" className={`ct-tool-text ${block.bleed ? "is-on" : ""}`} aria-pressed={block.bleed} onClick={() => onPatch({ bleed: !block.bleed })} title="Extend to the edges of the page">Edge to edge</button>}
        {block.image?.attribution?.author || block.image?.attribution?.licence ? <button type="button" className={`ct-tool-text ${block.showCredit ? "is-on" : ""}`} aria-pressed={block.showCredit} onClick={() => onPatch({ showCredit: !block.showCredit })}>Credit</button> : null}
      </>;
      break;
    case "image-text":
      specific = <>
        <button type="button" className="ct-tool-text" onClick={onImage}><Crop size={14} /> {block.image ? "Adjust image" : "Add image"}</button>
        <Segmented label="Image side" value={block.side} onChange={(side) => onPatch({ side })} options={[{ value: "left", label: "Image left" }, { value: "right", label: "Image right" }]} />
        <Segmented label="Image share" value={block.ratio} onChange={(ratio) => onPatch({ ratio })} options={[{ value: 33, label: "⅓" }, { value: 40, label: "⅖" }, { value: 50, label: "½" }]} />
        {textTools}
      </>;
      break;
    case "contents":
      specific = <><Segmented label="Contents style" value={block.style} onChange={(style) => onPatch({ style })} options={[{ value: "classical", label: "Classical" }, { value: "editorial", label: "Editorial" }, { value: "minimal", label: "Minimal" }]} />{block.outline?.length ? <button type="button" className="ct-tool-text" title="Remove retained entries which have no matching heading" onClick={() => onPatch({ outline: undefined })}>Live headings only</button> : null}</>;
      break;
    case "quote":
      specific = <Segmented label="Quotation style" value={block.style} onChange={(style) => onPatch({ style })} options={[{ value: "centred", label: "Centred" }, { value: "pull", label: "Pull quote" }]} />;
      break;
    case "divider":
      specific = <>
        <Segmented label="Divider style" value={block.style} onChange={(style) => onPatch(style === "lines" ? { style, lines: block.lines ?? LINES_RANGE.default } : { style, lines: undefined })}
          options={[{ value: "ornament", label: "Ornament" }, { value: "rule", label: "Rule" }, { value: "space", label: "Space" }, { value: "lines", label: "Lines" }]} />
        {block.style === "lines" ? <Segmented label="Number of lines" value={block.lines ?? LINES_RANGE.default} onChange={(lines) => onPatch({ lines })}
          options={[4, 6, 8, 12, 18].map((count) => ({ value: count, label: String(count), title: `${count} lines` }))} /> : null}
      </>;
      break;
    case "details": {
      const items = block.items;
      const add = (item: DetailItem) => onPatch({ items: [...items, item] });
      specific = <>
        <button type="button" className="ct-tool-text" disabled={items.length >= 8} onClick={() => add({ role: "other", label: "", value: "" })}><Plus size={14} /> Detail</button>
        {items.some((item) => !item.value.trim()) ? <button type="button" className="ct-tool-text" title="Remove the details that have no value" onClick={() => onPatch({ items: items.filter((item) => item.value.trim()) })}>Remove empty</button> : null}
        {/* The looks of a one-page sheet have no place for the mark. */}
        {block.look ? null : <button type="button" className={`ct-tool-text ${block.mark ? "is-on" : ""}`} aria-pressed={block.mark} title="The Heuresis mark at the end of the line" onClick={() => onPatch({ mark: !block.mark })}>Mark</button>}
        <button type="button" className={`ct-tool-text ${block.tone === "mono" ? "is-on" : ""}`} aria-pressed={block.tone === "mono"} title="Print the whole document in black and white" onClick={() => onPatch({ tone: block.tone === "mono" ? undefined : "mono" })}>Black and white</button>
        <button type="button" className={`ct-tool-text ${block.density ? "is-on" : ""}`} aria-pressed={Boolean(block.density)} title="Slightly smaller type and tighter spacing, to keep the sheet on one page" onClick={() => onPatch({ density: block.density ? undefined : "compact" })}>Compact</button>
      </>;
      break;
    }
    case "cover":
      specific = <>
        <Segmented label="Cover style" value={block.style} onChange={(style) => onPatch({ style })} options={[{ value: "framed", label: "Framed" }, { value: "full-bleed", label: "Full image" }, { value: "plain", label: "Type only" }]} />
        {block.style !== "plain" ? <button type="button" className="ct-tool-text" onClick={onImage}><Crop size={14} /> {block.image ? "Adjust image" : "Add image"}</button> : null}
      </>;
      break;
    default: break;
  }
  const spacing = block.spaceBefore ?? "default";
  const kind = kindOf(block);
  return <div className={`ct-block-toolbar ${position.docked ? "is-docked" : "is-in-bar"}`}
    role="toolbar" aria-label={`${BLOCK_LABELS[block.type]} options`} onMouseDown={(event) => { if ((event.target as HTMLElement).tagName !== "SELECT") event.preventDefault(); }}>
    {kind ? <label className="ct-preset-select ct-block-style" title="Block style">
      <select aria-label="Block style" value={block.type === "text" && block.callout ? block.callout : kind} onChange={(event) => {
        const value = event.target.value;
        const callout = CALLOUT_VARIANTS.find((variant) => variant === value);
        if (callout) onPatch({ callout, calloutLabel: undefined }); else onConvert(value as BlockKind);
      }}>
        <option value="text">Text</option>
        <option value="heading">Heading</option>
        <option value="subheading">Subheading</option>
        <option value="quote">Quotation</option>
        {block.type === "text" ? CALLOUT_VARIANTS.map((variant) => <option key={variant} value={variant}>{CALLOUTS[variant]}</option>) : null}
      </select>
      <ChevronDown size={13} aria-hidden="true" />
    </label> : <span className="ct-tool-label">{BLOCK_LABELS[block.type]}</span>}
    {specific}
    {fields.length ? <Menu label="Add a field" align="left" trigger={<ListPlus size={15} />} items={fields.map(({ field, label }) => ({ label, run: () => onReveal(field) }))} /> : null}
    <span className="ct-tool-group">
      <button type="button" aria-label="Move up" title="Move up (Alt+↑)" disabled={!canMove.up} onClick={() => onMove(-1)}><ArrowUp size={15} /></button>
      <button type="button" aria-label="Move down" title="Move down (Alt+↓)" disabled={!canMove.down} onClick={() => onMove(1)}><ArrowDown size={15} /></button>
      <button type="button" aria-label="Move block to previous page" title="Move to previous page" disabled={pageIndex === 0} onClick={() => onMovePage(-1)}><ChevronsUp size={15} /></button>
      <button type="button" aria-label="Move block to next page" title={pageIndex >= pageCount - 1 ? "Move to a new page" : "Move to next page"} onClick={() => onMovePage(1)}><ChevronsDown size={15} /></button>
    </span>
    <Menu label="More block actions" align="right" trigger={<MoreHorizontal size={15} />} items={[
      { label: "Add block below", icon: <Plus size={14} />, run: onAdd },
      ...(block.type !== "cover" && !(block.type === "heading" && block.level === "opening")
        ? [{ label: "Duplicate block", icon: <Copy size={14} />, run: onDuplicate }] : []),
      { label: "Move to previous page", icon: <ChevronsUp size={14} />, disabled: pageIndex === 0, run: () => onMovePage(-1) },
      { label: pageIndex >= pageCount - 1 ? "Move to a new page" : "Move to next page", icon: <ChevronsDown size={14} />, run: () => onMovePage(1) },
      "divider",
      ...(["default", "none", "small", "medium", "large"] as const).map((value) => ({
        label: `${spacing === value ? "✓ " : ""}Space above: ${value === "default" ? "automatic" : value}`,
        run: () => onPatch({ spaceBefore: value === "default" ? undefined : value as Spacing }),
      })),
      "divider",
      { label: "Delete block", icon: <Trash2 size={14} />, danger: true, run: onDelete },
    ]} />
    <button type="button" className="ct-tool-close" aria-label="Done" onClick={onClose}><X size={14} /></button>
  </div>;
}

function DetailsPanel({ article, onPatch, onClose, onCover, onNewVolume, onDelete }: {
  article: CatalogueArticle; onPatch: (patch: Partial<CatalogueArticle>) => void; onClose: () => void; onCover: () => void; onNewVolume: () => void; onDelete: () => void;
}) {
  const catalogue = useCatalogue();
  const [newSubject, setNewSubject] = useState<string | null>(null);
  const [error, setError] = useState("");
  const volumes = catalogue.snapshot.volumes.filter((volume) => !article.subject_id || volume.subject_id === article.subject_id);
  const folders = article.subject_id ? (catalogue.snapshot.folders ?? []).filter((folder) => folder.subject_id === article.subject_id).sort((a, b) => a.name.localeCompare(b.name)) : [];
  return <aside className="ct-details" aria-label="Article details">
    <div className="ct-details-head"><h2>Details</h2><button type="button" className="ws-icon-button" aria-label="Close details" onClick={onClose}><X size={15} /></button></div>
    <Field label="Subtitle"><textarea rows={2} maxLength={300} value={article.subtitle} onChange={(event) => onPatch({ subtitle: event.target.value })} /></Field>
    <Field label="Author"><input maxLength={120} value={article.author} onChange={(event) => onPatch({ author: event.target.value })} /></Field>
    <Field label="Collection">
      {newSubject === null ? <select value={article.subject_id ?? ""} onChange={(event) => {
        if (event.target.value === "__new") { setNewSubject(""); return; }
        const subjectId = event.target.value || null;
        const volume = article.volume_id ? catalogue.volumeById.get(article.volume_id) : null;
        onPatch({ subject_id: subjectId, ...(subjectId !== article.subject_id && article.folder_id ? { folder_id: null } : {}), volume_id: volume && volume.subject_id !== subjectId ? null : article.volume_id });
      }}>
        <option value="">None</option>
        {catalogue.snapshot.subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
        <option value="__new">New collection…</option>
      </select> : <form className="ct-row" onSubmit={(event) => {
        event.preventDefault();
        void catalogue.addSubject(newSubject).then((subject) => { onPatch({ subject_id: subject.id, ...(article.folder_id ? { folder_id: null } : {}), volume_id: null }); setNewSubject(null); setError(""); })
          .catch((cause) => setError(catalogueError(cause)));
      }}><input autoFocus value={newSubject} maxLength={120} placeholder="Collection name" onChange={(event) => setNewSubject(event.target.value)} aria-label="New collection name" />
        <button type="submit" className="ws-button is-small is-primary" disabled={!newSubject.trim()}>Add</button>
        <button type="button" className="ws-button is-small" onClick={() => setNewSubject(null)}>Cancel</button></form>}
    </Field>
    {folders.length ? <Field label="Folder">
      <select value={folders.some((folder) => folder.id === article.folder_id) ? article.folder_id ?? "" : ""} onChange={(event) => onPatch({ folder_id: event.target.value || null })}>
        <option value="">Not in a folder</option>
        {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
      </select>
    </Field> : null}
    <Field label="Volume">
      <select value={article.volume_id ?? ""} onChange={(event) => {
        if (event.target.value === "__new") { onNewVolume(); return; }
        const volume = event.target.value ? catalogue.volumeById.get(event.target.value) : null;
        onPatch({ volume_id: volume?.id ?? null, subject_id: volume?.subject_id ?? article.subject_id,
          volume_order: volume ? catalogue.snapshot.articles.filter((row) => row.volume_id === volume.id && row.id !== article.id)
            .reduce((highest, row) => Math.max(highest, row.volume_order + 1), 0) : 0 });
      }}>
        <option value="">Not in a volume</option>
        {volumes.map((volume) => <option key={volume.id} value={volume.id}>{volume.title}{volume.edition ? ` — ${volume.edition}` : ""}</option>)}
        <option value="__new">New volume…</option>
      </select>
    </Field>
    {error ? <p className="ct-error" role="alert">{error}</p> : null}
    <label className="ct-check"><input type="checkbox" checked={article.page_numbers} onChange={(event) => onPatch({ page_numbers: event.target.checked })} /> Page numbers</label>
    <label className="ct-check"><input type="checkbox" checked={article.running_header} onChange={(event) => onPatch({ running_header: event.target.checked })} /> Running header</label>
    {/* Modern Archive separates paragraphs with a little space, and a one-page sheet has its own look. */}
    {sheetLook(article) || article.typography_preset === "archive" ? null : <label className="ct-check" title="As in a book: the first line of each following paragraph is set in"><input type="checkbox" checked={articleIndents(article)}
      onChange={(event) => onPatch({ pages: withParagraphIndent(article.pages, event.target.checked) })} /> Indent paragraphs</label>}
    <Field label="Library cover">
      <div className="ct-row">
        <button type="button" className="ws-button is-small" onClick={onCover}><ImagePlus size={14} /> {article.cover ? "Change image" : "Choose image"}</button>
        {article.cover ? <button type="button" className="ws-button is-small is-quiet" onClick={() => onPatch({ cover: null })}>Use the first page</button> : null}
      </div>
    </Field>
    <SaveTemplateButton article={article} />
    <p className="ct-quiet ct-source">{article.source_label.startsWith("Didactica") ? <>Made with Didactica ({article.source_label.replace(/^Didactica · /, "")}).</> : article.source_kind === "notebook" ? <>Copied from the Notebook note <em>{article.source_label}</em>. Changes to that note do not affect this article.</>
      : article.source_kind === "docx" ? <>Imported from <em>{article.source_label}</em>.</> : <>Started as a blank article.</>} Created {formatDate(article.created_at)}.</p>
    <button type="button" className="ws-button is-small ct-danger" onClick={onDelete}><Trash2 size={14} /> Delete article</button>
  </aside>;
}
