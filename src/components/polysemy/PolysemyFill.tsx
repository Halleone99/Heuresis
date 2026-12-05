import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MutableRefObject } from "react";
import { ArrowLeft, ArrowRight, LayoutGrid, Plus, Rows3, Target, Trash2 } from "lucide-react";
import {
  coverageOf, entryLabel, gapsOf, hasWord, languageGlyph, languageLabel, languageNative,
  type PolyCollection, type PolyEntry, type PolyLang,
} from "../../lib/polysemy/model";
import { POLYSEMY_VIEWS, writePolysemyView, type PolysemyView } from "../../lib/polysemy/design";
import { usePolysemy } from "./PolysemyData";
import { gapPlaceholder, toneStyle, Typeset, type TableHandle } from "./PolysemyTable";
import { PolyMenu } from "./parts";

/*
 * The parts the filling styles (Codex, Broadsheet, Atelier) add around a collection: how much of it is
 * written, the next entry with a missing word, and Atelier's cards and one-entry-at-a-time views.
 * Every word is edited through the same editCell as the table, so all views stay in step.
 */

const pad = (value: number) => String(value).padStart(2, "0");
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const listed = (names: string[]) => names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** One word to type into: set type while it rests, the plain text while it is edited. */
function WordField({ entry, lang, placeholder, className = "", onKeyDown }: {
  entry: PolyEntry; lang: PolyLang; placeholder: string; className?: string; onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const poly = usePolysemy();
  const text = entry.words[lang]?.text ?? "";
  const set = text.trim() !== "";
  return <span className={`py-field${set ? "" : " is-empty"} ${className}`} data-lang={lang} style={toneStyle(lang)}>
    {set ? <span className="py-typeset" aria-hidden="true" lang={lang}><Typeset lang={lang} text={text} /></span> : null}
    <input className={`py-field-input${set ? " has-typeset" : ""}`} data-entry={entry.id} data-key={`w:${lang}`} lang={lang}
      value={text} placeholder={placeholder} aria-label={languageLabel(lang)} autoComplete="off" spellCheck={false}
      onChange={(event) => poly.editCell(entry.id, `w:${lang}`, event.target.value)} onKeyDown={onKeyDown} />
  </span>;
}

/** Enter moves to the next word field inside `scope` (Shift+Enter to the previous one). */
function stepFields(event: KeyboardEvent<HTMLInputElement>, scope: Element | null, onEnd?: () => void) {
  if (event.key === "Escape") { event.currentTarget.blur(); return; }
  if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  const fields = Array.from(scope?.querySelectorAll<HTMLInputElement>("input.py-field-input") ?? []);
  const next = fields[fields.indexOf(event.currentTarget) + (event.shiftKey ? -1 : 1)];
  if (next) { next.focus(); next.select(); next.scrollIntoView({ block: "nearest" }); }
  else onEnd?.();
}

// ------------------------------------------------------------------------------ coverage
/** How much of the collection is written, per language, with the way into the gaps. */
export function CoverageBar({ collection, onFill }: { collection: PolyCollection; onFill: () => void }) {
  const poly = usePolysemy();
  const rows = poly.rowsOf(collection.id);
  const languages = useMemo(() => collection.layout.flatMap((item) => "lang" in item ? [item.lang] : []), [collection.layout]);
  const coverage = useMemo(() => coverageOf(rows.map(({ entry }) => entry), languages), [rows, languages]);
  if (!coverage.entries) return null;
  const waiting = languages.filter((lang) => (coverage.per[lang] ?? 0) < coverage.entries).map(languageLabel);
  const open = coverage.entries - coverage.complete;
  return <section className="py-coverage" aria-label="How much is written">
    <div className="py-cov-head">
      <h2 className="py-cov-title">Coverage</h2>
      <span className="py-cov-ring" style={{ "--p": coverage.percent / 100 } as CSSProperties} aria-hidden="true"><b>{coverage.percent}%</b></span>
      <p className="py-cov-copy">
        <strong>{coverage.filled} of {coverage.total} words written</strong>
        <span>{coverage.gaps
          ? `${plural(coverage.gaps, "gap", "gaps")} in ${plural(open, "entry", "entries")}: ${listed(waiting)} ${waiting.length === 1 ? "is" : "are"} waiting.`
          : `Every entry has all ${plural(languages.length, "word", "words")}.`}</span>
      </p>
      <span className="py-cov-percent"><b>{coverage.percent}%</b> written · {coverage.complete} of {plural(coverage.entries, "entry", "entries")} complete</span>
      {coverage.gaps ? <button type="button" className="py-fill" onClick={onFill}>
        <span className="py-fill-label">Fill the gaps</span><span className="py-fill-count">{coverage.gaps}</span><ArrowRight size={15} aria-hidden="true" />
      </button> : null}
    </div>
    <ul className="py-cov-langs">
      {languages.map((lang) => {
        const count = coverage.per[lang] ?? 0;
        const short = coverage.entries - count;
        return <li key={lang} data-lang={lang} style={toneStyle(lang)} className={short ? "is-short" : "is-full"}>
          <i className="py-glyph" aria-hidden="true">{languageGlyph(lang)}</i>
          <span className="py-cov-name">{languageLabel(lang)}</span>
          <span className="py-cov-n"><b>{count}</b>/{coverage.entries}</span>
          <span className="py-cov-chg">{short ? `▼ ${short} to fill` : "▲ complete"}</span>
          <span className="py-cov-track" aria-hidden="true"><i style={{ "--p": coverage.entries ? count / coverage.entries : 0 } as CSSProperties} /></span>
        </li>;
      })}
    </ul>
  </section>;
}

// ------------------------------------------------------------------------------ the next gaps
/** Entries with a missing word, kept in the order they were found while one walks through them. */
function useGapWalk(collection: PolyCollection, languages: PolyLang[]) {
  const poly = usePolysemy();
  const rows = poly.rowsOf(collection.id);
  const entries = useMemo(() => rows.map(({ entry }) => entry), [rows]);
  const pending = useMemo(() => gapsOf(entries, languages).map(({ entry }) => entry.id), [entries, languages]);
  const [walk, setWalk] = useState<string[]>(pending);
  const [at, setAt] = useState(0);
  // A gap that appears later (a new row, a language added) joins the end of the walk.
  useEffect(() => {
    setWalk((current) => {
      const next = [...current.filter((id) => entries.some((entry) => entry.id === id)), ...pending.filter((id) => !current.includes(id))];
      return next.length === current.length && next.every((id, position) => id === current[position]) ? current : next;
    });
  }, [entries, pending]);
  const index = Math.min(at, Math.max(0, walk.length - 1));
  const entry = entries.find((item) => item.id === walk[index]) ?? null;
  const done = (id: string) => !pending.includes(id);
  const nextOpen = (from: number) => {
    for (let step = 1; step <= walk.length; step += 1) {
      const candidate = (from + step) % walk.length;
      if (!done(walk[candidate])) return candidate;
    }
    return -1;
  };
  return { entries, walk, index, entry, pending, done, setAt, nextOpen };
}

/** Broadsheet's box beside the coverage: the next entry with a missing word, ready to type into. */
export function NextToFill({ collection }: { collection: PolyCollection }) {
  const languages = useMemo(() => collection.layout.flatMap((item) => "lang" in item ? [item.lang] : []), [collection.layout]);
  const { entries, walk, index, entry, pending, setAt, nextOpen } = useGapWalk(collection, languages);
  const box = useRef<HTMLDivElement>(null);
  const advance = () => { const next = nextOpen(index); if (next >= 0) setAt(next); };
  const latest = useRef(advance);
  latest.current = advance;
  // When the entry shown is complete, the next one takes its place. Keyed on the entry and its state
  // only, so saving (which re-renders) does not postpone the move.
  const complete = entry ? !pending.includes(entry.id) : false;
  useEffect(() => {
    if (!complete || !pending.length) return;
    const timer = window.setTimeout(() => latest.current(), 650);
    return () => window.clearTimeout(timer);
  }, [complete, entry?.id, pending.length]);
  if (!entries.some((item) => languages.some((lang) => hasWord(item, lang)))) return null;
  const title = entry ? entryLabel(entry, languages) : "";
  const titleLang = entry ? languages.find((lang) => entry.words[lang]?.text.trim() === title) : undefined;
  const missing = entry ? languages.filter((lang) => !hasWord(entry, lang)) : [];
  return <aside className="py-next" aria-label="Next to fill">
    <div className="py-next-head"><h2>Next to fill</h2><span>{pending.length ? `${plural(pending.length, "entry", "entries")} with gaps` : "nothing missing"}</span></div>
    <div className="py-next-body" ref={box}>
      {entry ? <>
        <span className="py-next-kicker">Entry {entries.indexOf(entry) + 1} of {entries.length}</span>
        <strong className="py-next-word" lang={titleLang}>{title}</strong>
        <div className="py-next-lines">
          {languages.filter((lang) => lang !== titleLang).map((lang) => <label key={lang} className="py-next-line" data-lang={lang} style={toneStyle(lang)}>
            <span className="py-next-lab"><i className="py-swatch" aria-hidden="true" />{languageLabel(lang)}</span>
            <WordField entry={entry} lang={lang} placeholder={gapPlaceholder("broadsheet", lang)} onKeyDown={(event) => stepFields(event, box.current)} />
          </label>)}
        </div>
        <div className="py-next-actions">
          <button type="button" className="py-next-skip" disabled={walk.length < 2} onClick={() => latest.current()}>Skip</button>
          {missing.length ? <button type="button" className="py-next-go" onClick={() => box.current?.querySelector<HTMLInputElement>(`input[data-key="w:${missing[0]}"]`)?.focus()}>
            Type {languageLabel(missing[0])}</button> : <span className="py-next-done">Complete ✓</span>}
        </div>
      </> : <p className="py-next-empty">Every meaning here has all its words.</p>}
    </div>
  </aside>;
}

/** Atelier's Focus: one entry with a gap at a time, its missing words open to type. */
export function FocusView({ collection, onDone }: { collection: PolyCollection; onDone: () => void }) {
  const languages = useMemo(() => collection.layout.flatMap((item) => "lang" in item ? [item.lang] : []), [collection.layout]);
  const { entries, walk, index, entry, pending, done, setAt, nextOpen } = useGapWalk(collection, languages);
  const card = useRef<HTMLDivElement>(null);
  const go = useCallback((to: number) => { if (to >= 0 && to < walk.length) setAt(to); }, [setAt, walk.length]);
  const current = walk[index];
  const othersOpen = pending.filter((id) => id !== current).length;
  // Next goes to the following entry that still misses a word; with none left, Finish returns to the cards.
  const forward = () => {
    if (!othersOpen) { onDone(); return; }
    go(nextOpen(index));
  };
  const latest = useRef(forward);
  latest.current = forward;
  // Each entry opens on its first missing word; a finished entry hands over to the next after a moment.
  useEffect(() => {
    const first = card.current?.querySelector<HTMLInputElement>(".py-focus-line .py-field.is-empty input");
    first?.focus({ preventScroll: true });
  }, [entry?.id]);
  const complete = entry ? !pending.includes(entry.id) : false;
  useEffect(() => {
    if (!complete || !othersOpen) return;
    const timer = window.setTimeout(() => latest.current(), 900);
    return () => window.clearTimeout(timer);
  }, [complete, entry?.id, othersOpen]);

  if (!walk.length || !entry) return <div className="py-focus is-finished">
    <strong>Nothing is missing.</strong><span>Every meaning in {collection.title} has all its words.</span>
    <button type="button" className="py-fill" onClick={onDone}>Back to the cards</button>
  </div>;
  const lead = languages[0];
  const here = languages.filter((lang) => !hasWord(entry, lang)).length;
  return <div className={`py-focus${complete ? " is-complete" : ""}`} ref={card}>
    <div className="py-focus-top">
      <span>Entry {entries.indexOf(entry) + 1} of {entries.length}</span>
      <span>{here ? <><b>{plural(here, "word", "words")} to fill here</b> · {plural(pending.length, "entry", "entries")} with gaps</> : "Complete ✓"}</span>
    </div>
    <div className="py-focus-word"><WordField entry={entry} lang={lead} placeholder={`${languageNative(lead)}…`} className="is-head" onKeyDown={(event) => stepFields(event, card.current)} /></div>
    <div className="py-focus-lines">
      {languages.slice(1).map((lang) => <label key={lang} className="py-focus-line" data-lang={lang} style={toneStyle(lang)}>
        <i className="py-glyph" aria-hidden="true">{languageGlyph(lang)}</i>
        <span className="py-focus-name">{languageNative(lang)}<small>{languageLabel(lang)}</small></span>
        <WordField entry={entry} lang={lang} placeholder={`${languageNative(lang)}…`} onKeyDown={(event) => stepFields(event, card.current, complete ? () => latest.current() : undefined)} />
      </label>)}
    </div>
    <div className="py-focus-nav">
      <button type="button" className="py-ghost" disabled={index === 0} onClick={() => go(index - 1)}><ArrowLeft size={14} /> Back</button>
      <span className="py-steps" aria-label={`${walk.filter(done).length} of ${walk.length} entries done`}>
        {walk.map((id, step) => <i key={id} className={step === index ? "is-here" : done(id) ? "is-done" : undefined} />)}
      </span>
      <button type="button" className="py-fill" onClick={() => latest.current()}>{othersOpen ? "Next" : "Finish"} <ArrowRight size={15} /></button>
    </div>
    <p className="py-focus-tip">Type a word and press Enter: the next gap opens by itself.</p>
  </div>;
}

// ------------------------------------------------------------------------------ Atelier's cards
/** Atelier's Cards: one card per meaning, the first language as its headword. */
export function CardsView({ collection, handle, focusFirst, onFocused }: {
  collection: PolyCollection; handle: MutableRefObject<TableHandle | null>; focusFirst?: boolean; onFocused?: () => void;
}) {
  const poly = usePolysemy();
  const rows = poly.rowsOf(collection.id);
  const languages = useMemo(() => collection.layout.flatMap((item) => "lang" in item ? [item.lang] : []), [collection.layout]);
  const grid = useRef<HTMLDivElement>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const live = useRef({ rows, languages, poly });
  live.current = { rows, languages, poly };

  useEffect(() => {
    if (!focusId) return;
    const input = grid.current?.querySelector<HTMLInputElement>(`input[data-entry="${focusId}"]`);
    if (input) { input.focus(); input.scrollIntoView({ block: "center" }); }
    setFocusId(null);
  }, [focusId, rows]);
  const addRow = useCallback(() => {
    const order = live.current.rows;
    setFocusId(live.current.poly.addRow(collection.id, order.length ? order[order.length - 1].entry.id : null));
  }, [collection.id]);
  useEffect(() => {
    handle.current = { addRow, fillNextGap: () => { writePolysemyView("focus"); return true; } };
    return () => { handle.current = null; };
  }, [addRow, handle]);
  useEffect(() => {
    if (!focusFirst) return;
    onFocused?.();
    const first = live.current.rows[0];
    if (first) setFocusId(first.entry.id); else addRow();
  }, [addRow, focusFirst, onFocused]);

  const [lead, ...others] = languages;
  return <div className="py-wcards" ref={grid}>
    {rows.map(({ entry }, index) => {
      const complete = languages.every((lang) => hasWord(entry, lang));
      return <article key={entry.id} className={`py-wcard${complete ? " is-complete" : " is-open"}`} data-row={entry.id}>
        <div className="py-wcard-top">
          <span className="py-wcard-no">{pad(index + 1)}</span>
          <span className="py-wcard-glyphs" aria-label={`${languages.filter((lang) => hasWord(entry, lang)).length} of ${languages.length} words`}>
            {languages.map((lang) => <i key={lang} style={toneStyle(lang)} className={hasWord(entry, lang) ? "is-on" : undefined}>{languageGlyph(lang)}</i>)}
          </span>
          <PolyMenu className="py-wcard-menu" label="Entry actions" tabbable={false} items={() => [
            { label: "Delete entry", icon: <Trash2 size={14} />, danger: true, run: () => poly.deleteRows([entry.id], languages) },
          ]} />
        </div>
        {lead ? <WordField entry={entry} lang={lead} placeholder={gapPlaceholder("atelier", lead)} className="is-head" onKeyDown={(event) => stepFields(event, grid.current)} /> : null}
        {others.map((lang) => <div key={lang} className="py-wcard-line" data-lang={lang} style={toneStyle(lang)}>
          <i className="py-glyph" aria-hidden="true">{languageGlyph(lang)}</i>
          <WordField entry={entry} lang={lang} placeholder={gapPlaceholder("atelier", lang)} onKeyDown={(event) => stepFields(event, grid.current)} />
        </div>)}
      </article>;
    })}
    <button type="button" className="py-wcard-add" onClick={addRow}><Plus size={16} /> New entry</button>
  </div>;
}

/** Atelier's three ways to see a collection. */
export function ViewSwitch({ view }: { view: PolysemyView }) {
  const icons = { cards: <LayoutGrid size={14} />, table: <Rows3 size={14} />, focus: <Target size={14} /> };
  return <div className="py-views" role="group" aria-label="View">
    {POLYSEMY_VIEWS.map((option) => <button key={option.id} type="button" aria-pressed={view === option.id}
      onClick={() => writePolysemyView(option.id)}>{icons[option.id]}{option.label}</button>)}
  </div>;
}
