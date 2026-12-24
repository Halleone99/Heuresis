import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  BookOpen, BookOpenCheck, CheckCircle, Columns2, Heading, ImagePlus, Lightbulb, ListOrdered, MessageSquare, Minus, PenLine, Quote, Rows3, Scale, StickyNote, Table, Tags, Type, X,
} from "lucide-react";
import { BLOCK_KINDS, findBlocks, type AddableBlock, type Versions } from "../../lib/catalogue/adding";
import { PAGE_KINDS, type CompositionId } from "../../lib/catalogue/compositions";

const ICONS: Record<Exclude<AddableBlock, "unknown">, typeof Type> = {
  text: Type, heading: Heading, subheading: Heading, image: ImagePlus, "image-text": Columns2, table: Table, quote: Quote, divider: Minus,
  space: Rows3, lines: PenLine, caption: Type, details: Tags, contents: ListOrdered, cover: BookOpenCheck,
  "callout-example": BookOpen, "callout-rule": Scale, "callout-comment": MessageSquare, "callout-correction": CheckCircle, "callout-tip": Lightbulb,
};
function BlockIcon({ item, size }: { item: { type: AddableBlock; label: string }; size: number }) {
  const Icon = item.label === "Note" || item.type === "unknown" ? StickyNote : ICONS[item.type];
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />;
}

/** Up and down go through the choices of a menu, Home and End to its first and last. */
function walk(event: KeyboardEvent<HTMLElement>) {
  const choices = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button"));
  const at = choices.indexOf(document.activeElement as HTMLElement);
  const next = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: choices.length - 1 }[event.key];
  if (next === undefined || !choices.length) return;
  event.preventDefault();
  choices[(next + choices.length) % choices.length].focus();
}

/**
 * A menu that opens at the button that was pressed. The page behind it stays as it is, so
 * one always sees where the new thing will go.
 */
function AnchoredMenu({ anchor, label, className, onClose, children }: {
  anchor: HTMLElement | null; label: string; className: string; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const before = useRef(document.activeElement);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const put = () => {
      const { offsetWidth: width, offsetHeight: height } = menu;
      const at = anchor?.isConnected ? anchor.getBoundingClientRect() : new DOMRect((window.innerWidth - width) / 2, (window.innerHeight - height) / 2, 0, 0);
      const [right, bottom] = [window.innerWidth - 8, window.innerHeight - 8];
      // Below the button; without room there beside it, and on a narrow screen above it.
      const below = at.bottom + 8 + height <= bottom;
      const beside = !below && at.right + 10 + width <= right;
      const top = below ? at.bottom + 8 : beside ? bottom - height : at.top - 8 - height >= 8 ? at.top - 8 - height : bottom - height;
      setPlace({ left: Math.max(8, Math.min(beside ? at.right + 10 : at.left, right - width)), top: Math.max(8, top) });
    };
    put();
    menu.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    anchor?.setAttribute("aria-expanded", "true");
    window.addEventListener("resize", put);
    return () => { anchor?.removeAttribute("aria-expanded"); window.removeEventListener("resize", put); };
  }, [anchor]);
  /** Nothing was chosen: writing goes on where it was. */
  const leave = () => {
    const previous = before.current;
    onClose();
    if (previous instanceof HTMLElement && previous.isConnected) window.requestAnimationFrame(() => previous.focus({ preventScroll: true }));
  };
  return <div className="ws-dialog-backdrop ct-anchored-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); leave(); } }}>
    <div ref={ref} className={`ct-anchored ${className}`} role="dialog" aria-modal="true" aria-label={label} style={place ?? { opacity: 0 }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); leave(); } else walk(event); }}>
      {children}
    </div>
  </div>;
}

/** Add block: seven plain words. Which kind of note, heading or picture it is, is chosen on the page. */
export function AddBlockMenu({ anchor, onPick, onClose }: { anchor: HTMLElement | null; onPick: (type: AddableBlock) => void; onClose: () => void }) {
  return <AnchoredMenu anchor={anchor} label="Add block" className="ct-add-menu" onClose={onClose}>
    {BLOCK_KINDS.map((item) => <button key={item.type} type="button" onClick={() => onPick(item.type)}><BlockIcon item={item} size={18} /><span>{item.label}</span></button>)}
    <p>Or type <kbd>/</kbd> on an empty line</p>
  </AnchoredMenu>;
}

/** "/" at the start of a line: the same seven, or anything by its name. */
export function FindBlockMenu({ at, onPick, onClose }: { at: { x: number; y: number }; onPick: (type: AddableBlock) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.querySelector(".is-active")?.scrollIntoView({ block: "nearest" }); }, [active, query]);
  const items = findBlocks(query);
  return <div className="ws-dialog-backdrop ct-anchored-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="ct-quick-block" role="dialog" aria-modal="true" aria-label="Quick add block" style={{ left: Math.max(8, Math.min(at.x, window.innerWidth - 250)), top: Math.max(8, Math.min(at.y + 6, window.innerHeight - 350)) }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
        else if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setActive((value) => items.length ? (value + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length : 0); }
        else if (event.key === "Enter" && items[active]) { event.preventDefault(); onPick(items[active].type); }
      }}>
      <input autoFocus aria-label="Find a block" placeholder="Find a block…" value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} />
      <div ref={list} className="ct-quick-block-items">
        {items.map((item, index) => <button key={item.type} type="button" className={index === active ? "is-active" : ""} onMouseEnter={() => setActive(index)} onClick={() => onPick(item.type)}><BlockIcon item={item} size={15} /><span>{item.label}</span></button>)}
        {!items.length ? <span className="ct-quiet">No matching blocks</span> : null}
      </div>
    </div>
  </div>;
}

// ---------------------------------------------------------------------------
// The next page
// ---------------------------------------------------------------------------
const SKETCHES: Record<(typeof PAGE_KINDS)[number]["id"], { picture?: string; lines: string; title?: string }> = {
  text: { lines: "M10 14H50M10 20.5H50M10 27H50M10 33.5H50M10 40H50M10 46.5H50M10 53H50M10 59.5H50M10 66H34" },
  picture: { picture: "M10 11H50V38H10z", lines: "M10 46H28M10 52H28M10 58H28M10 64H28M10 70H22M32 46H50M32 52H50M32 58H50M32 64H50" },
  contents: { title: "M10 14.5H28", lines: "M10 28H40M10 38H36M10 48H42M10 58H33M48 28H50M48 38H50M48 48H50M48 58H50" },
  cover: { picture: "M13 35H47V68H13z", title: "M16 15H44", lines: "M10.5 32.5H49.5V70.5H10.5zM22 23H38" },
};
function PageChoices({ onPick }: { onPick: (layout: CompositionId) => void }) {
  return <>{PAGE_KINDS.map((kind) => {
    const sketch = SKETCHES[kind.id];
    return <button key={kind.id} type="button" onClick={() => onPick(kind.layouts[0].id)}>
      <svg viewBox="0 0 60 84" aria-hidden="true">
        {sketch.picture ? <path className="is-picture" d={sketch.picture} /> : null}
        <path className="is-lines" d={sketch.lines} />
        {sketch.title ? <path className="is-title" d={sketch.title} /> : null}
      </svg>
      <span>{kind.label}</span>
    </button>;
  })}</>;
}
/** The end of an article: the next page, one press away. */
export function NextPage({ width, onPick }: { width: number; onPick: (layout: CompositionId) => void }) {
  return <section className="ct-next-page" aria-label="Next page" style={{ width }}>
    <h2>Next page</h2>
    <div className="ct-page-choices" onKeyDown={walk}><PageChoices onPick={onPick} /></div>
  </section>;
}
/** The same four, at the Add page button of the page list. */
export function AddPageMenu({ anchor, onPick, onClose }: { anchor: HTMLElement | null; onPick: (layout: CompositionId) => void; onClose: () => void }) {
  return <AnchoredMenu anchor={anchor} label="Add page" className="ct-page-choices is-menu" onClose={onClose}><PageChoices onPick={onPick} /></AnchoredMenu>;
}

// ---------------------------------------------------------------------------
// The version of what was just added
// ---------------------------------------------------------------------------
/**
 * A small bar on the page: below the block it belongs to, or at the top of a new page. It lies
 * over the page and takes no room in it, so what is laid out stays exactly as it prints. Where
 * another block follows it stands at the right, so that the beginning of the next line stays free.
 */
export function VersionBar({ versions, blockId, removeLabel, onPick, onRemove }: {
  versions: Versions; blockId?: string; removeLabel: string; onPick: (value: string) => void; onRemove: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  // Drawn again after every change of the article, and measured again whenever the page's text grows or shrinks.
  useLayoutEffect(() => {
    const slot = ref.current?.parentElement;
    const block = blockId ? slot?.querySelector<HTMLElement>(`[data-block-id="${blockId}"]`) : null;
    if (!slot || !block) return;
    const put = () => {
      const page = slot.getBoundingClientRect();
      const own = block.getBoundingClientRect();
      const width = ref.current?.offsetWidth ?? 0;
      const left = (block.nextElementSibling ? own.right - width : own.left) - page.left;
      const next = { left: Math.max(0, Math.min(left, page.width - width)), top: own.bottom - page.top + 18 };
      setPlace((current) => current && Math.abs(current.left - next.left) < 0.5 && Math.abs(current.top - next.top) < 0.5 ? current : next);
    };
    put();
    const observer = new ResizeObserver(put);
    observer.observe(block);
    if (block.parentElement) observer.observe(block.parentElement);
    return () => observer.disconnect();
  });
  const placed = !blockId || place !== null;
  useEffect(() => { if (blockId && placed) ref.current?.scrollIntoView({ block: "nearest" }); }, [blockId, placed]);
  // The caret stays in the text while a version is chosen.
  return <div ref={ref} className={`ct-versions ${blockId ? "" : "is-page"}`} style={blockId ? place ?? { visibility: "hidden" } : undefined} onMouseDown={(event) => event.preventDefault()}>
    <div role="radiogroup" aria-label={`${versions.label} version`}>
      {versions.options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={option.value === versions.value}
        onClick={() => { if (option.value !== versions.value) onPick(option.value); }}>{option.label}</button>)}
    </div>
    <button type="button" className="ct-versions-remove" aria-label={removeLabel} title={removeLabel} onClick={onRemove}><X size={15} aria-hidden="true" /></button>
  </div>;
}
