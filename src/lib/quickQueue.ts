import type { KnowledgeEntry, KnowledgeSubject, KnowledgeTopic } from "./knowledgeWorkspace";

export type QuickQueueKind = "raw" | "note" | "flashcard" | "mistake";
const PREFIX = "heuresis:q:v1:";
export function quickQueueDescription(kind: QuickQueueKind): string { return PREFIX + kind; }
export function quickQueueKind(entry: KnowledgeEntry): QuickQueueKind | null {
  const value = entry.description?.startsWith(PREFIX) ? entry.description.slice(PREFIX.length) : "";
  return value === "raw" || value === "note" || value === "flashcard" || value === "mistake" ? value : null;
}
export function quickQueueBody(kind: QuickQueueKind, data: { text: string; front: string; back: string; wrong: string; correct: string }): string {
  if (kind === "flashcard") return "Front: " + data.front.trim() + "\nBack: " + data.back.trim();
  if (kind === "mistake") return "Mistake: " + data.wrong.trim() + "\nCorrection: " + data.correct.trim();
  return data.text.trim();
}
export function quickQueuePair(kind: QuickQueueKind, body: string): [string, string] {
  const labelA = kind === "flashcard" ? "Front: " : "Mistake: ";
  const labelB = kind === "flashcard" ? "\nBack: " : "\nCorrection: ";
  const match = body.startsWith(labelA) ? body.slice(labelA.length) : body;
  const split = match.indexOf(labelB);
  return split < 0 ? [match, ""] : [match.slice(0, split), match.slice(split + labelB.length)];
}

/** Quick Capture files into an "Unsorted" subject's Inbox. */
export function isUnsortedSubject(subject: Pick<KnowledgeSubject, "name">): boolean {
  return subject.name.trim().toLocaleLowerCase() === "unsorted";
}
/**
 * The "Unsorted" subject while it holds nothing but captures waiting in Captures (or
 * nothing at all). It is storage for the Captures page, not a subject of its own, so the
 * Notebook does not list it; once a real note lives there it is shown like any subject.
 */
export function isCaptureOnlySubject(subject: Pick<KnowledgeSubject, "id" | "name">,
  snapshot: { topics: Pick<KnowledgeTopic, "id" | "subject_id">[]; entries: KnowledgeEntry[] }): boolean {
  if (!isUnsortedSubject(subject)) return false;
  const topicIds = new Set(snapshot.topics.filter((topic) => topic.subject_id === subject.id).map((topic) => topic.id));
  return snapshot.entries.every((entry) => !topicIds.has(entry.topic_id) || quickQueueKind(entry) !== null);
}
