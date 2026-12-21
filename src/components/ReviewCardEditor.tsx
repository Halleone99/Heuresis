import { useUnsavedGuard } from "../hooks/useUnsavedGuard";
import { Pencil, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fieldText, getCard, updateCard, type CardWithStats, type FieldDef, type PackWithType } from "../lib/heuresis";
import RelatedEditor from "./RelatedEditor";
import { APPLIED_KIND_KEY, isRuleTextField, packShape } from "../lib/teachingShape";
import { kindFieldLabel, knowledgeKind, type KnowledgeKind as AppliedKnowledgeKind } from "../lib/knowledgeKinds";
import { KnowledgeKindSegments } from "./KnowledgeKindPicker";
import { readExampleBlock } from "../lib/cardExamples";
import "./cosmos-card-editor.css";

type Props = {
  pack: PackWithType;
  card: CardWithStats;
  onClose: () => void;
  onSaved: (card: CardWithStats) => void;
  onRelationsChanged?: () => void;
  saveLabel?: string;
};
type KnowledgeKind = "example" | "grammar" | "parts" | "origin" | "fact" | "note" | "contrast";
type KnowledgeOption = { kind: KnowledgeKind; label: string; dimension: string; hint: string };
type EditableBlock = {
  id: string;
  originalIndex: number | null;
  kind: KnowledgeKind;
  value: string;
  reading: string;
  meaning: string;
  original: Record<string, unknown> | null;
};

const BLOCK_KEY = "_workspace_blocks";
const KNOWLEDGE: KnowledgeOption[] = [
  { kind: "example", label: "Example", dimension: "examples", hint: "Example sentence" },
  { kind: "grammar", label: "Grammar", dimension: "structure", hint: "Usage, pattern or construction" },
  { kind: "parts", label: "Parts", dimension: "components", hint: "Roots, characters or components" },
  { kind: "origin", label: "Origin", dimension: "origin", hint: "Origin or etymology" },
  { kind: "fact", label: "Fact", dimension: "facts", hint: "Useful or memorable detail" },
  { kind: "note", label: "Note", dimension: "notes", hint: "A personal observation" },
];
/** The same storage for Applied cards, with the labels of their Details (knowledgeKinds.ts). */
const APPLIED_KNOWLEDGE: KnowledgeOption[] = [
  { kind: "grammar", label: "Key features", dimension: "structure", hint: "One feature per line" },
  { kind: "example", label: "Example or case", dimension: "examples", hint: "A situation…\n→ what follows" },
  { kind: "contrast", label: "Not to be confused with", dimension: "neighbours", hint: "Other term — how it differs" },
  { kind: "parts", label: "Key terms", dimension: "components", hint: "A term it relies on — what it means" },
  { kind: "origin", label: "Source", dimension: "origin", hint: "Article, regulation, version" },
  { kind: "fact", label: "Key figures", dimension: "facts", hint: "A limit, deadline or amount" },
  { kind: "note", label: "Note", dimension: "notes", hint: "A personal observation" },
];
const optionsFor = (pack: PackWithType) => (packShape(pack) === "rule" ? APPLIED_KNOWLEDGE : KNOWLEDGE);

function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2, 10);
}
function originalRows(card: CardWithStats): string[] {
  const data = card.data[BLOCK_KEY];
  return Array.isArray(data) ? data : [];
}
function asObject(raw: string): Record<string, unknown> | null {
  try {
    const result: unknown = JSON.parse(raw);
    return result && typeof result === "object" && !Array.isArray(result) ? result as Record<string, unknown> : null;
  } catch {
    return null;
  }
}
function kindFor(row: Record<string, unknown>): KnowledgeKind | null {
  if (["example", "grammar", "parts", "origin", "fact", "note"].includes(String(row.type))) {
    return row.type as KnowledgeKind;
  }
  if (row.type === "text") {
    const byDimension: Record<string, KnowledgeKind> = {
      examples: "example", structure: "grammar", components: "parts",
      origin: "origin", facts: "fact", notes: "note", neighbours: "contrast",
    };
    return byDimension[String(row.dim)] ?? null;
  }
  return null;
}
function editableBlocks(card: CardWithStats, pack: PackWithType): EditableBlock[] {
  return originalRows(card).flatMap((raw, index) => {
    const row = asObject(raw);
    if (!row || typeof row.id !== "string") return [];
    const kind = kindFor(row);
    if (!kind || (typeof row.text !== "string" && typeof row.source !== "string")) return [];
    const source = typeof row.source === "string" ? row.source : String(row.text ?? "").split("\n")[0];
    // A free text block (an Applied case: "situation\n→ what follows") is edited whole, never cut to its first line.
    const structured = kind === "example" && (row.type === "example" || packShape(pack) !== "rule");
    const example = structured ? readExampleBlock(row) : null;
    return [{
      id: row.id,
      originalIndex: index,
      kind,
      value: structured ? example?.source ?? source : String(row.text ?? ""),
      reading: example?.reading ?? (typeof row.reading === "string" ? row.reading : ""),
      meaning: example?.translation ?? (typeof row.translation === "string" ? row.translation : ""),
      original: row,
    }];
  });
}
function exampleLanguageMeta(pack: PackWithType) {
  const name = pack.cardType?.name.toLowerCase() ?? "";
  if (name.includes("chinese")) return { source_language: "zh", translation_language: "en", reading_system: "pinyin" };
  if (name.includes("cyrillic")) return { source_language: "ru", translation_language: "en" };
  return { source_language: "und", translation_language: "en" };
}
function serializeBlock(block: EditableBlock, pack: PackWithType): string {
  const option = optionsFor(pack).find((entry) => entry.kind === block.kind) ?? KNOWLEDGE.find((entry) => entry.kind === block.kind)!;
  // Applied details are plain text blocks (what New's Details read and write); so is an existing text block.
  const plain = block.kind === "example" && packShape(pack) !== "rule" ? false
    : block.original ? block.original.type === "text" : packShape(pack) === "rule" || block.kind === "contrast";
  const base = {
    ...(block.original ?? {}),
    id: block.id,
    type: plain ? "text" : block.kind === "example" ? "example" : block.original?.type ?? block.kind,
    schema_version: block.original?.schema_version ?? 2,
    dim: block.original?.dim ?? option.dimension,
  };
  if (block.kind === "example" && !plain) {
    const source = block.value.trim();
    const reading = block.reading.trim();
    const translation = block.meaning.trim();
    return JSON.stringify({
      ...exampleLanguageMeta(pack), ...base, source, reading, translation,
      text: [source, reading, translation].filter(Boolean).join("\n"),
    });
  }
  return JSON.stringify({ ...base, text: block.value.trim() });
}
function knowledgeRows(card: CardWithStats, edits: EditableBlock[], pack: PackWithType): string[] {
  const originals = editableBlocks(card, pack);
  const editableIndexes = new Set(originals.map((block) => block.originalIndex));
  const editedByIndex = new Map(edits.filter((block) => block.originalIndex !== null)
    .map((block) => [block.originalIndex, block] as const));
  const retained = originalRows(card).flatMap((raw, index) => {
    if (!editableIndexes.has(index)) return [raw]; // Images and unrecognised formats survive untouched.
    const edit = editedByIndex.get(index);
    return edit && edit.value.trim() ? [serializeBlock(edit, pack)] : [];
  });
  return [...retained, ...edits.filter((block) => block.originalIndex === null && block.value.trim())
    .map((block) => serializeBlock(block, pack))];
}
function fieldGroups(fields: FieldDef[]) {
  const prompt = fields.filter((field) => field.role === "term");
  if (!prompt.length && fields[0]) prompt.push(fields[0]);
  const promptKeys = new Set(prompt.map((field) => field.key));
  let answer = fields.filter((field) => !promptKeys.has(field.key) &&
    (field.role === "reading" || field.role === "meaning" || field.required));
  if (!answer.length) {
    const fallback = fields.find((field) => !promptKeys.has(field.key));
    if (fallback) answer = [fallback];
  }
  const coreKeys = new Set([...prompt, ...answer].map((field) => field.key));
  return { prompt, answer, extra: fields.filter((field) => !coreKeys.has(field.key)) };
}

/** Edit the complete card during review, using Capture's knowledge-block storage format. */
export default function ReviewCardEditor({ pack, card, onClose, onSaved, onRelationsChanged, saveLabel }: Props) {
  const schema = pack.cardType?.field_schema ?? [];
  const groups = fieldGroups(schema);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(schema.map((field) => [field.key, fieldText(card.data, field.key)])));
  const [note, setNote] = useState(card.note ?? "");
  const [acceptedAnswers, setAcceptedAnswers] = useState(() =>
    Array.isArray(card.data["_accepted_answers"]) ? card.data["_accepted_answers"].join("\n") : "");
  const [appliedKind, setAppliedKind] = useState<AppliedKnowledgeKind>(() => knowledgeKind(card.data, pack.cardType));
  const blockOptions = optionsFor(pack);
  const [blocks, setBlocks] = useState<EditableBlock[]>(() => editableBlocks(card, pack));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const edits = JSON.stringify([values, note, acceptedAnswers, appliedKind, blocks]);
  const [savedEdits] = useState(edits);
  const guard = useUnsavedGuard(onClose, { dirty: edits !== savedEdits, disabled: saving });
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
    return () => previouslyFocused?.focus({ preventScroll: true });
  }, []);

  const setValue = (key: string, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));
  const changeBlock = (id: string, patch: Partial<EditableBlock>) =>
    setBlocks((current) => current.map((block) => block.id === id ? { ...block, ...patch } : block));
  const addBlock = (kind: KnowledgeKind) =>
    setBlocks((current) => [...current, {
      id: newId(), originalIndex: null, kind,
      value: "", reading: "", meaning: "", original: null,
    }]);

  async function save() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const latest = await getCard(card.id);
      if (!latest) throw new Error("This card no longer exists.");
      if (
        schema.some((field) => fieldText(latest.data, field.key) !== fieldText(card.data, field.key)) ||
        (packShape(pack) === "rule" && latest.data[APPLIED_KIND_KEY] !== card.data[APPLIED_KIND_KEY]) ||
        (latest.note ?? "") !== (card.note ?? "") ||
        JSON.stringify(originalRows(latest)) !== JSON.stringify(originalRows(card)) ||
        JSON.stringify(latest.data["_accepted_answers"] ?? []) !== JSON.stringify(card.data["_accepted_answers"] ?? [])
      ) throw new Error("This card was changed elsewhere. Close and reopen Modify to avoid overwriting it.");

      const workspaceBlocks = knowledgeRows(card, blocks, pack);
      const acceptedEntries = [...new Set(acceptedAnswers.split(/\r?\n/u).map((value) => value.trim()).filter(Boolean))];
      const hasAcceptedEdits = Boolean(acceptedAnswers.trim() || Array.isArray(card.data["_accepted_answers"]));
      await updateCard(pack, card.id, packShape(pack) === "rule" ? { ...values, [APPLIED_KIND_KEY]: appliedKind } : values, {
        note,
        favourite: latest.favourite,
        interest_rank: latest.interest_rank,
        expectedUpdatedAt: latest.updated_at,
        workspaceBlocks,
        ...(hasAcceptedEdits ? { acceptedAnswers: acceptedEntries } : {}),
      });
      const refreshed = await getCard(card.id).catch(() => null);
      const nextData: CardWithStats["data"] = { ...card.data, [BLOCK_KEY]: workspaceBlocks,
        ...(hasAcceptedEdits ? { _accepted_answers: acceptedEntries } : {}),
        ...(packShape(pack) === "rule" ? { [APPLIED_KIND_KEY]: appliedKind } : {}) };
      for (const field of schema) {
        const value = (values[field.key] ?? "").trim();
        if (value) nextData[field.key] = value;
        else delete nextData[field.key];
      }
      onSaved(refreshed ?? {
        ...latest,
        data: nextData,
        note: note.trim() || null,
        updated_at: new Date().toISOString(),
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save this card.");
    } finally {
      setSaving(false);
    }
  }

  const renderField = (field: FieldDef) => (
    <label key={field.key} className="cosmos-edit-field">
      <span>{packShape(pack) === "rule" ? kindFieldLabel(field, appliedKind) : field.label}{field.required ? " *" : ""}</span>
      {["example", "extra", "example_translation"].includes(field.role ?? "") || isRuleTextField(pack.cardType, field)
        ? <textarea rows={2} value={values[field.key] ?? ""} onChange={(event) => setValue(field.key, event.target.value)} />
        : <input type="text" value={values[field.key] ?? ""} onChange={(event) => setValue(field.key, event.target.value)} />}
    </label>
  );

  return <div className="cosmos-edit-backdrop" role="presentation"
    ref={guard.ref} onMouseDown={guard.onBackdropMouseDown}>{guard.element}
    <section ref={dialogRef} className="cosmos-edit-dialog" role="dialog" aria-modal="true" aria-label="Modify card"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape" && !saving) { event.preventDefault(); event.stopPropagation(); guard.requestClose(); }
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); event.stopPropagation(); void save(); }
      }}>
      <header className="cosmos-edit-head">
        <div><span>CARD</span><h2>Modify card</h2></div>
        <button type="button" onClick={guard.requestClose} disabled={saving} aria-label="Close card editor"><X size={18} /></button>
      </header>
      <div className="cosmos-edit-fields">
        {packShape(pack) === "rule" ? <KnowledgeKindSegments value={appliedKind} onChange={setAppliedKind} disabled={saving} /> : null}
        <div className="cosmos-edit-section-label"><span>FRONT</span><small>Recall prompt</small></div>
        {groups.prompt.map(renderField)}
        <div className="cosmos-edit-section-label cosmos-edit-back-label"><span>BACK</span><small>Reference answer</small></div>
        {groups.answer.map(renderField)}
        {packShape(pack) !== "rule" ? <details className="cosmos-edit-more">
          <summary>Accepted answers <span>Optional</span></summary>
          <div className="cosmos-edit-more-body">
            <label className="cosmos-edit-field">
              <span>Additional correct expressions — one per line</span>
              <textarea rows={3} value={acceptedAnswers} onChange={(event) => setAcceptedAnswers(event.target.value)}
                placeholder={"подавать заявление\nподать заявление"} />
            </label>
            <p>Use only for complete alternative answers. Heuresis also recognises unambiguous forms automatically.</p>
          </div>
        </details> : null}
        {groups.extra.length ? <details className="cosmos-edit-more">
          <summary>More card fields <span>+ {groups.extra.length}</span></summary>
          <div className="cosmos-edit-more-body">{groups.extra.map(renderField)}</div>
        </details> : null}
        <div className="cosmos-edit-enrichment-head">
          <div><strong>Card knowledge</strong><small>{packShape(pack) === "rule" ? "Features, cases, what it is confused with, source" : "Examples, context and useful details"}</small></div>
        </div>
        {blocks.map((block) => {
          const def = blockOptions.find((option) => option.kind === block.kind) ?? KNOWLEDGE.find((option) => option.kind === block.kind)!;
          return <div className="cosmos-edit-enrichment" key={block.id}>
            <div className="cosmos-edit-enrichment-label">
              <strong>{def.label}</strong>
              <button type="button" disabled={saving} onClick={() => setBlocks((current) => current.filter((item) => item.id !== block.id))}
                aria-label={"Remove " + def.label}><X size={14} /></button>
            </div>
            <textarea rows={2} value={block.value} placeholder={def.hint}
              onChange={(event) => changeBlock(block.id, { value: event.target.value })} />
            {block.kind === "example" && (packShape(pack) !== "rule" || block.original?.type === "example") ? <div className="cosmos-edit-example-row">
              <input type="text" placeholder="Reading / pinyin (optional)" value={block.reading}
                onChange={(event) => changeBlock(block.id, { reading: event.target.value })} />
              <input type="text" placeholder="Translation (optional)" value={block.meaning}
                onChange={(event) => changeBlock(block.id, { meaning: event.target.value })} />
            </div> : null}
          </div>;
        })}
        <div className="cosmos-edit-add-menu" aria-label="Add knowledge to this card">
          {blockOptions.map((option) => <button type="button" key={option.kind} disabled={saving}
            onClick={() => addBlock(option.kind)}><Plus size={12} aria-hidden="true" /> {option.label}</button>)}
        </div>
        <details className="cosmos-edit-more cosmos-edit-connections">
          <summary>Related words &amp; connections <span>Optional</span></summary>
          <div className="cosmos-edit-more-body">
            <p>Connections save when added, separately from other card edits.</p>
            <RelatedEditor pack={pack} card={card} onChanged={onRelationsChanged} />
          </div>
        </details>
        <label className="cosmos-edit-field cosmos-edit-primary-note">
          <span>General note</span>
          <textarea rows={2} placeholder="Optional" value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
      </div>
      {error ? <p className="cosmos-edit-error" role="alert">{error}</p> : null}
      <footer className="cosmos-edit-foot">
        <span><Pencil size={12} aria-hidden="true" /> Changes do not affect your review grade.</span>
        <div><button type="button" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="cosmos-edit-save" onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : saveLabel ?? "Save changes"}</button></div>
      </footer>
    </section>
  </div>;
}
