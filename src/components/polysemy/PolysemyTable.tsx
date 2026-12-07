import { memo, useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type MutableRefObject, type PointerEvent } from "react";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import { numberedPinyinToMarks } from "../../lib/answerCheck";
import {
  cellOf, collectionLanguages, coverageOf, gapsOf, isBlank, languageColour, languageGlyph, languageLabel, languageNative, layoutId,
  parsePastedRows, readCell, splitArticle, splitSenses,
  type CellKey, type LayoutItem, type PolyCollection, type PolyColumn, type PolyEntry, type PolyLang,
} from "../../lib/polysemy/model";
import { usePolysemyDesign, type PolysemyDesign } from "../../lib/polysemy/design";
import { usePolysemy } from "./PolysemyData";
import { PolyMenu, type PolyMenuItem } from "./parts";

/** One canvas for measuring column text, shared by every table. */
let measureCanvas: CanvasRenderingContext2D | null = null;

/** Lets the collection header start a new row in the table, or go to the next missing word. */
export type TableHandle = { addRow: () => void; fillNextGap: () => boolean };

const longTitle = (text: string | undefined) => (text && text.length > 22 ? text : undefined);

/**
 * A word as it is set while its cell is not being edited (the fill-in aids): the article lighter than
 * the noun, a second sense after ";" in italics. Drawn over the input, which keeps the text itself.
 */
export function Typeset({ lang, text }: { lang: PolyLang; text: string }) {
  const { lead, rest } = splitSenses(text);
  const { article, word, space } = splitArticle(lang, lead);
  return <>
    {article ? <span className="py-art">{article}{space ? " " : ""}</span> : null}
    <span className="py-lead">{word}</span>
    {rest ? <span className="py-alt"><span className="py-sep">; </span>{rest}</span> : null}
  </>;
}

/** The custom property each language's colour is reached through (--lc), for chips and gaps. */
export const toneStyle = (lang: PolyLang) => ({ "--lc": languageColour(lang) }) as CSSProperties;

/** What an empty word says: Broadsheet offers to add it, Atelier shows a "+", the others name the language in itself. */
export function gapPlaceholder(design: PolysemyDesign, lang: PolyLang) {
  if (design === "broadsheet") return `+ Add ${languageLabel(lang)}`;
  if (design === "atelier") return `+ ${languageNative(lang)}`;
  return languageNative(lang);
}

type RowActions = {
  edit: (entryId: string, key: CellKey, value: string) => void;
  select: (entryId: string, range: boolean) => void;
  startDrag: (event: PointerEvent<HTMLSpanElement>, entryId: string) => void;
  menu: (entryId: string) => PolyMenuItem[];
};

function LanguageCell({ entry, lang, lead, edit, typeset }: { entry: PolyEntry; lang: PolyLang; lead: boolean; edit: RowActions["edit"]; typeset: PolysemyDesign | null }) {
  const word = entry.words[lang];
  const label = languageLabel(lang);
  const text = word?.text ?? "";
  const set = Boolean(typeset) && text.trim() !== "";
  // The set word carries .py-input too, so every design pads and sets it exactly like the input beneath.
  return <td className={`py-cell is-word${lead ? " is-lead" : ""}${lang === "zh" || lang === "ja" ? " is-cjk" : ""}`}
    data-lang={typeset ? lang : undefined} style={typeset ? toneStyle(lang) : undefined}>
    {set ? <span className="py-input py-typeset" aria-hidden="true" lang={lang}><Typeset lang={lang} text={text} /></span> : null}
    <input className={`py-input${set ? " has-typeset" : ""}`} data-entry={entry.id} data-key={`w:${lang}`} value={text} lang={lang} aria-label={label}
      placeholder={typeset ? gapPlaceholder(typeset, lang) : undefined}
      aria-keyshortcuts="Shift+Enter" title={longTitle(word?.text)}
      autoComplete="off" spellCheck={false} onChange={(event) => edit(entry.id, `w:${lang}`, event.target.value)} />
    {lang === "zh" ? <input className="py-sub is-reading" data-entry={entry.id} data-key="r:zh" data-sub="1" tabIndex={-1} value={word?.reading ?? ""}
      placeholder="pinyin" aria-label={`${label} pinyin`} autoComplete="off" spellCheck={false}
      onChange={(event) => edit(entry.id, "r:zh", event.target.value)}
      onBlur={(event) => { const marked = numberedPinyinToMarks(event.target.value); if (marked !== event.target.value) edit(entry.id, "r:zh", marked); }} /> : null}
    <input className="py-sub" data-entry={entry.id} data-key={`g:${lang}`} data-sub="1" tabIndex={-1} value={word?.grammar ?? ""}
      placeholder="grammar note" aria-label={`${label} grammar note`} autoComplete="off" spellCheck={false}
      onChange={(event) => edit(entry.id, `g:${lang}`, event.target.value)} />
  </td>;
}

const Row = memo(function Row({ entry, index, layout, sense, columns, selected, actions, typeset }: {
  entry: PolyEntry; index: number; layout: LayoutItem[]; sense: boolean; columns: Map<string, PolyColumn>; selected: boolean; actions: RowActions; typeset: PolysemyDesign | null;
}) {
  const lead = layout.find((item) => "lang" in item);
  return <tr data-row={entry.id} className={selected ? "is-selected" : undefined}>
    <td className="py-gutter">
      <span className="py-handle" aria-hidden="true" onPointerDown={(event) => actions.startDrag(event, entry.id)}>⠿</span>
      <button type="button" className="py-rownum" tabIndex={-1} aria-pressed={selected} aria-label={`Select row ${index + 1}`}
        title="Select. Shift-click selects a range." onClick={(event) => actions.select(entry.id, event.shiftKey)}>{index + 1}</button>
    </td>
    {sense ? <td className="py-cell is-sense">
      <input className="py-input" data-entry={entry.id} data-key="sense" value={entry.sense} placeholder="sense" aria-label="Sense"
        autoComplete="off" onChange={(event) => actions.edit(entry.id, "sense", event.target.value)} />
    </td> : null}
    {layout.map((item) => "lang" in item
      ? <LanguageCell key={layoutId(item)} entry={entry} lang={item.lang} lead={item === lead} edit={actions.edit} typeset={typeset} />
      : <td key={layoutId(item)} className="py-cell is-field">
        <input className="py-input" data-entry={entry.id} data-key={`f:${item.column}`} value={entry.fields[item.column] ?? ""}
          aria-label={columns.get(item.column)?.name ?? "Column"} autoComplete="off" title={longTitle(entry.fields[item.column])}
          onChange={(event) => actions.edit(entry.id, `f:${item.column}`, event.target.value)} />
      </td>)}
    <td className="py-end"><PolyMenu label="Entry actions" items={() => actions.menu(entry.id)} tabbable={false} /></td>
  </tr>;
});

/**
 * The collection's table: one meaning per row, edited in place like a spreadsheet.
 * `typeset` (the fill-in aids, named by the design) sets words while they are not being edited, names
 * each empty word in its own language, and heads each language with how many of its words are written.
 */
export function PolysemyTable({ collection, focusFirst, onFocused, handle, typeset = null }: {
  collection: PolyCollection; focusFirst?: boolean; onFocused?: () => void; handle?: MutableRefObject<TableHandle | null>; typeset?: PolysemyDesign | null;
}) {
  const poly = usePolysemy();
  const rows = poly.rowsOf(collection.id);
  const columns = useMemo(() => new Map(poly.columns.map((column) => [column.id, column])), [poly.columns]);
  const layout = useMemo(() => collection.layout.filter((item) => "lang" in item || columns.has(item.column)), [collection.layout, columns]);
  const sense = collection.show_sense || rows.some((row) => row.entry.sense);
  const keys = useMemo<CellKey[]>(() => [...(sense ? ["sense" as const] : []), ...layout.map(cellOf)], [layout, sense]);
  const languages = useMemo(() => collectionLanguages(collection), [collection]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [focus, setFocus] = useState<{ entryId: string; key: CellKey } | null>(null);
  const table = useRef<HTMLTableElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [sheetWidth, setSheetWidth] = useState(0);
  useEffect(() => {
    const element = sheet.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setSheetWidth(Math.round(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // The table scrolls inside its own frame, both ways, so the column header stays in view even when
  // extra columns scroll sideways. The frame ends just above the window's bottom (and the tablet bar).
  useEffect(() => {
    const element = sheet.current;
    if (!element) return;
    const fit = () => {
      const top = element.getBoundingClientRect().top + window.scrollY;
      const bar = document.querySelector<HTMLElement>(".mobile-workspace-nav");
      const barHeight = bar && getComputedStyle(bar).display !== "none" ? bar.getBoundingClientRect().height : 0;
      element.style.maxHeight = `${Math.max(320, Math.floor(window.innerHeight - top - barHeight - 20))}px`;
    };
    fit();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    const head = element.closest(".py-collection-view")?.querySelector(".py-head");
    if (head) observer?.observe(head);
    window.addEventListener("resize", fit);
    return () => { observer?.disconnect(); window.removeEventListener("resize", fit); };
  }, []);
  // The empty grammar/pinyin line opens in the cell being edited. Closing it on blur would shorten the row
  // between pointer-down and pointer-up, so a click aimed below it (New row, a row number, a row menu) would
  // land on nothing. While a press is in progress the line stays open and closes just after the release.
  useEffect(() => {
    const element = table.current;
    if (!element) return;
    let pressing = false;
    let waiting = new Set<HTMLElement>();
    const cellOf = (node: EventTarget | null) => node instanceof Element ? node.closest<HTMLElement>("td.py-cell") : null;
    const close = (cell: HTMLElement) => { if (!cell.contains(document.activeElement)) cell.removeAttribute("data-editing"); };
    const onFocusIn = (event: FocusEvent) => cellOf(event.target)?.setAttribute("data-editing", "");
    const onFocusOut = (event: FocusEvent) => {
      const cell = cellOf(event.target);
      if (!cell || cell.contains(event.relatedTarget as Node | null)) return;
      if (pressing) waiting.add(cell); else close(cell);
    };
    const onDown = () => { pressing = true; };
    const onUp = () => {
      pressing = false;
      const cells = waiting;
      waiting = new Set();
      if (cells.size) window.setTimeout(() => cells.forEach(close), 250);
    };
    element.addEventListener("focusin", onFocusIn);
    element.addEventListener("focusout", onFocusOut);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onUp, true);
    return () => {
      element.removeEventListener("focusin", onFocusIn);
      element.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onUp, true);
    };
  }, []);
  const anchor = useRef<string | null>(null);
  const live = useRef({ rows, keys, selected, languages, poly });
  live.current = { rows, keys, selected, languages, poly };

  // Runs once per request (not on every edit), so typing straight after Enter is never re-selected.
  useEffect(() => {
    if (!focus) return;
    const input = table.current?.querySelector<HTMLInputElement>(`input[data-entry="${focus.entryId}"][data-key="${focus.key}"]`);
    if (input) { input.focus(); input.select(); input.scrollIntoView({ block: "nearest" }); }
    setFocus(null);
  }, [focus]);

  const addRowAfter = useCallback((afterId: string | null) => {
    const id = live.current.poly.addRow(collection.id, afterId);
    setFocus({ entryId: id, key: live.current.keys[0] });
  }, [collection.id]);
  // The next missing word after the one being edited (or from the top), across the collection's languages.
  const fillNextGap = useCallback(() => {
    const { rows: order, languages: langs } = live.current;
    const gaps = gapsOf(order.map(({ entry }) => entry), langs).flatMap(({ entry, missing }) => missing.map((lang) => ({ entryId: entry.id, lang })));
    if (!gaps.length) return false;
    const active = document.activeElement instanceof HTMLInputElement && table.current?.contains(document.activeElement) ? document.activeElement : null;
    const ids = order.map(({ entry }) => entry.id);
    const from = active ? ids.indexOf(active.dataset.entry ?? "") : -1;
    const fromLang = active?.dataset.key?.startsWith("w:") ? langs.indexOf(active.dataset.key.slice(2) as PolyLang) : -1;
    const after = gaps.find((gap) => { const at = ids.indexOf(gap.entryId); return at > from || (at === from && langs.indexOf(gap.lang) > fromLang); });
    const target = after ?? gaps[0];
    setFocus({ entryId: target.entryId, key: `w:${target.lang}` });
    window.setTimeout(() => {
      const cell = table.current?.querySelector<HTMLInputElement>(`input[data-entry="${target.entryId}"][data-key="w:${target.lang}"]`)?.closest("td");
      if (!cell) return;
      cell.classList.add("is-called");
      window.setTimeout(() => cell.classList.remove("is-called"), 1400);
    }, 30);
    return true;
  }, []);
  useEffect(() => {
    if (!handle) return;
    handle.current = {
      addRow: () => { const order = live.current.rows; addRowAfter(order.length ? order[order.length - 1].entry.id : null); },
      fillNextGap,
    };
    return () => { handle.current = null; };
  }, [addRowAfter, fillNextGap, handle]);

  useEffect(() => {
    if (!focusFirst) return;
    onFocused?.();
    const first = live.current.rows[0];
    if (first) setFocus({ entryId: first.entry.id, key: live.current.keys[0] });
    else addRowAfter(null);
  }, [addRowAfter, focusFirst, onFocused]);

  useEffect(() => {
    if (!selected.size) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !(event.target instanceof HTMLInputElement)) setSelected(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected.size]);

  // ---------------------------------------------------------------- row actions (stable identities)
  const actions = useMemo<RowActions>(() => ({
    edit: (entryId, key, value) => live.current.poly.editCell(entryId, key, value),
    select: (entryId, range) => {
      const next = new Set(live.current.selected);
      const order = live.current.rows.map((row) => row.entry.id);
      if (range && anchor.current && order.includes(anchor.current)) {
        const [a, b] = [order.indexOf(anchor.current), order.indexOf(entryId)].sort((x, y) => x - y);
        order.slice(a, b + 1).forEach((id) => next.add(id));
      } else if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      anchor.current = entryId;
      setSelected(next);
    },
    startDrag: (event, entryId) => {
      const body = table.current?.tBodies[0];
      if (!body || event.button !== 0) return;
      event.preventDefault();
      const handle = event.currentTarget;
      handle.setPointerCapture(event.pointerId);
      const rowsEls = () => Array.from(body.querySelectorAll<HTMLTableRowElement>("tr[data-row]"));
      const dragged = rowsEls().find((row) => row.dataset.row === entryId);
      dragged?.classList.add("is-dragging");
      let target = -1;
      const clear = () => rowsEls().forEach((row) => row.classList.remove("drop-before", "drop-after"));
      const move = (moveEvent: globalThis.PointerEvent) => {
        const others = rowsEls().filter((row) => row !== dragged);
        target = others.filter((row) => { const box = row.getBoundingClientRect(); return box.top + box.height / 2 < moveEvent.clientY; }).length;
        clear();
        if (others[target]) others[target].classList.add("drop-before");
        else others[others.length - 1]?.classList.add("drop-after");
      };
      const end = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", end);
        handle.removeEventListener("pointercancel", end);
        clear();
        dragged?.classList.remove("is-dragging");
        if (target >= 0) live.current.poly.reorderRow(collection.id, entryId, target);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", end);
      handle.addEventListener("pointercancel", end);
    },
    menu: (entryId) => {
      const { selected: chosen, languages: langs, poly } = live.current;
      const ids = chosen.has(entryId) && chosen.size > 1 ? [...chosen] : [entryId];
      const many = ids.length > 1;
      const others = poly.collections.filter((item) => item.id !== collection.id);
      return [
        ...(others.length ? [{ heading: many ? `Move ${ids.length} entries to` : "Move to" }, ...others.map((target) => ({
          label: target.title, icon: <ArrowRight size={14} />,
          run: () => { poly.moveRows(ids, collection.id, target.id); setSelected(new Set()); },
        }))] : []),
        ...(others.length ? ["divider" as const] : []),
        { label: many ? `Delete ${ids.length} entries` : "Delete entry", icon: <Trash2 size={14} />, danger: true,
          run: () => { poly.deleteRows(ids, langs); setSelected(new Set()); } },
      ];
    },
  }), [collection.id]);

  // ---------------------------------------------------------------- keyboard and paste
  function onKeyDown(event: KeyboardEvent<HTMLTableSectionElement>) {
    const input = event.target as HTMLInputElement;
    if (!(input instanceof HTMLInputElement) || !input.dataset.key) return;
    // While an input method is composing (Chinese pinyin, Japanese…), every key belongs to it.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const { rows: order, keys: cells } = live.current;
    const entryId = input.dataset.entry!;
    const rowIndex = order.findIndex((row) => row.entry.id === entryId);
    const main = !input.dataset.sub;
    const lines = Array.from(input.closest("td")?.querySelectorAll<HTMLInputElement>("input") ?? []);
    const line = lines.indexOf(input);
    const cellKey = (lines[0]?.dataset.key ?? input.dataset.key) as CellKey;
    const cellIndex = cells.indexOf(cellKey);
    const toLine = (index: number) => { const target = lines[index]; if (target) { target.focus(); target.select(); } };
    const go = (row: number, cell: number) => {
      const target = order[row];
      if (target) setFocus({ entryId: target.entry.id, key: cells[Math.max(0, Math.min(cell, cells.length - 1))] });
    };
    if (event.key === "Escape") { input.blur(); return; }
    // The row's menu (move, delete) from the keyboard, as in any application.
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      input.closest("tr")?.querySelector<HTMLButtonElement>(".py-end [aria-haspopup]")?.click();
      return;
    }
    // Shift+Enter steps through a word's lines: the word, its pinyin (Chinese), its grammar note.
    if (event.key === "Enter" && event.shiftKey) {
      event.preventDefault();
      if (lines.length > 1) toLine((line + 1) % lines.length);
      return;
    }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      poly.reorderRow(collection.id, entryId, rowIndex + (event.key === "ArrowUp" ? -1 : 1));
      setFocus({ entryId, key: input.dataset.key as CellKey });
      return;
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (rowIndex < order.length - 1) go(rowIndex + 1, 0);
      else if (!isBlank(order[rowIndex].entry)) addRowAfter(entryId);
      return;
    }
    if (!main) {
      if (event.key === "ArrowUp") { event.preventDefault(); toLine(line - 1); }
      else if (event.key === "ArrowDown") { event.preventDefault(); if (line < lines.length - 1) toLine(line + 1); else go(rowIndex + 1, cellIndex); }
      return;
    }
    if (event.key === "ArrowDown") { event.preventDefault(); go(rowIndex + 1, cellIndex); }
    else if (event.key === "ArrowUp") { event.preventDefault(); go(rowIndex - 1, cellIndex); }
    else if (event.key === "ArrowLeft" && input.selectionStart === 0 && input.selectionEnd === 0) {
      event.preventDefault();
      if (cellIndex > 0) go(rowIndex, cellIndex - 1); else go(rowIndex - 1, cells.length - 1);
    } else if (event.key === "ArrowRight" && input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
      event.preventDefault();
      if (cellIndex < cells.length - 1) go(rowIndex, cellIndex + 1); else go(rowIndex + 1, 0);
    }
  }

  function onPaste(event: ClipboardEvent<HTMLTableSectionElement>) {
    const input = event.target as HTMLInputElement;
    if (!(input instanceof HTMLInputElement) || input.dataset.sub || !input.dataset.key) return;
    const text = event.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.trim())) return;
    const pasted = parsePastedRows(text);
    if (!pasted.length) return;
    event.preventDefault();
    const { keys: cells } = live.current;
    const start = cells.indexOf(input.dataset.key as CellKey);
    const lastId = poly.pasteRows(collection.id, input.dataset.entry!, cells.slice(start), pasted);
    setFocus({ entryId: lastId, key: input.dataset.key as CellKey });
  }

  // Each column is at least as wide as its longest entry needs; room left over is shared in the same
  // proportions. When the window is narrower than the columns need, the table scrolls sideways instead
  // of cutting words short. Widths are measured in the fonts the cells actually use (every design sets
  // its words, notes and labels differently), again once the web fonts have arrived; before the first
  // paint they are estimated. Measured when rows are added or columns change, not on every keystroke,
  // so columns never shift while typing.
  const design = usePolysemyDesign();
  const [fontsReady, setFontsReady] = useState(0);
  useEffect(() => {
    const again = () => setFontsReady((count) => count + 1);
    again();
    document.fonts?.addEventListener?.("loadingdone", again);
    return () => document.fonts?.removeEventListener?.("loadingdone", again);
  }, []);
  const needs = useMemo(() => {
    const root = sheet.current;
    const context = root ? (measureCanvas ??= document.createElement("canvas").getContext("2d")) : null;
    const fontOf = (selector: string) => {
      const element = root?.querySelector(selector);
      if (!element || !context) return null;
      const style = getComputedStyle(element);
      return { font: style.font || `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
        spacing: style.letterSpacing === "normal" ? "0px" : style.letterSpacing, upper: style.textTransform === "uppercase" };
    };
    const fonts = {
      word: fontOf(".py-cell.is-word:not(.is-cjk) .py-input"), cjk: fontOf(".py-cell.is-cjk .py-input"),
      field: fontOf(".py-cell.is-field .py-input"), note: fontOf(".py-sub"), label: fontOf(".py-th span"),
    };
    const width = (text: string, font: ReturnType<typeof fontOf>, perLetter: number) => {
      if (!text) return 0;
      if (!font || !context) return text.length * perLetter;
      context.font = font.font;
      if ("letterSpacing" in context) (context as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = font.spacing;
      return context.measureText(font.upper ? text.toUpperCase() : text).width;
    };
    const entries = live.current.rows.map(({ entry }) => entry);
    return layout.map((item) => {
      const lang = "lang" in item;
      const label = lang ? languageLabel(item.lang) : columns.get(item.column)?.name ?? "";
      const cjk = lang && (item.lang === "zh" || item.lang === "ja");
      const textFont = lang ? (cjk ? fonts.cjk ?? fonts.word : fonts.word) : fonts.field;
      let text = 0, note = 0;
      for (const entry of entries) {
        text = Math.max(text, width((lang ? entry.words[item.lang]?.text : entry.fields[item.column]) ?? "", textFont, lang ? (cjk ? 17 : 9.3) : 7.4));
        if (lang) note = Math.max(note, width(entry.words[item.lang]?.grammar ?? "", fonts.note, 6.6), width(entry.words[item.lang]?.reading ?? "", fonts.note, 6.6));
      }
      const need = Math.max(text, note, width(label, fonts.label, 8.6)) + 34;
      return Math.ceil(Math.min(lang ? 360 : 280, Math.max(lang ? 120 : 92, need)));
    });
  }, [layout, rows.length, collection.id, columns, design, fontsReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const coverage = useMemo(() => typeset ? coverageOf(rows.map(({ entry }) => entry), languages) : null, [typeset, rows, languages]);
  const native = typeset === "codex" || typeset === "atelier";
  const fixed = 64 + 46 + (sense ? 170 : 0);
  const minWidth = fixed + needs.reduce((sum, value) => sum + value, 0);
  const spare = Math.max(0, sheetWidth - 2 - minWidth);
  const total = needs.reduce((sum, value) => sum + value, 0) || 1;
  const widths = needs.map((value) => Math.floor(value + spare * value / total));
  return <div ref={sheet} className="py-sheet">
    <table ref={table} className={`py-table${typeset ? " is-typeset" : ""}`} style={{ minWidth }}>
      <colgroup>
        <col className="py-col-gutter" />
        {sense ? <col className="py-col-sense" /> : null}
        {layout.map((item, index) => <col key={layoutId(item)} style={sheetWidth ? { width: widths[index] } : undefined} />)}
        <col className="py-col-end" />
      </colgroup>
      <thead><tr>
        <th className="py-gutter" aria-label="Row" />
        {sense ? <th className="py-th is-sense"><span>Sense</span></th> : null}
        {layout.map((item) => "lang" in item
          ? <th key={layoutId(item)} className={`py-th${item === layout.find((first) => "lang" in first) ? " is-lead" : ""}`}
            data-lang={typeset ? item.lang : undefined} style={typeset ? toneStyle(item.lang) : undefined}>
            {coverage?.entries ? <span className="py-th-set" title={languageLabel(item.lang)}>
              <i className="py-glyph" aria-hidden="true">{languageGlyph(item.lang)}</i>
              <b className="py-th-name">{native ? languageNative(item.lang) : languageLabel(item.lang)}</b>
              <small className={`py-th-count${(coverage.per[item.lang] ?? 0) < coverage.entries ? " is-short" : ""}`}
                aria-label={`${coverage.per[item.lang] ?? 0} of ${coverage.entries} written`}>{coverage.per[item.lang] ?? 0} of {coverage.entries}</small>
            </span> : <span title={languageLabel(item.lang)}>{languageLabel(item.lang)}</span>}
          </th>
          : <th key={layoutId(item)} className="py-th is-field"><span title={columns.get(item.column)?.name}>{columns.get(item.column)?.name}</span></th>)}
        <th className="py-end" aria-label="Actions" />
      </tr></thead>
      <tbody onKeyDown={onKeyDown} onPaste={onPaste}>
        {rows.map(({ entry }, index) => <Row key={entry.id} entry={entry} index={index} layout={layout} sense={sense}
          columns={columns} selected={selected.has(entry.id)} actions={actions} typeset={typeset} />)}
        <tr className="py-add-row"><td className="py-gutter" /><td colSpan={layout.length + (sense ? 1 : 0) + 1}>
          <button type="button" className="py-add" onClick={() => addRowAfter(rows.length ? rows[rows.length - 1].entry.id : null)}><Plus size={14} /> New row</button>
          <span className="py-hint">Enter: next row · Tab: next column · Shift+Enter: grammar note · several rows can be pasted at once</span>
        </td></tr>
      </tbody>
    </table>
  </div>;
}
