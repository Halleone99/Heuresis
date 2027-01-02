import { createContext, memo, useContext, useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from "react";
import { ImagePlus, Plus } from "lucide-react";
import { CALLOUTS, editorToMarkdown, markdownToEditorHtml } from "../../lib/noteFormat";
import { frameGeometry } from "../../lib/catalogue/crop";
import { useCatalogueImage } from "../../lib/catalogue/media";
import {
  articleIndents, contentsEntries, roman, articleTitle, emptyFrameAspect, isCoverPage, type ArticlePage as Page, type Block, type CatalogueArticle, type CoverBlock, type HeadingBlock, type ImageRef,
} from "../../lib/catalogue/model";
import { HEURESIS_MARK_GLYPH, HEURESIS_MARK_TILE, HEURESIS_MARK_VIEWBOX } from "../../lib/catalogue/mark";
import { isStudyArticle, sheetLook, type ContentsBlock, type DetailsBlock, type DetailItem, type SheetLook } from "../../lib/catalogue/model";
import { hasWordTable, leadCapitals, planSheet, type BlockPlace, type SheetPart } from "../../lib/didactica/sheet";
import "./didactica.css";
import "./sheets.css";
import { coverFrameAspect, lookStyle, pageStyle } from "../../lib/catalogue/presets";
import { attributionLine } from "../../lib/catalogue/wikimedia";
import { looksLikeMarkdown, markdownToArticleText } from "../../lib/catalogue/pastedMarkdown";
import { TypingSteps, insertMarkdown, isBlankField, pastedHtmlToMarkdown, placeCaret, rememberField, tableKey } from "./editing";

/**
 * One A4 page. The same component draws a page in the Article Designer
 * ("edit"), the reader and the PDF export ("read"). Editing affordances are
 * either absolutely positioned or only shown when asked for (see FieldReveal), so a page
 * occupies exactly the same space in every mode: what is laid out here is what
 * is printed.
 */
export type DesignerApi = {
  selectedId: string | null;
  select: (id: string | null) => void;
  patchBlock: (id: string, patch: Partial<Block>, kind?: "typing" | "change") => void;
  patchArticle: (patch: Partial<Pick<CatalogueArticle, "title" | "subtitle" | "author">>, kind?: "typing" | "change") => void;
  requestImage: (blockId: string) => void;
  requestAddBelow?: (blockId: string, anchor: HTMLElement | null) => void;
  /** The paragraph at the caret becomes a heading ("# " at its beginning). */
  headingAtCaret?: (blockId: string) => void;
  /** What is typed next begins a new undo step. */
  endStep?: () => void;
  /** Changes when content is replaced from outside (undo, redo, reload): editable fields re-read their value. */
  resetKey: number;
};
export const DesignerContext = createContext<DesignerApi | null>(null);
/**
 * True while pages are laid out off-screen for the overflow flow: empty picture
 * frames then keep their space (as in the designer), so the pages made by the flow
 * fit in the designer too. Reading and PDFs leave empty frames out.
 */
export const LayoutPlaceholders = createContext(false);
const useDesigner = () => useContext(DesignerContext);
/**
 * Optional fields (a label, a subtitle, an introduction, a caption…) are shown when they
 * have content or when they are asked for from the block toolbar, never merely because
 * their block is selected: clicking a block leaves the page exactly where it was.
 */
export type FieldRevealApi = { shown: (blockId: string, field: OptionalField) => boolean };
export type OptionalField = "kicker" | "subtitle" | "author" | "intro" | "caption" | "attribution" | "source";
export const FieldReveal = createContext<FieldRevealApi | null>(null);
function useShown(blockId: string) {
  const reveal = useContext(FieldReveal);
  return (field: OptionalField) => Boolean(reveal?.shown(blockId, field));
}

export function articleTextHtml(markdown: string) {
  return markdownToEditorHtml(markdown, true);
}

/**
 * The opening words of the summary in small capitals (Literature look). Presentation only:
 * the added span carries no meaning, so the text is stored exactly as it was typed.
 */
function leadHtml(markdown: string) {
  const html = articleTextHtml(markdown);
  if (typeof document === "undefined") return html;
  const holder = document.createElement("div");
  holder.innerHTML = html;
  const first = holder.firstElementChild?.tagName === "P" ? holder.firstElementChild.firstChild : null;
  if (!(first instanceof Text)) return html;
  const length = leadCapitals(first.data);
  if (!length) return html;
  const capitals = document.createElement("span");
  capitals.className = "ap-lead-caps";
  const rest = first.splitText(length);
  rest.before(capitals);
  capitals.append(first);
  return holder.innerHTML;
}
/** Plural endings ("die Staffel, -n") are never divided at their hyphen. Presentation only, as above. */
function wordsHtml(markdown: string) {
  return articleTextHtml(markdown).replace(/(?<=[\s(])-[\p{L}¨]+/gu, '<span class="ap-nobreak">$&</span>')
    // "to despair *Sie verzweifelt an der Aufgabe.*": a sentence in italics after the translation is an example, set on its own line.
    .replace(/(?<=<td>(?:(?!<\/?t[dhr]\b).)+\s)<em>(?=(?:(?!<\/?(?:em|td)>).)*[.!?…]<\/em><\/td>)/gu, '<em class="ap-example">');
}

// ---------------------------------------------------------------------------
// Editable fields
// ---------------------------------------------------------------------------
/**
 * Ends the undo step where a person would expect it (see TypingSteps): what was typed so
 * far is committed just before the change that begins the next step.
 */
function useTypingSteps(ref: { readonly current: HTMLElement | null }, commit: () => void) {
  const designer = useDesigner();
  const steps = useRef<TypingSteps | null>(null);
  steps.current ??= new TypingSteps();
  const latest = useRef({ commit, designer });
  latest.current = { commit, designer };
  const endStep = () => { steps.current?.end(); latest.current.commit(); latest.current.designer?.endStep?.(); };
  const editable = Boolean(designer);
  useEffect(() => {
    const field = ref.current;
    const typing = steps.current;
    if (!field || !typing || !editable) return;
    let composing = false;
    const ask = (inputType: string, data: string | null) => {
      if (!typing.begins(inputType, data, field)) return;
      latest.current.commit();
      latest.current.designer?.endStep?.();
    };
    const onBefore = (event: InputEvent) => { if (!composing && !event.isComposing && !event.inputType.startsWith("history")) ask(event.inputType, event.data); };
    const onStart = () => { ask("insertText", null); composing = true; };
    const onEnd = () => { composing = false; };
    const onKey = (event: globalThis.KeyboardEvent) => { if (/^(Arrow|Home$|End$|Page)/.test(event.key)) typing.end(); };
    const onPointer = () => typing.end();
    // The pages are about to be laid out again: what was typed so far is committed first.
    const onCommit = () => latest.current.commit();
    field.addEventListener("ap-commit", onCommit);
    field.addEventListener("beforeinput", onBefore);
    field.addEventListener("compositionstart", onStart);
    field.addEventListener("compositionend", onEnd);
    field.addEventListener("keydown", onKey);
    field.addEventListener("mousedown", onPointer);
    return () => {
      field.removeEventListener("ap-commit", onCommit);
      field.removeEventListener("beforeinput", onBefore);
      field.removeEventListener("compositionstart", onStart);
      field.removeEventListener("compositionend", onEnd);
      field.removeEventListener("keydown", onKey);
      field.removeEventListener("mousedown", onPointer);
    };
  }, [editable, ref]);
  return endStep;
}

function RichField({ value, className, onChange, placeholder, label, toHtml = articleTextHtml }: {
  value: string; className: string; onChange: (value: string) => void; placeholder: string; label: string;
  /** How the stored text is shown (the Literature look sets the opening words of a summary in small capitals). */
  toHtml?: (markdown: string) => string;
}) {
  const designer = useDesigner();
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const latest = useRef(value);
  const flush = () => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    const root = ref.current;
    if (!root) return;
    const next = editorToMarkdown(root, true);
    if (next !== latest.current) { latest.current = next; onChange(next); }
  };
  const endStep = useTypingSteps(ref, flush);
  // "1. ", "- " or "* " at the start of a line becomes a list. Straight afterwards,
  // Backspace or Ctrl+Z gives back the characters as typed (e.g. "1. Person Singular").
  const autoList = useRef<{ marker: string; list: HTMLElement; item: HTMLElement } | null>(null);
  const forgetAutoList = () => {
    autoList.current = null;
    if (ref.current) delete ref.current.dataset.autolist;
  };
  const revertAutoList = () => {
    const made = autoList.current;
    forgetAutoList();
    if (!made?.list.isConnected) return;
    const line = document.createElement("p");
    const text = document.createTextNode(`${made.marker} ${made.item.textContent ?? ""}`);
    line.append(text);
    made.list.replaceWith(line);
    const selection = window.getSelection();
    const range = document.createRange();
    range.setStart(text, made.marker.length + 1);
    range.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(range);
    flush();
  };
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const onRevert = () => revertAutoList();
    root.addEventListener("ap-revert-list", onRevert);
    return () => root.removeEventListener("ap-revert-list", onRevert);
  });
  const drawnWith = useRef<unknown>(null);
  const plainPaste = useRef(false);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const pending = timer.current !== null;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    // Undo, redo and new page breaks replace the article, but most fields keep their text:
    // those are left alone, so a long article stays quick and the caret is not disturbed.
    if (!pending && drawnWith.current === toHtml && latest.current === value) return;
    drawnWith.current = toHtml;
    latest.current = value;
    ref.current.innerHTML = toHtml(value);
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch { /* optional */ }
    // Only an outside replacement of the content resets the DOM; typing never does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designer?.resetKey, toHtml]);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  if (!designer) return <div className={className} dangerouslySetInnerHTML={{ __html: toHtml(value) }} />;
  // Empty means no text and no lines at all: empty lines typed on purpose are content,
  // keep their space when the page is measured and are not covered by the placeholder.
  return <div ref={ref} className={`${className} ap-editable`} contentEditable suppressContentEditableWarning
    role="textbox" aria-multiline="true" aria-label={label} data-placeholder={placeholder}
    data-empty={!value ? "true" : undefined}
    onInput={() => {
      if (autoList.current?.item.textContent) forgetAutoList();
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 220);
      const root = ref.current;
      if (root) root.dataset.empty = isBlankField(root) ? "true" : "";
    }}
    onBlur={() => {
      forgetAutoList();
      flush();
      // The opening words may have changed: set the small capitals again once typing is over.
      if (toHtml === articleTextHtml || !ref.current) return;
      const html = toHtml(latest.current);
      if (ref.current.innerHTML !== html) ref.current.innerHTML = html;
    }}
    onKeyDown={(event) => {
      if ((event.ctrlKey || event.metaKey) && event.code === "KeyS" && !event.nativeEvent.isComposing) { flush(); return; }
      plainPaste.current = (event.ctrlKey || event.metaKey) && event.shiftKey && event.code === "KeyV";
      if (autoList.current && !event.nativeEvent.isComposing && !["Shift", "Control", "Meta", "Alt"].includes(event.key)) {
        const { item } = autoList.current;
        const selection = window.getSelection();
        if (event.key === "Backspace" && !event.ctrlKey && !event.metaKey && !event.altKey && selection?.isCollapsed
          && item.contains(selection.anchorNode) && !(item.textContent ?? "").length) {
          event.preventDefault();
          revertAutoList();
          return;
        }
        forgetAutoList();
      }
      if (!event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && tableKey(event.nativeEvent, event.currentTarget)) {
        event.preventDefault();
        flush();
        return;
      }
      // Tab never leaves the text (Escape does): in a list it moves the item in or out.
      if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        const anchor = window.getSelection()?.anchorNode;
        if (!(anchor instanceof Element ? anchor : anchor?.parentElement)?.closest("li")) return;
        endStep();
        document.execCommand(event.shiftKey ? "outdent" : "indent");
        endStep();
        return;
      }
      if (event.key !== " " || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
        || event.ctrlKey || event.altKey || event.metaKey) return;
      const root = event.currentTarget;
      const selection = window.getSelection();
      const node = selection?.anchorNode;
      if (!node || !selection.isCollapsed || node.nodeType !== Node.TEXT_NODE || selection.anchorOffset !== node.textContent?.length) return;
      const line = node.parentElement?.closest("p") ?? root;
      if (line !== root ? line.parentElement !== root : node.parentElement !== root || root.childElementCount > 0) return;
      const marker = line.textContent ?? "";
      // "2. " goes on with the numbered list right above it; other numbers may be dates or quantities.
      const above = line !== root ? line.previousElementSibling : null;
      const number = /^(\d{1,3})\.$/.exec(marker);
      const count = above?.tagName === "OL" ? (Number(above.getAttribute("start")) || 1) + Array.from(above.children).filter((child) => child.tagName === "LI").length - 1 : 0;
      if (number && count && Number(number[1]) === count + 1) {
        event.preventDefault();
        endStep();
        const item = document.createElement("li");
        item.append(document.createElement("br"));
        above!.append(item);
        line.remove();
        placeCaret(item, false);
        endStep();
        return;
      }
      // "## " is a subheading in the text, "# " a heading of the page.
      if (marker === "##" || marker === "###" || (marker === "#" && designer?.headingAtCaret && root.matches(".ap-text > .ap-text-body"))) {
        event.preventDefault();
        endStep();
        if (marker === "#") {
          const blockId = root.closest<HTMLElement>("[data-block-id]")?.dataset.blockId;
          line.replaceChildren(document.createElement("br"));
          placeCaret(line === root ? root : line, false);
          flush();
          if (blockId) designer?.headingAtCaret?.(blockId);
          return;
        }
        const title = document.createElement(marker === "##" ? "h3" : "h4");
        title.append(document.createElement("br"));
        if (line === root) root.replaceChildren(title); else line.replaceWith(title);
        placeCaret(title, false);
        endStep();
        return;
      }
      if (marker !== "1." && marker !== "-" && marker !== "*") return;
      event.preventDefault();
      const list = document.createElement(marker === "1." ? "ol" : "ul");
      const item = document.createElement("li");
      item.append(document.createElement("br"));
      list.append(item);
      if (line === root) root.replaceChildren(list);
      else line.replaceWith(list);
      const range = document.createRange();
      range.setStart(item, 0);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      flush();
      autoList.current = { marker, list, item };
      root.dataset.autolist = "true";
    }}
    onPaste={(event) => {
      event.preventDefault();
      // Formatted text (a web page, Word, Google Docs, another article) keeps its paragraphs,
      // headings, lists, bold and italic; plain text is inserted exactly as it is.
      const formatted = pastedHtmlToMarkdown(event.clipboardData.getData("text/html"));
      const text = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
      if (!formatted && !text) return;
      endStep();
      const root = event.currentTarget;
      // Text written in Markdown (an answer copied from Claude or ChatGPT) becomes headings,
      // lists, tables and bold at once. It is pasted as it is first, as an undo step of its
      // own, so one Ctrl+Z gives back the plain text. Ctrl+Shift+V always pastes plain text.
      if (formatted) insertMarkdown(formatted);
      else if (!plainPaste.current && looksLikeMarkdown(text)) {
        const giveBack = rememberField(root);
        document.execCommand("insertText", false, text);
        endStep();
        giveBack();
        insertMarkdown(markdownToArticleText(text));
      } else document.execCommand("insertText", false, text);
      endStep();
    }} />;
}

function PlainField({ value, className, onChange, placeholder, label, multiline = false, as = "div" }: {
  value: string; className: string; onChange: (value: string) => void; placeholder: string; label: string; multiline?: boolean; as?: "div" | "h1" | "h2" | "h3" | "p";
}) {
  const designer = useDesigner();
  const ref = useRef<HTMLElement>(null);
  const timer = useRef<number | null>(null);
  const pending = useRef<string | null>(null);
  // Reflect changes made elsewhere (the title bar, undo) unless this field is being typed in.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || document.activeElement === element) return;
    if (element.textContent !== value) element.textContent = value;
    element.dataset.empty = value.trim() ? "" : "true";
  }, [value, designer?.resetKey]);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const flush = () => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    if (pending.current !== null) { const next = pending.current; pending.current = null; onChange(next); }
  };
  useTypingSteps(ref, flush);
  const Tag = as;
  if (!designer) return <Tag className={className}>{value}</Tag>;
  const emit = () => {
    const element = ref.current;
    if (!element) return;
    const raw = (multiline ? element.innerText : element.textContent ?? "").replace(/\u00a0/g, " ");
    const text = multiline ? raw : raw.replace(/\s*\n\s*/g, " ");
    element.dataset.empty = text.trim() ? "" : "true";
    pending.current = text;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 140);
  };
  return <Tag ref={ref as never} className={`${className} ap-editable`} contentEditable={"plaintext-only" as unknown as boolean}
    suppressContentEditableWarning role="textbox" aria-label={label} aria-multiline={multiline}
    data-placeholder={placeholder} data-empty={!value.trim() ? "true" : undefined}
    onInput={emit} onBlur={flush}
    onKeyDown={(event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.code === "KeyS" && !event.nativeEvent.isComposing) { flush(); return; }
      // The designer moves on to the next line itself (and never leaves the caret nowhere).
      if (event.defaultPrevented) return;
      if (!multiline && event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
        event.preventDefault();
        ref.current?.blur();
      }
    }} />;
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------
export function ImageFrame({ image, aspect, className = "", blockId, emptyLabel = "Add picture" }: {
  image: ImageRef | null; aspect?: number; className?: string; blockId?: string; emptyLabel?: string;
}) {
  const designer = useDesigner();
  const placeholders = useContext(LayoutPlaceholders);
  const { url, error } = useCatalogueImage(image?.path);
  if (!image) {
    if (!designer || !blockId) {
      return placeholders ? <div className={`ap-frame is-empty ${className}`} style={{ aspectRatio: String(aspect ?? 1.5) }} /> : null;
    }
    return <div className={`ap-frame is-empty ${className}`} style={{ aspectRatio: String(aspect ?? 1.5) }}>
      <button type="button" className="ap-no-print ap-add-image" onClick={(event) => { event.stopPropagation(); designer.requestImage(blockId); }}>
        <ImagePlus size={22} strokeWidth={1.4} /> <span>{emptyLabel}</span>
      </button>
    </div>;
  }
  const geometry = frameGeometry(image, aspect);
  const style: CSSProperties = { aspectRatio: String(geometry.frameAspect) };
  return <div className={`ap-frame ${className}`} style={style} data-fit={image.fit}>
    {url ? <img src={url} alt={image.alt} draggable={false} style={{
      left: `${geometry.left}%`, top: `${geometry.top}%`, width: `${geometry.width}%`, height: `${geometry.height}%`,
    }} /> : <span className="ap-frame-wait ap-no-print">{error || "Loading picture…"}</span>}
  </div>;
}

function Credit({ image, show }: { image: ImageRef | null; show: boolean }) {
  const line = show ? attributionLine(image?.attribution) : "";
  return line ? <span className="ap-credit">{line}</span> : null;
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------
function blockClass(block: Block) {
  const parts = ["ap-block", `ap-${block.type}`];
  if (block.type === "text") parts.push(`cols-${block.columns}`, `align-${block.align}`, block.dropCap && !block.continued ? "has-dropcap" : "", block.continued === true ? "is-continued" : "");
  if (block.type === "heading") parts.push(`is-${block.level}`, `align-${block.align}`);
  if (block.type === "image") parts.push(`size-${block.size}`, `place-${block.placement}`, block.bleed && block.size === "full" ? "is-bleed" : "");
  if (block.type === "image-text") parts.push(`side-${block.side}`, `ratio-${block.ratio}`);
  if (block.type === "quote") parts.push(`style-${block.style}`);
  if (block.type === "divider") parts.push(`style-${block.style}`);
  if (block.type === "cover") parts.push(`style-${block.style}`);
  return parts.filter(Boolean).join(" ");
}

function Opening({ block, article, kicker: pageKicker, titleOnCover, look }: { block: HeadingBlock; article: CatalogueArticle; kicker: string; titleOnCover: boolean; look: SheetLook | null }) {
  const designer = useDesigner();
  const shown = useShown(block.id);
  // A one-page sheet prints a label above the title only when one was written for it.
  const kicker = look ? "" : pageKicker;
  const showKicker = Boolean(block.kicker.trim() || kicker) || shown("kicker");
  if (titleOnCover) {
    // The cover already carries the title, subtitle and author: the text page only
    // keeps the introduction, if there is one, so the title is not printed twice.
    return <>
      {designer ? <div className="ap-opening-note ap-no-print">Title, subtitle and author are on the cover.</div> : null}
      {block.intro.trim() || designer ? <RichField className="ap-standfirst" value={block.intro} label="Introduction" placeholder="Introduction (optional)"
        onChange={(intro) => designer?.patchBlock(block.id, { intro }, "typing")} /> : null}
      {block.intro.trim() ? <div className="ap-opening-rule" aria-hidden="true" /> : null}
    </>;
  }
  return <>
    {showKicker ? (block.kicker.trim() || !kicker || shown("kicker")
      ? <PlainField className="ap-kicker" value={block.kicker} label="Kicker" placeholder={kicker || "Section or series label"}
        onChange={(kickerText) => designer?.patchBlock(block.id, { kicker: kickerText }, "typing")} />
      : <div className="ap-kicker">{kicker}</div>) : null}
    <PlainField as="h1" className="ap-title" value={article.title} label="Article title" placeholder="Title of the article"
      onChange={(title) => designer?.patchArticle({ title }, "typing")} />
    {article.subtitle.trim() || shown("subtitle") ? <PlainField as="p" className="ap-subtitle" value={article.subtitle} label="Subtitle" placeholder="Subtitle (optional)" multiline
      onChange={(subtitle) => designer?.patchArticle({ subtitle }, "typing")} /> : null}
    {article.author.trim() || shown("author") ? <PlainField className="ap-byline" value={article.author} label="Author" placeholder="Author (optional)"
      onChange={(author) => designer?.patchArticle({ author }, "typing")} /> : null}
    {block.intro.trim() || shown("intro") ? <RichField className="ap-standfirst" value={block.intro} label="Introduction" placeholder="Introduction (optional)"
      onChange={(intro) => designer?.patchBlock(block.id, { intro }, "typing")} /> : null}
    <div className="ap-opening-rule" aria-hidden="true" />
  </>;
}

function Cover({ block, article, kicker }: { block: CoverBlock; article: CatalogueArticle; kicker: string }) {
  const designer = useDesigner();
  const placeholders = useContext(LayoutPlaceholders);
  const shown = useShown(block.id);
  const aspect = coverFrameAspect(article.typography_preset, block.style);
  const text = <div className="ap-cover-text">
    {block.kicker.trim() || kicker || shown("kicker") ? (block.kicker.trim() || !kicker || shown("kicker")
      ? <PlainField className="ap-kicker" value={block.kicker} label="Cover label" placeholder={kicker || "Series, subject or edition"}
        onChange={(value) => designer?.patchBlock(block.id, { kicker: value }, "typing")} />
      : <div className="ap-kicker">{kicker}</div>) : null}
    <PlainField as="h1" className="ap-title" value={article.title} label="Article title" placeholder="Title of the article"
      onChange={(title) => designer?.patchArticle({ title }, "typing")} />
    {article.subtitle.trim() || shown("subtitle") ? <PlainField as="p" className="ap-subtitle" value={article.subtitle} label="Subtitle" placeholder="Subtitle (optional)" multiline
      onChange={(subtitle) => designer?.patchArticle({ subtitle }, "typing")} /> : null}
    {article.author.trim() || shown("author") ? <PlainField className="ap-byline" value={article.author} label="Author" placeholder="Author (optional)"
      onChange={(author) => designer?.patchArticle({ author }, "typing")} /> : null}
  </div>;
  if (block.style === "plain") return <div className="ap-cover-plain"><div className="ap-cover-ornament" aria-hidden="true" />{text}<div className="ap-cover-ornament" aria-hidden="true" /></div>;
  return <>
    {block.style === "full-bleed" && (block.image || designer || placeholders) ? <ImageFrame image={block.image} aspect={aspect} className="ap-cover-bleed" blockId={block.id} emptyLabel="Add cover picture" /> : null}
    {text}
    {block.style === "framed" && (block.image || designer || placeholders) ? <div className="ap-cover-figure"><ImageFrame image={block.image} aspect={aspect} className="ap-cover-image" blockId={block.id} emptyLabel="Add cover picture" /></div> : null}
  </>;
}

/** The Heuresis mark, drawn as vectors on screen and in the PDF (see .ap-vector in pdf/export.ts). */
export function PageMark({ className = "" }: { className?: string }) {
  return <span className={`ap-mark ap-vector ${className}`} aria-hidden="true">
    <svg viewBox={HEURESIS_MARK_VIEWBOX} focusable="false"><path className="ap-mark-tile" d={HEURESIS_MARK_TILE} /><path className="ap-mark-glyph" d={HEURESIS_MARK_GLYPH} /></svg>
  </span>;
}

function Details({ block, look }: { block: DetailsBlock; look: SheetLook | null }) {
  const designer = useDesigner();
  const editing = Boolean(designer);
  const update = (index: number, patch: Partial<DetailItem>) =>
    designer?.patchBlock(block.id, { items: block.items.map((item, at) => at === index ? { ...item, ...patch } : item) }, "typing");
  // Reading and PDFs show only the details that have a value.
  const shown = block.items.map((item, index) => ({ item, index })).filter(({ item }) => editing || item.value.trim());
  // Literature: where the lesson comes from at the left, everything else at the right, the logo between them.
  const atLeft = (item: DetailItem) => item.role === "source" || item.role === "level";
  return <div className="ap-details-row">
    {block.mark && look ? <PageMark className="ap-sheet-mark" /> : null}
    <div className="ap-details-items">
      {shown.map(({ item, index }, position) => <span key={index} className="ap-detail" data-role={item.role} data-empty={item.value.trim() ? undefined : "true"}>
        {look === "professional" && position > 1 ? <span className="ap-detail-comma" aria-hidden="true">,</span> : null}
        {look === "literature" && position > 0 && atLeft(item) === atLeft(shown[position - 1].item) ? <span className="ap-detail-dot" aria-hidden="true">·</span> : null}
        {!look && (item.label.trim() || editing) ? <PlainField className="ap-detail-label" value={item.label} label="Detail name" placeholder="Name" onChange={(label) => update(index, { label })} /> : null}
        <PlainField className="ap-detail-value" value={item.value} label={item.label || "Detail"} placeholder={editing ? (look && item.label.trim()) || "—" : ""} onChange={(value) => update(index, { value })} />
      </span>)}
    </div>
    {block.mark && !look ? <PageMark className="ap-details-mark" /> : null}
  </div>;
}

/** Opens the page of an entry in the table of contents; without it (a thumbnail, the PDF) the entries are plain text. */
export const ContentsLinks = createContext<((entry: { key: string; title: string }) => void) | null>(null);

/** What an empty part of a one-page sheet asks for. */
const PART_PLACEHOLDERS: Partial<Record<SheetPart, string>> = {
  lead: "The lesson in two or three sentences…", points: "Key points: “- ”, a bold word, then one sentence…",
  phrase: "An expression in bold; below it the meaning and an example…", later: "Words or notes added later…",
};

function ContentsEntries({ block, article, folioOffset }: { block: ContentsBlock; article: CatalogueArticle; folioOffset: number }) {
  const designer = useDesigner();
  const open = useContext(ContentsLinks);
  const entries = contentsEntries(article.pages, block, folioOffset);
  if (!entries.length) return <p className="ap-toc-empty">{designer ? "Add section headings to populate your contents." : "No sections yet."}</p>;
  return <ol className={`ap-toc-list ${open ? "has-links" : ""}`}>
    {entries.map((entry) => <li key={entry.key} className={entry.level ? "ap-toc-sub" : "ap-toc-main"} data-toc-key={entry.page === null ? undefined : entry.key}
      {...(open && entry.page !== null ? { title: `Go to page ${entry.page}`, onClick: () => open(entry) } : {})}>
      {block.style !== "minimal" ? <span className="ap-toc-number">{entry.level ? "" : block.style === "classical" ? roman(entry.number) : String(entry.number).padStart(2, "0")}</span> : null}
      <span className="ap-toc-name" {...(open && !designer && entry.page !== null ? { role: "link", tabIndex: 0,
        onKeyDown: (event: KeyboardEvent) => { if (event.key === "Enter") { event.preventDefault(); open(entry); } } } : {})}>{entry.title}</span>
      {block.style === "classical" ? <span className="ap-toc-leader" aria-hidden="true" /> : null}
      <span className="ap-toc-page" title={entry.page === null ? "Section not yet placed" : undefined}>{entry.page ?? "—"}</span>
    </li>)}
  </ol>;
}

function BlockBody({ block, article, kicker, titleOnCover, folioOffset, look, part }: { block: Block; article: CatalogueArticle; kicker: string; titleOnCover: boolean; folioOffset: number; look: SheetLook | null; part: SheetPart | null }) {
  const designer = useDesigner();
  const placeholders = useContext(LayoutPlaceholders);
  const shown = useShown(block.id);
  const patch = (value: Partial<Block>) => designer?.patchBlock(block.id, value, "typing");
  switch (block.type) {
    case "contents": {
      return <div className={`ap-toc ap-toc-${block.style}`}>
        <PlainField as="h2" className="ap-toc-title" value={block.title} label="Contents title" placeholder="Contents" onChange={(title) => patch({ title })} />
        <ContentsEntries block={block} article={article} folioOffset={folioOffset} />
      </div>;
    }
    case "cover": return <Cover block={block} article={article} kicker={kicker} />;
    case "heading":
      if (block.level === "opening") return <Opening block={block} article={article} kicker={kicker} titleOnCover={titleOnCover} look={look} />;
      return <>
        {block.kicker.trim() || shown("kicker") ? <PlainField className="ap-kicker" value={block.kicker} label="Section label" placeholder="Label (optional), e.g. I or Part One"
          onChange={(kickerText) => patch({ kicker: kickerText })} /> : null}
        <PlainField as={block.level === "subheading" ? "h3" : "h2"} className="ap-section-title" value={block.text} label={block.level === "subheading" ? "Subheading" : "Heading"} placeholder={block.level === "subheading" ? "Subheading" : "Section heading"} onChange={(text) => patch({ text })} />
        {block.intro.trim() || shown("intro") ? <RichField className="ap-standfirst" value={block.intro} label="Section introduction" placeholder="Introduction (optional)"
          onChange={(intro) => patch({ intro })} /> : null}
      </>;
    case "text":
      return <>
        {block.callout ? <div className="ap-callout-head">
          <span className="ap-callout-symbol" aria-hidden="true">{{ example: "e.g.", rule: "§", comment: "i", correction: "×", tip: "!" }[block.callout]}</span>
          <PlainField className="ap-callout-label" value={block.calloutLabel || CALLOUTS[block.callout]} label="Callout label" placeholder={CALLOUTS[block.callout]} onChange={(label) => patch({ calloutLabel: label.trim() || undefined })} />
        </div> : null}
        <RichField className="ap-text-body" value={block.content} label="Text" placeholder={(part && PART_PLACEHOLDERS[part]) || "Write, or paste text…"} onChange={(content) => patch({ content })}
          toHtml={!look || block.callout ? articleTextHtml : look === "literature" && part === "lead" ? leadHtml : hasWordTable(block.content) ? wordsHtml : articleTextHtml} />
      </>;
    case "image":
      return <figure className="ap-figure">
        <ImageFrame image={block.image} blockId={block.id} aspect={block.image ? undefined : emptyFrameAspect(block.frame)} />
        {block.caption.trim() || (block.showCredit && block.image?.attribution) || (shown("caption") && block.image)
          ? <figcaption className="ap-figcaption">
            {block.caption.trim() || shown("caption") ? <PlainField className="ap-caption-text" value={block.caption} label="Caption" placeholder="Caption (optional)" multiline onChange={(caption) => patch({ caption })} /> : null}
            <Credit image={block.image} show={block.showCredit} />
          </figcaption> : null}
      </figure>;
    case "image-text":
      // Reading an unfilled frame: only the text is shown.
      if (!block.image && !designer && !placeholders) return <RichField className="ap-text-body" value={block.content} label="Text" placeholder="" onChange={() => undefined} />;
      return <div className="ap-image-text-grid">
        <figure className="ap-figure">
          <ImageFrame image={block.image} blockId={block.id} aspect={block.image ? undefined : emptyFrameAspect(block.frame)} />
          {block.caption.trim() || (block.showCredit && block.image?.attribution) || (shown("caption") && block.image)
            ? <figcaption className="ap-figcaption">
              {block.caption.trim() || shown("caption") ? <PlainField className="ap-caption-text" value={block.caption} label="Caption" placeholder="Caption (optional)" multiline onChange={(caption) => patch({ caption })} /> : null}
              <Credit image={block.image} show={block.showCredit} />
            </figcaption> : null}
        </figure>
        <RichField className="ap-text-body" value={block.content} label="Text beside the picture" placeholder="Text beside the picture…" onChange={(content) => patch({ content })} />
      </div>;
    case "quote":
      return <blockquote className="ap-quote-inner">
        <PlainField className="ap-quote-text" value={block.text} label="Quotation" placeholder="Quotation" multiline onChange={(text) => patch({ text })} />
        {block.attribution.trim() || shown("attribution") ? <PlainField className="ap-quote-source" value={block.attribution} label="Attribution" placeholder="Attribution (optional)" onChange={(attribution) => patch({ attribution })} /> : null}
      </blockquote>;
    case "divider":
      // Exactly `lines` lines; at the end of a study document a clipped layer of further lines
      // extends them to the foot of the page without changing the block's size (didactica.css).
      if (block.style === "lines") return <div className="ap-lines" aria-hidden="true" style={{ "--ap-lines": block.lines ?? 6 } as CSSProperties}>
        {Array.from({ length: block.lines ?? 6 }, (_, index) => <span key={index} className="ap-line" />)}
        <span className="ap-lines-more">{Array.from({ length: 40 }, (_, index) => <span key={index} className="ap-line" />)}</span>
      </div>;
      return block.style === "ornament"
        ? <div className="ap-ornament" aria-hidden="true"><span className="ap-orn-rule" /><span className="ap-orn-diamond" /><span className="ap-orn-rule" /></div>
        : <div className="ap-rule" aria-hidden="true" />;
    case "caption":
      return <div className="ap-caption-block">
        <PlainField className="ap-caption-text" value={block.text} label="Caption" placeholder="Caption" multiline onChange={(text) => patch({ text })} />
        {block.source.trim() || shown("source") ? <PlainField className="ap-caption-source" value={block.source} label="Source" placeholder="Source (optional)" onChange={(source) => patch({ source })} /> : null}
      </div>;
    case "details":
      return <Details block={block} look={look} />;
    case "unknown":
      return <p className="ap-unknown ap-no-print">A block from a newer version of Heuresis. It is kept as it is; update Heuresis to see and edit it.</p>;
  }
}

const BlockView = memo(function BlockView({ block, article, kicker, selected, addBelow, titleOnCover, folioOffset, runsOn = false, look = null, placeKey = "" }: {
  block: Block; article: CatalogueArticle; kicker: string; selected: boolean; titleOnCover: boolean; folioOffset: number;
  /** The + of the page stands below this block. */
  addBelow: boolean;
  /** The paragraph continues on the next page: its last line here is set full width. */
  runsOn?: boolean;
  /** One-page sheets: the look, and where it puts this block. */
  look?: SheetLook | null;
  /** The place (BlockPlace) as text, so that a block is drawn again only when its place really changes. */
  placeKey?: string;
}) {
  const place = placeKey ? JSON.parse(placeKey) as BlockPlace : null;
  const designer = useDesigner();
  const placeholders = useContext(LayoutPlaceholders);
  // An empty picture frame is a placeholder for the designer only: never read or printed.
  if (!designer && !placeholders && block.type === "image" && !block.image) return null;
  // A block from a newer version is kept but only noted in the designer.
  if (!designer && block.type === "unknown") return null;
  // An opening after a cover with no introduction prints nothing at all.
  if (place?.hidden && !designer) return null;
  const printsNothing = titleOnCover && block.type === "heading" && block.level === "opening" && !block.intro.trim();
  if (printsNothing && !designer) return null;
  return <section className={`${blockClass(block)}${titleOnCover && block.type === "heading" && block.level === "opening" ? " is-after-cover" : ""}${runsOn ? " runs-on" : ""}${place ? ` ${place.className}` : ""}`} data-block-id={block.id}
    style={place ? { gridRow: place.row, gridColumn: GRID_COLUMNS[place.column], ...(place.count ? { "--dsh-points": place.count } : {}) } as CSSProperties : undefined} data-space={block.spaceBefore ?? undefined}
    title={place?.hidden ? "Printed in the Clear look only" : undefined} data-selected={selected ? "true" : undefined} data-print-empty={printsNothing ? "true" : undefined}
    data-callout={block.type === "text" ? block.callout : undefined}
    onMouseDown={designer ? (event) => { if (!(event.target as HTMLElement).closest(".ap-no-print")) designer.select(block.id); } : undefined}
    onFocusCapture={designer ? () => designer.select(block.id) : undefined}>
    <BlockBody block={block} article={article} kicker={kicker} titleOnCover={titleOnCover} folioOffset={folioOffset} look={look} part={place?.part ?? null} />
    {addBelow && designer?.requestAddBelow && block.type !== "cover" && <button type="button" className="ap-no-print ap-inline-add" aria-label="Add block below current block" title="Add a block here" onMouseDown={(event) => event.preventDefault()} onClick={(event) => { event.stopPropagation(); designer.requestAddBelow?.(block.id, event.currentTarget); }}><Plus size={20} aria-hidden="true" /></button>}
  </section>;
});
const GRID_COLUMNS: Record<BlockPlace["column"], string> = { full: "1 / -1", left: "1", right: "2", aside: "1 / -1" };

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------
export type PageRenderProps = {
  article: CatalogueArticle;
  page: Page;
  pageIndex: number;
  pageCount: number;
  /** Subject or volume shown as the article's label and running header. */
  kicker?: string;
  runningTitle?: string;
  mode: "edit" | "read";
  className?: string;
  /** Visual scale (transform only; the page is always laid out at full A4 size). */
  scale?: number;
  /** Pages before this article in the same document (a volume PDF), so page numbers run on. */
  folioOffset?: number;
};

export const ArticlePageView = memo(function ArticlePageView({ article, page, pageIndex, pageCount, kicker = "", runningTitle, mode, className = "", scale, folioOffset = 0 }: PageRenderProps) {
  const designer = useDesigner();
  const cover = isCoverPage(page);
  // A one-page sheet has its own look: fonts, colours, margins and the place of each part.
  const look = cover ? null : sheetLook(article);
  const plan = look ? planSheet(page.blocks, look, { last: pageIndex >= pageCount - 1 }) : null;
  const showFolio = article.page_numbers && !cover && !(look && pageCount <= 1);
  const showRunning = article.running_header && !cover && pageIndex > 0;
  const coverIndex = article.pages.findIndex(isCoverPage);
  const titleOnCover = coverIndex >= 0 && coverIndex < pageIndex;
  // One + on every page: below the block being worked on, otherwise where the page ends.
  const addBelowId = designer ? page.blocks.find((block) => block.id === designer.selectedId)?.id ?? page.blocks[page.blocks.length - 1]?.id : null;
  const nextFirst = article.pages[pageIndex + 1]?.blocks[0];
  const lastBlock = page.blocks[page.blocks.length - 1];
  const runsOnId = lastBlock?.type === "text" && nextFirst?.type === "text" && nextFirst.continued === true
    && lastBlock.callout === nextFirst.callout && lastBlock.calloutLabel === nextFirst.calloutLabel ? lastBlock.id : null;
  // A study document (Didactica) uses the study-sheet styles in didactica.css.
  const studyDetails = article.pages.flatMap((item) => item.blocks).find((block): block is DetailsBlock => block.type === "details");
  const study = isStudyArticle(article) ? `ap-study${studyDetails?.tone === "mono" ? " ap-study-mono" : ""}${studyDetails?.density ? " ap-study-compact" : ""}${pageIndex >= pageCount - 1 ? " is-last-page" : ""}` : "";
  const typeClasses = look
    ? `ap-sheet ap-look-${look}${studyDetails?.tone === "mono" ? " ap-sheet-mono" : ""}${studyDetails?.density ? " ap-sheet-compact" : ""}${studyDetails?.density === "tight" ? " ap-sheet-tight" : ""}`
    : `ap-type-${article.typography_preset} ap-colour-${article.colour_preset} ${articleIndents(article) ? "has-indent" : ""} ${study}`;
  const margins = look ? lookStyle(look) : pageStyle(article.typography_preset);
  const zoomed = scale && scale !== 1 ? { transform: `scale(${scale})`, transformOrigin: "0 0", "--ap-scale": scale } as CSSProperties : null;
  return <div className={`ap-page ${typeClasses} ${cover ? "is-cover" : ""} ${mode === "edit" ? "is-editing" : "is-reading"} ${className}`}
    style={zoomed ? { ...margins, ...zoomed } : margins}
    data-page-id={page.id} data-page-index={pageIndex}>
    {showRunning ? <div className="ap-running">{runningTitle || articleTitle(article)}</div> : null}
    <div className="ap-content" style={plan ? { gridTemplateRows: plan.open && plan.rows > 1 ? `repeat(${plan.rows - 1}, auto) 1fr` : `repeat(${Math.max(1, plan.rows)}, auto)` } : undefined}>
      {page.blocks.map((block) => {
        const place = plan?.places.get(block.id) ?? null;
        return <BlockView key={block.id} block={block} article={article} kicker={kicker}
          selected={designer?.selectedId === block.id} addBelow={block.id === addBelowId} titleOnCover={titleOnCover} folioOffset={folioOffset} runsOn={block.id === runsOnId}
          look={look} placeKey={place ? JSON.stringify(place) : ""} />;
      })}
    </div>
    {showFolio ? <div className="ap-folio">{folioOffset + pageIndex + 1}</div> : null}
  </div>;
});
