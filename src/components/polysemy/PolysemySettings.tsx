import { useEffect } from "react";
import { Check } from "lucide-react";
import {
  isFillingStyle, POLYSEMY_HOME_LAYOUTS, POLYSEMY_TABLE_STYLES, usePolysemyHomeLayout, usePolysemyTableStyle,
  writePolysemyHomeLayout, writePolysemyTableStyle,
} from "../../lib/polysemy/design";
import "./settings.css";
import "./polysemy-styles.css";

const SAMPLE: [string, string, string][] = [["die Vermittlung", "посредничество", "mediation"], ["das Abkommen", "соглашение", "agreement"], ["der Gipfel", "саммит", "summit"]];

/** Schematic previews in the current palette: they show arrangement, not a separate colour scheme. */
function LayoutPreview({ id }: { id: string }) {
  if (id === "library") return <span className="pys-preview is-library" aria-hidden="true">{[0, 1, 2, 3].map((n) => <i key={n}><b /><em /><em /></i>)}</span>;
  if (id === "index") return <span className="pys-preview is-index" aria-hidden="true">{[0, 1, 2, 3, 4].map((n) => <i key={n}><b /><em /><s /></i>)}</span>;
  return <span className="pys-preview is-workspace" aria-hidden="true"><span>{[0, 1, 2, 3].map((n) => <i key={n} />)}</span><span>{[0, 1, 2, 3, 4].map((n) => <i key={n} />)}</span></span>;
}

const ARTICLE = /^(der|die|das) /;

function TablePreview({ id }: { id: string }) {
  const filling = isFillingStyle(id);
  return <span className="pys-table" data-table-style={id} aria-hidden="true">
    <span className="pys-row is-head"><em /><i>{filling ? "Deutsch" : "German"}</i><i>{filling ? "Русский" : "Russian"}</i><i>English</i></span>
    {SAMPLE.map((words, index) => <span className="pys-row" key={words[0]}><em>{index + 1}</em>{words.map((word, n) => {
      // The filling styles set the article lighter and show a missing word as a gap to fill.
      if (filling && index === 2 && n === 2) return <b key={word} className="is-gap">{id === "broadsheet" ? "+ Add English" : id === "atelier" ? "+ English" : "English"}</b>;
      const article = filling ? ARTICLE.exec(word)?.[0] : undefined;
      return <b key={word} className={n === 0 ? "is-lead" : undefined}>{article ? <><small>{article}</small>{word.slice(article.length)}</> : word}</b>;
    })}</span>)}
  </span>;
}

/** Settings → Polysemy. Device preferences; they never change the application's palette outside Polysemy. */
export default function PolysemySettings() {
  const layout = usePolysemyHomeLayout();
  const style = usePolysemyTableStyle();
  // The Manuscript sample uses the Catalogue's Garamond; load it without adding it to the main bundle.
  useEffect(() => { void import("../../lib/catalogue/fonts").then((fonts) => fonts.registerCatalogueFonts()); }, []);
  return <section className="appearance-settings pys" aria-label="Polysemy preferences">
    <div className="pys-group">
      <h3>Collections page <span className="pys-tag">For review</span></h3>
      <p>Three ways to lay out the collections. One will be kept once the direction is chosen.</p>
      <div className="pys-options" role="group" aria-label="Collections page">
        {POLYSEMY_HOME_LAYOUTS.map((option) => <button key={option.id} type="button" className="pys-option" aria-pressed={layout === option.id}
          onClick={() => writePolysemyHomeLayout(option.id)}>
          <LayoutPreview id={option.id} />
          <strong>{option.label}{layout === option.id ? <Check size={14} aria-hidden="true" /> : null}</strong>
          <span>{option.detail}</span>
        </button>)}
      </div>
    </div>
    <div className="pys-group">
      <h3>Table style</h3>
      <p>How a collection is set. Standard, Manuscript and Lexicon keep the theme's colours. Codex and Broadsheet lay Polysemy on paper of their own (darker with a dark theme); Atelier keeps the theme and adds each language's colour. These three also show how much of a collection is written and lead you to the missing words.</p>
      <div className="pys-options" role="group" aria-label="Table style">
        {POLYSEMY_TABLE_STYLES.map((option) => <button key={option.id} type="button" className="pys-option" aria-pressed={style === option.id}
          onClick={() => writePolysemyTableStyle(option.id)}>
          <TablePreview id={option.id} />
          <strong>{option.label}{style === option.id ? <Check size={14} aria-hidden="true" /> : null}</strong>
          <span>{option.detail}</span>
        </button>)}
      </div>
    </div>
  </section>;
}
