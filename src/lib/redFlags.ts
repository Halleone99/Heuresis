import { fieldByRole, fieldText, getCard, isDiscarded, RED_FLAG_KEY, saveRedFlagData, type CardWithStats } from "./heuresis";
import { buildRound, type Exercise } from "./learnExercises";
import { hash } from "./learnRandom";
import type { LearnTopic } from "./learnSession";
import { loadStudySetup } from "./study";

export type RedFlag = {
  id: string;
  flaggedAt: string;
  templateId: string | null;
  practice?: { at: string; material: number };
};

export function readRedFlag(card: CardWithStats): RedFlag | null {
  const raw = card.data[RED_FLAG_KEY];
  if (typeof raw !== "string") return null;
  try {
    const flag = JSON.parse(raw) as RedFlag | null;
    return flag && typeof flag.id === "string" && typeof flag.flaggedAt === "string"
      && (flag.templateId === null || typeof flag.templateId === "string") ? flag : null;
  } catch { return null; }
}

function studyMaterial(card: CardWithStats) {
  const entries = Object.entries(card.data).filter(([key]) => !key.startsWith("_") ||
    ["_workspace_blocks", "_accepted_answers", "_applied_kind", "_capture_target_language"].includes(key));
  return hash(JSON.stringify([card.note, entries.sort(([a], [b]) => a.localeCompare(b, "en"))]));
}

export function redFlagStage(card: CardWithStats, flag: RedFlag, now = new Date()) {
  if (!flag.practice || flag.practice.material !== studyMaterial(card)) return "practice";
  const practiced = new Date(flag.practice.at);
  const tomorrow = new Date(practiced.getFullYear(), practiced.getMonth(), practiced.getDate() + 1);
  return now >= tomorrow ? "recall" : "waiting";
}

async function availableCard(cardId: string) {
  const card = await getCard(cardId);
  if (!card || card.retention !== "learning" || isDiscarded(card)) throw new Error("This card is unavailable.");
  return card;
}

export async function flagForPractice(cardId: string, templateId: string | null) {
  const card = await availableCard(cardId);
  if (readRedFlag(card)) return card;
  const flag: RedFlag = { id: crypto.randomUUID(), flaggedAt: new Date().toISOString(), templateId };
  return saveRedFlagData(card, JSON.stringify(flag));
}

export async function recordFlagSession(card: CardWithStats, flag: RedFlag, kind: "practice" | "recall", correct: boolean) {
  const latest = await availableCard(card.id);
  const current = readRedFlag(latest);
  if (current?.id !== flag.id || current.practice?.at !== flag.practice?.at || studyMaterial(latest) !== studyMaterial(card)) {
    throw new Error("The card or its flag changed. Return to Red flags and start again.");
  }
  if (kind === "recall" && redFlagStage(latest, current) !== "recall") {
    throw new Error("Complete the exercises and wait until the following day before checking recall.");
  }
  const value = kind === "practice" ? { ...current, practice: { at: new Date().toISOString(), material: studyMaterial(latest) } }
    : correct ? null : { ...current, practice: undefined };
  await saveRedFlagData(latest, value && JSON.stringify(value));
}

export async function flagRecallExercise(card: CardWithStats, flag: RedFlag, topic: LearnTopic,
  roundInput: Omit<Parameters<typeof buildRound>[0], "mastery">): Promise<Exercise> {
  if (roundInput.card.rule || roundInput.card.appliedQuestion) {
    const round = buildRound({ ...roundInput, mastery: 100 });
    const written = round.reverse().find((exercise) => exercise.format === "judge" || exercise.format === "type");
    if (written) return { ...written, position: 1, prompt: { ...written.prompt, sub: undefined }, ...(written.format === "type" ? { hint: undefined } : {}) };
  }
  const { pack } = topic;
  const { templates, defaultTemplateId } = await loadStudySetup(pack.id, pack.card_type_id);
  const direction = templates.find((item) => item.id === flag.templateId)
    ?? templates.find((item) => item.id === defaultTemplateId);
  const type = pack.cardType;
  const termKey = fieldByRole(type, "term")?.key ?? type?.field_schema[0]?.key;
  const meaningKey = fieldByRole(type, "meaning")?.key ?? type?.field_schema[1]?.key;
  const front = (direction?.front ?? [termKey]).map((key) => fieldText(card.data, key)).filter(Boolean);
  const back = (direction?.back ?? [meaningKey]).flatMap((key) => {
    const value = fieldText(card.data, key);
    return value && key ? [{ value, key }] : [];
  });
  const producing = back.some(({ key }) => key === termKey);
  const accepted = back.map(({ value, key }) => ({ value, kind: roundInput.card.wordSized && key === meaningKey ? "gloss" as const : "exact" as const }));
  if (producing) {
    for (const value of [roundInput.card.form, ...(roundInput.card.acceptedAlternatives ?? [])]) {
      if (value) accepted.push({ value, kind: "exact" });
    }
  }
  if (!front.length || !accepted.length) {
    throw new Error("Fill in the prompt and answer in this card’s review direction before checking recall.");
  }
  return {
    v: 1, position: 1, stage: "recall", kind: producing ? "recall-type" : "type-meaning", format: "type",
    prompt: { ask: direction?.name || "Recall from memory", text: front.join(" · ") },
    accepted, language: producing ? topic.language : null, placeholder: "Type your answer",
    solution: back.map(({ value }) => value).join(" · "), explain: "",
  };
}
