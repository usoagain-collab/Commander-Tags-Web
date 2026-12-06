# Deck Genome (repo: Commander Tags Web)

A Commander (EDH) deck builder where **Scryfall Tagger tags drive everything**: auto-categories, a role profile with target sliders, and card suggestions ranked by how well a card's tags fit the deck. The bet: suggesting cards by *function* (what a card does) beats EDHREC-style suggestions by *popularity*. Also: collection with binders and a card scanner, a goldfish playtester, and a rules engine for playing against bots.

- **Name (David, Nov 2, 2026): the site is called "Deck Genome"** (deckgenome.com). Use that name in anything users see. The repo, the Vercel project `commandertagsweb`, the npm package name and the test account email keep the old name on purpose.
- This file holds rules and pointers only. **Before changing an area, read its notes in `docs/features/`** (index and project status: `docs/features/README.md`). Code map: `docs/architecture.md`. What to build: `docs/spec.md`.
- Keep this file under 200 lines (`src/docs.test.ts` checks). New history goes in the matching `docs/features/*.md` file, not here.

## Working with David (the owner)

- David is a mechanical engineer and HVAC account manager, not a professional developer. He's technical and learns fast. **Explain what you're doing, how, and why**, in plain language.
- When something is wrong, **say what the issue is and why it's an issue before fixing it**.
- Medium-length answers: a short summary first, then details he can dig into. No walls of text.
- He researches big decisions until he's comfortable. For choices that are hard to undo (schema, auth, hosting), lay out the options briefly and recommend one. Show him schema changes first.
- Never commit secrets. Supabase keys go in `.env.local` (git-ignored). The service-role key is server-only and never reaches the browser. Ask David for keys; he enters secrets himself.
- **Out-of-scope ideas: ask, don't decide.** Ask David whether it goes on the **v2 backlog** or is **not intended**, then record it in `docs/spec.md` (sections "v2 backlog" and "Not intended").
- **Mobile matters:** no small tap targets on top of card images (David found Moxfield's ⋯ buggy on phones). Make the whole card the tap target. Never block a feature by screen size; let the user decide if it's too cramped.
- **Autonomy (David, Oct 24 and Nov 7, 2026):** work with minimal input; stop only when under 80% confident in a direction or when David personally must act (secrets, sign-ins, live database migrations). Merge PRs once the checks pass. Full wording: `docs/features/site-and-accounts.md`.
- **Live database migrations:** David runs `npm run db:migrate` himself from his laptop (cloud sessions can't reach the database). Say which migration, the deploy order, and give him the command.

## Code layout (details: `docs/architecture.md`)

| Layer | Folder | Rule |
| --- | --- | --- |
| Core logic | `src/core/` | Pure TypeScript: no React, Next, Supabase, Node modules or browser globals. Imports only `src/core/` and the engine. Test beside it |
| Data API | `src/api/` | The only code that calls Supabase. `browserApi()`, `await serverApi()`, `anonApi()`, `adminApi()`, then `api.decks.update(...)` |
| Web glue | `src/lib/` | React hooks, server- or browser-only helpers |
| Screens | `src/app/`, `src/components/` | Layout and clicks |
| Rules engine | `src/lib/engine/` | Pure TypeScript with its own lint walls; card scripts in `engine-cards/` |

- ESLint and `npm run typecheck` enforce the walls. A module with a hook and logic is split by name (`src/core/deck/card-notes.ts` + `src/lib/deck/card-notes.ts`).
- Every folder under `src/` with 5+ source files has a README. Read it before editing there; update it when you add or move files.
- Adding a database call: `src/api/README.md`. After every migration regenerate `src/api/database.types.ts`.
- Deck editor: a short shell (`deck-editor.tsx`) plus `src/app/decks/[id]/editor/` (store, ui, settings, data, themes, actions, context). Panels read `useEditor()`. New panels load lazily through one of the groups in `editor/overlays.tsx`. Owner-only controls gate on `ownerOnly`, card editing on `readOnly`.
- Movable panels (deck and collection) share `src/components/panel-layout/`; layouts save per page in `profiles.tag_view["layout:<page>"]`.
- Pure deck edits are a `Change` (`src/core/deck/model.ts`): undo, autosave and versions all use it. One user action = one `Change` = one Ctrl+Z.

## Budgets and checks

- Deck editor JavaScript at or under **200 KB gzipped** (`npm run perf:check -- --bundle` after a build). No screen file over **500 lines**: split into `*-parts`, `*-sections` siblings.
- Edge-cached pages (home, Guide, Terms, Privacy, Login, Try, Precons, Browse, Market, Commander pages) must stay `○` or `●` in `npm run build`. They read public data through `anonApi()` and never read cookies.
- **Middleware runs only on listed paths** (`src/middleware.ts` matcher). A new page or route that reads the user must be added there; `src/middleware-matcher.test.ts` fails otherwise.
- No database read in the root layout: theme, name and picture come from the `dg-theme` / `dg-look` cookies (`src/lib/look/`).
- The design check (`.github/workflows/design-check.yml`, local `node scripts/design-check/run.mjs --base origin/main`) fails new critical findings.

## Commands

| Command | What |
| --- | --- |
| `npm run dev` | Local site at http://localhost:3000 (must be port 3000 for sign-in redirects) |
| `npm run lint`, `npm run typecheck` | ESLint, then TypeScript for the site and for `src/core/` alone |
| `npm run test:site` (about 5 s), `npm run test:engine` (about 6 min) | Unit tests (vitest). `npm test` runs both |
| `npm run e2e` | Playwright browser tests (`e2e/README.md`); CI runs them against each Vercel preview |
| `npm run perf:check` | Page and database timings, saved to `perf/<date>[-label].json` |
| `npm run db:migrate` | Apply `supabase/migrations/` (David runs it on the live database) |
| `npm run import`, `import:combos`, `import:precons`, `import:prices` | Nightly imports (GitHub Actions, `daily-import.yml`, 22:30 UTC) |
| `npm run bracket:check`, `cutter:check`, `wording:check` | Read-only tuning reports against real decks |
| `npm run compiler -- …` | Card compiler for the rules engine (`docs/compiler/README.md`). Paused at 7,000 cards; never use the API runner |

CI on every PR (`.github/workflows/ci.yml`): lint + typecheck, site tests, engine tests, then browser tests on the preview. After a failure, re-run only what failed while fixing it.

## Testing in a browser

- **Test sign-in:** `http://localhost:3000/auth/dev-login?next=/decks` signs in to `test-user@commander-tags.test` (needs `DEV_LOGIN=1` in `.env.local` and a localhost host). **Never set `DEV_LOGIN` on Vercel.** That account owns a copy of the Omo deck: `/decks/c8c3ab81-c78d-4163-882f-fb73ee54d8b7`.
- **Test deck: "Omo test deck"** (Omo, Queen of Vesuva; 100 cards), source list `docs/test-data/omo-moxfield-plain.txt`. Use it for testing and screenshots, not Meren (David's preference).
- Measure speed with `npm run build` + `npm run start`; dev mode is about 3× slower.
- Browser tests use their own account `e2e-user@commander-tags.test` and "E2E: …" decks. **Renaming a button or label the tests use means updating the test too.** Seeded deck names must not contain button words.
- The browser tool needs literal keys ("?", "=", "-"); named keys like "shift+slash" arrive blank.

## Gotchas

- **Don't run `npm run build` while `npm run dev` is running**: both write `.next/`. Stop dev, build, `rm -rf .next`, restart dev. If behavior doesn't match the tests after an edit, Fast Refresh kept an old module: same fix.
- **Never name a file `layout`, `page`, `loading`, `error` or `template` (.ts/.tsx) under `src/app/`** unless it is meant as a route file; Next treats it as one.
- **Migration runner:** an apostrophe or double quote inside a SQL comment breaks it (it splits statements without understanding comments).
- **Deploy order:** when code needs a new column or function, the migration goes first; when a migration replaces something old code uses (a unique key, a function signature), the code goes first. Each feature note says which.
- **Never put hundreds of ids in one `.in()`**: the ids go in the URL. Batch by 100 (the API helpers do).
- A change to `card_summaries` or to how Suggest picks cards must also change `refresh_card_pool()` (card_pool and prepared_json are rebuilt nightly; `docs/features/data-and-hosting.md`).
- `card_tags_for(ids)` reads at most 400 ids.
- The free-tier database cuts visitors off at 3 s and signed-in calls at about 8 s; heavy queries belong in nightly-prepared tables.

## Look and wording

- **Redesign (Dec 4, 2026):** indigo night with one teal accent (token `--accent`, Tailwind `text-accent` / `bg-accent` / `.btn-accent`, was `--gold` until Dec 4; teal marks only the main action and selected states), a light theme too: new colors must read on both. "Short" and warnings are amber, never the accent. Squarer buttons, no tracked-out capital labels, drawn icons (`src/components/icons/`, one file per icon, lucide shapes) instead of text symbols; Suggest's icon is `DnaIcon`, never a sparkle. Bricolage Grotesque for titles, Atkinson Hyperlegible Next for text. Tokens and `.btn`, `.btn-accent`, `.panel`, `.eyebrow`, `.display` live in `src/app/globals.css`. Rollout plan: `docs/features/redesign.md`.
- Every tag shown goes through `prettyTag`; roles have one color each (`roleColor`, `src/core/tags/pretty.ts`).
- Credit Scryfall on every page. Wherever an art crop shows, show the artist and copyright line (`ArtCredit`) or use the full card image instead. Credit MTGJSON wherever precons or its prices show. Keep the Fan Content Policy notice in the footer and Terms in step.
- Card images and mana symbols load straight from Scryfall's CDN with plain `<img>`.
- Original designs only: never copy another product's look (the bot table, the playtester).
- When a button label changes, update the First deck guide (`src/lib/guide/guide.ts`) and the browser tests.

## Data and hosting (details: `docs/features/data-and-hosting.md`)

- **Stack:** Next.js + TypeScript on Vercel (project `commandertagsweb`, functions in iad1); Supabase Postgres + Auth (Discord, Google, email) + Storage, row-level security on every user table; Node.js 24. Scanner models on Cloudflare R2.
- Live at **https://deckgenome.com** (`www` redirects; the old https://commandertagsweb.vercel.app stays attached for old share links). The app never hard-codes its address: use `window.location.origin`.
- Vercel needs `NEXT_PUBLIC_SUPABASE_URL` (the bare `https://<ref>.supabase.co`, not `/rest/v1/`), `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server-only), `ADMIN_USER_IDS`, `NEXT_PUBLIC_SCANNER_BASE_URL`. Email: `EMAIL_API_KEY`, `EMAIL_FROM`.
- Decks are normalized (`decks` + `deck_cards`, one row per card per board). Unlisted decks have no open read policy; share links go through `shared_deck` / `deck_bundle`.
- Imports never run in the browser: GitHub Actions with a direct Postgres connection and `COPY`; tag tables rebuild inside one transaction; `cards` is upserted.
- Admin pages (`/admin/...`) are unlinked and show a 404 to anyone not in `ADMIN_USER_IDS` (`requireAdmin()`).

## Scryfall facts

- Bulk list `GET https://api.scryfall.com/bulk-data` (types `oracle_cards`, `default_cards`, `oracle_tags`, `art_tags`); tag files are JSONL, maybe gzipped, link maybe `jsonl_download_uri`. Browsers can't download bulk files (CORS) but can call search.
- Oracle tags key on `oracle_id`; art tags key on `illustration_id` (printing-specific; file type `illustration`, stored as `kind = 'art'`).
- **Each card is tagged at ONE level only**; parents are implied by the tag tree (merge `parent_ids` and `child_ids`).
- Search: `otag:`, `art:`, `id<=BG f:commander game:paper`, `order=edhrec`. No results = HTTP 404, treat as empty. Stay at or under 10 requests a second with a descriptive `User-Agent` from servers.
- `edhrec_rank` is on every card, so EDHREC is never scraped. Prices: `prices.usd` daily, plus store prices and trends from MTGJSON.

## Where David's past calls live

| Area | Notes |
| --- | --- |
| Deck editor, roles, tags, versions, stats, panels | `docs/features/editor.md` |
| Suggest, search, Find cards, land base | `docs/features/suggest-and-search.md` |
| Brackets, combos | `docs/features/brackets.md` |
| Smart Cutter | `docs/features/smart-cutter.md` |
| Playtester, bots table | `docs/features/playtester.md` |
| Rules engine | `docs/features/rules-engine.md` plus `docs/engine-*.md`, `docs/card-language.md` |
| Printings, prices, card language | `docs/features/printings-and-prices.md` |
| Collection, binders | `docs/features/collection.md` |
| Trading between players | `docs/features/trading.md` |
| Scanner | `docs/features/scanner.md` plus `docs/scanner-model-spec.md`, `ml/README.md` |
| Sharing, social, precons, browse | `docs/features/sharing-and-social.md` |
| Accounts, admin, email, legal | `docs/features/site-and-accounts.md` |
| Refactor M0-M5 | `docs/features/refactor.md` (M1 in data-and-hosting, M5 in editor) |
