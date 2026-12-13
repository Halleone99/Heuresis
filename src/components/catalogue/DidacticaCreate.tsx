import { useEffect, useMemo, useRef, useState } from "react";
import { BookmarkPlus, Check, ChevronDown, ClipboardCopy, ClipboardPaste } from "lucide-react";
import { formatDate, Field } from "./parts";
import { useCatalogue } from "./CatalogueData";
import { catalogueError } from "../../lib/catalogue/store";
import type { CatalogueArticle } from "../../lib/catalogue/model";
import { parseDidactica, looksStructured, type ParsedDidactica } from "../../lib/didactica/format";
import {
  EMPTY_DETAILS, assistantPrompt, buildDidacticaArticle, isDidacticaArticle, templateFromArticle, templateOf,
  type LessonDetails, type TemplateChoice,
} from "../../lib/didactica/build";
import { DIDACTICA_TEMPLATES, DOCUMENT_COLLECTION, TEMPLATE_COLLECTION, templateById, type DidacticaTemplate } from "../../lib/didactica/templates";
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

const NEW_COLLECTION = "__didactica";
const LAST_TEMPLATE = "heuresis.didactica.template.v1";
const LAST_COLLECTION = "heuresis.didactica.collection.v1";

function readPreference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writePreference(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* optional */ }
}

const LANGUAGES = ["German", "Chinese"] as const;
const PURPOSES = [
  { value: "preparation", label: "Preparation" },
  { value: "synthesis", label: "Synthesis" },
] as const;

export function DidacticaCreate({ onCreate, defaultSubjectId }: {
  onCreate: (article: CatalogueArticle, notices: string[]) => Promise<void>;
  defaultSubjectId: string | null;
}) {
  const catalogue = useCatalogue();
  const { userId } = catalogue;
  const subjects = catalogue.snapshot.subjects;
  const templateCollection = subjects.find((subject) => subject.name === TEMPLATE_COLLECTION);
  const saved = useMemo(() => templateCollection
    ? catalogue.snapshot.articles.filter((article) => article.subject_id === templateCollection.id && isDidacticaArticle(article))
      .sort((a, b) => a.title.localeCompare(b.title)) : [], [catalogue.snapshot.articles, templateCollection]);
  const templateKey = `${LAST_TEMPLATE}:${userId}`;
  const collectionKey = `${LAST_COLLECTION}:${userId}`;
  const [choiceId, setChoiceId] = useState(() => readPreference(templateKey) ?? DIDACTICA_TEMPLATES[0].id);
  const effective = useMemo<TemplateChoice>(() => {
    const article = saved.find((row) => `saved:${row.id}` === choiceId);
    return article ? { kind: "saved", article } : { kind: "builtin", template: templateById(choiceId) ?? DIDACTICA_TEMPLATES[0] };
  }, [choiceId, saved]);
  const template = useMemo(() => templateOf(effective), [effective]);
  function pick(id: string) {
    setChoiceId(id);
    writePreference(templateKey, id);
  }
  function pickBuiltIn(language: DidacticaTemplate["language"], purpose: DidacticaTemplate["purpose"]) {
    const next = DIDACTICA_TEMPLATES.find((item) => item.language === language && item.purpose === purpose);
    if (next) pick(next.id);
  }

  const [details, setDetails] = useState<Partial<LessonDetails>>({});
  const [{ pasted, parsed }, setContent] = useState<{ pasted: string; parsed: ParsedDidactica | null }>({ pasted: "", parsed: null });
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [clipboardNote, setClipboardNote] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const creating = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const promptInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (showPrompt) {
      promptInput.current?.focus();
      promptInput.current?.select();
    }
  }, [showPrompt]);

  const documentCollection = subjects.find((subject) => subject.name === DOCUMENT_COLLECTION);
  const collections = subjects.filter((subject) => subject.id !== templateCollection?.id && subject.id !== documentCollection?.id);
  const [selectedCollection, setSelectedCollection] = useState(() => {
    if (defaultSubjectId && collections.some((subject) => subject.id === defaultSubjectId)) return defaultSubjectId;
    return defaultSubjectId === documentCollection?.id ? NEW_COLLECTION : readPreference(collectionKey) ?? NEW_COLLECTION;
  });
  const collection = selectedCollection === "" || collections.some((subject) => subject.id === selectedCollection)
    ? selectedCollection : NEW_COLLECTION;

  const validContent = parsed !== null && looksStructured(parsed);
  const shown: LessonDetails = {
    ...EMPTY_DETAILS,
    date: formatDate(new Date().toISOString().slice(0, 10)),
    source: template.defaultSource,
    ...parsed?.meta,
    ...details,
  };
  const set = (key: keyof LessonDetails) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setDetails((current) => ({ ...current, [key]: event.target.value }));
  };
  const prompt = assistantPrompt(template, details);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch { setShowPrompt(true); }
  }
  function takePaste(value: string) {
    const next = value.trim() ? parseDidactica(value) : null;
    const named = next?.meta.template;
    if (named && named !== parsed?.meta.template) {
      const builtin = templateById(named);
      if (builtin) pick(builtin.id);
      else if (saved.some((row) => `saved:${row.id}` === named)) pick(named);
    }
    setContent({ pasted: value, parsed: next });
    setClipboardNote("");
    setError("");
  }
  async function pasteFromClipboard() {
    input.current?.focus();
    try {
      const value = await navigator.clipboard.readText();
      if (value.trim()) takePaste(value);
      else setClipboardNote("The clipboard is empty.");
    } catch { setClipboardNote("Paste into the field using your device’s paste command."); }
  }

  // Keep the existing modal shortcuts, including paste with focus outside a field.
  const latest = useRef({ create: () => Promise.resolve(), takePaste: (_text: string) => undefined as void });
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [contenteditable='plaintext-only']")) return;
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim()) return;
      event.preventDefault();
      latest.current.takePaste(text);
    };
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing) { event.preventDefault(); void latest.current.create(); }
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("paste", onPaste); window.removeEventListener("keydown", onKey); };
  }, []);

  async function create(empty = false) {
    if (creating.current || (empty ? parsed !== null : !validContent)) return;
    creating.current = true;
    setError("");
    setWorking(true);
    try {
      let subjectId: string | null = collection || null;
      if (collection === NEW_COLLECTION) subjectId = (documentCollection ?? await catalogue.addSubject(DOCUMENT_COLLECTION)).id;
      const { article, notices } = buildDidacticaArticle({
        userId, choice: effective, details: shown, content: empty ? null : parsed,
        placement: { subject_id: subjectId },
      });
      const fitted = await preferOnePage(article);
      if (fitted.compacted) notices.push("Set in Compact spacing so that it fits on one page. To switch it off, select the details line and press Compact.");
      const intro = empty
        ? "An empty lesson document: click any section to write. Every block can be edited, moved or removed."
        : "Made from your prepared content. Notes in a grey “Added” box are not from the lesson source: check or remove them.";
      await onCreate(fitted.article, [intro, ...notices]);
    } catch (cause) {
      setError(catalogueError(cause));
    } finally {
      creating.current = false;
      setWorking(false);
    }
  }

  latest.current = { create, takePaste };
  const savedChoice = effective.kind === "saved" ? effective.article : null;
  const metadata = [shown.level, shown.date, shown.source, shown.reference].filter(Boolean).join(" · ");

  return <div className="dd-create">
    <div className="dd-selectors">
      <fieldset>
        <legend>Language</legend>
        <div className="dd-segments">
          {LANGUAGES.map((language) => <label key={language}>
            <input type="radio" name="didactica-language" checked={template.language === language}
              disabled={working} onChange={() => pickBuiltIn(language, template.purpose)} />
            <span>{language}</span>
          </label>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>Document type</legend>
        <div className="dd-segments">
          {PURPOSES.map(({ value, label }) => <label key={value}>
            <input type="radio" name="didactica-purpose" checked={template.purpose === value}
              disabled={working} onChange={() => pickBuiltIn(template.language, value)} />
            <span>{label}</span>
          </label>)}
        </div>
      </fieldset>
    </div>

    <div className="dd-content">
      <button type="button" className="ws-button dd-copy" disabled={working} onClick={() => void copyPrompt()}>
        {copied ? <><Check size={15} /> Copied</> : <><ClipboardCopy size={15} /> Copy prompt</>}
      </button>
      {showPrompt ? <textarea className="dd-prompt" readOnly value={prompt} rows={5} aria-label="Prompt for an assistant"
        ref={promptInput} /> : null}
      <div className="dd-content-head">
        <label htmlFor="didactica-content">Paste prepared content</label>
        <button type="button" className="ws-button is-small is-quiet dd-paste" disabled={working} onClick={() => void pasteFromClipboard()}>
          <ClipboardPaste size={15} /> Paste
        </button>
      </div>
      <textarea id="didactica-content" ref={input} className="dd-input" value={pasted} onChange={(event) => takePaste(event.target.value)} rows={5}
        spellCheck={false} readOnly={working} placeholder="Paste the answer from Claude or ChatGPT…" />
      {clipboardNote ? <p className="dd-feedback" role="status">{clipboardNote}</p> : null}
      {parsed ? <div className={`dd-recognised${validContent ? "" : " is-problem"}`} role="status">
        {validContent ? <>
          <div className="dd-preview-title"><Check size={15} aria-hidden="true" /><strong>{shown.title || template.name}</strong></div>
          <div className="dd-preview-details">{[metadata, `${parsed.sections.length} ${parsed.sections.length === 1 ? "section" : "sections"}`].filter(Boolean).join(" · ")}</div>
        </> : "No lesson content recognised. Use the format in the prompt."}
      </div> : null}
    </div>

    <details className="dd-advanced">
      <summary><ChevronDown size={16} aria-hidden="true" /> Advanced options
        {savedChoice ? <span className="dd-active-template">{savedChoice.title || "My template"}</span> : null}
      </summary>
      <div className="dd-advanced-body">
        <div className="dd-placement">
          <Field label="Collection">
            <select value={collection} disabled={working} onChange={(event) => {
              setSelectedCollection(event.target.value);
              writePreference(collectionKey, event.target.value);
            }}>
              <option value={NEW_COLLECTION}>{DOCUMENT_COLLECTION}{documentCollection ? "" : " (new)"}</option>
              {collections.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
              <option value="">None for now</option>
            </select>
          </Field>
          {saved.length ? <Field label="Your templates">
            <select value={savedChoice?.id ?? ""} disabled={working} onChange={(event) => {
              const id = event.target.value;
              if (id) pick(`saved:${id}`);
              else pickBuiltIn(template.language, template.purpose);
            }}>
              <option value="">Built-in template</option>
              {saved.map((article) => <option key={article.id} value={article.id}>{article.title || "My template"}</option>)}
            </select>
          </Field> : null}
        </div>
        <fieldset className="dd-fields" disabled={working}>
          <legend>Lesson details</legend>
          <Field label="Original lesson title"><input value={shown.title} maxLength={200} onChange={set("title")} /></Field>
          <Field label="Translation"><input value={shown.subtitle} maxLength={300} onChange={set("subtitle")} /></Field>
          <Field label="Level"><input value={shown.level} maxLength={60} onChange={set("level")} /></Field>
          <Field label="Date"><input value={shown.date} maxLength={60} onChange={set("date")} /></Field>
          <Field label="Source"><input value={shown.source} maxLength={120} onChange={set("source")} /></Field>
          <Field label="Reference"><input value={shown.reference} maxLength={120} onChange={set("reference")} /></Field>
        </fieldset>
        <button type="button" className="ws-button dd-empty" disabled={working || parsed !== null} onClick={() => void create(true)}>Create empty template</button>
        {parsed ? <p className="dd-feedback">Clear the pasted content to create an empty template.</p> : null}
      </div>
    </details>

    {error ? <p className="ct-error" role="alert">{error}</p> : null}
    <div className="dd-foot">
      <button type="button" className="ws-button is-primary dd-create-button" disabled={working || !validContent}
        onClick={() => void create()} title="Ctrl+Enter">{working ? "Creating…" : "Create document"}</button>
    </div>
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
