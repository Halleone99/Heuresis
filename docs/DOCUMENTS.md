# Documents

Every file in one place, in folders, each offered to Google Drive. One level only.

| Part | Where |
| --- | --- |
| The page: folders, papers, search, adding, questions | `src/components/documents/DocumentsPage.tsx` |
| One document: its pages, title, folder, reader | `PaperWindow.tsx` |
| Loading and saving; the copies in Google Drive | `useDocuments.ts`, `src/lib/catalogue/files.ts` |
| Which folders there are, and where a file goes by its name | `src/lib/catalogue/documentKinds.ts` |
| Drawing PDFs, and the small first pages | `src/lib/catalogue/paper.ts`, `pictures.ts` |
| Carrying a paper with the mouse; the folder that opens | `carry.ts` |
| Style, from the colours of the design on screen | `documents.css` |

- **Folders.** The collections of Study (German ß, Chinese 漢, Russian Ж…) with their letter and colour, then the folders
  made by hand. Nothing is written in the database for a collection: it is a folder because it exists in Study, and it is
  named there. A collection that mixes subjects ("Language mix") is shown only once a document is in it. Two folders do
  not share a colour while another is free. A folder made by hand can be renamed; it cannot be removed yet, as
  `heuresis_document_folders` gives no right to delete.
- **Sorting.** A file added inside a folder, or dropped on one, goes there. Otherwise its name decides: Chinese or Cyrillic
  writing, then the name of a language, then the words of a subject. A name that says nothing is asked about once;
  *Later* leaves it under *To file*.
- **Moving.** With the mouse, a paper is carried to a folder. With a finger or the keyboard, its folder is chosen in its window.
- **First pages.** Drawn by pdf.js from the document when it first comes on screen, then kept on this device
  (IndexedDB `heuresis-document-pictures-v1`). Nothing about them is stored on the server.
- **Saving.** A change is shown at once, and taken back with a message when it is refused. Offline, the list and the first
  pages are there; a document cannot be opened or added.
- **Google Drive**, both ways (`docs/DOCUMENTS_DRIVE.md`). Every document has its copy there within about five minutes,
  through the Google script of Ordo; meanwhile the page says that it is on the way and looks every 20 seconds. A file put
  in the Drive folder *Heuresis Documents* becomes a document: **this is how an AI assistant files one.** In the window of a
  document, the coloured Drive icon means that the copy is confirmed. Deleting a document never deletes its copy.

The tables and the bucket are those of December 2026 (`20261203164905_catalogue_saved_files.sql`,
`20261203220000_catalogue_drive_backup.sql`, `20261203223000_document_titles_and_folders.sql`); this page needs no migration.

Checks: `node scripts/check-document-folders.mjs` (sorting and folders) and `node scripts/check-documents-browser.mjs`
(the page in a browser).
