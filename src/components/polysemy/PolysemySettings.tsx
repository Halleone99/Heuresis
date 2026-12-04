import { useEffect } from "react";
import { Check } from "lucide-react";
import {
  POLYSEMY_HOME_LAYOUTS, POLYSEMY_TABLE_STYLES, usePolysemyHomeLayout, usePolysemyTableStyle,
  writePolysemyHomeLayout, writePolysemyTableStyle,
} from "../../lib/polysemy/design";
import "./settings.css";

const SAMPLE: [string, string, string][] = [["die Vermittlung", "посредничество", "mediation"], ["das Abkommen", "соглашение", "agreement"], ["der Gipfel", "саммит", "summit"]];

/** Schematic previews in the current palette: they show arrangement, not a separate colour scheme. */
function LayoutPreview({ id }: { id: string }) {
  if (id === "library") return <span className="pys-preview is-library" aria-hidden="true">{[0, 1, 2, 3].map((n) => <i key={n}><b /><em /><em /></i>)}</span>;
  if (id === "index") return <span className="pys-preview is-index" aria-hidden="true">{[0, 1, 2, 3, 4].map((n) => <i key={n}><b /><em /><s /></i>)}</span>;
  return <span className="pys-preview is-workspace" aria-hidden="true"><span>{[0, 1, 2, 3].map((n) => <i key={n} />)}</span><span>{[0, 1, 2, 3, 4].map((n) => <i key={n} />)}</span></span>;
}

function TablePreview({ id }: { id: string }) {
  return <span className="pys-table" data-table-style={id} aria-hidden="true">
    <span className="pys-row is-head"><em /><i>German</i><i>Russian</i><i>English</i></span>
    {SAMPLE.map((words, index) => <span className="pys-row" key={words[0]}><em>{index + 1}</em>{words.map((word, n) => <b key={word} className={n === 0 ? "is-lead" : undefined}>{word}</b>)}</span>)}
  </span>;
}

/** Settings → Polysemy. Both choices are device preferences and never change the application's palette. */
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
      <p>How the vocabulary table is set. The colours always follow the theme chosen under Appearance.</p>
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
