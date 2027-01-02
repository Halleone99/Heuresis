/**
 * Didactica: standardised lesson documents made with the Catalogue editor.
 *
 * A template decides the initial structure (sections, vocabulary tables, writing space)
 * and the look of a new Catalogue article. It never limits what can be done with the
 * article afterwards: every section remains an ordinary, editable Catalogue block.
 *
 * Built-in templates live here. A person's own templates are ordinary Catalogue
 * articles kept in the collection named TEMPLATE_COLLECTION (see build.ts).
 */
import type { ColourPreset, DetailRole, TypographyPreset } from "../catalogue/model";

/** Collection holding a person's own templates. */
export const TEMPLATE_COLLECTION = "Didactica templates";
/** Collection suggested for new Didactica documents. */
export const DOCUMENT_COLLECTION = "Didactica";
/** source_label prefix of articles made from a Didactica template. */
export const SOURCE_PREFIX = "Didactica";

export type SectionKind = "text" | "table" | "list" | "personal";

export type TemplateSection = {
  /** Stable identifier, used to recognise a section whatever its heading says. */
  key: string;
  heading: string;
  kind: SectionKind;
  /** What belongs in the section: shown to an AI assistant in the prompt. */
  guidance: string;
  /** Columns of a table section. */
  columns?: string[];
  /** One example row (table sections), so an assistant copies the exact format. */
  example?: string[];
  /** Ruled lines kept as writing space (personal sections). */
  lines?: number;
  /** Other headings (any language) that mean the same section. */
  aliases?: string[];
  /** Asked for in the prompt and placed in order when the content has it; absent from an empty document. */
  optional?: boolean;
  /** The lesson gives the section its own heading, written after a colon: "Das Wichtigste: Warum Serien?". */
  titled?: boolean;
  /** Personal section kept as open space to type in, instead of ruled lines. */
  open?: boolean;
};

export type DidacticaTemplate = {
  id: string;
  language: "German" | "Chinese";
  purpose: "one-page" | "preparation" | "synthesis";
  /** Name in the template picker. */
  name: string;
  /** The small label printed above the title. */
  kicker: string;
  description: string;
  defaultSource: string;
  typography: TypographyPreset;
  colour: ColourPreset;
  details: Array<{ role: DetailRole; label: string }>;
  sections: TemplateSection[];
  /** Language-specific instructions for an AI assistant. */
  rules: string[];
  /** A one-page sheet: made in one of the three looks (SHEET_LOOKS in catalogue/model.ts). */
  looks?: boolean;
  /** What the prompt asks for in the header, where the usual wording does not fit. */
  hints?: { subtitle?: string; level?: string; date?: string };
};

const LESSON_DETAILS: DidacticaTemplate["details"] = [
  { role: "level", label: "Level" }, { role: "date", label: "Date" },
  { role: "source", label: "Source" }, { role: "reference", label: "Lesson" },
];

const NOTES: TemplateSection = {
  key: "notes", heading: "Notes", kind: "personal", lines: 7,
  guidance: "Left empty: space for my own notes during the lesson.",
  aliases: ["Personal notes", "My notes", "Notizen", "笔记"],
};
const DISCOVERIES: TemplateSection = {
  key: "discoveries", heading: "Personal discoveries", kind: "personal", lines: 5,
  guidance: "Left empty: only I can write what I discovered.",
  aliases: ["Discoveries", "What I discovered", "Entdeckungen", "收获"],
};

const GERMAN_RULES = [
  "Write German nouns with their article and plural, e.g. “die Umwelt (–)”, “der Vorschlag (-¨e)”.",
  "Give strong and irregular verbs with their principal parts when they matter, e.g. “vorschlagen (schlägt vor, schlug vor, hat vorgeschlagen)”.",
  "Translations in English, short and precise.",
];
const CHINESE_RULES = [
  "Use the characters of the material (simplified unless the material uses traditional ones).",
  "Write pinyin with tone marks (nǐ hǎo), never with numbers, and separate words as in a dictionary.",
  "Translations in English, short and precise; add the measure word for nouns when it matters, e.g. “一本书”.",
];

export const DIDACTICA_TEMPLATES: DidacticaTemplate[] = [
  {
    id: "german-preparation", language: "German", purpose: "preparation",
    name: "Lesson preparation", kicker: "German · Lesson preparation",
    description: "Topic, vocabulary, expressions and grammar before a lesson, with room for notes.",
    defaultSource: "Lingoda", typography: "archive", colour: "white", details: LESSON_DETAILS, rules: GERMAN_RULES,
    sections: [
      { key: "objectives", heading: "Topic and objectives", kind: "text",
        guidance: "The central topic in one or two sentences, then the learning objectives of the lesson as a short list.",
        aliases: ["Topic", "Central topic", "Learning objectives", "Objectives", "Thema", "Lernziele"] },
      { key: "vocabulary", heading: "Essential vocabulary", kind: "table", columns: ["Deutsch", "English", "Note"],
        example: ["die Umwelt (–)", "the environment", "always singular"],
        guidance: "The words needed to follow and take part in the lesson, in the order they appear.",
        aliases: ["Vocabulary", "Key vocabulary", "Wortschatz", "Vokabeln", "Wörter"] },
      { key: "expressions", heading: "Useful expressions", kind: "table", columns: ["Ausdruck", "Meaning"],
        example: ["Meiner Meinung nach …", "In my opinion …"],
        guidance: "Ready-made phrases from the lesson that I can reuse when speaking.",
        aliases: ["Expressions", "Phrases", "Redemittel", "Ausdrücke", "Wendungen"] },
      { key: "grammar", heading: "Grammar", kind: "text",
        guidance: "The grammatical constructions the lesson practises: the rule in one or two lines, then one or two examples from the material. Use ### for a sub-heading per construction.",
        aliases: ["Grammatik", "Grammatical constructions", "Relevant grammar", "Structures"] },
      { key: "questions", heading: "Questions to prepare", kind: "list",
        guidance: "The questions or discussion points of the lesson, so I can prepare an answer. Do not answer them.",
        aliases: ["Questions", "Discussion", "Discussion preparation", "Fragen", "Diskussion"] },
      NOTES,
    ],
  },
  {
    id: "german-synthesis", language: "German", purpose: "synthesis",
    name: "Lesson synthesis", kicker: "German · Lesson synthesis",
    description: "What the lesson covered: 10–15 words, 3–5 expressions, grammar and examples.",
    defaultSource: "Lingoda", typography: "archive", colour: "white", details: LESSON_DETAILS,
    rules: [...GERMAN_RULES, "Vocabulary: the 10 to 15 most important items, fewer if the lesson has fewer.", "Expressions: 3 to 5 reusable expressions."],
    sections: [
      { key: "synthesis", heading: "Synthesis", kind: "text",
        guidance: "A concise synthesis of the lesson in a few sentences: what it was about and what was practised.",
        aliases: ["Summary", "Overview", "Zusammenfassung", "Lesson summary"] },
      { key: "vocabulary", heading: "Vocabulary", kind: "table", columns: ["Deutsch", "English", "Note"],
        example: ["der Vorschlag (-¨e)", "the suggestion", "einen Vorschlag machen"],
        guidance: "The 10 to 15 most important words of the lesson.",
        aliases: ["Essential vocabulary", "Key vocabulary", "Wortschatz", "Vokabeln"] },
      { key: "expressions", heading: "Reusable expressions", kind: "table", columns: ["Ausdruck", "Meaning"],
        example: ["Ich schlage vor, dass …", "I suggest that …"],
        guidance: "3 to 5 expressions from the lesson worth reusing.",
        aliases: ["Useful expressions", "Expressions", "Redemittel", "Ausdrücke"] },
      { key: "grammar", heading: "Grammar", kind: "text",
        guidance: "The grammar of the lesson: the rule in one or two lines, with ### for a sub-heading per construction.",
        aliases: ["Grammatik", "Relevant grammar", "Grammatical constructions"] },
      { key: "examples", heading: "Examples", kind: "list",
        guidance: "Example sentences taken from the lesson, each with its English translation after a dash.",
        aliases: ["Example sentences", "Beispiele", "Beispielsätze", "Sentences"] },
      DISCOVERIES,
    ],
  },
  {
    id: "chinese-preparation", language: "Chinese", purpose: "preparation",
    name: "Lesson preparation", kicker: "Chinese · Lesson preparation",
    description: "Characters with pinyin, sentence structures, examples and exercises before a lesson.",
    defaultSource: "", typography: "archive", colour: "white", details: LESSON_DETAILS, rules: CHINESE_RULES,
    sections: [
      { key: "vocabulary", heading: "Vocabulary", kind: "table", columns: ["汉字", "Pinyin", "English"],
        example: ["环境", "huánjìng", "environment"],
        guidance: "The vocabulary of the lesson, in the order it appears.",
        aliases: ["Relevant vocabulary", "New words", "Words", "生词", "词汇"] },
      { key: "structures", heading: "Sentence structures", kind: "text",
        guidance: "The essential sentence structures: the pattern on its own line in bold (e.g. **Subject + 把 + Object + Verb + …**), a one-line explanation, then an example with pinyin and translation.",
        aliases: ["Essential sentence structures", "Structures", "Grammar", "Patterns", "语法", "句型"] },
      { key: "examples", heading: "Practical examples", kind: "table", columns: ["中文", "Pinyin", "English"],
        example: ["我们应该保护环境。", "Wǒmen yīnggāi bǎohù huánjìng.", "We should protect the environment."],
        guidance: "Practical sentences from the material that use the vocabulary and structures.",
        aliases: ["Examples", "Example sentences", "Sentences", "例句"] },
      { key: "questions", heading: "Questions and exercises", kind: "list",
        guidance: "The questions and exercises of the lesson, so I can prepare. Do not answer them.",
        aliases: ["Questions", "Exercises", "练习", "问题"] },
      { ...NOTES, lines: 8 },
    ],
  },
  {
    id: "chinese-synthesis", language: "Chinese", purpose: "synthesis",
    name: "Lesson synthesis", kicker: "Chinese · Lesson synthesis",
    description: "Concepts, selected vocabulary, constructions, distinctions and material for revision.",
    defaultSource: "", typography: "archive", colour: "white", details: LESSON_DETAILS, rules: CHINESE_RULES,
    sections: [
      { key: "concepts", heading: "Main concepts", kind: "list",
        guidance: "The main concepts covered in the lesson, one line each.",
        aliases: ["Concepts", "Summary", "Overview", "要点"] },
      { key: "vocabulary", heading: "Selected vocabulary", kind: "table", columns: ["汉字", "Pinyin", "English"],
        example: ["以前", "yǐqián", "before; formerly"],
        guidance: "The most important vocabulary of the lesson.",
        aliases: ["Vocabulary", "New words", "生词", "词汇"] },
      { key: "grammar", heading: "Grammatical constructions", kind: "text",
        guidance: "Each construction: the pattern in bold on its own line, a one-line explanation, then an example with pinyin and translation.",
        aliases: ["Grammar", "Constructions", "Sentence structures", "语法", "句型"] },
      { key: "sentences", heading: "Practical sentences", kind: "table", columns: ["中文", "Pinyin", "English"],
        example: ["我以前住在上海。", "Wǒ yǐqián zhù zài Shànghǎi.", "I used to live in Shanghai."],
        guidance: "Useful sentences from the lesson.",
        aliases: ["Examples", "Example sentences", "Sentences", "例句"] },
      { key: "distinctions", heading: "Important distinctions", kind: "text",
        guidance: "Words or structures that are easily confused and how the lesson tells them apart (e.g. **以前 / 以后**).",
        aliases: ["Distinctions", "Common confusions", "Differences", "辨析"] },
      { key: "revision", heading: "Revision", kind: "list",
        guidance: "Short self-test items for revision, taken from the lesson (e.g. translate, fill in, choose). Put the answers in a final line “Answers: …”.",
        aliases: ["Revision material", "Review", "Self-test", "复习"] },
      DISCOVERIES,
    ],
  },
  {
    id: "german-one-page", language: "German", purpose: "one-page",
    name: "One page", kicker: "",
    description: "The lesson on one page, in the Clear, Professional or Literature look.",
    defaultSource: "Lingoda", typography: "archive", colour: "white", looks: true,
    // No lesson code: it is of no use on the page. The Heuresis logo stands in this line (see Details in ArticlePage).
    details: [{ role: "source", label: "Source" }, { role: "level", label: "Level" }, { role: "date", label: "Date" }],
    hints: { subtitle: "<the subtitle of the lesson, or one short German line that says what it is about>", level: "<the level and skill, e.g. B1 Lesen>", date: "<the date of the lesson in German, e.g. 2. Januar 2027, if you know it; otherwise leave empty>" },
    rules: [
      "Everything must fit on ONE A4 page: short sentences, nothing said twice.",
      "Write in German at the level of the lesson. English only where the format asks for it.",
      "Write nouns with their article and plural ending, e.g. “die Staffel, -n”, “der Ausbruch, -brüche”; only the article when there is no plural, e.g. “die Ungeduld”.",
    ],
    sections: [
      { key: "summary", heading: "Kurz gesagt", kind: "text",
        guidance: "In German: what the lesson is about, in 2 or 3 sentences (at most 45 words), as one paragraph.",
        aliases: ["Zusammenfassung", "Überblick", "Summary", "Synthesis", "Overview", "In short"] },
      { key: "points", heading: "Das Wichtigste", kind: "list", titled: true,
        guidance: "In German: the 3 or 4 key points of the lesson as a list. Each one is a bold word or short phrase, then one short sentence, e.g. “- **Immer verfügbar** Streaming macht es möglich.”",
        aliases: ["Die wichtigsten Punkte", "Wichtige Punkte", "Key points", "Main points"] },
      { key: "vocabulary", heading: "Wortschatz", kind: "table", columns: ["Deutsch", "English"],
        example: ["die Staffel, -n", "season (of a series)"],
        guidance: "The 10 to 14 most useful words of the lesson’s own vocabulary (its theme), in the order they appear. Translations of one to three words. If I give an example sentence for a word, it follows the translation in italics.",
        aliases: ["Vocabulary", "Essential vocabulary", "Key vocabulary", "Vokabeln", "Wörter"] },
      { key: "grammar", heading: "Grammatik", kind: "text", optional: true,
        guidance: "Only if the lesson teaches grammar: the rule in one or two lines and one example. Otherwise leave this section out.",
        aliases: ["Grammar", "Relevant grammar", "Grammatical constructions"] },
      { key: "phrase", heading: "Redewendung", kind: "text",
        guidance: "One idiom or fixed expression from the lesson, on two lines: the expression alone in bold, e.g. “**jemanden in den Bann ziehen**”, then its English meaning, a full stop and an example sentence in italics, e.g. “to captivate someone. *Die erste Folge hat mich sofort in ihren Bann gezogen.*”",
        aliases: ["Idiom", "Ausdruck der Lektion", "Ausdruck", "Feste Wendung", "Expression of the lesson"] },
      { key: "idioms", heading: "Weitere Redewendungen", kind: "table", columns: ["Deutsch", "English"], optional: true,
        example: ["sich auf den Weg machen", "to set off"],
        guidance: "Only if the lesson has more idioms or fixed expressions: up to 5 of them. Otherwise leave this section out.",
        aliases: ["Weitere Ausdrücke", "Weitere Wendungen", "More idioms", "Further idioms", "Further expressions"] },
      { key: "later", heading: "Später ergänzt", kind: "personal", open: true, columns: ["Deutsch", "English"],
        guidance: "The words I chose myself, and space for what I add later.",
        aliases: ["Added later", "Später hinzugefügt", "Notizen", "Notes", "Ergänzungen"] },
    ],
  },
];
/** The template of a one-page sheet: also used to recognise the parts of one (see sheet.ts). */
export const ONE_PAGE_TEMPLATE = DIDACTICA_TEMPLATES.find((template) => template.id === "german-one-page")!;
/** Selected when Didactica is opened for the first time. */
export const DEFAULT_TEMPLATE = ONE_PAGE_TEMPLATE;

export function templateById(id: string) {
  return DIDACTICA_TEMPLATES.find((template) => template.id === id) ?? null;
}

/** Lower case, without accents, punctuation or extra spaces: for matching headings. */
export function headingKey(text: string) {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase()
    .replace(/[*_`#:.()[\]“”"'’]/g, " ").replace(/\s+/g, " ").trim();
}

/** Every built-in section that a heading can mean, keyed by headingKey. */
const KNOWN_SECTIONS = (() => {
  const map = new Map<string, TemplateSection>();
  for (const template of DIDACTICA_TEMPLATES) for (const section of template.sections) {
    for (const name of [section.heading, ...(section.aliases ?? [])]) {
      const key = headingKey(name);
      if (!map.has(key)) map.set(key, section);
    }
  }
  return map;
})();

/** The built-in section a heading refers to (in this template first), if any. */
export function knownSection(heading: string, template?: { sections: TemplateSection[] } | null): TemplateSection | null {
  const key = headingKey(heading);
  if (!key) return null;
  const own = template?.sections.find((section) => [section.heading, ...(section.aliases ?? [])].some((name) => headingKey(name) === key));
  return own ?? KNOWN_SECTIONS.get(key) ?? null;
}
