# Didactica — lesson documents from templates

*From source material to a beautiful, useful document in minutes. Didactica standardises
presentation, not thought.*

Didactica is the template layer of the **Catalogue**. It produces structured A4 lesson
documents (German and Chinese, preparation and synthesis) that open in the existing
Catalogue designer, where every part remains an ordinary, editable block. There is no
second editor, no new database table and no new dependency.

## 1. Assessment of what existed (13 December 2026)

There was no "Didactica" in the repository, its branches or its pull requests. The
Catalogue already provided almost everything a lesson document needs:

| Needed | Already in the Catalogue | Gap closed here |
|---|---|---|
| Editable blocks, add/move/delete, undo | Article designer (`ArticleDesigner.tsx`) | — |
| Tables, lists, callouts | Heuresis note format in text blocks (`{table:study}`, `> [!rule]`…) | Study-sheet styling |
| A4 pages, page breaks | Fixed A4 pages, overflow flow with book rules (`stage.tsx`) | A table could be cut between two cells of a row; fixed |
| PDF with Chinese | pdf-lib painter with embedded fonts incl. Noto Serif SC | Pinyin tone marks ā ī ě ū printed blank; fixed |
| Preview | Reader on the designer's copy | First-page preview with export choices |
| Save, sync, offline | Compare-and-swap saves, offline queue, device draft | — |
| Templates | — | Four built-in templates, saved templates |
| Structured import | DOCX import, From Notebook | Didactica Markdown (for Claude, ChatGPT…) |
| Export preferences | Page numbers, running header per article | Mark, date, source, page numbers, printer-friendly, remembered |
| Metadata line, writing space | — | *Details* block, *Writing lines* divider |

Coordination: PR #201 (contextual Add Block) and PR #202 (consolidation pass) are open.
This branch avoids the lines they change (the `DesignerApi` type, the block wrapper and
imports in `ArticlePage.tsx`; the `requestAddBelow` code in `ArticleDesigner.tsx`; the
Saved files button in `CatalogueLibrary.tsx`). Expected merge conflicts: none.

## 2. The workflow

1. **Catalogue → New article → Didactica template** (inside the *Didactica* collection,
   New article opens Didactica directly).
2. **Choose a template**: German or Chinese, preparation or synthesis, or one of *Your
   templates*. The last choice is remembered.
3. **Lesson details**: original title, translation, level, date, source, reference.
4. **Content**: *Start from the template* (empty sections and tables, ready to type in or
   print) or *Paste prepared content*:
   - **Copy the prompt** (built for the chosen template, with your details filled in),
   - give it to Claude or ChatGPT with the lesson PDF or text,
   - paste the answer. Didactica says what it recognised before you create anything.
5. **Create document** → the Catalogue designer opens with the draft (saved at once).
6. Edit freely; **Export PDF** shows the export choices and a preview of page 1.

Precedence of details: what you typed in a field → what the pasted header says → the
default (today's date; *Lingoda* for German).

## 3. Templates

| Template | Sections |
|---|---|
| German · Lesson preparation | Topic and objectives · Essential vocabulary (Deutsch / English / Note) · Useful expressions · Grammar · Questions to prepare · Notes (ruled) |
| German · Lesson synthesis | Synthesis · Vocabulary (10–15) · Reusable expressions (3–5) · Grammar · Examples · Personal discoveries (ruled) |
| Chinese · Lesson preparation | Vocabulary (汉字 / Pinyin / English) · Sentence structures · Practical examples (中文 / Pinyin / English) · Questions and exercises · Notes (ruled) |
| Chinese · Lesson synthesis | Main concepts · Selected vocabulary · Grammatical constructions · Practical sentences · Important distinctions · Revision · Personal discoveries (ruled) |

Defined in `src/lib/didactica/templates.ts`. A template sets the initial structure, the
typography (*Modern Archive*: Noto Serif with Inter) and the paper (*White*); afterwards it
limits nothing.

**Not forced**: with pasted content, a section the content has nothing for is left out
(personal sections stay as writing space), a section the template does not have is added
before your notes, and the designer lists both. Nothing in the pasted text is dropped.

**Your templates**: in a Didactica document, *Details (ⓘ) → Save as Didactica template*
copies its sections, tables (with blank rows), writing space, labels and look, without the
lesson's words, into the collection **Didactica templates**. Edit a template there like any
article; it is offered under *Your templates* and its prompt follows its own headings.
Templates are Catalogue articles, so they sync across devices.

## 4. Didactica Markdown (the import format)

```markdown
---
template: german-preparation
title: Über Umweltschutz sprechen
subtitle: Talking about environmental protection
level: B1.2
date: 16 December 2026
source: Lingoda
reference: B1.2 · Lektion 14
---

## Essential vocabulary
| Deutsch | English | Note |
| --- | --- | --- |
| die Umwelt (–) | the environment | always singular |

## Grammar
### Begründen mit *weil* und *deshalb*
*weil* sends the verb to the end of the clause.

> [!added]
> An explanation that is not in the lesson material.
```

- Every `##` heading starts a section; headings are matched to the template by name, in
  English, German or Chinese (`Wortschatz`, `生词`…). A single `#` heading before any
  section is the title.
- `### ` inside a section is a subheading. Tables, lists, **bold**, *italic* as usual.
- `> [!added]` (optionally `> [!added] Label`) marks material **not in the source**. It
  becomes a separate grey block labelled *Added · not in the source*: easy to check, keep
  or delete. The prompt tells the assistant never to invent lesson content and never to
  write *Notes* or *Personal discoveries*.
- A wrapping ```` ``` ```` fence (assistants often add one) is ignored.

Parser: `src/lib/didactica/format.ts`. Builder: `src/lib/didactica/build.ts`.

## 5. Look

One foundation for all templates (`src/components/catalogue/didactica.css`, applied to any
article that carries a *Details* block): a small accent label above the title, a quiet
details line with the optional mark, section titles in spaced capitals with a hairline,
vocabulary tables with a shaded header and the term set off in the first column,
comfortable ruled lines (7.6 mm) for handwriting. On white paper the single accent colour
is the Heuresis bordeaux; *Black and white* (a Details option, or *Printer-friendly* at
export) removes every tint. Chinese uses the Catalogue's embedded Noto Serif SC.

The mark is the epsilon of the app icon (`src/lib/catalogue/mark.ts`, now shared with
`HeuresisMark.tsx`), drawn as vectors in the PDF.

## 6. Export

For a Didactica document, **Export PDF** first shows: *Heuresis mark*, *Date*, *Source
and lesson*, *Page numbers* (never on a single page), *Printer-friendly*, with a live
preview of page 1. Choices are remembered per account on the device
(`heuresis.didactica.export.v1:<user>`); they change the exported copy only. Everything
else is the Catalogue's exporter: A4, selectable text, embedded fonts, no editor controls,
and it refuses to clip (overflow is moved in one click first).

## 7. Shared Catalogue changes (affect every article)

- **Details block** (`type: "details"`) and **Writing lines** (`divider` style `lines`,
  2–30 lines) in the model, the page, the designer toolbar and *Add block*. Older clients
  drop unknown blocks when normalising, so open such articles only with this version.
- **Tables across pages** (`stage.tsx`): a table now divides only between rows, keeps its
  header and two rows on each side, repeats the header on the next page, and the repeated
  header is removed when the parts meet again. Before, a cut could fall between two cells
  of one row and leave raw `| … |` Markdown on the next page.
- **Pinyin in PDFs** (`pdf/export.ts`): fontkit's subsetter drops composite glyphs of
  Noto Serif's Latin Extended file (ā ī ě ū č ž), which printed blank. Only that kind of
  file (it contains U+0101) is now embedded whole, and only when such a letter is used.
- **Vector marks** in the PDF painter (`.ap-vector`).

## 8. Checks

- `scripts/check-didactica.mjs` (CI): templates, the format, building (every source word
  reaches the document), empty and partial content, saved templates, the prompt, export
  preferences, model normalisation, and guards for the two shared fixes.
- `verification/tests/didactica.mjs` (browser, local harness): German preparation (paste,
  edit, add writing lines, overflow moved, reload, PDF incl. a table divided across pages),
  German synthesis + save as template + document from it, Chinese preparation (characters,
  pinyin, font in the PDF) + empty sheet, Chinese revision with export preferences
  (remembered), phone 412 × 915.
- Fixtures: `verification/fixtures/didactica/*.md` — four sample lessons written for the
  tests (not real Lingoda material).

## 9. Limitations and open questions

1. **No in-app PDF reading.** A lesson PDF goes through Claude or ChatGPT (decided
   13 December). In-app extraction would add pdf.js (~1 MB) and still need someone to
   organise the text.
2. **No built-in AI generation.** Deliberately not a prerequisite; the prompt + paste path
   costs nothing. A direct integration could reuse `assistantPrompt()` and
   `parseDidactica()` unchanged.
3. **Export preferences are per device**, like the Catalogue's other view preferences.
   Moving them to the account would need a settings table.
4. **One page is not enforced.** Readability wins: long material flows onto page 2 by the
   Catalogue's book rules. The *Notes* space may land alone on page 2.
5. **Older clients**: a version without the Details block drops it when it opens such an
   article (normalisation). Worth knowing before mixing builds on two devices.
6. **Existing failures seen while testing, not caused here**: `check-catalogue.mjs` fails
   on `main` (files.ts rule; fixed in PR #202); `verification/tests/catalogue.mjs` clicks
   the first `button.ct-create`, which on `main` is *Saved files* (removed by PR #202), and
   expects seven page layouts (there are more now).
7. **Future applications** (meeting preparation, E1 company research, LH Export reports)
   can reuse the same pieces: a template file per domain, the Details block (roles other
   than lesson details), the format and the export preferences. Different visual
   identities would be a second study-sheet stylesheet keyed by a class; nothing here is
   shared across applications yet, as requested.
