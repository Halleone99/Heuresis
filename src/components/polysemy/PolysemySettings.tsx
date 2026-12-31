import { useEffect } from "react";
import { ArrowRight, Check, Languages } from "lucide-react";
import {
  isFillingDesign, POLYSEMY_DESIGNS, POLYSEMY_HOME_LAYOUTS, usePolysemyDesign, usePolysemyFillAids, usePolysemyHomeLayout,
  writePolysemyDesign, writePolysemyFillAids, writePolysemyHomeLayout,
} from "../../lib/polysemy/design";
import "./settings.css";

/** The samples are drawn by Polysemy's own stylesheets: load them with this tab, not with the app. */
const loadSampleStyles = () => Promise.all([import("./polysemy.css"), import("./designs.css"), import("./polysemy-styles.css")]);

const SAMPLE: [string, string, string, string][] = [
  ["die Vermittlung", "f, -en", "посредничество", "n"],
  ["das Abkommen", "n, -", "соглашение", "n"],
  ["der Gipfel", "m, -", "саммит", "m"],
];

/** Schematic previews in the current palette: they show arrangement, not a separate colour scheme. */
function LayoutPreview({ id }: { id: string }) {
  if (id === "library") return <span className="pys-preview is-library" aria-hidden="true">{[0, 1, 2, 3].map((n) => <i key={n}><b /><em /><em /></i>)}</span>;
  if (id === "index") return <span className="pys-preview is-index" aria-hidden="true">{[0, 1, 2, 3, 4].map((n) => <i key={n}><b /><em /><s /></i>)}</span>;
  return <span className="pys-preview is-workspace" aria-hidden="true"><span>{[0, 1, 2, 3].map((n) => <i key={n} />)}</span><span>{[0, 1, 2, 3, 4].map((n) => <i key={n} />)}</span></span>;
}

/** A small Polysemy page in the design itself: the same classes and rules as the section, reduced. */
function DesignSample({ id }: { id: string }) {
  return <div className="pys-sample-frame" aria-hidden="true">
    <div className="py-root pys-sample" data-py-design={id}>
      <div className="py-card">
        <div className="py-card-open">
          <span className="py-mark"><Languages size={17} /></span>
          <strong>Diplomacy</strong>
          <span className="py-languages">{[["de", "German"], ["ru", "Russian"], ["en", "English"]].map(([code, name]) =>
            <span key={code} className="py-lang"><span className="py-lang-name">{name}</span><span className="py-lang-code">{code.toUpperCase()}</span></span>)}</span>
          <span className="py-preview"><span lang="de">die Vermittlung</span><span lang="ru">посредничество</span></span>
          <span className="py-card-foot"><span>12 entries</span><ArrowRight size={16} /></span>
        </div>
      </div>
      <div className="py-sheet">
        <table className="py-table">
          <colgroup><col className="py-col-gutter" /><col /><col /></colgroup>
          <thead><tr><th className="py-gutter" /><th className="py-th is-lead"><span>German</span></th><th className="py-th"><span>Russian</span></th></tr></thead>
          <tbody>{SAMPLE.map(([de, deNote, ru, ruNote], index) => <tr key={de} data-row={de} className={index === 1 ? "is-selected" : undefined}>
            <td className="py-gutter"><span className="py-rownum">{index + 1}</span></td>
            <td className="py-cell is-word is-lead"><span className="py-input" lang="de">{de}</span><span className="py-sub">{deNote}</span></td>
            <td className="py-cell is-word"><span className="py-input" lang="ru">{ru}</span><span className="py-sub">{ruNote}</span></td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>
  </div>;
}

/** Settings → Polysemy. Every choice is a device preference. */
/** `hideAids`: Settings → Study has the fill-in aids switch, so Versions shows only the design and the layout. */
export default function PolysemySettings({ hideAids = false }: { hideAids?: boolean } = {}) {
  const layout = usePolysemyHomeLayout();
  const design = usePolysemyDesign();
  const aids = usePolysemyFillAids();
  const always = isFillingDesign(design);
  useEffect(() => { void loadSampleStyles(); }, []);
  return <section className="appearance-settings pys" aria-label="Polysemy preferences">
    <div className="pys-group">
      <h3>Design</h3>
      <p>How Polysemy is set. Three are drawn like the sidebar styles under Appearance and keep your colour theme. Codex, Broadsheet and Atelier are new, to try: Codex and Broadsheet bring paper of their own (darker in dark mode), Atelier keeps your theme with each language's colour.</p>
      <div className="pys-designs" role="group" aria-label="Design">
        {POLYSEMY_DESIGNS.map((option) => <div key={option.id} className="pys-design" data-selected={design === option.id || undefined}>
          <DesignSample id={option.id} />
          <button type="button" aria-pressed={design === option.id} onClick={() => writePolysemyDesign(option.id)}>
            <strong>{option.label}{"trial" in option ? <span className="pys-tag">New</span> : null}{design === option.id ? <Check size={14} aria-hidden="true" /> : null}</strong>
            <span>{option.detail}</span>
          </button>
        </div>)}
      </div>
    </div>
    {hideAids ? null : <div className="pys-group">
      <h3>Fill-in aids <span className="pys-tag">New</span></h3>
      <p>Show how many words each language has, a <em>Fill the gaps</em> button that goes to the next missing word, each empty word named in its language, and articles set lighter than the noun (<em>die</em> Sünde). Codex, Broadsheet and Atelier always show them; switch them on to add them to the other designs.</p>
      <button type="button" className="pys-switch" role="switch" aria-checked={aids || always} disabled={always}
        onClick={() => writePolysemyFillAids(!aids)}>
        <span className="pys-switch-track" aria-hidden="true"><span /></span>
        <span>{always ? `Always on with ${POLYSEMY_DESIGNS.find((option) => option.id === design)?.label}` : aids ? "On in every design" : "Off"}</span>
      </button>
    </div>}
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
  </section>;
}
