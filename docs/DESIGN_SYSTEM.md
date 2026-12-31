# Heuresis design system

Consolidated on 2026-12-31 after a design audit of `main` at `574bcdb`. The aim is fewer decisions, each one finished:
choose one of each thing, define it once, and have every page use it. New visual work should change a token or a
page's own rule. It should not add a stylesheet that overrides earlier ones.

## Identity

- **Mark**: the ivory epsilon on bordeaux (`HeuresisMark`), the same artwork as the app icon.
- **Wordmark**: "Heuresis" in Libre Caslon Display, beside the mark, in every design (`theme/chrome.css`).
- **Line**: "A place to think and remember." It appears on the sign-in screen and nowhere else.
- **Names**: the sidebar and the page title use the same word: Overview, Study, Polysemy, Mistake Log, Reading,
  Notebook, Catalogue, Documents, Captures.

## Type

| Use | Family | Token |
| --- | --- | --- |
| Titles and large figures | Libre Caslon Display | `--ws-display` |
| Everything you operate | Inter | `--ws-sans` |
| What you study (cards, sentences, notes) | Noto Serif, Noto Serif SC | `--ws-serif` |

Catalogue documents keep their own typefaces: a lesson sheet is content, not interface.

## Designs

| Design | Mode | Colours |
| --- | --- | --- |
| Classic | light | Slate (Neutral is under review) |
| Nocturne | dark | its own |
| Ledger | light | its own |

A design changes paper, colour and corners. It does not change a page's structure or sizes. Nocturne is the only dark
mode. **Follow the system** (`heuresis.followSystem.v1`) shows the chosen light design by day and Nocturne while the
system is dark; `activeDesign()` in `src/lib/theme.ts` and the start-up script in `index.html` apply the same rule.

Saved choices from before are converted once per device: Auto with Classic becomes Follow the system, Dark with Classic
becomes Nocturne, and Nocturne or Ledger stay as they were.

## The page frame

Defined once in `src/components/workspace/workspace.css`:

| Token | Value | Meaning |
| --- | --- | --- |
| `--hw-title` | Caslon, 34 to 44 px | the title of every page |
| `--hw-btn-height`, `--hw-btn-font` | 38 px, Inter 600 13 px | page buttons |
| `--go-fill`, `--go-ink` | per design | the one filled button on a page |
| `--hw-page-width` | 1160 px | the reading column |
| `--hw-page-gutter`, `--hw-page-top` | 20 to 48 px, 36 px | space around the column |

Seven pages share the reading column, so their titles start at the same place: Polysemy, Mistake Log, Reading,
Notebook, Catalogue, Documents, Captures. Study and Overview are wider on purpose. A page may need a different width
or layout for its work; it still uses the same title and the same button.

Corners come from the design: `--ws-radius`, `--ws-radius-sm`, `--ws-radius-lg`.

## Settings

Five sections: Appearance, Study, Capture, Audio, Cards. A choice is a row showing its current value; its options
open underneath. On and off settings are switches. No option that changes how you study was removed.

**Versions** is a sixth, temporary section. It holds the choices that are still open and goes once each is decided:

| Row | Sides | Note |
| --- | --- | --- |
| Study | Classic, 2.1 | layout of New cards and Review |
| Notes | Classic, 2.0 | 2.0 adds the Board, the Lesson view and the desktop companion |
| Quotes | Classic, 2.0 | 2.0 adds the Archive and Repertoire; its progress is device-local |
| Classic headings | Standard, Refined | Refined is the `refined` design |
| Classic colours | Slate, Neutral | |
| Polysemy design and layout | seven designs, three layouts | the layout is marked "for review" |

## Archived

The code is still in the repository. A choice saved earlier stays in storage and is ignored.

- Classic in dark (its palettes were removed from `theme/palettes.css`; Nocturne replaces it).
- The Instrument and Athenaeum sidebars (`theme/sidebar-styles.css`). `readSidebarStyle()` returns `library`.
- The Overview Panel layout. `readOverviewStyle()` returns `serif`.
- The navy sign-in screen (`auth-blue.css`, deleted).

## Still to do

The stylesheets are still layered: about a hundred files, most loaded in sequence from `src/main.tsx`, with many
forced overrides. This pass replaced the rules for the title, the main button, the page column, Settings and sign-in
at their source. The remaining layers (the Study home, topics, the library) should be folded the same way, one page
at a time, with the browser suites in `verification/` run after each.
