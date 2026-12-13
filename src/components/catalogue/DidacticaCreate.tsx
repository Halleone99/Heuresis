import { useMemo, useState } from "react";
import { ArrowLeft, BookmarkPlus, Check, ClipboardCopy, FileText, Sparkles } from "lucide-react";
import { formatDate, Field } from "./parts";
import { useCatalogue } from "./CatalogueData";
import { catalogueError } from "../../lib/catalogue/store";
import type { CatalogueArticle } from "../../lib/catalogue/model";
import { parseDidactica, looksStructured } from "../../lib/didactica/format";
import {
  EMPTY_DETAILS, assistantPrompt, buildDidacticaArticle, isDidacticaArticle, templateFromArticle, templateOf,
  type LessonDetails, type TemplateChoice,
} from "../../lib/didactica/build";
import { DIDACTICA_TEMPLATES, DOCUMENT_COLLECTION, TEMPLATE_COLLECTION, templateById } from "../../lib/didactica/templates";
import { flowOverflow } from "./stage";
import "./didactica.css";

/**
 * One page is the preferred format: when the document would need a second page, try the
 * Compact setting and keep it only if everything then fits on one page.
 */
async function preferOnePage(article: CatalogueArticle): Promise<{ article: CatalogueArticle; compacted: boolean }> {
  const normal = await flowOverflow(article).catch(() => null);
  const pages = normal?.changed ? normal.pages : article.pages;
  const hasDetails = article.pages.some((page) => page.blocks.some((block) => block.type === "details"));
  if (pages.length <= 1 || !hasDetails) return { article: { ...article, pages }, compacted: false };
  const compactArticle: CatalogueArticle = { ...article, pages: article.pages.map((page) => ({ ...page, blocks: page.blocks.map((block) => (block.type === "details" ? { ...block, density: "compact" as const } : block)) })) };
  const compact = await flowOverflow(compactArticle).catch(() => null);
  if (compact && (compact.changed ? compact.pages : compactArticle.pages).length === 1) return { article: { ...compactArticle, pages: compact.changed ? compact.pages : compactArticle.pages }, compacted: true };
  return { article: { ...article, pages }, compacted: false };
}

type Mode = "empty" | "paste";
const NEW_COLLECTION = "__didactica";
const LAST_TEMPLATE = "heuresis.didactica.template.v1";

function rememberedTemplate(userId: string) {
  try { return localStorage.getItem(`${LAST_TEMPLATE}:${userId}`) ?? DIDACTICA_TEMPLATES[0].id; } catch { return DIDACTICA_TEMPLATES[0].id; }
}

/**
 * Didactica, step 2 of "New article": choose a template, give the lesson details and,
 * optionally, paste content prepared by an assistant. The result is an ordinary
 * Catalogue draft, opened in the designer.
 */
export function DidacticaCreate({ onBack, onCreate, defaultSubjectId }: {
  onBack: () => void;
  onCreate: (article: CatalogueArticle, notices: string[]) => Promise<void>;
  defaultSubjectId: string | null;
}) {
  const catalogue = useCatalogue();
  const subjects = catalogue.snapshot.subjects;
  const templateCollection = subjects.find((subject) => subject.name === TEMPLATE_COLLECTION) ?? null;
  const saved = useMemo(() => templateCollection
    ? catalogue.snapshot.articles.filter((article) => article.subject_id === templateCollection.id && isDidacticaArticle(article))
      .sort((a, b) => a.title.localeCompare(b.title)) : [], [catalogue.snapshot.articles, templateCollection]);
  const [choiceId, setChoiceId] = useState(() => rememberedTemplate(catalogue.userId));
  const choice: TemplateChoice | null = useMemo(() => {
    if (choiceId.startsWith("saved:")) {
      const article = saved.find((row) => row.id === choiceId.slice(6));
      return article ? { kind: "saved", article } : null;
    }
    const template = templateById(choiceId);
    return template ? { kind: "builtin", template } : null;
  }, [choiceId, saved]);
  const effective: TemplateChoice = choice ?? { kind: "builtin", template: DIDACTICA_TEMPLATES[0] };
  const template = templateOf(effective);
  // What was typed wins; otherwise what the pasted content says; otherwise the defaults.
  const [details, setDetails] = useState<LessonDetails>(EMPTY_DETAILS);
  const [touched, setTouched] = useState<ReadonlySet<keyof LessonDetails>>(() => new Set());
  const [mode, setMode] = useState<Mode>("empty");
  const [pasted, setPasted] = useState("");
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const documentCollection = subjects.find((subject) => subject.name === DOCUMENT_COLLECTION) ?? null;
  const [collection, setCollection] = useState<string>(() => defaultSubjectId ?? documentCollection?.id ?? NEW_COLLECTION);

  const parsed = useMemo(() => (mode === "paste" && pasted.trim() ? parseDidactica(pasted) : null), [mode, pasted]);
  const defaults: Partial<LessonDetails> = { date: formatDate(new Date().toISOString().slice(0, 10)), source: template.defaultSource };
  const shown = Object.fromEntries((Object.keys(EMPTY_DETAILS) as Array<keyof LessonDetails>).map((key) => [key,
    touched.has(key) ? details[key] : parsed?.meta[key] || defaults[key] || ""])) as LessonDetails;
  const typed = Object.fromEntries((Object.keys(EMPTY_DETAILS) as Array<keyof LessonDetails>).map((key) => [key, touched.has(key) ? details[key] : ""])) as LessonDetails;
  const prompt = assistantPrompt(template, typed);
  const set = (key: keyof LessonDetails) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setTouched((current) => new Set(current).add(key));
    setDetails((current) => ({ ...current, [key]: event.target.value }));
  };
  const pick = (id: string) => {
    setChoiceId(id);
    try { localStorage.setItem(`${LAST_TEMPLATE}:${catalogue.userId}`, id); } catch { /* optional */ }
  };

  async function copyPrompt() {
    try { await navigator.clipboard.writeText(prompt); setCopied(true); window.setTimeout(() => setCopied(false), 2400); }
    catch { setShowPrompt(true); }
  }

  async function create() {
    setError("");
    if (mode === "paste" && (!parsed || !looksStructured(parsed))) {
      setError("No sections were recognised in the pasted text. Each section should start with “## ” followed by its heading, as in the prompt.");
      return;
    }
    setWorking(true);
    try {
      let subjectId: string | null = collection || null;
      if (collection === NEW_COLLECTION) subjectId = (documentCollection ?? await catalogue.addSubject(DOCUMENT_COLLECTION)).id;
      const { article, notices } = buildDidacticaArticle({
        userId: catalogue.userId, choice: effective, details: shown, content: mode === "paste" ? parsed : null,
        placement: { subject_id: subjectId },
      });
      const fitted = await preferOnePage(article);
      if (fitted.compacted) notices.push("Set in Compact spacing so that it fits on one page. To switch it off, select the details line and press Compact.");
      const intro = mode === "paste"
        ? "Made from your prepared content. Notes in a grey “Added” box are not from the lesson source: check or remove them."
        : "An empty lesson document: click any section to write. Every block can be edited, moved or removed.";
      await onCreate(fitted.article, [intro, ...notices]);
    } catch (cause) {
      setError(catalogueError(cause));
    } finally {
      setWorking(false);
    }
  }

  const recognised = parsed ? [
    parsed.meta.title ? "title" : "", parsed.meta.level ? "level" : "", parsed.meta.date ? "date" : "",
  ].filter(Boolean) : [];
  const languages = ["German", "Chinese"] as const;

  return <div className="dd-create">
    <div className="dd-head">
      <button type="button" className="ws-icon-button" aria-label="Back to the choices" onClick={onBack}><ArrowLeft size={16} /></button>
      <p className="ct-quiet">A structured lesson document from a template. It opens in the Catalogue editor, where every part stays editable.</p>
    </div>

    <section className="dd-step" aria-labelledby="dd-template">
      <h3 id="dd-template">Template</h3>
      <div className="dd-templates">
        {languages.map((language) => <div key={language} className="dd-template-group">
          <span className="dd-group-label">{language}</span>
          {DIDACTICA_TEMPLATES.filter((item) => item.language === language).map((item) => <button key={item.id} type="button" role="radio"
            aria-checked={choiceId === item.id} className={`dd-template ${choiceId === item.id ? "is-on" : ""}`} onClick={() => pick(item.id)}>
            <strong>{item.name}</strong><span>{item.description}</span>
          </button>)}
        </div>)}
        {saved.length ? <div className="dd-template-group dd-saved">
          <span className="dd-group-label">Your templates</span>
          {saved.map((article) => <button key={article.id} type="button" role="radio" aria-checked={choiceId === `saved:${article.id}`}
            className={`dd-template ${choiceId === `saved:${article.id}` ? "is-on" : ""}`} onClick={() => pick(`saved:${article.id}`)}>
            <strong>{article.title || "My template"}</strong><span>{templateOf({ kind: "saved", article }).sections.map((section) => section.heading).join(" · ")}</span>
          </button>)}
        </div> : null}
      </div>
    </section>

    <section className="dd-step" aria-labelledby="dd-lesson">
      <h3 id="dd-lesson">Lesson</h3>
      <div className="dd-fields">
        <Field label="Original lesson title"><input value={shown.title} maxLength={200} onChange={set("title")} placeholder={mode === "paste" ? "Taken from the pasted content if empty" : "e.g. Über Umweltschutz sprechen"} /></Field>
        <Field label="Translation (optional)"><input value={shown.subtitle} maxLength={300} onChange={set("subtitle")} placeholder="Shown under the title" /></Field>
        <div className="dd-fields-row">
          <Field label="Level"><input value={shown.level} maxLength={60} onChange={set("level")} placeholder={template.language === "Chinese" ? "HSK 3" : "B1.2"} /></Field>
          <Field label="Date"><input value={shown.date} maxLength={60} onChange={set("date")} /></Field>
          <Field label="Source"><input value={shown.source} maxLength={120} onChange={set("source")} placeholder={template.language === "Chinese" ? "Teacher, textbook…" : "Lingoda"} /></Field>
          <Field label="Reference"><input value={shown.reference} maxLength={120} onChange={set("reference")} placeholder="e.g. Lektion 14" /></Field>
        </div>
      </div>
    </section>

    <section className="dd-step" aria-labelledby="dd-content">
      <h3 id="dd-content">Content</h3>
      <div className="dd-modes" role="radiogroup" aria-label="How to fill the document">
        <button type="button" role="radio" aria-checked={mode === "empty"} className={`dd-mode ${mode === "empty" ? "is-on" : ""}`} onClick={() => setMode("empty")}>
          <FileText size={18} strokeWidth={1.5} /><strong>Start from the template</strong><span>Empty sections and tables, ready to fill in or print.</span>
        </button>
        <button type="button" role="radio" aria-checked={mode === "paste"} className={`dd-mode ${mode === "paste" ? "is-on" : ""}`} onClick={() => setMode("paste")}>
          <Sparkles size={18} strokeWidth={1.5} /><strong>Paste prepared content</strong><span>From Claude, ChatGPT or your own notes, organised by the template.</span>
        </button>
      </div>
      {mode === "paste" ? <div className="dd-paste">
        <ol className="dd-howto">
          <li><button type="button" className="ws-button is-small" onClick={() => void copyPrompt()}>{copied ? <><Check size={14} /> Copied</> : <><ClipboardCopy size={14} /> Copy the prompt</>}</button>
            <button type="button" className="ws-button is-small is-quiet" aria-expanded={showPrompt} onClick={() => setShowPrompt((value) => !value)}>{showPrompt ? "Hide" : "View"}</button></li>
          <li>Give it to Claude or ChatGPT with your lesson PDF or text.</li>
          <li>Paste the answer here.</li>
        </ol>
        {showPrompt ? <textarea className="dd-prompt" readOnly value={prompt} rows={10} aria-label="Prompt for an assistant" onFocus={(event) => event.currentTarget.select()} /> : null}
        <textarea className="dd-input" value={pasted} onChange={(event) => setPasted(event.target.value)} rows={9} spellCheck={false}
          aria-label="Prepared content" placeholder={"---\ntitle: …\nlevel: …\n---\n\n## " + template.sections[0]?.heading + "\n…"} />
        {parsed ? <p className={`dd-recognised ${looksStructured(parsed) ? "" : "is-problem"}`} role="status">
          {looksStructured(parsed)
            ? <>Recognised {recognised.length ? `${recognised.join(", ")} and ` : ""}{parsed.sections.length} {parsed.sections.length === 1 ? "section" : "sections"}{parsed.sections.length ? `: ${parsed.sections.map((section) => section.heading).join(" · ")}` : ""}.
              {parsed.sections.some((section) => section.parts.some((part) => part.added)) ? " Additions marked “[!added]” will be kept apart and labelled." : ""}</>
            : "No sections recognised yet. Each section starts with “## ” and its heading."}
        </p> : null}
      </div> : null}
    </section>

    <div className="dd-foot">
      <Field label="Collection">
        <select value={collection} onChange={(event) => setCollection(event.target.value)}>
          {!documentCollection ? <option value={NEW_COLLECTION}>{DOCUMENT_COLLECTION} (new)</option> : null}
          {subjects.filter((subject) => subject.name !== TEMPLATE_COLLECTION).map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
          <option value="">None for now</option>
        </select>
      </Field>
      <button type="button" className="ws-button is-primary dd-create-button" disabled={working} onClick={() => void create()}>Create document</button>
    </div>
    {error ? <p className="ct-error" role="alert">{error}</p> : null}
  </div>;
}

/** "Save as template" in the designer's Details panel, for Didactica documents. */
export function SaveTemplateButton({ article }: { article: CatalogueArticle }) {
  const catalogue = useCatalogue();
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const [error, setError] = useState("");
  if (!isDidacticaArticle(article)) return null;
  const collection = catalogue.snapshot.subjects.find((subject) => subject.name === TEMPLATE_COLLECTION) ?? null;
  if (collection && article.subject_id === collection.id) return <p className="ct-quiet dd-template-note">This document is one of your Didactica templates. Its structure and look are used for new documents.</p>;
  async function save() {
    setState("saving"); setError("");
    try {
      const target = collection ?? await catalogue.addSubject(TEMPLATE_COLLECTION);
      await catalogue.addArticle(templateFromArticle(article, catalogue.userId, target.id));
      setState("done");
    } catch (cause) { setState("idle"); setError(catalogueError(cause)); }
  }
  return <div className="dd-save-template">
    <button type="button" className="ws-button is-small" disabled={state === "saving"} onClick={() => void save()}>
      {state === "done" ? <><Check size={14} /> Saved as a template</> : <><BookmarkPlus size={14} /> Save as Didactica template</>}
    </button>
    <p className="ct-quiet">{state === "done" ? `Find it under “Your templates” when creating a document, or edit it in the “${TEMPLATE_COLLECTION}” collection.`
      : "Keeps this document's sections, tables, writing space and look, without the lesson's words."}</p>
    {error ? <p className="ct-error" role="alert">{error}</p> : null}
  </div>;
}
