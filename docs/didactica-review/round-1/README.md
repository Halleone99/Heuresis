# Didactica — review evidence (draft PR)

Screenshots and PDFs produced by `verification/tests/didactica.mjs` against the local
harness on 13 December 2026, from the fixtures in `verification/fixtures/didactica/`
(sample lessons written for the tests, not real Lingoda material).

This folder exists only for reviewing the pull request. Drop the commit
"Didactica: review evidence" before merging.

| File | What it shows |
|---|---|
| 01-new-document.png | Catalogue → New article → Didactica template |
| 02-paste-prepared-content.png | Paste mode: prompt, pasted answer, what was recognised |
| 03-designer-german-preparation.png | The document in the Catalogue designer |
| 04-export-preferences.png | Export choices with the first-page preview |
| 05-your-templates.png | A saved template offered for the next lesson |
| 06-save-as-template.png | Details panel → Save as Didactica template |
| 07-designer-chinese-preparation.png | Chinese preparation in the designer |
| 08-phone-412x915.png | Phone: templates, paste, designer, Details toolbar |
| pdf-*.png | PDF pages rendered with poppler at 110 dpi |
| *.pdf | The exported PDFs |

`german-preparation.pdf` includes the test's own edits (a sentence typed into the first
section and six writing lines added below it), which push its tables onto page 2: it is
the example of a table divided across pages with its header repeated.
`chinese-revision-print.pdf` is exported with Date and the mark off and Printer-friendly on.
