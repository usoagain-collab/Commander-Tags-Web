# Refactor (Nov 30 to Dec 2, 2026)

Decisions and build notes for this area, moved here from CLAUDE.md on Dec 2, 2026 (refactor M6). Dates are when each part was decided or built; later sections can change earlier ones. File paths were updated through the M3 to M5 refactors; if one is missing, search by file name. Index: [README.md](README.md).

## Tests and speed checks (refactor M0, Nov 30, 2026)

- **CI on every PR** (`.github/workflows/ci.yml`): lint + `npm run typecheck`, `npm run test:site` (about 5 s) and `npm run test:engine` (about 6 min) as separate jobs.
- **Browser tests** (`e2e/`, Playwright, `npm run e2e`; details in `e2e/README.md`): about 30 flows against each Vercel preview (`.github/workflows/e2e.yml`, waits for the Vercel status on the PR head, then reads the preview address from Vercel's PR comment). Own account `e2e-user@commander-tags.test`, private "E2E: …" decks seeded and deleted per test. GitHub secrets `SUPABASE_SERVICE_ROLE_KEY` and `VERCEL_AUTOMATION_BYPASS_SECRET`. Any change that renames a button or label the tests use must update the test too.
- **`npm run perf:check`** (`scripts/perf-check.mts`): page times, database averages from `pg_stat_statements`, JavaScript per page (`--bundle`, after a build) and code counts, saved to `perf/<date>[-label].json`. Baseline: `perf/2026-11-30-baseline.json`. Every refactor milestone reruns it with its own label.
## Edge-cached pages (refactor M2, Dec 1, 2026)
- **No database read in the root layout.** Theme, name and picture live in cookies `dg-theme` / `dg-look` (`src/lib/look/`): `HEAD_SCRIPT` in `<head>` sets `data-theme` and, while a Supabase session cookie exists, `data-auth="in"`; `.auth-in` / `.auth-out` (globals.css) show one half of the header (both are in the HTML) and of buttons like Start building / Go to my decks. `HeaderAvatar` reads `dg-look`. `/api/look` writes both cookies from `profiles`; `LookSync` (layout) calls it once per tab and when `dg-look` is missing; the auth callback writes them at sign-in, sign-out clears `dg-look`, and the theme, name and picture settings call `refreshLook()` after saving.
- **Fix Dec 4, 2026 (blank header picture):** `res.cookies.set()` URL-encodes values itself, and `dg-look` was also encoded with `encodeURIComponent`, so the browser could not read it and the header showed an empty circle for everyone since M2. The server now sets plain JSON (`lookJson`); `decodeLook` also reads the old double-encoded cookies.
- **Middleware runs only on listed paths** (`src/middleware.ts` matcher: decks, collection, settings, wishlist, playgroups, admin, checkin, try/save, auth, most of api). A new page or route that reads the user must be added there; `src/middleware-matcher.test.ts` fails otherwise, and also fails if a cached public page reads cookies.
- **Static / ISR pages:** home (5 min), Guide, Terms, Privacy, Login, Try, Precons (1 h), Browse (5 min), Commander pages (1 h, built on first visit). Public data goes through `anonApi()` (`src/api/anon.ts`). Login reads `?next / ?error / ?mode` in the browser (`login-panel.tsx`); Login and Try send signed-in visitors on after `getSession()`. Browse's page holds the unfiltered list; a search in the address is fetched from `/api/browse` (edge-cached 60 s). A failed rebuild throws so the last good page stays.
- Check with `npm run build`: these routes must show `○` or `●`, not `ƒ`.
## Data API layer (refactor M3, Dec 1, 2026)
- **Every Supabase call lives in `src/api/`**, grouped by feature (`decks`, `cards`, `collection`, `social`, ...). Screens and lib code call `browserApi()`, `await serverApi()`, `anonApi()` or `adminApi()` and then `api.decks.update(...)`; lib loaders take `api: Api`. ESLint fails any Supabase import, `.rpc(` or `.from("table")` elsewhere in `src/`. How to add a call, regenerate `src/api/database.types.ts` after a migration and rerun `node scripts/api-index.mjs`: `src/api/README.md`.
- The clients are typed with the generated database types, so table and function names, columns and arguments are checked by `npm run typecheck`. `fetchSummaries` is now `api.cards.summaries`.
## Core logic walls (refactor M4, Dec 1, 2026)
- **Pure logic lives in `src/core/`** (deck model, tags, Suggest scoring, brackets, Cutter, playtest, bot table, scanner math, search, Scryfall reads): no React, Next, Supabase, Node modules or browser globals; it imports only `src/core/` and the rules engine. `src/lib/` keeps React hooks and server- or browser-only helpers. Details and the layer table: `src/core/README.md`.
- ESLint (`coreRules` in `eslint.config.mjs`) blocks wrong imports and `window` / `document` / `localStorage` there; `npm run typecheck` also runs `tsc -p tsconfig.core.json` (no DOM types). A module with a hook and logic is split by name: `src/core/deck/card-notes.ts` + `src/lib/deck/card-notes.ts`.
- The engine stays in `src/lib/engine/` (the card compiler's paths) under its own rules; moving it waits for a gap in compiler PRs.
## Results (refactor M7, Dec 2, 2026)

Every M0 baseline measured again (`perf/2026-12-02-m7.json` against `perf/2026-11-30-baseline.json`). Pages from David's laptop in Hawaii both times; the network floor from Hawaii to the Vercel edge is about 70 ms, so a cached page cannot read much under that.

| Measure | Before (Nov 30) | After (Dec 2) | Change |
| --- | --- | --- | --- |
| Home (median, warm) | 468 ms | 88 ms | 5.3x |
| Guide / Terms / Login / Try | 215 to 227 ms | 84 to 97 ms | 2.3 to 2.6x (at the floor) |
| Precons page | 387 ms | 95 ms | 4.1x |
| Browse | 235 ms | 79 ms | 3.0x (at the floor) |
| Tag tree (API) | 131 ms | 87 ms | 1.5x (at the floor; the browser now keeps it a year) |
| Deck page (precon, signed out) | 523 ms | 465 ms | 1.1x, not improved |
| Playtest page (precon) | 297 ms | 324 ms | same |
| Suggest (`suggestion_pool`) | 2,155 ms | 17 ms | about 125x |
| `precon_list` | 1,414 ms | 2.5 ms | about 560x |
| `wording_pool` | 1,582 ms | 38 ms | about 40x |
| `cards_with_wording` | 1,121 ms | 4 ms (40 cold) | about 28x or more |
| Tag tree (`oracle_tag_tree`) | 359 ms | 5 ms | about 70x |
| `deck_bundle` (deck open) | 293 ms | 26 ms warm, 390 cold | about 11x warm |
| Quick add (`search_cards`) | 127 ms | 2 ms | about 60x |
| `card_tags_for` (100 cards) | 46 ms | 11 ms warm, 270 cold | about 4x warm |
| Deck editor JavaScript | 375 KB | 199 KB | 47% smaller (budget 200) |
| Supabase calls in screen files | 158 in 62 files | 0 | all in `src/api/` |
| Screen files over 500 lines | 14 (biggest 2,662) | 0 (biggest 492) | |

- **Targets:** 20x on Suggest, precons, wording and the tag tree: met (28x to 560x). 3 to 5x on page loads: met on the cached pages (Home 5.3x, Precons 4.1x, Browse 3x); Guide, Terms, Login and Try are 2.3 to 2.6x only because they now sit at the ~70 ms floor from Hawaii, which is as fast as they can be from there.
- **Not improved: the deck page (about 465 ms) and playtest page (about 325 ms).** They are per-visitor (dynamic), so they run a Vercel function in Virginia that checks sign-in and calls `deck_bundle` (26 ms warm in the database). The rest is round trips: Hawaii to Virginia, middleware, the sign-in check and the function start. M1 to M5 made the data and JavaScript fast but did not touch this path. Next lever if wanted: stream the editor shell first, or cache public decks at the edge.
- **How the database was measured:** pg_stat_statements was never reset (stats since Oct 18, 2026), so its averages still mostly hold pre-M1 calls. M7 timed each function in the database with `EXPLAIN ANALYZE`, three runs with the same arguments: "after" is the warm median, cold first runs noted. The before numbers are the old averages, which include cold calls too, so the warm figures flatter a little; the cold ones still beat every old average.
## Deck page streaming (refactor M8, Dec 3, 2026)

- **What was slow:** the deck page sent nothing useful until the whole deck had loaded and rendered. Timing logs on a preview (Vercel, Virginia) showed loading about 90 to 110 ms (`deck_bundle` through Supabase's API; the small calls beside it take about 50 ms each, mostly API overhead, not database time) and rendering plus sending about 70 to 110 ms. Rendering itself is cheap (about 10 ms for the Omo-sized editor). From Hawaii the browser got the page's `<head>` only after about 400 to 470 ms, so the editor's JavaScript started downloading then and finished around 800 ms or later.
- **Fix:** `page.tsx` (deck and playtest) returns a `<Suspense>` with a placeholder (`deck-skeleton.tsx`; the playtester's is the empty dark table), and the deck loads inside it. The site header, styles and editor code now leave at once, and the browser downloads code while the server waits for the database. Metadata streams for browsers (Next 15.2+); link-preview bots (Discord and others) still get it in `<head>`.
- **Side effect:** a signed-in visitor opening a deck they can't see still gets the not-found page, but with status 200 instead of 404 (the status is sent before the deck is known). Next adds `noindex` to it. Signed-out visitors see "This deck isn't shared" as before.
- No migration. Not changed: the full download still waits for the database, so `perf:check`'s whole-page time moves less than what you feel in the browser; M8 measures both.
- **Results (live, Dec 3, 2026, David's laptop in Hawaii, precon deck signed out, medians of 7 to 9 loads):**

| Measure | Before | After |
| --- | --- | --- |
| Deck page: `<head>` with the code links arrives | about 450 ms (with the whole page) | 249 ms |
| Deck page: placeholder on screen-ready HTML | none | 249 ms |
| Deck page: whole page downloaded | 465 ms (M7), 507 ms (Dec 3) | 418 ms |
| Playtester: `<head>` arrives | about 300 ms (with the whole page) | 235 ms |
| Playtester: whole page downloaded | 324 ms (M7), 306 ms (Dec 3) | 282 ms |

  So the editor code now starts downloading about 200 ms sooner. The remaining ~250 ms to first byte is the trip Hawaii to Portland (Vercel's edge) to Virginia; only moving the data closer (edge caching public decks) would cut it. Done for signed-out visitors on Dec 4, 2026: see "Public deck cache" in [sharing-and-social.md](sharing-and-social.md).

