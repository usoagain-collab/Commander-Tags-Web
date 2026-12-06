# Feature notes

The history of every decision and build, one file per area. CLAUDE.md keeps only the rules and pointers; read the
file for the area you're about to change before you change it. The code map is in
[../architecture.md](../architecture.md).

| File | Covers |
| --- | --- |
| [editor.md](editor.md) | Deck page: views, card sheet, role profile, top tags, my tags, bulk edit, versions, stats, Plays line, tour, guest builder, editor split and movable panels |
| [suggest-and-search.md](suggest-and-search.md) | Suggest scoring and pool, staples, wording matches, Find cards drawer, card search, land base, mana checkup |
| [brackets.md](brackets.md) | Bracket rules, estimate, combos import, combos one away |
| [smart-cutter.md](smart-cutter.md) | Smart Cutter engine, archetypes, panel, Tutors role |
| [playtester.md](playtester.md) | Goldfish table (desktop and phones), flip and face down, multiplayer rooms, play vs bots alpha |
| [rules-engine.md](rules-engine.md) | Rules engine PRs 1-6 and every engine round to 0.37.0 |
| [printings-and-prices.md](printings-and-prices.md) | Printings and foil, owned printings, store prices from MTGJSON, card language, artist credit |
| [collection.md](collection.md) | Collection by printing, binders and boxes, moving cards, trade binders with rules |
| [trading.md](trading.md) | Trading between players: trade pages, Traders, offers and counters, collection moves |
| [scanner.md](scanner.md) | Scanner lab, our own models, scanner v0.1 on the site, R2 hosting |
| [sharing-and-social.md](sharing-and-social.md) | Built by, copies, compare, folders, notes, packages, game log, comments and likes, suggest changes, playgroups, co-building, browse, precons |
| [site-and-accounts.md](site-and-accounts.md) | Friend test and autonomy rules, stress test fixes, admin stats, check-in email, legal notices |
| [data-and-hosting.md](data-and-hosting.md) | Stack, Scryfall data facts, imports, prepared tables, prototype logic, Vercel and Supabase setup |
| [redesign.md](redesign.md) | Visual redesign: indigo + one teal accent, fonts, icons, unslop fixes, rollout plan |
| [refactor.md](refactor.md) | Refactor milestones M0, M2, M3, M4, M7 results (M1 is in data-and-hosting, M5a and M5b in editor) |

Other design docs: `docs/spec.md` (feature spec, v2 backlog, Not intended), `docs/engine-design.md` and the other
`docs/engine-*.md`, `docs/card-language.md`, `docs/compiler/`, `docs/scanner-model-spec.md`.

## Status

| Phase | State |
| --- | --- |
| Prototype (single HTML file) | Done. Tag file format, tag tree, role mapping and scoring all confirmed against real Scryfall data |
| 1. Data foundation | Done (merged Oct 18, 2026). Daily import runs from GitHub Actions at 22:30 UTC |
| 2. Core editor | Done (merged Oct 19, 2026): sign-in + decks, quick add / boards / autosave / undo, import/export, card search, drag from Scryfall |
| 3. Tag layer | Done (merged Oct 19, 2026): 3a views + card panel + card sheet, 3b card details, 3c role profile, 3d top tags, 3e quick wins, 3f my tags + category override, 3g bulk edit, 3h version history, 3i stats |
| 4. Suggestions | Done (merged Oct 19, 2026): 4a engine + panel, 4b ranking styles, 4c dismiss + EDHREC check |
| 5. Bracket targeting | Done (merged Oct 22, 2026): 5a data + rules (nightly Spellbook combo import), 5b editor (target, estimate, alerts, badges), 5c suggestion filter |
| 6. Playtester | Done (merged Oct 24, 2026): 6a table, 6b library tools + counters, 6c tokens, 6d flags + shortcuts + hand stats |
| 7. Friend test | **In progress**: 7a share links + feedback, 7b spoiler fallback, QA on 10 decks, speed pass, UI pass (all merged Oct 24, 2026); Google sign-in and `SUPABASE_SERVICE_ROLE_KEY` set up and checked live. Left: the friend test itself |
| Design pass | Done (merged Oct 31, 2026): three judge-panel rounds. Final scores UI 14, UX 15, Visual 15, Readability 14, Fun 15, Bugs 17 (baseline 13, 12, 8, 13, 9, 15) |
| Printings + foil | Built Oct 31, 2026 (from the v2 backlog, at David's request). See [printings-and-prices.md](printings-and-prices.md) |
| Smart Cutter (v2) | **Built Nov 7, 2026** (C1-C5), quality check and tuning Nov 8, 2026 (popularity weight, Tutors hidden by default; notes in `docs/spec.md`). See [smart-cutter.md](smart-cutter.md) |
| Rules engine (Deck Genome Table) | Gate 0 design signed off Nov 27, 2026 (PR 170). **Phase 1 PR 1, engine skeleton, PR 2, card language, PR 3, combat and Commander, PR 4a, triggered abilities, and PR 4b, replacement effects: built Nov 28, 2026; PR 4c, layer system: built Nov 29, 2026; PR 5, manual cards and hidden views: built Nov 29, 2026; PR 6, card compiler and first 500 cards: built Nov 29, 2026.** See [rules-engine.md](rules-engine.md) |
| Playtester alpha | **Built Dec 1, 2026**: play vs bots on the rules engine, admins only. See [playtester.md](playtester.md) |
| v2 | **In progress** (started Nov 8, 2026, after Smart Cutter passed a quality check). Backlog lives in `docs/spec.md` → "v2 backlog". See "v2 autonomy" in [site-and-accounts.md](site-and-accounts.md) |
| Refactor (speed, readability, phone-ready) | **Done Dec 2, 2026** (plan approved Nov 30, 2026): M0 tests (PR 238), M1 fast data (PR 271), M2 edge-cached pages (PR 290), M3 data API (PR 291), M4 core walls (PR 293), M5a editor split (PR 295), M5b movable panels (PR 296), M6 docs (PR 297), M7 before/after numbers in refactor.md |
| Card compiler | Paused at the top 7,000 cards after engine 0.37.0 (David, Dec 1, 2026); resume only when David says |
