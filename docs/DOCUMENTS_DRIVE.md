# Documents and Google Drive

Heuresis → Documents keeps its files in the private bucket `heuresis-catalogue-files` (`<user>/<document>`), 25 MB each. Google Drive is linked to it both ways, by the method of Engines (`docs/E1_DOCUMENTS.md` there), through the Edge Function `heuresis-drive-backup`.

## For an AI assistant: filing a document

When the person gives a file and a place such as *Heuresis → Deutsch* or *Documents → Templates*, put the file in Google Drive with the Google Drive connector. Nothing else is needed: no sign-in, no browser, no access to the database.

1. **Find the folder.** Search Drive for the folder titled **Heuresis Documents** that has the public property `heuresisOwner`. It may have been moved or renamed: the property is the proof. Do not make another one, and no folders inside it: they are not read.
2. **Skip what is there already.** Search that folder for the same title. Same title and same size: the file is filed, say so and stop.
3. **Upload the file into it**, as it is:

| Field of the connector (`create_file`) | Value |
| --- | --- |
| `title` | the original file name, unchanged, with its ending: `German Lesson - Clear.pdf` |
| `parentId` | the ID of *Heuresis Documents* |
| `contentMimeType` | the real type: `application/pdf` |
| `base64Content` | the whole file, unchanged |
| `disableConversionToGoogleType` | `true`. Without it Google makes a Google Doc of it, which Heuresis does not take |
| `addAppProperties` | `[{ "name": "heuresisFolder", "value": "Deutsch", "isPublic": true }]` |

4. **Check it.** The file is in Heuresis within about five minutes. The page shows what is new when one comes back to it.

**The property `heuresisFolder`**
- It is the name of the folder in Heuresis and nothing else: `Deutsch`, not `Heuresis → Deutsch`.
- It must be public (`isPublic: true`). A private one cannot be read by Heuresis, and the document would wait under *To file*.
- A folder that exists is used, capitals aside. The collections of Study are folders too, and the three languages are known by their other names: `Deutsch`, `Allemand` and `german` all go to *German*; the same for Chinese and Russian.
- A folder that does not exist is made.
- One level only. 120 characters at most, and Google's own limit of 124 bytes for the name and value of a property together.
- Left out, the document waits under *To file*.
- It is read once, when the document is taken in. To move a document afterwards, choose its folder in Heuresis.

Never set `heuresisSource` or `heuresisOwner`: these are Heuresis's own marks.

With access to the database, the filing can be confirmed (read only):

```sql
select o.user_metadata->>'filename' as file, coalesce(d.folder, o.user_metadata->>'folder', '') as folder, r.drive_id, r.backed_up_at
from storage.objects o
left join public.heuresis_document_details d on d.path = o.name
left join public.heuresis_catalogue_drive_receipts r on r.path = o.name
where o.bucket_id = 'heuresis-catalogue-files' order by o.created_at desc;
```

## How it runs

- **The connection is the one of Ordo.** The person's own Google script visits `ordo-drive-backup` every five minutes and lends it a pass for one run. That function hands the pass, with the script's key, to Engines and to Heuresis. The pass is never kept, and only opens the Google account the script was first used with. Ending the connection in Ordo ends it here too.
- **From Drive into Heuresis.** A file put in the folder becomes a document, with its exact name and content; the file itself is then its copy, so the Drive icon in its window is coloured at once. Not taken: Heuresis's own copies, Google's own documents, folders, shortcuts, the bin, files over 25 MB.
- **From Heuresis into Drive.** Every saved file that has no copy yet is copied into the same folder, under its original name, at the next visit. A new title or folder given in Heuresis stays in Heuresis.
- **Never twice.**
  - Each file of Drive has one receipt (`heuresis_catalogue_drive_receipts`, unique by Drive ID), and the ID of the document is made from the ID of the file.
  - A file with the same content as a saved one, byte for byte, is not added, whatever its name or folder. If the saved one had no copy in Drive, that file becomes its copy.
  - Heuresis's own copies carry `heuresisSource` and have a receipt before they are sent, so they never come back in.
- **Nothing is lost.** Nothing in Drive is deleted, moved, renamed or overwritten, and nothing saved in Heuresis is written over. Deleted in Heuresis, a document does not come back; deleted in Drive, it stays in Heuresis. An interrupted exchange is finished at the next visit.
- **The folder** is made at the first visit and known by its ID (receipt `<user>/drive-folder`). It can be moved or renamed in Drive. Put in the bin, it is left so and the exchange stops until it is restored.
- **A Google connection of its own**, if its secrets are ever set, still copies each upload at once (`docs/ARCHIVE_BACKUP.md`).

No migration: the tables are those of `20261203220000` and `20261203223000`.

Order when putting it online: `heuresis-drive-backup` (JWT verification on), then `ordo-drive-backup` (repo ORDO, JWT verification off). To undo: deploy the previous `ordo-drive-backup`, which no longer calls Heuresis; documents and copies stay.

Check: `node scripts/check-drive-import.mjs` (the function whole, against a Google Drive kept in memory). Only a real file proves the live connection.
