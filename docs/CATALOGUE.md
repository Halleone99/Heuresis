# Catalogue — the editorial studio

The Catalogue is a personal library of designed publications: articles, essays and
illustrated works laid out on fixed A4 pages, grouped by subject and, optionally, into
volumes. It is **independent of the Notebook**:

| | Notebook | Catalogue |
|---|---|---|
| Purpose | working knowledge: notes, lessons, Reference notes | finished, designed publications |
| Storage | `knowledge_*` tables | `catalogue_*` tables, `heuresis-catalogue-media` bucket |
| Link between them | — | only an explicit **From Notebook** action, which *copies* the text |

A Catalogue article never changes a note, and a note never changes an article. Editing,
archiving or deleting the source note leaves the article as it is (`source_note_id` is
provenance only and has no foreign key). Reference notes are ordinary Notebook notes and
are no longer shown in the Catalogue.

## Browsing and organising

The Catalogue landing page begins with **Continue**: the four articles worked with last (opened
on this device or edited anywhere), each opened where it was left. Below it is the collection
index. Each collection shows its articles in grid or list view with the date of the last edit,
by which they are sorted. The device remembers the view. Independent articles have their own
entry point.

There are no drafts and no publishing: every article can be edited (press it) and read
(**Read**, on the article or in its menu). The columns `status` and `published_at` are kept in
the database and left as they are; nothing in the interface depends on them.

**Search** (`src/lib/catalogue/search.ts`) covers all collections, from the index and from the
search of the whole app (Ctrl+K). Capitals, accents, apostrophes, hyphens and punctuation make no
difference, and the words may stand in any order. Titles come first, then where an article is
kept, then its text. A result shows the sentence, and the article opens there with the words
marked for a moment.

Open a collection's actions menu to edit its name, description or illustration. The
illustration uses the same private image storage and crop controls as article covers.

## Database

`supabase/migrations/20261030090000_catalogue_publications.sql` — additive, idempotent,
safe to run more than once. It creates:

* `catalogue_subjects` (name unique per person, order);
* `catalogue_volumes` (title, subtitle, edition, edition date, cover, subject, order);
* `catalogue_articles` (title, subtitle, author, subject, volume and order in it, status
  `draft | published`, typography and colour preset, page numbers, running header, library
  cover, `pages` as JSON — at most 400 pages and 2 MB — source kind/label/note id, soft delete);
* the private bucket `heuresis-catalogue-media` (images, 20 MB per file).

`supabase/migrations/20261124211938_catalogue_collection_details.sql` adds an optional
description and illustration to each subject. Apply it before deploying the collection
editor. Existing collections acquire an empty description and a blank illustration.

`supabase/migrations/20261213180000_catalogue_keep_newer_blocks.sql` adds a guard: every
save by a current build marks the first page with the page `format` it needs (1, or 2 with
Didactica's Details block or ruled lines), and a change of `pages` without that mark is
refused when the stored article contains format-2 content, so a build from before
Didactica cannot strip blocks it cannot show. Blocks of an unknown type are kept verbatim
and written back unchanged. Details: `docs/DIDACTICA.md`, section 8.

Every table has row-level security (owner only); clients may update only content columns,
never `id`, `user_id` or `created_at`. Removing a subject or volume leaves its articles in
place (the reference is set to empty). The migration does not read, move or alter any
Notebook data. Until it is applied, the Catalogue says that it needs the update and the
rest of the app works as before.

Saving is compare-and-swap on `updated_at`: if the same article was changed elsewhere,
the designer keeps the local edits and offers to save them as a separate draft or to open
the other version; nothing is overwritten silently. Edits made offline are queued by the existing offline layer and saved on
reconnecting. An unsaved draft is also kept on the device until it reaches the server. A save
the server could not do is tried again by itself after 3, 8, 20 and then every 60 seconds, and
at once when the device is back online.

## Creating an article

* **From Notebook** — copies the note's title, description (as subtitle) and text. `#`
  headings become section headings, quotations with a final `— Name` line become quotation
  blocks, `---` becomes a divider; examples, rules and tips stay inside the text as written.
  Handwritten sketches are not copied (the designer says how many). The words are not
  rewritten.
* **Blank Article** — one A4 page with the title block.
* **Import DOCX** — Word's title, subtitle, headings, paragraphs, bold/italic, lists, tables,
  quotations, captions and pictures (PNG, JPEG, GIF, WebP). The document is converted to
  HTML by mammoth, parsed inertly and copied through a whitelist; nothing from it is inserted
  as HTML. What could not be kept (underline, colours, unsupported pictures…) is listed in
  the designer.

**Layout** (for From Notebook and Import DOCX, remembered on the device):
* **Illustrated** (default) — a cover page with a picture frame, a drop initial at the
  opening, and one to three picture frames placed where the text breaks naturally (before
  a section, otherwise between paragraphs), alternating a wide picture above the text with
  a tall picture beside it. Only frames are added: every picture is chosen by the person.
* **Text only** — the text as it is.

A Didactica document is filed in the folder it was started from. *Details* changes the
collection, the folder and the volume.

## The designer

Fixed A4 pages (210 × 297 mm, drawn at 96 CSS px per inch and only scaled for display).
Pages can be inserted blank, duplicated, deleted (with confirmation when they hold words or
pictures) and reordered (rail drag or menu). Undo/redo covers typing and structure; saving is automatic.

**Adding** takes two small steps: first the thing itself, then, on the page, which version of it
(`src/lib/catalogue/adding.ts`, `AddMenus.tsx`). The + stands beside the selected block, or where
the page ends, and opens seven words at that place: Text, Heading, Picture, Table, Quotation, Note,
Divider. What was added offers its versions in a small bar below it, with a cross to take it away:
a note is an example, rule, comment, correction or tip; a heading large or small; a picture full
width or beside text; a divider an ornament, a line, a space or writing lines. No word or picture is
lost when the version changes. The bar goes with the selection, or once one writes where other
blocks follow. The end of the article shows the **next page** as four miniatures: Text, Picture,
Contents, Cover (*Add page* in the page list has the same four). Its layout (plain, new section,
with quotation; above text, beside text, full page; the styles of a contents page and a cover) is
chosen at the top of the new page until something is written on it.

Empty picture frames are placeholders in the designer only: they are left out when
reading and in the PDF (the text of an empty "picture beside text" is still shown).

Writing moves through the blocks as in a document. Enter at the end of a title or heading
starts a paragraph in the text below; the arrows continue into the next or previous block at a
block's last or first line; `/` at the start of a line (or Ctrl+/) offers the same seven blocks for
the caret's line and finds every other one by name, also in French and German (caption and source,
details, a table of contents and a cover page are found only there), and Ctrl+Enter adds a text block just below it, dividing the text between whole
lines; Backspace in an empty text block removes it; a click under the last block continues its
text. Tab moves a list item in or out, goes to the next cell of a table and to the next field from
a title; it never leaves the text (Escape does). While the designer or the reader is open the page
behind it is inert (`surface.ts`): a new article starts with the caret in its title, any other with
the pages holding the keyboard, so Space, the arrows and Page Down scroll at once.

**Undo** takes back one step: a sentence, a line, a stretch of deleting, or a few seconds of typing,
always between words (`TypingSteps` in `editing.ts`). The caret goes to the place of the change. A
message such as "Page 2 deleted · Undo" goes away with the next change, so its button can only undo
the change it names.

Pasting formatted text keeps its paragraphs, headings, lists, quotations, tables, bold and italic
(the clipboard is parsed inertly and nothing is inserted as HTML). Plain text written in Markdown,
such as an answer copied from Claude or ChatGPT, is formatted at once (`pastedMarkdown.ts`); one
Ctrl+Z gives back the plain text and Ctrl+Shift+V always pastes plain text. Other plain text is
pasted exactly as it is, and typed text that looks like Markdown ("# 5", "> 3 kg", "---") stays the
same text: it is stored with a backslash in front. Empty lines are content: they keep
their space on the printed page. The words being typed are committed before the page is
refreshed, closed or hidden.

On a desktop the block toolbar has its own row above the pages, so it never covers the text
and nothing moves when a block is selected (phones keep it docked at the bottom). Optional
fields (a label, subtitle, author, introduction, caption, attribution or source) appear when
they have content or are asked for with *Add a field* in the toolbar. After Escape, a selected
block is removed only with Delete and moved only with Alt+↑/↓; the plain arrows go to the
next block. "1. ", "- " or "* " at the start of a line starts a list, "2. " goes on with the
numbered list right above, "## " makes a subheading in the text and "# " a heading of the page;
Ctrl+Z straight afterwards gives back the characters as typed. A day, month and year
("13. Dezember 2026") is a date, not the thirteenth item of a list.

**Text over several blocks** (`useSpan.ts`, `src/lib/catalogue/editBlocks.ts`). Every field is
editable on its own, and a browser selection cannot leave an editable field. While the mouse is
drawn into another block, or everything is chosen with Ctrl+A twice, the fields are therefore
plain text; the next press or key makes them editable again. Such a selection can be copied, cut,
deleted, replaced by typing and pasted over. The title and the cover are never removed with it. A
copy also carries the blocks themselves (`data-heuresis-blocks`, read back as cautiously as stored
pages), so headings, pictures and boxes arrive as blocks in another article. *Select blocks* has
Duplicate (Ctrl+D) and Delete as well.

**Tables** are part of a text: the *Table* button or "/table" puts one in, Tab goes through it, and
with the caret in it the button offers rows, columns and deleting. **Pictures** can be pasted with
Ctrl+V or dropped on a page; dropped on an empty frame they fill it. *Block style* turns the
paragraph at the caret into a heading or a quotation, and those into text again. Enter on the
empty last line of an example, rule or tip leaves it; Backspace removes an emptied heading,
quotation or caption; a press on the empty part of a page goes on writing there. The toolbar shows
whether bold, italic, a subheading or a list is on at the caret.

Paragraphs start at the left. *Details → Indent paragraphs* sets an article in book style: the
first line of a paragraph that directly follows another one is indented. The choice is kept in
the article's pages (`indent`), so it needed no migration.

Blocks: cover (framed, full-bleed or plain), title & introduction, section heading with
introduction, text in one or two columns (optional drop initial), image (full, wide, half,
third; left/centre/right; edge to edge), image beside text, quotation (centred or pull),
divider (ornament, rule, space, writing lines), caption & source, details (a line of
labelled details such as level, date and source, with the optional Heuresis mark; used by
Didactica, see `docs/DIDACTICA.md`). Each block has a small set of adjustments in a toolbar
above it (docked at the bottom on phones).

**Pages flow while writing.** What no longer fits on a page goes on on the next one at once,
and comes back when there is room again; the caret stays with its words, and one Undo takes
back a change together with the pages it made. A page the app adds because the one before it
was full carries a mark (`flow` in the page JSON). Only such pages are filled, emptied and
removed. Every other page was made on purpose: its beginning never moves, whatever happens
before it, so what does not fit in front of it gets a page of its own. The page menu changes
this for one page (*Continue from page before*, *Always start on a new page*). Marks are kept
in the `pages` JSON, so there was no migration; an older version that drops them joins nothing.

The code is in `src/lib/catalogue/textFlow.ts` (dividing a text and joining it again are exact
opposites: `joinContent(divideContent(x)) === x`, with what stood at the division kept in
`seam`), `arrangePages` in `stage.tsx` (which blocks stay, which go on) and `usePageFlow.ts`
(when, and the caret). Only pages that were changed are looked at, so opening an article never
changes it. A page that was already too full when the article was opened is pointed out and
left alone until it is edited or **Move overflow to next page** is pressed. A one-page sheet
(Didactica) is never divided by itself: it offers *Fit on one page*.

Page breaks follow book rules: a paragraph is never divided so that a single line is left
alone at the foot or top of a page; a paragraph that runs on ends the page with a full,
justified line; section headings stay with their text; a table divides only between rows,
keeping its header and two rows on each side and repeating the header on the next page; an
empty picture frame that does
not fit at a page foot floats past the next text while an article is being made, as figures do
(text keeps its order; filled pictures never move). Changing the typography preset lays the
pages out again, in one Undo step with the choice.

Backspace before the first word of a text joins it to the text above, and Delete after the last
word the one below, also across a page the app added; the arrow keys cross between fields and
pages. A text divided over pages counts as one when blocks are moved, copied or put in.

After a **cover**, the article's opening does not repeat the title, subtitle and author;
it keeps only its introduction, if there is one.

Overflow is measured as the page will print: empty picture frames keep their space (so a
filled frame does not suddenly overflow), while empty optional fields shown only on a
selected block (for example "Attribution (optional)") do not count.

**Preview** opens the reader on the designer's own copy, at the page being written, so it shows
exactly what is on screen whether or not it has been saved yet, and closes back into the designer. If an
article is reopened while its last save is still running, the designer waits for that
save before opening, so it never starts from an older revision.

Presets (per article): typography **Classical** (Caslon titles, Garamond text, small
capitals), **Literary**, **Modern Archive**; colour **Warm** (#F5F0E7 / #3B2C24 / #A47D58),
**White** (#FFFFFF / #252321 / #D8D6D2), **Dark** (#211D1B / #F0E8DD / #B59670). They do not
change the app's own theme.

## Images

Uploaded images go to `heuresis-catalogue-media/<user id>/` (very large pictures are
reduced to 3600 px on the long side before upload; the flashcard bucket is not used).
Framing is non-destructive: proportion, fill or fit, zoom and focal point are stored with
the block; the file is never altered and can be re-framed at any time. Caption, a
description for screen readers, and a credit (author, licence) are kept with the image.

**Search images** queries Wikimedia Commons (`commons.wikimedia.org/w/api.php`, anonymous,
CORS). Only results that state a licence are shown; author, licence, licence link and
source page are stored with the chosen image and can be printed under it. No image is
generated or inserted without the person choosing it.

## Reading, volumes, PDF

The reader shows the same pages without any editing controls (arrow keys, zoom, Esc).
Reader and designer open an article at the page where it was left, in either of them, and keep
the place when the zoom changes. Place and zoom are remembered per article on the device
(`src/lib/catalogue/places.ts`), never in the article. The middle of the zoom control goes from
the full width to the whole page; one-page sheets start as a whole page.

The entries of a **table of contents** can be pressed in the designer and the reader. They always
stand in page order; a planned entry without a page stays behind the one it followed.
Volumes have a cover, a contents list in their own order (Roman numerals), reordering, and
previous/next while reading.

**Export PDF** paints the laid-out pages into an A4 PDF with pdf-lib: real embedded,
subset fonts (selectable and searchable text in Latin, Cyrillic and Chinese), pictures at
up to 300 dpi, page numbers and running headers as on screen. Export refuses to clip: if a
page overflows or a picture is missing it says so and offers to move the overflow first.
A volume exports as one PDF: a title page (cover picture, title, subtitle, edition and date), a contents page (as many as needed) giving the page each article starts on, then the articles in contents order with page numbers running on.

In every PDF the entries of a contents page are links, and the headings are bookmarks; in a
volume each article is a bookmark with its headings below it.

Where the file goes:

| Runtime | Result |
|---|---|
| Browser | the browser's download |
| Windows app (WebView2) | a normal download to the Downloads folder (the same mechanism as the app's other exports) |
| Android app | `HeuresisAndroidFiles.savePdf`, added to `MainActivity` by `.github/workflows/tauri-android.yml`: Downloads/Heuresis on Android 10+, the app's Documents/Heuresis folder before that. An APK built before this change says it cannot save files yet. |

## PC backup

The Windows daily backup includes the three Catalogue tables and the Catalogue image
bucket. On a server where the migration has not been applied yet, the tables are recorded
as absent and everything else is still backed up.

## Fonts

`scripts/generate-catalogue-fonts.mjs` writes
`src/lib/catalogue/pdf/fontManifest.generated.ts` from the `@fontsource` packages (EB
Garamond, Cormorant Garamond, Libre Caslon Display, Noto Serif, Inter, and Noto Serif SC
registered privately as "Heuresis Catalogue SC"). Run it again only after changing those
packages. The PDF exporter uses the WOFF files (converted to SFNT in the browser) because
fontkit cannot subset WOFF2. Latin Extended files are embedded whole: fontkit's subsetter
drops some of their composite glyphs (pinyin ā ī ě ū, Central European č ž), which would
print blank. They are loaded only when such a letter appears.

## Checks

* `scripts/check-catalogue.mjs` (CI): separation from the Notebook, migration, backup,
  model operations, conversion, framing, Commons parsing, font manifest.
* `verification/tests/catalogue.mjs` (CI, browser): see `verification/README.md`.
* `scripts/check-catalogue-editor-browser.mjs` and `scripts/check-catalogue-writing-browser.mjs`
  (CI, browser): typing, lists, saving and focus; the writing flow described above (see
  `docs/CATALOGUE_EDITOR_AUDIT_2026-12-13.md`).
