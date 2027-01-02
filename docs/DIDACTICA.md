# Didactica — lesson documents from templates

*From source material to a beautiful, useful document in minutes. Didactica standardises
presentation, not thought.*

Didactica is the template layer of the **Catalogue**. It produces structured A4 lesson
documents (German and Chinese, preparation and synthesis) that open in the existing
Catalogue designer, where every part remains an ordinary, editable block. There is no
second editor, no new table and no new dependency; one small migration adds a guard so
that builds from before Didactica cannot strip its blocks (section 8).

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
| Templates | — | Five built-in templates (one is a one-page sheet in three looks), saved templates |
| Structured import | DOCX import, From Notebook | Didactica Markdown (for Claude, ChatGPT…) |
| Export preferences | Page numbers, running header per article | Mark, date, source, page numbers, printer-friendly, remembered |
| Metadata line, writing space | — | *Details* block, *Writing lines* divider |

Coordination: this branch is rebased on `main` after #202 (consolidation pass). It merges
cleanly with #201 (contextual Add Block) and #203 (editor writing audit), alone or both,
and the stacked tree passes the Catalogue, Didactica and #203 writing checks. Edits stay
clear of the lines they change (the `DesignerApi` type, the block wrapper, the imports
after `wikimedia` and the field components in `ArticlePage.tsx`; `requestAddBelow`, the
`addBlock` creation line and the opening hunks in `ArticleDesigner.tsx`).

## 2. The workflow

1. **Catalogue → New article → Didactica template** (inside the *Didactica* collection,
   New article opens Didactica directly).
2. Choose **Language** and **Document type**: *One page* (German, the default), *Preparation* or
   *Synthesis*. For *One page*, choose the **Look**: *Clear*, *Professional* or *Literature*. Each is
   shown as the real page, with the pasted lesson as soon as there is one. Didactica remembers the
   last choices on this device.
3. **Copy prompt** and give it to Claude or ChatGPT with the lesson PDF or text.
4. **Paste prepared content** with the Paste button or Ctrl/⌘+V. Didactica reads the
   lesson details, selects a recognised template named in the answer, and shows a preview.
5. **Create document** (or **Ctrl/⌘+Enter**). The saved draft opens in the Catalogue
   designer. Didactica tries Compact spacing if that can fit the document on one page.
6. Edit the draft and use **Export PDF** to preview and print it.

Open **Advanced options** to edit the detected details, choose a collection or one of your
saved templates, or create an empty template for writing or printing. Typed details take
precedence over the pasted header, followed by defaults (today’s date and Lingoda for German).

## 3. Templates

| Template | Sections |
|---|---|
| German · One page | Kurz gesagt · Das Wichtigste (with the lesson's own heading) · Wortschatz (Deutsch / English) · Grammatik (only if the lesson has it) · Redewendung · Weitere Redewendungen (only if the lesson has them) · Später ergänzt (the words chosen by hand, then open space) |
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

### The one-page sheet and its three looks (17 December 2026)

A German lesson on one page, to be read on the computer, designed with Thomas. The **look** is a
property of the Details block (`look`), so it can be changed at any time in the designer's top bar;
the content never changes with it.

| Look | Page |
|---|---|
| **Clear** | White, Newsreader, a blue-green italic heading for every part; summary and key points side by side |
| **Professional** | White and navy, Source Serif 4, a double line at the top; the summary first, the key points in a row, words in three columns |
| **Literature** | Cream and burgundy, EB Garamond, a large initial and small capitals; the words and the space for later on soft panels |

- **Blocks stay ordinary.** `src/lib/didactica/sheet.ts` recognises each part (by its heading, or by
  its form when the lesson has its own heading, such as “Warum Serien?”) and gives it a place in
  the page's grid; `src/components/catalogue/sheets.css` sets the three looks. Sections added by
  hand are shown like the others.
- **Headings a look does not print** (*Kurz gesagt*, the key points, *Redewendung* in Professional and
  Literature) stay in the document. In the designer they are noted in the margin.
- **One page.** If a lesson is too long, the spacing becomes *Compact*, then *tight* (body text never
  below 10.9 pt); only then does it continue on a second page. Twenty words, grammar and an idiom
  fit in every look. When a sheet grows too long later, the designer offers **Fit on one page**.
- **Später ergänzt** takes the rest of the page. It starts with an empty pair of words: **Tab** goes to
  the translation, **Enter** starts a new pair (from an empty pair it leaves the table, for a free
  note). The same keys work in every Didactica vocabulary table, so a word can also be added in
  the middle of the *Wortschatz*. A pair left empty is not printed.
- **The top line (2 January 2027).** The Heuresis logo, where the lesson comes from, its level and its date in German. No
  lesson code: a `reference` in the pasted header is not shown. *Logo* in the Details toolbar, and *Heuresis mark* at
  export, remove the logo.
- **Literature is the look of a new sheet**, until another one is chosen on the device.
- **Wortschatz is the lesson's own vocabulary; Später ergänzt has the words Thomas chose.** The prompt asks for it in this
  way: an assistant writes *Später ergänzt* only with words it was given.
- **Example sentences.** A sentence in italics after a translation (`| verzweifeln | to despair *Sie verzweifelt an der
  Aufgabe.* |`) is set on its own line under the word. It must end like a sentence.
- **Key points and idiom** are tidied on import whichever way the assistant punctuated them
  (`tidySheetPart`): only marks change, never words.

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
article made from a Didactica template or carrying a *Details* block): a small accent label
above the title, a quiet details line with the optional mark, section titles in spaced
capitals with a hairline, vocabulary tables with a shaded header and the term set off in
the first column, label-only callouts, ruled lines (7.2 mm) for handwriting. Body text is
Noto Serif 9.4 pt.

**One page preferred, never a near-empty page.** Writing lines at the very end of a study
document extend to the foot of the last page (their count is the minimum), so a sheet ends
in useful writing space rather than a few lines and white space. A last page holding only
the notes goes back onto the page before when at least three lines fit there. *Compact*
(on the Details toolbar) is about 8 % denser (8.9 pt); a new document is set Compact
automatically only when that brings it to one page. Long material still flows onto a
second page by the Catalogue's book rules: readability wins. On white paper the single accent colour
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
  2–30 lines) in the model, the page and the designer toolbar; added with `/details` and as a
  version of *Divider*.
- **Blocks from newer versions are kept** (section 8), and every save marks its pages
  with the format it needs.
- **Tables across pages** (`stage.tsx`): a table now divides only between rows, keeps its
  header and two rows on each side, repeats the header on the next page, and the repeated
  header is removed when the parts meet again. Before, a cut could fall between two cells
  of one row and leave raw `| … |` Markdown on the next page.
- **Pinyin in PDFs** (`pdf/export.ts`): fontkit's subsetter drops composite glyphs of
  Noto Serif's Latin Extended file (ā ī ě ū č ž), which printed blank. Only that kind of
  file (it contains U+0101) is now embedded whole, and only when such a letter is used.
- **Paragraph and subheading cuts** (`stage.tsx`): a cut at the start of an element moves the
  whole element; before, an empty heading was left behind and printed as a literal `##`.
- **Study tail** (`stage.tsx`, study documents only): a notes-only last page goes back onto
  the page before when at least three lines fit.
- **Vector marks** in the PDF painter (`.ap-vector`).
- **Rounded corners, small capitals and an initial inside a span** in the PDF painter, for the looks.
  Pages that use none of them are painted exactly as before (compared pixel by pixel).
- **Two font families** for the looks, Newsreader and Source Serif 4 (`@fontsource`, SIL Open Font
  Licence), loaded only when a page uses them.

## 8. Older and newer versions (data integrity)

Heuresis runs as several builds at once (the web app, an installed Windows app, an Android
APK), each with its own copy of the code. A build from before this change does not know the
Details block or ruled lines: on opening an article it drops the Details block and turns
ruled lines into an ornament, and would save the article that way.

That cannot be fixed inside the old builds, so it is handled in three layers:

1. **From this version on, unknown blocks are kept.** A block of a type this version does
   not know is preserved verbatim (a short note in the designer, nothing when reading or in
   PDFs) and written back unchanged. Future block types therefore survive in this version.
2. **The database refuses a stripping save.** Every save by this version marks the first
   page with `format` (1, or 2 with Didactica blocks). Migration
   `20261213180000_catalogue_keep_newer_blocks.sql` adds a trigger: a change of `pages`
   without that mark is refused when the stored article contains format-2 content. An old
   build then shows *Not saved* and keeps the edit on its device; the server copy is
   untouched. Renaming, moving and deleting still work, and **articles without Didactica
   blocks (all 21 existing ones) are never affected, by any build.**
3. **No silent restore of a stale draft.** A device draft written by an older version is
   never applied over an article with newer blocks; a bar offers to keep it as a separate
   draft or discard it.

Verified against a real build of `main` (`HEURESIS_OLD_URL`, see the test) and through the
API exactly as an old build saves.

**The look** (17 December) needs no migration. A build from before it can open and edit a one-page
sheet; it shows it as an ordinary lesson document and drops the look when it saves. The text is safe,
and an up-to-date build finds the look again from the document's label (`sheetLook` in `model.ts`),
the one it was made with.

### Release order

1. **Apply the migration** in the Supabase SQL editor (`personal-os` project). It is
   additive, idempotent, changes no row, and is harmless to every current build.
   Removing it: `drop trigger catalogue_articles_keep_newer_blocks on public.catalogue_articles;`
2. **Merge**; Vercel deploys the web app.
3. **Build and install** the Windows app (`windows:latest` / the Windows workflow) and the
   Android APK from the new `main`.
4. Until a device is updated, it can **read** Didactica documents (without the details line;
   ruled lines appear as an ornament) but **cannot save edits to them**; it says so and
   keeps the edits. Everything else works as before.

Do step 1 before testing the preview with real data (the preview uses the same database).

## 9. Trying it with real lesson material

1. Make sure step 1 above is done.
2. Open the PR preview (`heuresis-git-feature-didactica-templates-thomas98.vercel.app`) on
   the PC. *Catalogue → New article → Didactica template.*
3. **German, before a Lingoda lesson**: *German · Lesson preparation* → *Paste prepared
   content* → **Copy the prompt** → in Claude or ChatGPT attach the lesson PDF and paste the
   prompt → copy the answer's code block → back in Heuresis press **Ctrl+V** → check the
   recognised line → **Ctrl+Enter**.
4. Read it against the PDF: anything missing, anything invented, anything not in a grey
   *Added* box that should be? Edit a line, add a block, **Export PDF**, print.
5. **After the lesson**: the same with *Lesson synthesis*; add your own discoveries by hand.
6. **Chinese**: the same with the teacher's material and the Chinese templates.
7. Note for each: minutes from opening the PDF to the printed sheet, what you had to fix by
   hand, and anything that looked wrong on paper.

## 10. Checks

- `scripts/check-didactica.mjs` (CI): the one-page sheet (same text in every look, the plan of the
  page, tidying, lost looks, own templates), templates, the format, building (every source word
  reaches the document), empty and partial content, saved templates, the prompt, export
  preferences, model normalisation, and guards for the two shared fixes.
- `verification/tests/didactica.mjs` (browser, local harness): German preparation (paste,
  edit, add writing lines, overflow moved, reload, PDF incl. a table divided across pages),
  German synthesis + save as template + document from it, Chinese preparation (characters,
  pinyin, font in the PDF) + empty sheet, Chinese revision with export preferences
  (remembered), older builds (refused stripping save, ordinary articles unaffected, future
  block kept, stale draft not applied; plus a real old build with `HEURESIS_OLD_URL`),
  gallery of the four templates in colour and printer-friendly, the fast path (Ctrl+V
  anywhere, template from the answer, Ctrl+Enter, timed), phone 412 × 915; one-page sheets (the
  three looks with a pasted lesson, words added later, changing the look and undoing it, PDFs, a
  lesson that is too long, an empty sheet, an own template, a save by an older build).
- CI: both Didactica steps run even when an earlier, pre-existing failure stops the rest.
- Fixtures: `verification/fixtures/didactica/*.md` — five sample lessons written for the
  tests (not real Lingoda material).

## 11. Limitations and open questions

1. **No in-app PDF reading.** A lesson PDF goes through Claude or ChatGPT (decided
   13 December). In-app extraction would add pdf.js (~1 MB) and still need someone to
   organise the text.
2. **No built-in AI generation.** Deliberately not a prerequisite; the prompt + paste path
   costs nothing. A direct integration could reuse `assistantPrompt()` and
   `parseDidactica()` unchanged.
3. **Export preferences are per device**, like the Catalogue's other view preferences.
   Moving them to the account would need a settings table.
4. **One page is preferred, not forced** for preparations and syntheses. Of the four sample lessons, the Chinese
   preparation fits one page (Compact); the others need two, with the notes filling page 2.
5. **Older builds** can read Didactica documents but not edit them until updated (section 8).
6. **Found while testing, not caused here**: toasts are drawn behind the Catalogue designer
   (the app root isolates its stacking context), so designer toasts are invisible; Didactica
   uses in-designer bars instead. (The CI failures seen on the first draft were fixed by
   #202; on the rebased branch every static check, the Catalogue browser suite and the
   Catalogue migration test pass.)
7. **The one-page sheet is German only.** Chinese needs a third column (pinyin) in the vocabulary of
   each look.
8. **Future applications** (meeting preparation, E1 company research, LH Export reports)
   can reuse the same pieces: a template file per domain, the Details block (roles other
   than lesson details), the format and the export preferences. Different visual
   identities would be a second study-sheet stylesheet keyed by a class; nothing here is
   shared across applications yet, as requested.
