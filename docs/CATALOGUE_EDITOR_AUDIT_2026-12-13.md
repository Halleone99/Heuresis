# Catalogue editor: writing audit, 13 December 2026

The question was whether thirty minutes of writing a structured document in the Catalogue can
pass without thinking about the editor. The editor was tested in the real application in
Chrome: the whole app, signed in, against an in-memory stand-in for Supabase. Realistic sessions
were run on a desktop window (1440 × 900) and on a phone-sized touch screen (412 × 915):

- an essay with a title, headings and paragraphs;
- a German grammar explanation with lists and callouts;
- inserting, deleting and moving blocks inside existing text;
- selecting and formatting across paragraphs;
- pasting from a web page;
- leaving, refreshing and reopening the article.

Every finding below was reproduced in that browser. Each fix is covered by
`scripts/check-catalogue-writing-browser.mjs`.

Nothing here changes how articles are stored. There are no migrations, and the text format is
the Markdown the editor already writes. The offline save, the device copy and the conflict
handling are unchanged. The one addition is that the article is also saved when the page is
hidden, through the same save path.

## Findings, by how much they interrupt writing

| # | Problem | How to reproduce | Cause | Status |
|---|---|---|---|---|
| 1 | **The last words typed are lost on refresh or when the window closes** | Type a few words and refresh straight away (or close the app). The words are gone, also from the device copy. | A text field commits its words 0.22 s after the last keystroke. The device copy written on unload was taken before that, from the article in memory. | **Fixed.** The field being typed in is committed first on `beforeunload`, `pagehide` and when the page is hidden, and the article is saved when hidden. The caret is kept. |
| 2 | **Enter in the title or a heading leaves the caret nowhere** | Type a title or heading, press Enter, keep typing. The keystrokes go nowhere. | Single-line fields blurred themselves on Enter. | **Fixed.** Enter at the end of a title or heading starts a new paragraph in the text below, or a new text block if none follows. In the other one-line fields (labels, author, attribution, source), Enter moves to the next field. |
| 3 | **Undo drops the caret** | Type, press Ctrl+Z, keep typing. The keystrokes go nowhere. | Undo blurred the field so that it could re-read its content. | **Fixed.** After undo or redo the caret returns to the same field, at the same character position. |
| 4 | **A block chosen at the caret lands after the whole text block** | In a long text block, put the caret after the first paragraph, press Enter, then `/` and choose a heading (or press Ctrl+Enter). The heading goes to the end of the block, and an empty line is left behind. | Insertion always used "after this block". | **Fixed.** The text block is divided between whole lines, never inside a sentence. `/` places the block at the caret's line. Ctrl+Enter places it just below that line. The empty line made for the block is dropped. Choosing a block in an empty text block replaces it. Undo restores the text in one step. |
| 5 | **The `/` menu does not open on a new empty line** | Press Enter at the end of a paragraph, then `/`. A slash is typed instead. | On an empty line the caret sits in the paragraph element, not in a text node, so the start-of-line test failed. | **Fixed.** |
| 6 | **The block toolbar hides the line above** | Click into any block below another. The floating toolbar covers 27 of the 28 px of the previous block's last line. | It is positioned 10 px above the selected block, on top of the block before it. | **Fixed** (decision A). The toolbar has its own row above the pages on desktop. Phones keep the docked toolbar. |
| 7 | **Clicking a heading or the title moves the page** | Click a section heading: the text below moves down 108 px (42 px on a phone). Click the title: 180 px. Click elsewhere and it moves back. | Optional fields (label, introduction, subtitle, author) appear whenever their block is selected, so the heading itself moves under the pointer, and a double-click can land on a different word. | **Fixed** (decision B). Empty optional fields appear only when asked for with *Add a field* in the toolbar. A field with content is always shown, and an empty one hides again when its block is left. |
| 8 | **No way through the document by keyboard** | ArrowDown on the last line of a block, or ArrowUp on the first, does nothing. | Each block is its own field. | **Fixed.** The arrows continue into the next or previous field and keep the horizontal position where they can. Selection mode keeps its own arrow keys. |
| 9 | **Pasting from a web page, Word or Google Docs** | Paste formatted text. Every paragraph is followed by an empty line, and headings, bold, italics and lists are lost. | Only the plain-text clipboard was read, and it separates paragraphs with blank lines. | **Fixed.** The HTML clipboard is parsed inertly (no scripts, no image loads) and converted to the article's own format: paragraphs, headings, lists, quotations, tables, bold, italic. Underline, links and colours are left out. Google Docs' outer `<b>` and the computed styles of a rendered page are not taken as bold or italic. Plain text, including Ctrl+Shift+V, is inserted exactly as before. |
| 10 | **Escape, then Backspace, deletes the whole block** | Press Escape while writing, then Backspace to correct a letter. The block is removed (there is an Undo toast). After Escape, the arrows also move the block. | Escape selects the block. In that state Delete/Backspace remove it and the arrows reorder it. | **Fixed** (decision C). Only Delete removes a selected block, and only Alt+arrows move it. Backspace does nothing, and the plain arrows go to the next block. The "Select blocks" mode is unchanged. |
| 11 | **An empty block cannot be removed with Backspace** | Empty a text block and press Backspace. Nothing happens. | — | **Fixed.** Backspace in an empty text block removes it, and the caret moves to the end of the previous field. |
| 12 | **Clicking below the last block does nothing** | Click in the empty part of a page under the text. | — | **Fixed.** The caret goes to the end of the last text block on that page. |
| 13 | **Empty lines used for spacing look empty and are measured as nothing** | Make a text block of empty lines between two blocks. "Write, or paste text…" covers them, and overflow is measured as if they were not there, so a page could overflow when printed without warning. | Whitespace-only text counted as empty. | **Fixed.** Only a block with no text and no lines is empty. |
| 14 | **The heading toolbar's Bold and Italic did not format the heading** | Select a word in a heading and click Bold. Nothing changes, and the caret jumps into the heading's introduction. | The buttons acted on the introduction field. | **Fixed.** The buttons are removed from the heading toolbar. Ctrl+B and Ctrl+I still work in the introduction. |
| 15 | **Writing past the bottom of a page** | Keep writing at the foot of a page. The text runs below the page, a warning appears, and "Move overflow to next page" has to be clicked for each page. | Fixed A4 pages are laid out only on request. | **Approved, next PR** (decision D). |
| 16 | **Writing on a phone** | Open an article on a phone. Body text is drawn at 7.4 px at "Fit". The top bar takes three rows, and the docked toolbar holds 17 controls in a horizontal scroller. | The page is a scaled A4 sheet. | **Approved, next PR** (decision E). |
| 17 | **"1. " at the start of a line becomes a numbered list** | Type `1. Person Singular: ich`. It becomes list item 1 (the same happens for `- ` and `* `). | Markdown-style shortcut. | **Fixed** (decision F). The shortcut stays, but Backspace or Ctrl+Z straight afterwards gives back the characters as typed. |
| 18 | **Two different kinds of subheading** | The H button in the text toolbar makes a small italic heading inside the text. The Subheading block is a separate, bolder heading. | Two independent features. | For the second audit. |

### Reported but not reproduced

- **Spaces.** Single, repeated, leading and trailing spaces were all typed correctly, kept after
  saving and reopening, and shown as typed (`white-space: pre-wrap`). This held in text, in
  headings, and at the end of a full justified line. If the problem still happens, it is
  probably specific to the Windows app's WebView2 or to an Android keyboard; the exact steps
  are needed.
- **Mouse drag selection.** Under automation, a drag that started in a block sometimes
  produced no selection. It also happened in a copy of the page with no application code and
  depended on timing, so it is not attributed to the editor. Worth one check by hand on Windows.

## Before and after

`/` on a new line after the first paragraph, choose Subheading, type it, press Enter, keep writing.

| Before | After |
|---|---|
| ![](audit/catalogue-editor-2026-12-13/before-1-slash-insert.png) | ![](audit/catalogue-editor-2026-12-13/after-1-slash-insert.png) |

Pasting a passage from a web page:

| Before | After |
|---|---|
| ![](audit/catalogue-editor-2026-12-13/before-2-paste.png) | ![](audit/catalogue-editor-2026-12-13/after-2-paste.png) |

A text block of empty lines used as spacing:

| Before | After |
|---|---|
| ![](audit/catalogue-editor-2026-12-13/before-3-empty-lines.png) | ![](audit/catalogue-editor-2026-12-13/after-3-empty-lines.png) |

## Decisions (13 December)

**A, B, C and F were approved and are done in this PR.**

| A. Toolbar in its own row | B. Optional fields on request |
|---|---|
| ![](audit/catalogue-editor-2026-12-13/after-A-toolbar-row.png) | ![](audit/catalogue-editor-2026-12-13/after-B-add-a-field.png) |

**D and E were approved and are next, as separate PRs.** They rest on one principle: *the
writing experience adapts to the device; the publication respects the document format.*

- **D. Automatic redistribution of overflow.** Content flows to the next page by itself, but
  page breaks made on purpose (a new page, a cover, a page moved by hand) are never changed.
- **E. Phones.** A reflowing writing view of the same blocks; the A4 page stays for Preview
  and export.

**The spacebar issue stays open.** It was not reproduced, which does not show that it is gone.

## For a second, deeper audit

- Selecting and copying across several blocks. Each block is its own field, so a selection
  cannot span blocks.
- Backspace at the start of a non-empty text block, merging it with the text above.
- The two kinds of subheading (finding 18).
- The phone top bar and docked toolbar (finding 16), and on-screen keyboard behaviour on a
  real Android device. A keyboard cannot be emulated here.
- The Windows app (WebView2): spaces, drag selection, and closing the window right after typing.
- Writing across page breaks with "Move overflow", together with undo.

## Verification

### First round (13 December, afternoon)
- `tsc --noEmit` and `npm run build` pass.
- New `scripts/check-catalogue-writing-browser.mjs`, added to `check.yml`.
- The existing Catalogue editor and rich editor browser checks pass.

### Second round: the combined state, the real database and the four scenarios
The checks ran on `main` + #202 + #201 + this PR + #204, merged in that order. The only
conflicts were with #204: two added imports, one line that both PRs extended, and a README
paragraph. All were resolved by keeping both sides.

- **The three red GitHub workflows on this PR** ("Check Heuresis", "Review and Sorting
  acceptance", "Heuresis browser regressions") **are pre-existing.** They fail in the same way
  on `main` and on every open PR (#200, #201, #204), and pass only on #202, which repairs them.
- **All 68 checks in `check.yml` pass on the combined state**, including the writing check
  (14 groups) and the Didactica check.
- **Against the real database** (PostgreSQL 16 + PostgREST 12 built from every migration, as
  CI does), every suite of both regression workflows passes: the Learn five-exercise
  integration, relearn, Android Sort, the clarity and regression scenarios, Review v3, study
  polish, Android tablet, Catalogue, Didactica, and the Catalogue migration.
- **1. Rapid writing, immediate close, reopen (real database).** A sentence typed at full
  speed, with the window closed at once, was shown in full on reopening and then saved to the
  database. The last words reach the device copy about 0.6 s after the last key and the
  database about 1.3 s after it. Only a hard crash within that half second could lose them,
  never a normal close.
- **2. German, Russian and Chinese input.** Umlauts, ß and Cyrillic are typed and saved
  exactly, in text and headings. With Chinese IME composition (as Chrome delivers it), the
  composed characters land as chosen. Enter, Space, the arrows and Backspace pressed during a
  composition never move the caret, insert or remove a block, or start a list. Text, title and
  headings are saved and reopened exactly.
- **3. Undo after inserting blocks within formatted text.** Bold, italic, lists and
  strikethrough are kept when a block is inserted. Two undos restore the text exactly, and redo
  brings the insertion back. Ctrl+Enter inside a list keeps the list whole, and undo takes a
  formatted paste back.
- **4. Didactica, page overflow and the revised editor.** #204's own suite passes: template,
  pasted content, insertion, writing lines, moving overflow to the next page, the table divided
  between rows with its header repeated in the PDF, and reopening. It was also run with the new
  editing behaviour inside a lesson document (see the PR).
- Found and fixed while verifying: a fresh list item counted as an empty block, so Backspace
  there removed the block instead of giving back "1. ".
- **Still not covered:** the Windows app (WebView2) and a real Android keyboard. These need a
  check on the devices.
