# Deck logic (`src/core/deck/`)

Pure deck logic, each file with a test beside it. The center is `model.ts`.

| File | What |
| --- | --- |
| `model.ts` | Deck state and every edit as a `Change` (row counts from → to, plus categories, tag cards, printings, mixed copies): plans (`planBulk`, `planCategory`, `planPrinting`…), undo / redo, `linesFor`, `effectivePrintings` |
| `grouping.ts` | View / Group / Sort sections |
| `text-format.ts` | Import parsing and export in Moxfield, Archidekt, MTGO, Arena, plain |
| `versions.ts`, `change-log.ts` | Saved versions, diffs, restore; Timeline rows |
| `stats.ts`, `hand-stats.ts`, `commander-turn.ts`, `mana-checkup.ts`, `health.ts` | Stats screen numbers, opening hands, commander on curve, land advice, deck health |
| `land-base.ts`, `land-base-about.ts` | Auto build land base (the words are split out so the editor needn't load the planner) |
| `public-view.ts` | Which deck page requests get the edge-cached public copy (signed out only) |
| `printing.ts`, `splits.ts`, `owned-printing.ts`, `card-language.ts`, `mana-values.ts` | Printings and foil, mixed copies, use the printings I own, card language, changed mana values |
| `scan-adds.ts` | The deck scanner's adds and takebacks: each copy keeps its scanned printing, takebacks act on the latest deck |
| `store-prices.ts`, `deck-totals.ts` | Price sources and deck totals (also used by the nightly price import) |
| `collection.ts`, `collection-view.ts`, `collection-targets.ts`, `locations.ts`, `trade-rules.ts` | Collection matching, page view, deck-side ownership, binder styles, trade binder rules |
| `compare.ts`, `similar.ts` | Compare two decks, rank similar decks |
| `card-notes.ts`, `deck-social.ts`, `game-log.ts`, `packages.ts`, `suggestions.ts`, `cobuild.ts` | Logic for notes, comments, game log, packages, suggested changes, co-building (hooks in `src/lib/deck/`) |
| `precons.ts`, `guest-deck.ts`, `token-merge.ts` | Precon import shaping, the /try guest deck, merging same-name tokens |

A user action must be one `Change` so it is one Ctrl+Z and one save. History: `docs/features/editor.md` and the other feature notes.
