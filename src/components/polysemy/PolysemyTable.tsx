import { memo, useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent } from "react";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import { numberedPinyinToMarks } from "../../lib/answerCheck";
import {
  cellOf, collectionLanguages, isBlank, languageLabel, layoutId, parsePastedRows, readCell,
  type CellKey, type LayoutItem, type PolyCollection, type PolyColumn, type PolyEntry, type PolyLang,
} from "../../lib/polysemy/model";
import { usePolysemy } from "./PolysemyData";
import { PolyMenu, type PolyMenuItem } from "./parts";

type RowActions = {
  edit: (entryId: string, key: CellKey, value: string) => void;
  select: (entryId: string, range: boolean) => void;
  startDrag: (event: PointerEvent<HTMLSpanElement>, entryId: string) => void;
  menu: (entryId: string) => PolyMenuItem[];
};

function LanguageCell({ entry, lang, lead, edit }: { entry: PolyEntry; lang: PolyLang; lead: boolean; edit: RowActions["edit"] }) {
  const word = entry.words[lang];
  const label = languageLabel(lang);
  return <td className={`py-cell is-word${lead ? " is-lead" : ""}${lang === "zh" || lang === "ja" ? " is-cjk" : ""}`}>
    <input className="py-input" data-entry={entry.id} data-key={`w:${lang}`} value={word?.text ?? ""} lang={lang} aria-label={label}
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

const Row = memo(function Row({ entry, index, layout, sense, columns, selected, actions }: {
  entry: PolyEntry; index: number; layout: LayoutItem[]; sense: boolean; columns: Map<string, PolyColumn>; selected: boolean; actions: RowActions;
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
      ? <LanguageCell key={layoutId(item)} entry={entry} lang={item.lang} lead={item === lead} edit={actions.edit} />
      : <td key={layoutId(item)} className="py-cell is-field">
        <input className="py-input" data-entry={entry.id} data-key={`f:${item.column}`} value={entry.fields[item.column] ?? ""}
          aria-label={columns.get(item.column)?.name ?? "Column"} autoComplete="off"
          onChange={(event) => actions.edit(entry.id, `f:${item.column}`, event.target.value)} />
      </td>)}
    <td className="py-end"><PolyMenu label="Entry actions" items={() => actions.menu(entry.id)} tabbable={false} /></td>
  </tr>;
});

/** The collection's table: one meaning per row, edited in place like a spreadsheet. */
export function PolysemyTable({ collection, focusFirst, onFocused }: { collection: PolyCollection; focusFirst?: boolean; onFocused?: () => void }) {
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
    const { rows: order, keys: cells } = live.current;
    const entryId = input.dataset.entry!;
    const rowIndex = order.findIndex((row) => row.entry.id === entryId);
    const main = !input.dataset.sub;
    const cellIndex = main ? cells.indexOf(input.dataset.key as CellKey) : 0;
    const go = (row: number, cell: number) => {
      const target = order[row];
      if (target) setFocus({ entryId: target.entry.id, key: cells[Math.max(0, Math.min(cell, cells.length - 1))] });
    };
    if (event.key === "Escape") { input.blur(); return; }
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
    if (!main) return;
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

  // Words get more room than the person's own (usually shorter) columns.
  const weight = layout.reduce((sum, item) => sum + ("lang" in item ? 1.35 : 1), 0) || 1;
  const fixed = 64 + 46 + (sense ? 170 : 0);
  const minWidth = fixed + layout.reduce((sum, item) => sum + ("lang" in item ? 150 : 110), 0);
  const unit = sheetWidth ? (Math.max(sheetWidth, minWidth) - fixed) / weight : 0;
  return <div ref={sheet} className={`py-sheet ${minWidth > sheetWidth && sheetWidth ? "is-wide" : ""}`}>
    <table ref={table} className="py-table" style={{ minWidth }}>
      <colgroup>
        <col className="py-col-gutter" />
        {sense ? <col className="py-col-sense" /> : null}
        {layout.map((item) => <col key={layoutId(item)} style={unit ? { width: Math.floor(unit * ("lang" in item ? 1.35 : 1)) } : undefined} />)}
        <col className="py-col-end" />
      </colgroup>
      <thead><tr>
        <th className="py-gutter" aria-label="Row" />
        {sense ? <th className="py-th is-sense"><span>Sense</span></th> : null}
        {layout.map((item) => "lang" in item
          ? <th key={layoutId(item)} className={`py-th${item === layout.find((first) => "lang" in first) ? " is-lead" : ""}`}><span title={languageLabel(item.lang)}>{languageLabel(item.lang)}</span></th>
          : <th key={layoutId(item)} className="py-th is-field"><span title={columns.get(item.column)?.name}>{columns.get(item.column)?.name}</span></th>)}
        <th className="py-end" aria-label="Actions" />
      </tr></thead>
      <tbody onKeyDown={onKeyDown} onPaste={onPaste}>
        {rows.map(({ entry }, index) => <Row key={entry.id} entry={entry} index={index} layout={layout} sense={sense}
          columns={columns} selected={selected.has(entry.id)} actions={actions} />)}
        <tr className="py-add-row"><td className="py-gutter" /><td colSpan={layout.length + (sense ? 1 : 0) + 1}>
          <button type="button" className="py-add" onClick={() => addRowAfter(rows.length ? rows[rows.length - 1].entry.id : null)}><Plus size={14} /> New row</button>
          <span className="py-hint">Enter for the next row · Tab to move across · paste several rows at once</span>
        </td></tr>
      </tbody>
    </table>
  </div>;
}
