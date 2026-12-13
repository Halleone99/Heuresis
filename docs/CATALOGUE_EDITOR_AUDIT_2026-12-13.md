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
| 6 | **The block toolbar hides the line above** | Click into any block below another. The floating toolbar covers 27 of the 28 px of the previous block's last line. | It is positioned 10 px above the selected block, on top of the block before it. | **Needs a decision** (question A). |
| 7 | **Clicking a heading or the title moves the page** | Click a section heading: the text below moves down 108 px (42 px on a phone). Click the title: 180 px. Click elsewhere and it moves back. | Optional fields (label, introduction, subtitle, author) appear whenever their block is selected, so the heading itself moves under the pointer, and a double-click can land on a different word. | **Needs a decision** (question B). |
| 8 | **No way through the document by keyboard** | ArrowDown on the last line of a block, or ArrowUp on the first, does nothing. | Each block is its own field. | **Fixed.** The arrows continue into the next or previous field and keep the horizontal position where they can. Selection mode keeps its own arrow keys. |
| 9 | **Pasting from a web page, Word or Google Docs** | Paste formatted text. Every paragraph is followed by an empty line, and headings, bold, italics and lists are lost. | Only the plain-text clipboard was read, and it separates paragraphs with blank lines. | **Fixed.** The HTML clipboard is parsed inertly (no scripts, no image loads) and converted to the article's own format: paragraphs, headings, lists, quotations, tables, bold, italic. Underline, links and colours are left out. Google Docs' outer `<b>` and the computed styles of a rendered page are not taken as bold or italic. Plain text, including Ctrl+Shift+V, is inserted exactly as before. |
| 10 | **Escape, then Backspace, deletes the whole block** | Press Escape while writing, then Backspace to correct a letter. The block is removed (there is an Undo toast). After Escape, the arrows also move the block. | Escape selects the block. In that state Delete/Backspace remove it and the arrows reorder it. | **Needs a decision** (question C). |
| 11 | **An empty block cannot be removed with Backspace** | Empty a text block and press Backspace. Nothing happens. | — | **Fixed.** Backspace in an empty text block removes it, and the caret moves to the end of the previous field. |
| 12 | **Clicking below the last block does nothing** | Click in the empty part of a page under the text. | — | **Fixed.** The caret goes to the end of the last text block on that page. |
| 13 | **Empty lines used for spacing look empty and are measured as nothing** | Make a text block of empty lines between two blocks. "Write, or paste text…" covers them, and overflow is measured as if they were not there, so a page could overflow when printed without warning. | Whitespace-only text counted as empty. | **Fixed.** Only a block with no text and no lines is empty. |
| 14 | **The heading toolbar's Bold and Italic did not format the heading** | Select a word in a heading and click Bold. Nothing changes, and the caret jumps into the heading's introduction. | The buttons acted on the introduction field. | **Fixed.** The buttons are removed from the heading toolbar. Ctrl+B and Ctrl+I still work in the introduction. |
| 15 | **Writing past the bottom of a page** | Keep writing at the foot of a page. The text runs below the page, a warning appears, and "Move overflow to next page" has to be clicked for each page. | Fixed A4 pages are laid out only on request. | **Architectural** (question D). |
| 16 | **Writing on a phone** | Open an article on a phone. Body text is drawn at 7.4 px at "Fit". The top bar takes three rows, and the docked toolbar holds 17 controls in a horizontal scroller. | The page is a scaled A4 sheet. | **Needs a decision** (question E). |
| 17 | **"1. " at the start of a line becomes a numbered list** | Type `1. Person Singular: ich`. It becomes list item 1 (the same happens for `- ` and `* `). | Markdown-style shortcut. | Kept. It is useful, but it can surprise in grammar notes (question F). |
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

## Questions that need a decision

**A. The block toolbar** (finding 6, screenshot `question-toolbar-covers-line.png`).
1. *Recommended:* dock it in one fixed place at the top of the writing area on desktop, as it
   already is at the bottom on phones. It never covers text and never moves.
2. Keep it floating, but in the page margin beside the block.
3. Keep it as it is, and fade it out while typing until the pointer moves.

**B. Optional fields that appear on selection** (finding 7).
1. *Recommended:* an empty optional field (label, introduction, subtitle, author, caption,
   attribution, source) stays hidden until it is asked for from the block toolbar ("+ Introduction").
   A field with content is always shown. Nothing moves when a block is clicked.
2. Keep the current behaviour.

**C. Escape, then Backspace or the arrows** (finding 10).
1. *Recommended:* keep Escape to select a block, but only remove or move it with explicit
   keys: Delete for removal, Alt+arrows (already supported) for moving. Backspace and the plain
   arrows would then never act on a whole block.
2. Keep the current behaviour (an Undo toast follows a removal).

**D. Overflow while writing** (finding 15).
1. Flow automatically as soon as typing stops for a moment on an overflowing page.
2. *Recommended for now:* keep manual flow, but run it on leaving the article, previewing and
   exporting, which already check overflow.
3. Keep it as it is.

**E. Phones** (finding 16, screenshot `question-phone-text-size.png`).
1. *Recommended:* on phones, write in a reflowing reading-width view of the same blocks
   (no A4 scaling) and keep the A4 page for Preview. This is the larger change.
2. Zoom to the text column instead of the whole page (about 10 px text), and move typography,
   colour, Preview and Export into one menu so that the top bar is a single row.

**F. List shortcuts** (finding 17). Keep them; or keep them and let Backspace straight after
the conversion turn the list back into the typed "1. ".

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

- `tsc --noEmit` and `npm run build` pass.
- **New:** `scripts/check-catalogue-writing-browser.mjs` covers findings 1–5, 8, 9 and
  11–14. It passed six consecutive runs, and it is added to `check.yml`.
- The existing `check-catalogue-editor-browser.mjs` and `check-rich-editor-browser.mjs` pass.
- 66 of the 67 checks in `check.yml` pass. `check-catalogue.mjs` fails identically on `main`
  (the Docs folders table); #202 fixes it.
- Not run here: the end-to-end suites in `verification/tests`, which need the local PostgreSQL
  and PostgREST stack.
- This branch merges cleanly with #201 (contextual Add Block button) and #202 (consolidation pass).
