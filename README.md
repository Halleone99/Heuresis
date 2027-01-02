# Heuresis Desktop

Standalone Tauri client for Heuresis, using the same Supabase account and Heuresis schema as Personal OS.

## Development

```powershell
npm install
npm run dev
```

For Tauri development:

```powershell
npm run tauri dev
```

## Learning workspace

The sidebar has nine sections, in the order knowledge moves through Heuresis: **Overview, Study, Polysemy, Mistake Log, Reading, Notebook, Catalogue, Documents** and, at the foot, **Captures**. Study is the original Heuresis flashcard system. Notes and mistakes are captured from anywhere:

| Keys | Action |
| --- | --- |
| `Ctrl/⌘ ⇧ N` / `M` | Quick note / record a mistake |
| `Ctrl/⌘ K` or `/` | Search notes, Study cards and commands |
| `Alt 1–9` | Switch section, in sidebar order · `?` lists every shortcut |

**Database requirement:** apply `supabase/migrations/20261012090000_knowledge_workspace_v2.sql` (additive; it does not change existing rows). Until it is applied the Notebook and Mistake Log are read-only and say so; Study works either way.

**Catalogue:** a separate editorial studio for designed A4 articles and volumes, with PDF export. It never changes Notebook notes; *From Notebook* copies a note into a new draft. Apply `supabase/migrations/20261030090000_catalogue_publications.sql` (additive; new tables and a private image bucket only). Until it is applied the Catalogue says so and the rest of the app is unaffected. Details: `docs/CATALOGUE.md`.

**Documents:** PDFs and other files in folders: the collections of Study (German, Chinese, Russian…) and your own. A file goes to its folder by its name. Files are available to the same account across devices, with a 25 MB limit per file. Apply `supabase/migrations/20261203164905_catalogue_saved_files.sql` to enable private storage, and `20261203223000_document_titles_and_folders.sql` for titles and folders. Details: `docs/DOCUMENTS.md`. Every file has its copy in Google Drive, and **an AI assistant files a document by putting it in the Drive folder *Heuresis Documents***: how, and with which property, is in `docs/DOCUMENTS_DRIVE.md`.

**Learn:** Study has three connected stages, **New → Learn → Review**, on the same card. Learn is a round of exactly five exercises per card (10 points each, 50 at most); a card is Ready for Review after reaching 100 cumulative points across learning rounds. Apply `supabase/migrations/20261110120000_heuresis_learn_rounds.sql` (additive; two new tables and their functions). Until it is applied Learn says so, and New and Review are unaffected. Details: `docs/LEARN.md`.

**Applied:** the second knowledge mode, for rules, regulations, procedures and practical decisions. Same New → Learn → Review, points and Review; each round is chosen from a small library by what the card holds (identify the rule among its neighbours, scope, sequence, apply to a case, solve an unseen case). Apply `supabase/migrations/20261117160000_heuresis_applied_rule_card_type.sql` and `20261118090000_heuresis_card_type_teaching_shape.sql` (both additive). Details: `docs/APPLIED.md`. Each Applied card has a kind — **definition, rule, procedure, figure or question** — which decides its details in New (a Structure panel instead of Language), its Learn exercises and its Review questions; Applied Review follows the **knowledge curve** (1 · 3 · 7 · 16 · 35 · 80 days, asking harder as a card holds). No migration. Details: `docs/APPLIED-KNOWLEDGE-KINDS.md`.

**Didactica:** *Catalogue → New article → Didactica template* makes a lesson preparation or synthesis (German or Chinese) from a template, empty or from content prepared by Claude or ChatGPT, as an ordinary editable Catalogue article. Apply `supabase/migrations/20261213180000_catalogue_keep_newer_blocks.sql` before releasing (a guard so older builds cannot strip its blocks). Details: `docs/DIDACTICA.md`.

Details: `docs/KNOWLEDGE_WORKSPACE.md`. What changed in this version, how it was verified and what is still open: `docs/WORKSPACE_V2_REPORT.md`. Local end-to-end harness (PostgreSQL + PostgREST + Playwright, no real Supabase project needed): `verification/README.md`.

## Design

Heuresis has two looks, chosen in **Settings → Appearance → Look**:

- **Before** (the default): Heuresis as it was until 31 December 2026, with every style choice: four designs, three sidebars, two colour themes, Auto / Light / Dark and both Overview layouts.
- **New**: three designs, each complete on every page (**Classic**, **Nocturne**, **Ledger**), *Follow the system*, and one title, one main button and one reading column on every page.

Settings has five sections (Appearance, Study, Capture, Audio, Cards) and a temporary **Versions** section for the choices that are still open. Details: `docs/DESIGN_SYSTEM.md`.

## Shared database contract

The desktop client and Personal OS currently write the same Heuresis database. Compatibility is therefore a data-integrity requirement, not just a UI-parity goal.

Current invariants:

- ordinary topic lists load `role = 'main'` cards only;
- pack-level Related review loads related identities explicitly and runs through the normal Cosmos review/session/event path;
- Browse does not record review encounters;
- review events are queued locally and flushed through `heuresis_record_events` so temporary connectivity loss does not discard grades;
- stale abandoned sessions are reconciled after authentication;
- desktop workspace edits preserve block formats the desktop client cannot render yet (including Personal OS image blocks and malformed/legacy entries);
- global Search includes both main and related identities and labels related hits;
- Related schema/RPC migrations are versioned under `supabase/migrations/`.

See `docs/INTEGRITY_AUDIT_STATUS.md` for the current parity audit and remaining work.

The main unresolved schema issue is card-type field-key resolution in Related RPC/view logic: vocabulary types use `term/reading/meaning`, while sentence and concept types use different role keys. Live read-only verification on 2026-09-05 found no currently affected relations. No production schema change was made by this branch.
