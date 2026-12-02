# Data, imports and hosting

Decisions and build notes for this area, moved here from CLAUDE.md on Dec 2, 2026 (refactor M6). Dates are when each part was decided or built; later sections can change earlier ones. File paths were updated through the M3 to M5 refactors; if one is missing, search by file name. Index: [README.md](README.md).

## Fast data (refactor M1, Dec 1, 2026; migrations 0069, 0070)
- **card_pool** (one row per Commander-legal card: rank, colors, `is_land`, sorted oracle tag `slugs`, `oracle_norm`, and `summary` = the card_summaries row as JSON) is what `suggestion_pool`, `wording_pool` and `cards_with_wording` read now; same names, arguments and answers (checked case by case against the old functions). **prepared_json** holds `precon_list` and `oracle_tag_tree` built once a night; the functions of those names read it and fall back to `precon_list_live()` / `oracle_tag_tree_live()`.
- `refresh_prepared()` rebuilds both (upserting only changed pool rows) and loads card_pool into memory with pg_prewarm. The Scryfall, prices and precons imports call it at the end; a failure keeps yesterday's data. **A change to card_summaries or to how Suggest picks cards must also change `refresh_card_pool()`.** A card fetched by `/api/cards/import` joins card_pool the next night (its tags do too).
- Tag tree: the deck page reads `prepared_json.built_at` alongside `deck_bundle`, preloads `/api/tag-tree?v=<build time>` and the browser keeps that address for a year (`tagTreeUrl` in `src/core/tags/tree.ts`).
- 0070 slims cards: `legalities` holds only `commander`, `image_uris` only `normal` and `art_crop`, and `oracle_norm` (with its 30 MB trigram index) lives on card_pool only.
## Stack (decided)

- **Next.js + TypeScript**, hosted on **Vercel** (free tier).
- **Supabase**: Postgres plus Auth (Discord and Google sign-in), with row-level security on every user table.
- **Daily import job**: a scheduled server job, never in the browser. Decided Oct 17, 2026:
  - Runs as a **GitHub Actions scheduled workflow**. Vercel's free tier kills functions after about 60 s, which is too short for a full load.
  - Loads with a **direct Postgres connection and `COPY`** (`SUPABASE_DB_URL`), not the Supabase REST API.
  - **Tag tables rebuild inside one transaction** (clear, reload, commit) so removed tags disappear and readers never see a half-load. `cards` is upserted, because decks reference `oracle_id`.
- Node.js 24 LTS. Supabase clients live in `src/api/supabase/` and only `src/api/` uses them (see "Data API layer").
- Card images load straight from Scryfall's image CDN. Credit Scryfall on every page.
## Scryfall data facts (learned the hard way in the prototype)

- **Bulk list**: `GET https://api.scryfall.com/bulk-data`. Use types `oracle_cards`, `oracle_tags` and `art_tags`.
- **Tag files are JSONL** (one JSON object per line), possibly gzip-compressed (first bytes `1f 8b`). The listing may name the link `jsonl_download_uri` rather than `download_uri`. Check both and handle both formats.
- **Browsers can't download bulk files** (CORS), but they can call the search API. All bulk downloads happen in the server job.
- **Tag object**: `{ id, slug, label, type, description?, aliases?, parent_ids?, child_ids?, taggings: [{ oracle_id | illustration_id, weight, annotation? }] }`.
  - Oracle tags key on `oracle_id`, shared by every printing of a card.
  - Art tags key on `illustration_id`, so they're printing-specific. Use the deck's chosen printing.
  - Art tags have `type: "illustration"` in the file; we store them as `kind = 'art'`.
- **The tag tree** exists (24,477 links in Oct 2026, mostly in the art-tag tree; the prototype's ~4,600 was oracle-only) and may be stored as `parent_ids`, `child_ids` or both. Merge both directions. **Each card is tagged at ONE level only**: a card with *death trigger* is not also tagged *triggered ability*. Parents are implied.
- **Search syntax**: `otag:<slug>` for oracle tags, `art:<slug>` for art tags, plus `id<=BG f:commander game:paper`, `order=edhrec`. A search with no results returns HTTP 404; treat it as empty.
- **Rate limit**: stay at or under 10 requests a second (the prototype waits 110 ms between calls). Send `Accept` and a descriptive `User-Agent` from the server.
- **Popularity**: `edhrec_rank` is on every card object, so EDHREC itself never needs scraping. Today's price is `prices.usd`, refreshed daily; there's no price history.
## Data layer (Phase 1)

- Schema: `supabase/migrations/` (numbered SQL files). Apply with `npm run db:migrate`; it records what ran in `schema_migrations`.
- Import: `npm run import` runs `scripts/import-scryfall.mts` (about 1.5 minutes). Every run logs counts to `import_runs`.
- Saved queries for the Supabase SQL editor: `supabase/queries/row-counts.sql` and `card-tags.sql` (tags for one card).
- First load: 38,753 cards; 4,578 oracle tags; 11,637 art tags; 24,477 tag links; 236,840 card tags; 497,762 illustration tags. Nothing skipped.
- **Database size is about 322 MB of the 500 MB free cap.** Roughly half of that is the previous day's copy, which Postgres keeps and reuses, so it holds steady instead of growing. Before adding all printings (Phase 2), slim the `cards` row: `legalities` and `image_uris` are most of it.
- **Role slugs not in the data** (Oct 2026): `card-draw`, `creature-removal`, `board-wipe`, `wrath`, `mass-removal`, `reanimation`, `graveyard-recursion`. Every role still works through its root tag (`draw`, `removal`, `sweeper`, `recursion` and so on) plus descendants. Drop the dead slugs when porting in Phase 3.
## Logic to port from the prototype

Find these in `prototype/tag-deck-builder.html`:

- **Roles** (`STANDARD_ROLES`): each role maps to tag slugs and includes all descendant tags. Lands come from the type line. Targeted removal excludes cards that are board wipes. Defaults: Lands 37, Ramp 10, Card advantage 10, Targeted removal 8, Board wipes 3, Protection 3, Recursion 2. Default targets don't change with bracket, except Tutors (added Nov 7, 2026; see Smart Cutter); each user can save their own defaults, and add a custom role from any tag.
- **Theme tags** (`themeTags`): count tags across nonland cards (commander counts double and is pinned), excluding role tags. Score = count × ln(1 + N / tag size). Commander tags show first.
- **Gameplay / Flavor switch**: Gameplay = oracle tags minus wording/name tags. Flavor = art tags plus wording/name oracle tags (`FLAVOR_ORACLE`, `isFlavorOracle`). Always hidden: `MECHANIC_NOISE` (static, keyword and mana ability, vanilla variants).
- **Specific / Broad switch**: Specific = tags exactly as applied, listed deepest first. Broad = also roll each tag up to all its ancestors. **Never drop a tag in Specific**; David explicitly rejected that.
- **Sort switch**: Relevance (the score) or Count (raw hits). It picks the top 24; Specific then reorders by depth.
- **Tag tree hover card**: parents, then the tag (highlighted), then its subtags, with in-deck counts.
- **Hidden tags**: a user can hide any tag. Store keys as `o:<slug>` or `a:<slug>` and save them per user.
- **Suggestions** (`suggest`, `scorePool`): the pool comes from Scryfall search for the clicked role or tag, in the commander's color identity, pages 1–2 by EDHREC rank plus the least-played end. Fit = shared theme-tag weight (normalized) + 0.12 per under-target role filled. Styles:
  - **Best fit:** 0.6 fit + 0.4 popularity.
  - **Hidden gems:** 0.65 fit + 0.35 (1 − popularity).
  - **Budget:** fit and popularity, plus a price cap.
  - **Custom:** sliders for each factor.
  - Every suggestion shows *why* (shared tags, roles filled).
## First session: Phase 1, data foundation

Goal: the database holds every card and every tag, refreshed daily.

1. Scaffold the Next.js + TypeScript app with a Supabase client. Add `.env.local.example` listing the needed variables, with no values.
2. Design the schema and explain it to David before creating it. At minimum:
   - `cards`: oracle_id, name, type line, mana value, color identity, legality, `edhrec_rank`, `prices.usd`, image URIs, default `illustration_id`.
   - `tags`: id, slug, label, kind (`oracle` or `art`), size.
   - `tag_links`: parent to child.
   - `card_tags`: oracle_id to tag.
   - `illustration_tags`: illustration_id to tag.
3. Write the import job: download the three bulk files, parse JSONL or JSON, gzip or not, and load them in batches. Make it safe to re-run (upsert or swap tables).
4. Run it once locally and report the counts: cards, oracle tags, art tags, links.
5. Verify the role slugs in `STANDARD_ROLES` exist in the data, and report any that don't.
6. Leave the daily schedule (Vercel cron or Supabase scheduled function) described, ready to switch on once the app is deployed.

Done means David can see the row counts and look up the tags for "Sol Ring" with one query.
## Hosting and sign-in setup

The GitHub repository is connected to a Supabase project and a Vercel project. Ask David for keys when you need them; he enters secrets himself.

- **Vercel needs the env vars too**: `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Production and Preview). Without them every page fails, because the middleware creates a Supabase client on each request.
- `NEXT_PUBLIC_SUPABASE_URL` is the bare project address (`https://<ref>.supabase.co`), **not** the `/rest/v1/` API URL. With the suffix, database calls still work but sign-in breaks.
- `vercel.json` sets `framework: nextjs`, because the Vercel project was created as "Other".
- **One Vercel project: `commandertagsweb`**, live at **https://deckgenome.com** (David bought the domain Nov 2, 2026; `www.deckgenome.com` redirects to it). The old https://commandertagsweb.vercel.app stays attached so earlier share links keep working. The app never hard-codes its address: sign-in redirects and share links use `window.location.origin`. The older duplicate project `commander-tags-web` was deleted Oct 24, 2026.
- **Supabase Auth URL Configuration:** Site URL = `https://deckgenome.com`; Redirect URLs include `https://deckgenome.com/**`, `https://www.deckgenome.com/**`, `https://commandertagsweb.vercel.app/**`, `http://localhost:3000/**` and the preview pattern. If a sign-in lands on another address with `?code=` and the user is signed out, the redirect isn't on that list (Supabase falls back to the Site URL).
- **Google OAuth** client (Google Cloud project "Commander Tags", published) with redirect URI `https://edsjqsnsobmryltrwsca.supabase.co/auth/v1/callback`. Google and Discord make separate accounts unless their emails match (linking is on the v2 backlog).
