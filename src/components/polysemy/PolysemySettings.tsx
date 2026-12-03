import { useEffect } from "react";
import { Check } from "lucide-react";
import { POLYSEMY_DESIGNS, usePolysemyDesign, writePolysemyDesign } from "../../lib/polysemy/design";
import "./designs.css";

const SAMPLE: [string, string, string][] = [["to know", "wissen", "знать"], ["to say", "sagen", "сказать"], ["power", "Macht", "власть"]];

/** Settings → Polysemy: the three designs, each previewed in its own paper, ink and type. */
export default function PolysemySettings() {
  const design = usePolysemyDesign();
  // The previews use the Catalogue's book faces; load them without adding them to the main bundle.
  useEffect(() => { void import("../../lib/catalogue/fonts").then((fonts) => fonts.registerCatalogueFonts()); }, []);
  return <section className="appearance-settings" aria-label="Polysemy preferences">
    <div className="pyd-intro">
      <h3>Polysemy design</h3>
      <p>The paper, type and colour of the Polysemy library and its tables. Independent of the colour theme; saved on this device.</p>
    </div>
    <div className="pyd-options" role="group" aria-label="Polysemy design">
      {POLYSEMY_DESIGNS.map((option) => <button key={option.id} type="button" className="pyd-option" aria-pressed={design === option.id}
        aria-describedby={`pyd-detail-${option.id}`} onClick={() => writePolysemyDesign(option.id)}>
        <span className="pyd-preview" data-py-preview={option.id} aria-hidden="true">
          <span className="pyd-title">Reasoning</span>
          <span className="pyd-table">
            <span className="pyd-row pyd-head"><em /><i>English</i><i>German</i><i>Russian</i></span>
            {SAMPLE.map((words, index) => <span className="pyd-row" key={words[0]}><em>{index + 1}</em>{words.map((word) => <b key={word}>{word}</b>)}</span>)}
          </span>
        </span>
        <strong>{option.label}{design === option.id ? <Check size={14} aria-hidden="true" /> : null}</strong>
        <span className="pyd-detail" id={`pyd-detail-${option.id}`}>{option.detail}</span>
      </button>)}
    </div>
  </section>;
}
