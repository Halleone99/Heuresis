import {
  BookOpen, Brackets, CalendarDays, Check, CircleHelp, Diamond, Globe2, GraduationCap,
  Headphones, Lightbulb, MessageCircle, PenLine, Pin, RotateCcw, Search, SpellCheck, Star,
} from "lucide-react";
import type { KnowledgeEntry } from "../../lib/knowledgeWorkspace";
import { KindIcon } from "./ui";

export const NOTE_SYMBOLS = [
  { id: "symbol:reference", label: "Reference", Icon: BookOpen, legacy: ["📚", "📖"] },
  { id: "symbol:writing", label: "Writing", Icon: PenLine, legacy: ["📝", "✍"] },
  { id: "symbol:review", label: "Review", Icon: RotateCcw, legacy: ["🧠"] },
  { id: "symbol:lesson", label: "Lesson", Icon: GraduationCap, legacy: ["🎓"] },
  { id: "symbol:rule", label: "Rule", Icon: Brackets, legacy: ["📐"] },
  { id: "symbol:vocabulary", label: "Vocabulary", Icon: SpellCheck, legacy: ["🔤"] },
  { id: "symbol:conversation", label: "Conversation", Icon: MessageCircle, legacy: ["💬", "🗣"] },
  { id: "symbol:listening", label: "Listening", Icon: Headphones, legacy: ["🎧"] },
  { id: "symbol:question", label: "Question", Icon: CircleHelp, legacy: ["❓"] },
  { id: "symbol:idea", label: "Idea", Icon: Lightbulb, legacy: ["💡"] },
  { id: "symbol:done", label: "Done", Icon: Check, legacy: ["✅", "✔", "☑"] },
  { id: "symbol:flagged", label: "Flagged", Icon: Pin, legacy: ["📌", "📍"] },
  { id: "symbol:key", label: "Key note", Icon: Star, legacy: ["⭐", "🌟", "★", "☆"] },
  { id: "symbol:language", label: "Language", Icon: Globe2, legacy: ["🌍", "🌎", "🌏"] },
  { id: "symbol:date", label: "Date", Icon: CalendarDays, legacy: ["📅"] },
  { id: "symbol:lookup", label: "Look up", Icon: Search, legacy: ["🔎", "🔍"] },
] as const;

const symbols = new Map<string, (typeof NOTE_SYMBOLS)[number]>();
for (const symbol of NOTE_SYMBOLS) {
  symbols.set(symbol.id, symbol);
  for (const alias of symbol.legacy) symbols.set(alias, symbol);
}

const languageMarks = new Map([
  ["🇨🇳", { initials: "ZH", label: "Chinese" }],
  ["🇩🇪", { initials: "DE", label: "German" }],
  ["🇷🇺", { initials: "RU", label: "Russian" }],
  ["🇫🇷", { initials: "FR", label: "French" }],
  ["🇬🇧", { initials: "EN", label: "English" }],
]);

// Resolve older emoji values on display so existing notes do not need to be rewritten.
export function noteSymbolKey(icon: KnowledgeEntry["icon"]): string | null {
  if (!icon) return null;
  const key = icon.replace(/[\uFE0E\uFE0F]/g, "");
  return symbols.get(key)?.id ?? (languageMarks.has(key) ? key : "symbol:custom");
}

export function noteSymbolLabel(key: string | null) {
  if (!key) return "Default";
  return symbols.get(key)?.label ?? languageMarks.get(key)?.label ?? "Custom symbol";
}

export function NoteSymbol({ entry }: { entry: KnowledgeEntry }) {
  const key = noteSymbolKey(entry.icon);
  const Icon = key ? symbols.get(key)?.Icon : undefined;
  if (Icon) return <Icon size={16} strokeWidth={1.6} aria-hidden="true"/>;
  if (key) {
    const language = languageMarks.get(key);
    return language ? <span className="nb-symbol-initials" aria-hidden="true">{language.initials}</span>
      : <Diamond size={14} strokeWidth={1.6} aria-hidden="true"/>;
  }
  return <span className="nb-symbol-default" aria-hidden="true">
    {entry.category === "grammar" ? <Brackets size={16}/> : <KindIcon entry={entry} size={16}/>}
  </span>;
}
