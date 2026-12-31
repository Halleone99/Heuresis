# Heuresis design system

Heuresis has two looks. The choice is in **Settings → Appearance → Look** and is kept on the device
(`heuresis.look.v1`); the root element carries it as `data-look`.

| Look | `data-look` | What it is |
| --- | --- | --- |
| **Before** (default) | `before` | Heuresis as it was until 2026-12-31. Nothing about it was changed. |
| **New** | `finished` | The consolidated look that came out of the design audit of `main` at `574bcdb`. |

Both stay until one is chosen for good. Settings itself (five sections, rows that open, switches) is the same in both.

## The Before look

Every stylesheet it uses is exactly as it was. It keeps every style choice, in Settings → Appearance:

- four designs: Classic, Refined, Nocturne, Ledger;
- three sidebars: The Scholarly Library, The Intellectual Instrument, The Private Athenaeum;
- two colour themes for Classic and Refined (Slate, Neutral), each with Auto / Light / Dark;
- two Overview layouts (Serif, Panel);
- each page's own title, buttons and width, the bold wordmark, and the navy sign-in screen.

A screenshot comparison against `574bcdb` (nine pages, sign-in, Classic light and dark, Nocturne, Ledger) shows no
differing pixel.

## The New look

All of it lives in one scoped stylesheet, `src/theme/finished.css`, plus the look-aware logic in `src/lib/theme.ts`
and the start-up script in `index.html`. With the look set to Before, none of it applies.

**Identity.** The wordmark is "Heuresis" in Libre Caslon Display beside the bordeaux mark, in every design. Sign-in is
one column: the mark, the name, "A place to think and remember.", two fields (`src/signin.css`). Overview and Study
have plain titles.

**Designs.** Classic (light), Nocturne (dark), Ledger (light). Nocturne is the only dark mode: Classic set to Dark
shows as Nocturne. **Follow the system** (`heuresis.followSystem.v1`) shows the chosen light design by day and
Nocturne while the system is dark. One sidebar (the Scholarly Library) and one Overview layout (Serif). Choices saved
in the Before look are never rewritten, so switching back finds them as they were left.

**The page frame.**

| Token | Value | Meaning |
| --- | --- | --- |
| `--hw-title` | Caslon, 34 to 44 px | the title of every page |
| `--hw-btn-height`, `--hw-btn-font` | 38 px, Inter 600 13 px | page buttons |
| `--go-fill`, `--go-ink` | per design | the one filled button on a page |
| `--hw-page-width` | 1160 px | the reading column |
| `--hw-page-gutter`, `--hw-page-top` | 20 to 48 px, 36 px | space around the column |

Seven pages share the reading column, so their titles start at the same place: Polysemy, Mistake Log, Reading,
Notebook, Catalogue, Documents, Captures. Study and Overview are wider on purpose.

**How `finished.css` is weighted.** Each rule is the page's own selector plus one element
(`html:where([data-look="finished"]) X`). That wins over the page's own rule wherever that stylesheet loads, and
loses to a design's rule or to a more specific rule for one place. Where earlier layers force a value with
`!important` (the Study title), the same force is used, and nowhere else.

## Type

| Use | Family | Token |
| --- | --- | --- |
| Titles and large figures | Libre Caslon Display | `--ws-display` |
| Everything you operate | Inter | `--ws-sans` |
| What you study (cards, sentences, notes) | Noto Serif, Noto Serif SC | `--ws-serif` |

Catalogue documents keep their own typefaces: a lesson sheet is content, not interface.

## Settings

Five sections: Appearance, Study, Capture, Audio, Cards. A choice is a row showing its current value; its options
open underneath. On and off settings are switches. No option that changes how you study was removed.

**Versions** is a sixth, temporary section. It holds the choices that are still open and goes once each is decided:

| Row | Sides | Note |
| --- | --- | --- |
| Study | Classic, 2.1 | layout of New cards and Review |
| Notes | Classic, 2.0 | 2.0 adds the Board, the Lesson view and the desktop companion |
| Quotes | Classic, 2.0 | 2.0 adds the Archive and Repertoire; its progress is device-local |
| Classic headings | Standard, Refined | New look only; in Before, Refined is one of the four designs |
| Classic colours | Slate, Neutral | New look only; in Before, it is under Colour theme |
| Polysemy design and layout | seven designs, three layouts | the layout is marked "for review" |

## When one look is chosen for good

- If **Before** stays: delete `src/theme/finished.css`, `src/signin.css`, the `finished` branches in
  `src/lib/theme.ts`, `index.html`, `AuthGate.tsx`, `OverviewView.tsx` and `LibraryView.tsx`, and the Look row.
- If **New** stays: fold each rule of `finished.css` into the page's own stylesheet and delete the layers it
  overrides (the four Study title layers, Classic's dark palettes, `auth-blue.css`, the two extra sidebars, the
  Overview Panel layout). Commit `3e9daf5` did exactly this once and can serve as the reference.

Either way, the stylesheets are still layered (about a hundred files loaded in sequence from `src/main.tsx`). Folding
them should be done one page at a time, with the browser suites in `verification/` run after each.
