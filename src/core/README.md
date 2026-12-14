# Core logic (`src/core/`)

Plain TypeScript with no React, Next, Supabase, Node modules or browser globals, so the site, scripts, tests and a
future phone app all run it as it is. Every function takes its data as arguments and returns new values.

## The three layers

| Layer | Folder | May import |
| --- | --- | --- |
| Core logic | `src/core/` | `src/core/` and the rules engine (`src/lib/engine/`) only |
| Data API | `src/api/` | Supabase, `src/core/` (for types like `CardSummary`) |
| Web glue and screens | `src/lib/` (React hooks, server or browser-only helpers), `src/app/`, `src/components/` | anything |

ESLint enforces the core rules (`eslint.config.mjs`, `coreRules`), and `npm run typecheck:core` type-checks this
folder alone against `tsconfig.core.json`, which has no DOM types: `window`, `document` or `localStorage` fail the
build. Cross-platform globals that browsers, Node and React Native all have (`fetch`, `URL`, `setTimeout`,
`TextDecoder`) are fine. Tests may read fixture files with Node modules.

## What lives where

| Folder | What |
| --- | --- |
| `deck/` | Deck model, undo and saves (`model.ts`), import/export, versions, stats, hand stats, printings, splits, collection, land base, mana checkup, compare, store prices, card notes / social / game log / packages / suggestions logic |
| `tags/` | Tag tree, roles, themes, role subgroups, my tags, Plays line, pretty names |
| `suggest/` | Suggestion scoring |
| `brackets/` | Bracket rules, estimate, speed, power, combos one away |
| `cutter/` | Smart Cutter engine and archetypes |
| `playtest/` | Goldfish game state and multiplayer room views |
| `engine-table/` | Bot table on the rules engine: bots, driver, coverage, labels |
| `layout/` | Movable panels: where each panel sits, order, folds, side widths; card size per page |
| `scan/` | Scanner math: card finding, collector line, names, catalog, decide, printing check |
| `search/` | Scryfall query building, filters, wording phrases |
| `scryfall/` | Live Scryfall reads (card details, printings, catalogs, oracle ids, fetch with retry) |
| `decks/`, `playgroups/`, `prices/` | Folders, playgroup standings, MTGJSON price parsing, market movers |
| `trade/` | Trading: readers, offers, totals, trade emails |

## Adding code

- Pure logic goes here, with a test beside it. If it needs React state, a database call or `window`, put that part
  in `src/lib/` (a hook) or `src/api/` and pass the values into a core function.
- A module that has both, like `card-notes`, is split: `src/core/deck/card-notes.ts` (the logic) and
  `src/lib/deck/card-notes.ts` (the hook that loads and saves).
