# Didactica — review evidence (branch `review/didactica-evidence-2026-12-13`)

Review-only material for draft PR #204. It is **not** part of the feature branch and is
never merged. All of it comes from `verification/tests/didactica.mjs` against the local
harness, using the fixtures in `verification/fixtures/didactica/` (sample lessons written
for the tests, not real Lingoda or class material).

## round-2/ — consolidation pass (13 December 2026, evening)

| File | What it shows |
|---|---|
| overview-colour.png, overview-print.png | The four templates from the sample lessons, colour and printer-friendly, every page |
| pdf-*-colour-p*.png / pdf-*-print-p*.png | Each PDF page rendered with poppler at 100 dpi |
| *-colour.pdf, *-print.pdf | The exported PDFs |
| 01-new-document.png | New article → Didactica template |
| 02-fast-path-paste.png | An assistant's answer pasted with Ctrl+V outside a field; template detected from it |
| 03-export-preferences.png | Export choices with the first-page preview |
| 04-designer-chinese-one-page.png | The Chinese preparation, set Compact automatically to fit one page |
| 05-older-build-save-refused.png | A real build of `main` editing a Didactica document: “Not saved”, server untouched |
| 06-older-draft-not-applied.png | A device draft from an older version is not applied; keep it apart or discard it |
| 07-your-templates.png | A saved template offered for the next lesson |
| 08-phone-412x915.png | Phone: templates, paste, designer, Details toolbar |
| 09-long-table-three-pages.png, long-table.pdf | A 70-row vocabulary table across three pages, header repeated |

Page counts with the sample lessons: German preparation 2, German synthesis 2, Chinese
preparation 1 (Compact), Chinese revision 2. On every second page the notes extend to the
foot of the page.

## round-1/ — first draft (13 December 2026, afternoon)

The screenshots and PDFs attached to the PR's first version (before the consolidation
pass): the earlier, looser layout, where the notes could end alone on page 2.
