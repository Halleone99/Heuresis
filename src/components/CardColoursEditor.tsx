import { useState, type ReactNode } from "react";
import { Check, ChevronRight } from "lucide-react";
import "./sort-colour-editor.css";
const KEY = "heuresis.cardColours.v1";
type Token = { key: string; label: string; fallback: string };
const GROUPS: { title: string; items: Token[] }[] = [
  { title:"Importance",items:[{key:"--imp-core",label:"Core",fallback:"#f0b46c"},{key:"--imp-useful",label:"Active",fallback:"#6fd3bf"},{key:"--imp-peripheral",label:"Passive",fallback:"#ab9ef2"}] },
  { title:"Actions",items:[{key:"--act-later",label:"Later",fallback:"#7c8799"},{key:"--act-discard",label:"Discard",fallback:"#ef7b7b"}] },
  { title:"Automatic colouring",items:[{key:"--gram-m",label:"Masculine",fallback:"#86b2ff"},{key:"--gram-f",label:"Feminine",fallback:"#f2907f"},{key:"--gram-n",label:"Neuter",fallback:"#86d49a"},{key:"--gram-stress",label:"Stress",fallback:"#f0b46c"},{key:"--gram-sep",label:"Separable verb",fallback:"#f1c56c"}] },
  { title:"Chinese tones",items:[{key:"--tone-1",label:"First tone",fallback:"#f2907f"},{key:"--tone-2",label:"Second tone",fallback:"#f1c56c"},{key:"--tone-3",label:"Third tone",fallback:"#86d49a"},{key:"--tone-4",label:"Fourth tone",fallback:"#86b2ff"}] },
  { title:"Highlighter",items:[1,2,3,4,5].map((n,i)=>({key:"--hl-mk"+n,label:"Colour "+n,fallback:["#f1c56c","#86d49a","#86b2ff","#f29ac1","#ab9ef2"][i]})) },
];
const ALLOWED = new Set(GROUPS.flatMap(g=>g.items.map(item=>item.key)));
export type CardColourMap = Record<string,string>;
export function readCardColours(): CardColourMap {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || "{}") as Record<string,unknown>;
    return Object.fromEntries(Object.entries(value).filter(([key,v]) => ALLOWED.has(key) && typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v))) as CardColourMap;
  } catch { return {}; }
}
export function applyCardColours(value = readCardColours()) {
  const root = document.documentElement;
  for (const key of ALLOWED) root.style.removeProperty(key);
  for (const [key,color] of Object.entries(value)) if (ALLOWED.has(key)) root.style.setProperty(key,color);
}
const PRESETS = ["#f2907f","#ef7b7b","#f0b46c","#f1c56c","#86d49a","#6fd3bf","#7ccbea","#86b2ff","#ab9ef2","#c9a8e8","#f29ac1","#7c8799"];

/** A small example of where each colour shows up on a card. */
const EXAMPLES: Record<string, ReactNode> = {
  "--gram-m": <b>der Hund</b>,
  "--gram-f": <b>die Katze</b>,
  "--gram-n": <b>das Haus</b>,
  "--gram-stress": <>Ba<b>na</b>ne</>,
  "--gram-sep": <><b>an</b>rufen</>,
  "--tone-1": <b className="cc-zh">mā</b>,
  "--tone-2": <b className="cc-zh">má</b>,
  "--tone-3": <b className="cc-zh">mǎ</b>,
  "--tone-4": <b className="cc-zh">mà</b>,
};
function example(item: Token) {
  if (item.key.startsWith("--imp-") || item.key.startsWith("--act-")) return <span className="cc-tag">{item.label}</span>;
  if (item.key.startsWith("--hl-")) return <mark className="cc-mark">Wort</mark>;
  return <span className="cc-text">{EXAMPLES[item.key]}</span>;
}

export default function CardColoursEditor({ embedded = false }: { embedded?: boolean }) {
  const [colours,setColours] = useState(readCardColours);
  const [open,setOpen] = useState<string | null>(null);
  const [notice,setNotice] = useState("");
  const themeColours = getComputedStyle(document.documentElement);
  const current = (item: Token) => (colours[item.key] || themeColours.getPropertyValue(item.key).trim() || item.fallback).toLowerCase();
  const choose = (key:string,color:string) => {
    color = color.toLowerCase();
    if (!ALLOWED.has(key) || !/^#[0-9a-f]{6}$/.test(color)) return;
    const next = {...colours,[key]:color};
    setColours(next);
    localStorage.setItem(KEY,JSON.stringify(next));
    applyCardColours(next);
    setNotice("");
  };
  const reset = () => {
    localStorage.removeItem(KEY);setColours({});applyCardColours({});setOpen(null);setNotice("Card colours reset.");
  };
  const css = () => ":root {\n"+Object.entries(colours).map(([key,val])=>"  "+key+": "+val+";").join("\n")+"\n}";
  const copy = () => { void navigator.clipboard.writeText(css()).then(()=>setNotice("CSS copied."),()=>setNotice("Could not copy CSS.")); };
  return <section className="card-colours-editor" aria-label="Card colours" onKeyDown={event => { if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(null); } }}>
    <div className="card-colours-heading">
      {embedded ? null : <h3>Card colours</h3>}
      <p>Click a colour to change it. Applies to your cards in every theme.</p>
      <button type="button" className="cc-reset" onClick={reset}>Reset</button>
    </div>
    {GROUPS.map(group => <div key={group.title} className="cc-group">
      <h4>{group.title}</h4>
      <div className="cc-list">{group.items.map(item => {
        const value = current(item);
        const isOpen = open === item.key;
        return <div key={item.key} className={"cc-item" + (isOpen ? " is-open" : "")} style={{ ["--c" as string]: value }}>
          <button type="button" className="cc-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : item.key)}>
            <i className="cc-swatch" aria-hidden="true" />
            <span className="cc-name">{item.label}</span>
            <span className="cc-example" aria-hidden="true">{example(item)}</span>
            <ChevronRight size={15} className="cc-chevron" aria-hidden="true" />
          </button>
          {isOpen ? <div className="cc-picker" role="group" aria-label={item.label + " colour"}>
            <div className="cc-presets">{PRESETS.map(preset => <button key={preset} type="button" aria-label={preset} aria-pressed={value === preset}
              style={{ ["--p" as string]: preset }} onClick={() => choose(item.key, preset)}>{value === preset ? <Check size={14} aria-hidden="true" /> : null}</button>)}</div>
            <label className="cc-custom"><span>Custom</span><code>{value.toUpperCase()}</code>
              <input type="color" value={value} onChange={event => choose(item.key, event.target.value)} /></label>
          </div> : null}
        </div>;
      })}</div>
    </div>)}
    <div className="cc-footer"><button type="button" onClick={copy}>Copy as CSS</button>{notice ? <span role="status">{notice}</span> : null}</div>
  </section>;
}
