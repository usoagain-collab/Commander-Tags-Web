# Architecture

Deck Genome is one Next.js app on Vercel, one Supabase Postgres database, and a pure TypeScript core that the site,
scripts, tests and a future phone app all share. Code is split into three layers with one-way rules, so a phone app
is new screens on top of the same API and core, not a rewrite.

```mermaid
flowchart TB
  subgraph Screens["Screens and web glue (React, Next)"]
    app["src/app/ pages, routes, server actions"]
    comp["src/components/ shared UI"]
    lib["src/lib/ hooks, browser- or server-only helpers"]
  end
  api["src/api/ Data API: the only code that calls Supabase (typed)"]
  core["src/core/ Core logic: pure TypeScript, no React / Next / Supabase / DOM"]
  engine["src/lib/engine/ Rules engine: pure TypeScript, own lint rules"]
  db[("Supabase Postgres + Auth + Storage")]
  jobs["scripts/ nightly imports (GitHub Actions)"]
  Screens --> api
  Screens --> core
  api --> core
  api --> db
  core --> engine
  jobs --> db
```

- **Core** (`src/core/`) imports only `src/core/` and the engine. ESLint (`coreRules` in `eslint.config.mjs`) and
  `tsc -p tsconfig.core.json` (no DOM types) enforce it. See `src/core/README.md`.
- **Data API** (`src/api/`) is the only place that imports Supabase or writes `.rpc(` / `.from("table")`; ESLint
  fails it anywhere else. Types come from the live database (`src/api/database.types.ts`). See `src/api/README.md`.
- **Screens** hold layout and clicks. A module with both React state and logic is split by name:
  `src/core/deck/card-notes.ts` (logic) and `src/lib/deck/card-notes.ts` (hook).
- **The rules engine** stays in `src/lib/engine/` (the card compiler's paths) with its own lint walls; moving it
  waits for a gap in compiler PRs.

## Where to find things

| Looking for | Go to |
| --- | --- |
| Deck page shell and data loading | `src/app/decks/[id]/page.tsx`, `load-deck.ts`, `deck-editor.tsx` |
| Deck editor state (cards, undo, autosave), panels, layout | `src/app/decks/[id]/editor/` (README there) |
| Deck model: a `Change`, undo, plans, import/export, stats | `src/core/deck/model.ts`, `text-format.ts`, `stats.ts` |
| Tags, roles, themes, Plays line | `src/core/tags/`, hooks in `src/lib/tags/` |
| Suggest scoring | `src/core/suggest/score.ts`; panel `src/app/decks/[id]/suggest-panel.tsx` |
| Card search and Scryfall query building | `src/core/search/`, `src/core/scryfall/`; panel `card-search.tsx` |
| Brackets and combos | `src/core/brackets/`; screen `bracket-panel.tsx` |
| Smart Cutter | `src/core/cutter/`; screen `cutter-panel.tsx` |
| Movable panels and card size (deck and collection) | `src/components/panel-layout/`, `src/core/layout/` |
| Goldfish playtester | `src/core/playtest/`, `src/app/decks/[id]/playtest/` |
| Play vs bots (rules engine table) | `src/core/engine-table/`, `src/app/decks/[id]/table/`, loader `src/lib/engine-table/` |
| Rules engine and card scripts | `src/lib/engine/`, `engine-cards/`, `docs/engine-design.md`, `docs/card-language.md` |
| Card compiler | `scripts/compiler/`, `docs/compiler/README.md` |
| Collection, binders | `src/app/collection/`, logic `src/core/deck/collection*.ts`, `locations.ts` |
| Card scanner | `src/components/card-scanner.tsx`, hooks `src/lib/scan/`, math `src/core/scan/`, models `ml/` |
| Settings page | `src/app/settings/` (one file per setting, grouped by `settings-groups.tsx`) |
| Admin pages (stats, feedback, check-in, scan lab) | `src/app/admin/`, `src/lib/admin/` |
| API routes | `src/app/api/` |
| Who may open which page (sign-in) | `src/middleware.ts` (matcher list) |
| Theme, name and picture cookies | `src/lib/look/` |
| Database schema | `supabase/migrations/` (numbered; `npm run db:migrate`) |
| Nightly imports (Scryfall, combos, precons, prices) | `scripts/import-*.mts`, `.github/workflows/daily-import.yml` |
| Unit tests | next to the code (`*.test.ts`), `npm run test:site` and `npm run test:engine` |
| Browser tests | `e2e/` (README there) |
| Speed numbers | `npm run perf:check`, saved in `perf/` |
| Why something works the way it does | `docs/features/` (one file per area) |
| What to build next | `docs/spec.md` (v2 backlog, Not intended) |

## Folder READMEs

Every folder under `src/` with 5 or more source files has a short `README.md` saying what lives there and what to
watch out for. `src/docs.test.ts` checks it, and that CLAUDE.md stays under 200 lines.
