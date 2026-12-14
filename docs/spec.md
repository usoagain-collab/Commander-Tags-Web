# Tag-First Commander Deck Builder: Feature Spec

Exported Oct 17, 2026, from the living spec doc. Update both when decisions change.

## Summary

A Commander-only deck builder where Scryfall Tagger tags drive everything: auto-categories, a role profile with target sliders, and card suggestions ranked by how well a card's tags fit the deck.

The core bet: suggesting cards by **function** (what a card does) beats suggesting by **popularity** (what everyone else plays), and surfaces strong cards nobody is running yet. v1 has to feel as fast and clean as Moxfield, and also ships a playtester and bracket targeting.

## Audience & scope

Built for David first, then free tests with friends, then possibly a public free site supported by ads.

- **Format:** Commander only. 100-card singleton, color identity enforced, with support for partners, backgrounds and companions.
- **Devices:** desktop-first (where deckbuilding happens), usable on a phone for viewing and light edits.
- **Money:** free to use. Ads only if it goes public, and never inside the playtester. Wizards' Fan Content Policy requires fan tools to be free to access, so check it before launch.
- **Success test for v1:** building a deck here feels faster than Moxfield, and the suggestions find cards David wouldn't have found on EDHREC.

## Tag engine

All tag data is downloaded once a day and stored locally, so tag lookups while building are instant and never hit Scryfall's rate limits.

- **Sources:** Scryfall bulk files. *Oracle Cards* holds one record per card, with legality, color identity, today's prices, EDHREC rank and image links. *Oracle Tags* holds every Tagger tag and the cards it applies to. *Art Tags* holds art tags keyed by illustration. Oracle data joins on `oracle_id`, the ID shared by every printing of a card.
- **Daily refresh:** a scheduled job downloads the files and rebuilds the card and tag tables. Card text rarely changes, so this mostly picks up new tags and today's prices.
- **In the app:** when a deck opens, the app loads the tags for every card in it in one request. Adding a card returns its tags immediately, and the role profile and top-tags panel update live.
- **Fallback:** if a card isn't in the local data yet (for example during spoiler season), run a live `otag:` search against Scryfall's API and cache the result.
- **Role map:** the app defines about 10 core roles (Ramp, Card advantage and so on), each mapped to one or more tags. Every other tag counts as a *theme tag* and feeds the top-tags panel.

## Role profile & sliders

Every deck has a profile panel showing each role's current count against a target the builder sets with a slider. Each bar turns green when the target is met, amber when under, and grey when over.

| Role | Example tags it maps to | Default target |
| --- | --- | --- |
| Lands | land type lines (not a tag) | 37 |
| Ramp | `ramp`, mana rocks, mana dorks | 10 |
| Card advantage | `card-advantage`, draw, impulse draw | 10 |
| Targeted removal | `removal` and its creature, artifact and enchantment subtags | 8 |
| Board wipes | sweeper or wrath tags | 3 |
| Protection | protection or hexproof-granting tags | 3 |
| Recursion | graveyard-return tags | 2 |

- Defaults follow common Commander templates and don't change with the target bracket. Each user can save their own default targets in their profile, and every new deck starts from them.
- A card can count toward several roles. A creature that ramps and draws fills both bars.
- **Custom roles:** the builder can turn any tag into a role with its own slider, for example "Sac outlets: 6".
- **Top tags panel:** a live, ranked list of the theme tags that appear most often in the deck. The commander's own tags are pinned at the top as the starting theme.
  - A **Gameplay | Flavor** switch flips the panel between what cards do (oracle tags) and how they look (art tags, plus name and wording tags). A builder can lean into a flavor theme like frogs, then flip back to check the deck still functions.
  - A **Specific | Broad** switch: Specific keeps every tag as applied, deepest first. Broad rolls tags up to their parents.
  - A **Sort** switch picks Relevance or Count.
  - Clicking a tag highlights those cards in the deck and opens suggestions for it. Hovering a tag shows its place in the tag tree.
- Sliders and custom roles save with the deck. Hidden tags save to the user's profile.

## Suggestion engine & ranking styles

Suggestions come from the deck's own tags, and the builder chooses how they're ranked with a "Suggestion style" switch.

**How it works**

1. **Trigger:** click an under-target role bar, click a theme tag, or press "Suggest" for overall picks.
2. **Candidate pool:** cards that are Commander-legal, inside the commander's color identity, not already in the deck, and carry the selected tag.
3. **Score:** each candidate is scored on:
   - *Tag overlap:* how many of the deck's top theme tags it shares, weighted by how central each tag is to the deck.
   - *Gap fill:* whether it fills a role that's under target.
   - *Popularity:* its EDHREC rank from Scryfall's card data, converted to a 0–1 percentile.
   - *Price:* today's price.
4. **Bracket filter:** cards that would push the deck above its target bracket are hidden, or shown with a warning if the builder chooses.
5. **Explain:** each suggestion shows *why*, listing the tags it shares with the deck. That's how the builder learns to trust the picks.

**Ranking styles**

| Style | Tag overlap | Popularity | Price | Best for |
| --- | --- | --- | --- | --- |
| Best fit (default) | High | Medium, more popular ranks higher | Ignored | Strong, proven picks that fit the theme |
| Hidden gems | High | Inverted, less-played ranks higher | Ignored | Finding cards nobody runs |
| Budget | High | Low | Cards over a price cap are hidden, cheaper ranks higher | Cheap builds, with a price-cap slider |
| Custom | Slider | Slider | Slider | Builders who want full control |

Each suggestion can be added to the mainboard or maybeboard in one click, or dismissed so it doesn't come back for that deck.

## Bracket targeting & alerts

The builder picks a target bracket (1–5) when creating the deck. The app keeps suggestions inside that bracket and warns as soon as the deck drifts above it.

- **Checks run on every change:**
  - Game Changers count, from WotC's current list.
  - Two-card infinite combos, from Commander Spellbook's combo database.
  - Mass land denial.
  - Extra-turn cards.
- **Rules as config:** the limits for each bracket are stored as data, not hard-coded, so a WotC update means editing one file rather than shipping new code.
- **Alerts:** the header badge turns amber and opens the Bracket screen, which names what crossed the line ("Adds a 2-card combo: Card A + Card B"); the card gets a badge. No separate banner (David, Nov 1, 2026). Nothing is blocked; the builder decides.
- **Estimated bracket:** a badge on the deck always shows the bracket the list currently plays at, next to the target.
- **Suggestions:** cards that would break the target are filtered out by default, with a toggle to show them.

## Deck editor features

The editor matches what people like about Moxfield and fixes its known complaints. Every item below is in v1.

| Feature | What it does | Why it's in |
| --- | --- | --- |
| Card search | Full Scryfall syntax with `otag:` autocomplete; legality and color identity applied automatically. Cards already in the deck show their count, and a **Hide cards in deck** toggle removes them from results | The main way to find cards, with tags built in; hiding is Moxfield's #3 request (307 votes) |
| Quick add | Type-ahead card names; Enter adds the card | Reviews complain about typing full names |
| Drag from Scryfall | Drop a card image from a Scryfall tab onto the open deck, or onto any deck in your deck list | Moxfield only accepts drops on an open deck; users have asked for more |
| Import / export | Paste or export text in Moxfield, Archidekt, MTGO and Arena formats | People keep their other tools; zero lock-in |
| Auto-categories | Cards grouped by role from their tags; drag to override | Archidekt's best-liked feature, done with tags |
| Views | Visual (card images), stacks, and text | Standard across both sites |
| Group / sort | By role, type, mana value, color or custom category | Standard |
| Maybeboard | Holding area for cards under consideration; suggestions can go straight here | Standard |
| Stats | Mana curve, color pips against land sources, type breakdown | Standard |
| Pricing | Today's price per card and the deck total (USD), from Scryfall's daily data. A card with a chosen printing uses that printing's price, its foil price when foil; other cards use their cheapest printing | Asked for; no history needed |
| Printing picker | Pick any paper printing of a card in the deck from its card sheet; the deck shows that image and its art tags follow. Built Oct 31, 2026 (moved back from v2) | Standard |
| Foil | Mark a card in a deck as foil; a sheen on its image and a label on text rows. Built Oct 31, 2026 (moved back from v2) | Friend test |
| Card sheet | Tap or click any card (name in text view, image in visual views) to open it straight away: big image, large action buttons, its roles and tags. A bottom sheet on phones, a window with Prev / Next on desktop. No tiny icons on top of card images | Moxfield's ⋯ on the image is hard to hit on mobile |
| Card details | Rules text, P/T or loyalty, both faces, legality in every format, and rulings, fetched live from Scryfall. The card's tags take the place of buy links | Asked for; tags are this app's point |
| My tags | Your own labels on cards ("Combo", "Win con"…), several per card, added from the card sheet. Each is **this deck only** or **account-wide**: an account-wide tag and where it's applied follow the card into every deck (tag Sol Ring "Staple" once, it's a Staple everywhere). A "Show my tags" switch, Group by My tags, click to highlight, rename / recolor / change scope / delete | Moxfield-style tags, asked for by David (Oct 19, 2026) |
| Tokens list | Tokens the deck can create | Standard, helps playtesting |
| Share link | Read-only link; decks are private, unlisted or public | Needed for friend tests |
| Autosave | Every change saves instantly; undo with Ctrl+Z | Feels good to use |
| Version history | Every deck keeps saved versions. See what changed between two versions (added / removed cards), and restore an old one. Restoring is itself a change, so it can be undone | Moxfield's #2 request (592 votes); Archidekt has it. Added Oct 18, 2026 |
| Bulk edit | Select several cards (checkboxes or Shift-click), then move them to another board, add or remove a My tag, change quantity or remove them, all at once and as one Ctrl+Z | Moxfield's #5 request (255 votes). Added Oct 18, 2026 |
| Role subgroups | With Group by Role, each role splits into its subtags (Ramp › mana rocks, mana dorks, land ramp), using the tag tree; each subgroup collapses | Archidekt subcategories request (240 points). Added Oct 18, 2026; step 3e |
| Big-list performance | A 100-card deck plus a 300-card maybeboard stays smooth (measured Oct 19, 2026: every switch under ~120 ms on a 400-card deck, so no virtualization yet; if a re-check lags, long lists draw only what's on screen) | Both sites slow down past about 150–200 cards |

## Playtester

A solo goldfish playtester, built to be fast to use and kept free of ads.

- **Zones:** library, hand, battlefield, graveyard, exile and command zone, with drag between zones.
- **Start of game:** shuffle, draw 7, London mulligan, commander in the command zone with a tax counter.
- **Turn actions:** draw, tap and untap (one key untaps all), turn counter, life total, +1/+1 and other counters, tokens from the deck's token list.
- **Library tools:** search, scry, mill, reveal top card.
- **Keyboard shortcuts:** for every common action, so a test game moves quickly.
- **Flag while testing:** one key flags the card under the cursor as an underperformer. Flags show up as a badge back in the editor.
- **Opening-hand stats:** run 1,000 simulated opening hands and show land count spread and the odds of having ramp by turn 2. These use the same role tags as the profile.
- **Ad-free:** no ads ever appear inside the playtester. Moxfield users reported ads covering cards in hand.

## Accounts & saving

Decks save to a hosted database tied to a user account, with sign-in through Discord or Google, from day one.

- **Why accounts:** friend tests need share links and decks that follow you between devices. Browser-only storage can't do either.
- **Service:** Supabase, which provides a Postgres database plus sign-in. Its free tier covers David and a test group.
- **What's saved per deck:**
  - Cards, with board (main, maybe, commander) and chosen printing.
  - Role targets and custom roles.
  - Target bracket and suggestion style.
  - Dismissed suggestions and playtest flags.
- **Saved per user:** default role targets, hidden tags, last-used tag view settings.
- **Privacy:** row-level security, so a user can only read or change their own decks. Shared decks are read-only to others.
- **Backup:** text export is always available, so nobody's decks are trapped here.

## Out of scope for v1

- Formats other than Commander
- Price history and price charts (today's price only)
- Collection tracking and "cards I own" filters
- Primers, comments, likes and other social features
- Multiplayer playtesting
- A native mobile app
- Paid features

## v2 backlog

Ideas for after v1 is fully working and tested with friends (phase 7). When something new comes up that's out of v1 scope, David decides whether it goes here or under "Not intended".

| Feature | What it means | Added |
| --- | --- | --- |
| Claude at the table | A Claude opponent that explains its plays, and a post-game coach, on the Deck Genome Table (rules engine plan, Claude Doc "Deck Genome Table: the ambitious plan"). Needs its own API key. **Fan Content Policy check (Nov 27, 2026, `docs/engine-terms.md`): no paywalls or subscriptions are allowed**, so it can only ever be free (funded by donations, sponsors or ads) unless Wizards gives written permission. **David chose (Nov 27, 2026): free for everyone, costs covered by a support button (Patreon or Ko-fi) and limits that apply to everyone if needed** | Nov 27, 2026 |
| Mixed copies of one card | Different printings or foil for copies of the same card on one board, such as 10 Forests with different art. **Built Nov 8, 2026** (option A, migration 0039): card sheet → **Mixed printings…** on rows with 2+ copies; `deck_cards.printing_split` lists printings with copies, the rest use the row's printing. Tiles show "N arts", prices count each copy, Moxfield / Archidekt / plain exports write a line per printing. Saved directly, not Ctrl+Z | Oct 31, 2026 |
| Pricing details | Prices per store and price settings (foil and per-printing prices are built). **No API key needed (Nov 11, 2026):** MTGJSON's free daily price files cover TCGplayer, Card Kingdom (also what it pays, its buylist), Mana Pool and Cardmarket (EUR). Proposal in "Prices from MTGJSON" below. **Built Nov 11, 2026** (option A, migration 0053): Settings → **Prices** (TCGplayer, Card Kingdom, Mana Pool, Cheapest store) drives every price on the site; the card sheet and collection sheet list every store (Cardmarket in €) and, for a picked printing, what Card Kingdom pays | Oct 18, 2026 |
| Price trends | Was out of scope for v1 (today's price only). From MTGJSON's 90 days of prices: "↑ 40% in 30 days" on cards and a deck-total line over time, without storing 90 days per card. Proposal in "Prices from MTGJSON" below. **Built Nov 11, 2026**: ↑ / ↓ marks for 20%+ (and 50¢+) moves in 30 days on Text rows, the card preview and the card sheet; Stats → **Price over time** for your own decks (one total a night, kept 400 days; precons left out) | Nov 11, 2026 |
| Collection tracking | Ownership checkmarks, "add to collection", the "unowned" price total (also listed under Out of scope for v1). **Built Nov 8, 2026** (option A, migration 0038): **Collection** page (import Moxfield / Archidekt / ManaBox CSV or a plain list, add to or replace, − / +, export CSV); in decks ✓ / "1/4" labels, **Still to buy $X** in the summary bar (basics left out), **In your collection − N +** in the card sheet, **Hide cards I don't own** in Search. Per card, plain and foil counts. Foil counts change only by import for now. **Per printing since Nov 8, 2026** (David asked; migration 0040): each printing and finish is its own row, the Collection page has Grid / Stacks / Text with group, sort and filters, decks show green ✓ for the exact printing and orange ✓ for another one, card sheet Add to my collection, bulk Mark owned | Oct 18, 2026 |
| Scryfall-style search and Suggest filters | From Jake and Joel's Scryfall guide: search like Scryfall without leaving the site. **Built Nov 8, 2026** (migration 0044): Search has a Sort menu (most played, price, mana value, name, newest, power; direction), a Filters drawer that writes Scryfall syntax into the box, autocomplete after t:, kw: and s:, example searches and a syntax cheat sheet. Suggest has Filters (type, mana value, rules text, new cards since a year, instant speed, no Reserved List, your own syntax) that narrow the pool to what a Scryfall search finds. Same release: custom roles count as themes, and themes on mostly the same cards count once | Nov 8, 2026 |
| Wish list | Cards you want to buy, separate from any deck. **Built Nov 8, 2026** (option A, migration 0037): **♡ Wish list** page from the header (copies, foil, note, sort, total, Copy as a list), ♡ in the card sheet and on Search results | Oct 18, 2026 |
| Change mana cost | Override a card's displayed mana cost for stats (e.g. X spells). **Built Nov 8, 2026** (migration 0036): card sheet → **Mana value for stats − N +** (gold when changed, Back to N), per deck in `decks.mana_values`; curve, average, mana value groups, opening hands and the Smart Cutter follow it; copies carry it. Saved directly, not Ctrl+Z (a change from option A, which proposed a per-row undoable column) | Oct 18, 2026 |
| Multiplayer playtesting | Playtest against other players (v1's playtester is solo goldfish, phase 6). **Built Nov 8, 2026** (option A): 👥 **Play with friends** on the playtest table (bottom left; a tab on the right edge on phones): create a room (5-letter code) or join one, up to 4 players over Supabase Realtime (presence + broadcast, nothing stored). Everyone runs their own deck and sees the others' life, hand / library / graveyard / exile counts, commanders (tax, zone) and board (tapped, counters, tokens; lands as a list). Turn order = join order, **Pass the turn**, and commander damage you've taken per opponent (21 from one is a loss). A refresh rejoins the same seat | Oct 18, 2026 |
| Gamer look and feel | Friend test: the site feels too professional. Give it an aesthetic for Magic players (theme, colors, card-game feel); exact direction decided in v2. **Built Nov 8, 2026** (option C): titles in Cinzel; the deck page's accent follows the commander's colors (`src/lib/ui/deck-colors.ts`: a glow in the hero, a two-color rule under it, a faint card-frame inner line on panels; gold elsewhere and while there's no commander); mana-symbol confetti in the deck's colors when it becomes Complete; a rolling die while Spin deals. Motion is skipped under prefers-reduced-motion | Oct 24, 2026 |
| Link sign-in methods | A "Link Google / Discord to this account" button, so one account works with both. Supabase merges sign-ins automatically only when both report the same verified email; otherwise each method makes its own account. Needs manual identity linking turned on in Supabase | Oct 24, 2026 |
| Refined bracket estimate | A smarter bracket estimator that weighs combos, Game Changers and, most importantly, theme cohesiveness (how tightly the deck's cards share themes), instead of v1's floor from rule-breaking cards alone. Exact specs to be decided in the v2 build. **Built Nov 8, 2026** (option A): Bracket screen → **How it plays**: power 0-100 from fast mana (ramp at MV ≤2, rituals; 2 each, max 20), tutors (2.5 each, max 20), cheap interaction (removal or counterspells at MV ≤2; 1.5 each, max 15), two-card combos that aren't Exhibition (8 for one, 15 for more), Game Changers (2 each, max 10), low curve (10 at average MV ≤2.5, 0 at 4+) and theme cohesion (share of spells with one of the top 5 shared themes, commander-only tags left out; 0 at 15%, 10 at 60%). Under 15 plays like 1, 15-34 like 2, 35-59 like 3, 60+ like 4, never below the rules floor. Omo test deck: power 29, plays like 2. Constants in `src/core/brackets/power.ts`. **Rethink, step 1 (David, Nov 15, 2026; proposal in the Claude Doc "Deck Genome: a stronger plays-like score"):** a new **Speed** part, 40 of 100, from the turn the deck threatens to win in 1,000 sample games (`src/core/brackets/speed.ts`: mana and pieces only, one land a turn, ramp cast when it can be, tutors and draw spells dig for a missing piece; routes = two-card combo, cheat or reanimate (the Cutter's cheat targets, fewer enablers needed when the archetype is Graveyard, Big creatures or Eldrazi), board (every deck: threats in play attack each turn, each counting 2 + half its mana value, ready at 45 pressure; leftover mana goes into draw spells, and noncreature draw permanents (Rhystic Study, Phyrexian Arena) draw every turn; creatures that draw are cast as threats. Laptop check Nov 15: raw mana value on board left Edgar and Lathril with no win by turn 12); 40 points at turn 4 or sooner, none at turn 10+). The Plays archetype pick decides which routes are checked (Exhibition combos only for Combo); without a pick the detected one does. Low curve is gone; the other six parts keep their rules at two-thirds of their old points (fast mana 1.25 each max 12, tutors 1.5 max 12, interaction 1 max 10, combos 5 / 10, Game Changers 1.5 max 8, cohesion max 8). Bands after the laptop sweep: under 10 plays like 1, 10-39 like 2, 40-59 like 3, 60+ like 4 (the rules floor alone keeps about 16% of precons at 3 or 4, so about 84% at 2 is the most possible). Counterspells also count as Targeted removal and Protection (creature-only counters not as Protection; David, Nov 15). **Step 2 (David, Nov 15, 2026; built as PR 137; laptop check Nov 15 moved the bands to under 10 plays like 1, 10-49 like 2, 50-69 like 3, 70+ like 4, with Omo at 30 and 82% of precons at 2):** the six older parts are replaced by five that share the other 60. **Consistency 15** (tutors by cost, 1 at MV ≤2, 0.7 at 3, 0.4 at 4+, half value past six, × 0.75, max 6; card draw by cost, noncreature draw permanents × 1.5, max 3; card selection from cantrip, scry, surveil and loot tags, 0.25 each, max 2; route redundancy, 0.25 per piece of the best combo or cheat route, max 2; mana base fit against the Mana base checkup's land count, 2 within 1, 1 within 3). **Interaction 15** (removal and counterspells by cost: free 1.5, MV ≤2 1, 3 0.6, 4+ 0.25, instants × 1.15, max 8; board wipes 0.5 each, max 2; stax pieces from tax / hatebear tags, 1 each, max 5, with a "slows the table" note). Free spells come from a named list (Force of Will, Fierce Guardianship, Deflecting Swat…) plus the pitch-spell tag. **Resilience 10** (Protection role 0.75 each, max 4; Recursion 0.5, max 3; repeatable token makers and draw engines 0.4, max 2; commander at MV ≤3 1, at 4 0.5). **Card quality 10** (share of nonland cards in EDHREC's top 1,000: 0 at 15%, 8 at 60%; Game Changers 0.5 each, max 2). **Commander 10** (the commander's own roles: makes mana 3, draws 3, tutors 3, cost reducer 2; part of a combo or cheat route 3). Fast mana and combos now count through Speed; theme cohesion is gone. A "why not higher" line names the part with the most room when the points decide the bracket. **Step 3 (David, Nov 16, 2026; built as PR 138, unmerged):** two more Speed routes. **Spell chain**: on with a finisher (Grapeshot, Brain Freeze, Tendrils of Agony, Aetherflux Reservoir, Jeskai Ascendancy and other named cards, or the storm-count-matters tag) and at least 12 cheap instants and sorceries, rituals and cost reducers, or any finisher when the deck plays as Spellslinger; ready the turn it can cast 5 spells in a row (rituals first, cantrips draw, instant and sorcery cost reducers in play take 1 off each, mana held back for the finisher) and still cast the finisher. **Commander damage**: on when the commander is a creature with at least 8 equipment and auras (or any, when the deck plays as Voltron); the commander goes down first, then its boosts (equipment cost 2 more to equip); ready when it hits for 7 or more (its mana value as power, +2 per boost, doubled by double strike or an extra combat) with protection in play or castable. `npm run bracket:check [-- --precons | deck ids]` prints every part and the threat turn (read-only) | Oct 24, 2026 |
| Copy to my decks | Design judges: a button on a shared deck that copies it into the viewer's own decks, so a friend can start from it. **Built Nov 8, 2026**: gold **Copy to my decks** on shared decks (signed-out viewers sign in first), **More → Make a copy** on your own; a private copy with cards, printings, categories, role targets, bracket and deck image (not My tags, flags or suggestion settings) | Oct 31, 2026 |
| Built by <name> | Design judges: show the builder's name on a shared deck. **Built Nov 8, 2026**: "Built by <picture> <name>" in a shared deck's header and in its link preview; Settings → Your name sets it (40 characters) | Oct 31, 2026 |
| Spin the wheel for a commander | A "Spin the wheel" button when picking a commander for a new deck: it serves 5 random Commander-legal commanders to choose from, with a re-spin. The 5 show as a preview on a full-screen frosted overlay, like the Bracket screen on the deck page. Each one shows the full card image, its tags, and the archetypes it is commonly built for. **Built Nov 8, 2026**: 🎲 **Spin the wheel** under "Who leads this deck?"; 5 random legal commanders (a random EDHREC rank, then the first commander at or after it; flip cards with a legendary back face re-roll), each with **Lead with …**, up to 6 gameplay tags and "Built for" = the starter archetypes its own tags point to (no EDHREC data, so it reads the card, not what players build); Spin again never repeats a commander in the same visit | Nov 7, 2026 |
| Smart Cutter | Helps cut a deck down using its roles, top themes and targets, and explains every suggestion. Default and power user modes. **Built Nov 7, 2026**; design in "Smart Cutter (v2 design)" below | Nov 7, 2026 |
| EDHREC suggestions | An EDHREC option for players who still want the cards other players commonly run with their commander, like Moxfield's EDHREC panel (top cards, high synergy, lands and so on). Cards can be excluded as they show up (e.g. a land you know you won't play), and excluded cards stay off the list for that deck. Data source: EDHREC's per-commander JSON, fetched server-side and cached; **needs EDHREC's permission first** (their Terms of Use bar automated queries and republishing) | Nov 7, 2026 |
| Reorder the left-column tags | Drag the roles and top tags in the left column into your own order, saved. The role profile's "Adjust targets" button becomes **"Edit targets"**, and dragging works only in that edit mode (so a stray drag never moves anything; on phones the whole row is the drag handle). **Built Nov 8, 2026**: order saved to your account (all decks), Reset the order in edit mode | Nov 7, 2026 |
| Auto build land base | An "Auto build land base" button that fills the deck's lands up to the Lands target with the best lands in the commander's colors (duals, fetches, shocks and so on, then basics in proportion to the deck's color pips). With no lands it builds the whole base; with some lands it adds only what's missing to reach the target. Utility lands are left for the user to add. Hovering the button (tap the ⓘ on phones) explains what it does and how it picks lands. One undoable `Change`. **Built Nov 8, 2026**: **⛰ Auto build** on the Lands row (while under target) and More → Auto build land base open a preview with the same explanation (so phones get it too), a price cap (any / $20 / $5 / $1) and **Add N lands**. Fixing share of the target: 2 colors 35%, 3 colors 50%, 4-5 colors 60%, mono and colorless basics only; most-played first; lands with creature-only colored mana (Cavern of Souls) count as utility | Nov 7, 2026 |
| Default roles in the profile | Edit your default roles (standard and custom, their tags, hidden ones) and target numbers on the Settings page, without opening a deck. Today defaults can only be saved from a deck's role profile ("Save as my defaults"). **Built Nov 8, 2026**: Settings → Default roles (sliders, Hide / Show, custom roles from a tag, Save defaults, Use the app's defaults; Tutors follows each deck's bracket) | Nov 7, 2026 |
| Lands in overall Suggest | Overall Suggest never shows lands today (the Staples row covers only non-land roles, and the main list leaves lands out). When the deck is under its Lands target, include lands in the suggestions, ranked like other picks, so a short land count gets filled from the same screen. Once the target is met, lands stay out as now. **Built Nov 8, 2026**: a **Lands: you're N short** row (up to 8, scored like a role's picks: themes, cheapness, popularity; bracket filter, dismissals and Budget's price cap apply) above Staples; a hidden Lands role asks for none | Nov 8, 2026 |
| Precon decks | Every Commander precon as a deck players can open, playtest and start their own deck from (David, Nov 8, 2026). **Built Nov 8, 2026** (migration 0041): imported nightly from MTGJSON (Scryfall has no decklists) as public decks owned by a Deck Genome Precons account, with exact printings and foils; Collector's Editions as their own decks; **Explore precons** on the landing page opens `/precons`; a precon's page says Precon · set · date and offers **Start a deck from this** | Nov 8, 2026 |
| Email and password accounts | An account on Deck Genome itself for people who use neither Discord nor Google (stress test, Nov 9, 2026; David chose this over a magic link). **Built Nov 9, 2026**: email + password on the sign-in screen (create account with a name, sign in, Forgot password → emailed link → **Set a password** page), **Add / Change password** in Settings. Supabase confirms the email first. Real users need a mail service set as Supabase's SMTP sender; the built-in one only mails the project team | Nov 9, 2026 |
| Account controls | Settings → **Your account**: **Download my data** (one plain text file, David's choice over JSON: every deck as an importable list, my tags, wish list, collection) and **Delete my account** (type DELETE; removes the sign-in, which cascades to everything, plus uploaded pictures). **Built Nov 9, 2026** | Nov 9, 2026 |
| Privacy and terms pages | Plain-language drafts at /privacy and /terms, linked in the footer and on the sign-in screen (Google asks public apps for a privacy link). **Drafted Nov 9, 2026**, for David to review | Nov 9, 2026 |
| Double-duty cards | From DefCat's "1,000 decks" lessons ("skip the third card"): a ×2 chip on tiles and rows for cards that fill 2+ roles, or a role plus a commander theme; the card sheet names them ("Ramp + Card advantage"); a double-duty share in Stats (click to list) | Nov 10, 2026 |
| Double duty ranking style | DefCat lesson 1: a Suggest style that weighs role overlap above theme fit, so flexible pieces rise | Nov 10, 2026 |
| One-trick warning and secret commanders | DefCat lesson 1: flag cards that only fit through a tag one or two other deck cards share (a rigid three-card chain), also in the Smart Cutter's "why"; list cards sharing most of the commander's own tags as backups | Nov 10, 2026 |
| Curve around the commander | DefCat lesson 2: the commander's mana value marked on the Stats curve, the ramp step pattern (1 → 3 → 5 or 2 → 4 → 6), and a warning for ramp that costs the same as the commander **Built Nov 25, 2026:** ♛ marks the commander's mana value under the Stats curve; the Commander on curve section shows the step pattern, ramp on the step (MV − 1 or − 2) and a warning for ramp costing as much as the commander or more. Ramp-step tuning in 💡 and the Cutter isn't built (see Ramp that follows the step). | Nov 10, 2026 |
| Commander on turn N | DefCat lesson 2: odds of casting the commander on curve, from the 1,000 opening-hand simulation (lands plus ramp drawn by each turn) **Built Nov 25, 2026:** Stats → **Commander on curve**: 1,000 sample games (one land a turn, ramp cast cheapest first, fast mana amounts from `FAST_MANA`), share cast by the on-curve turn and the two after, on the play and draw. Colors, tax and mulligans aren't modeled. | Nov 10, 2026 |
| Ramp that follows the step | DefCat lesson 2: 💡 on Ramp ranks ramp at commander MV − 1 or − 2 higher and ramp at the commander's MV lower; the Smart Cutter gives such ramp a small curve penalty unless it does double duty | Nov 10, 2026 |
| Search this wording | DefCat lesson 3 (read the wording): select a phrase in a card's rules text and search for it (`o:"…"`, the card's name as `~`). **Built Nov 10, 2026**: select text in the card sheet's rules text → **Search cards that say "…"** opens Search with it | Nov 10, 2026 |
| Wording chips | Phrases cut from the commander's rules text by pattern rules (triggers, actions and costs, keywords), as tap-to-search chips in Search and the card sheet. **Built Nov 10, 2026**: up to 8 chips under every card's rules text, up to 10 from the commander(s) in Search (shown while the box is empty or holds a chip's search); triggers first, ability words, effects and costs, kinds of counters, very common phrases (draw a card) last | Nov 10, 2026 |
| Wording matches and other angles | DefCat lesson 3: a curated file of mirror phrases (a trigger and what causes it: "whenever a land enters" ↔ "return a land to hand"); Suggest shows a **Wording matches** row with the reason and counts wording in fit; an **Other angles** panel for the commander. Searched in our own database (David, Nov 10, 2026: rules text searchable on our side). **Wording matches built Nov 10, 2026** (migration 0050): overall Suggest shows a **Wording matches** row (up to 8, after Staples) of cards saying the commander's wording or a mirror phrase, each with why ("Feeds Tatyova: makes lands enter") and the phrases it says; every card saying a phrase gets +0.1 fit per phrase (two at most), in the main list too; untagged new cards can show. Mirror list: 22 pairs in `src/core/search/wording-pairs.ts` (David added land types and typal for Omo and removed proliferate for everything counters). **Other angles built Nov 10, 2026**: an **Angles** strip in Wording matches (one button per idea: the commander's own wording and each pair it triggers, with "N in deck · M more"); a tap shows every card for that idea (top 60, scored like the rest). Search shows the same angle buttons above the phrase chips, and a tap searches all of an idea's phrases at once | Nov 10, 2026 |
| Card language | Card pictures in your language (David, Nov 8, 2026, after seeing Japanese preview scans in the Star Trek precons). **Built Nov 8, 2026** (migration 0042): Settings → Card language (English, Japanese, German, French, Spanish, Italian); images only, falling back to English when a printing wasn't made in that language; looked up once on Scryfall and shared. Also: printing images now carry Scryfall's version stamp so replaced preview scans refresh | Nov 8, 2026 |
| Add a card from someone else's deck | From David's hour of use with a friend (Nov 21, 2026; ranked easiest first, the quick wins shipped as PR 148): viewing a shared deck, add one of its cards straight to one of my decks. The card sheet's "Add to another deck…" is owner-only today; show it to signed-in viewers as **Add to one of my decks…**, reusing the picker **Built Nov 25, 2026:** signed-in viewers get **Add to one of my decks…** on a shared deck's card sheet, with a Mainboard / Maybeboard choice (owners get the same choice in Add to another deck…). | Nov 21, 2026 |
| Suggest from my collection | An **Only cards I own** switch in Suggested: pass the owned oracle ids as `suggestion_pool`'s `p_only` (intersected with the Scryfall filter ids when both are on). The Filters box (type, mana value, set, rarity, price) already narrows it; make that box easier to notice. **Built Nov 25, 2026** (PR 164): Only cards I own checkbox in Suggested (main, staples, lands, wording, angles); bolder Filters box | Nov 21, 2026 |
| Spin from my collection | An **Only commanders I own** switch on Spin the wheel: read owned oracle ids, keep those that can lead, pick at random (the EDHREC-rank walk doesn't fit an id list) | Nov 21, 2026 |
| Collection import, export and drag-drop | Replace the collapsed "Import / export" bar (David didn't see it could open) with clear **Import** and **Export** buttons in the page header. Scryfall drag-and-drop on Collection and Wish list, reusing `src/lib/drop/scryfall-drop.ts` and `resolve.ts`; the wish list also gets an add-card box. **Built Nov 25, 2026** (PR 164) | Nov 21, 2026 |
| More collection sorting | Sort and group the whole collection by mana value, color, type, rarity and release year. Mana value, color and type are cheap; rarity and release date aren't stored per printing yet (add them to `printing_info` at pick time, backfill nightly) | Nov 21, 2026 |
| Settings layout | Settings is one long list of 11 sections. Group it: Profile (name, picture), Look (theme, preview, language), Deck building (default roles, Smart Cutter, printings you own), Prices, Email, Account; a side menu on desktop **Built Nov 25, 2026:** five groups (Profile, Look, Deck building, Prices, Email and account), a sticky side menu from 1024 px and jump links on phones. | Nov 21, 2026 |
| Packages page | Packages only open from a deck's More menu and are made from that deck's cards. A `/packages` page: what packages are (reusable card bundles), make one from a pasted list or search, rename / delete, add to any deck; linked from My decks | Nov 21, 2026 |
| Utility lands in Auto build | Auto build adds no utility lands today (on purpose: nonbasics must make 2+ of the deck's colors, mono-color gets none), which shows most in mono-color decks. A separate Utility lands step in the preview with tick boxes: Reliquary Tower, Rogue's Passage, Bojuka Bog, Myriad Landscape, mono-color ones (Castle Locthwain, Cabal Coffers, Nykthos…). **Decide:** a hand-picked list (recommended to start) or one built from Scryfall tags | Nov 21, 2026 |
| Set the deck's tags after picking a commander | Right after the commander is chosen (new deck and tutorial), a "What's this deck about?" step: the commander's tags with likely ones ticked and the archetype guess, saved to the Plays tags that steer Suggest and the Cutter. Says suggestions get better with picks, otherwise the site guesses from the commander and cards; **Use automatic** skips it **Built Nov 25, 2026:** "What's this deck about?" opens once per deck (this device) when a deck with a commander and under 10 other cards is opened or gets its commander; the commander's top 3 gameplay tags are ticked, plus the archetype guess when there is one. **Use these** saves them as Plays; **Use automatic** / Skip leaves it automatic. The welcome tour waits for it. | Nov 21, 2026 |
| A fuller tutorial | The tour has 4 steps (roles, Suggest, bracket, Playtest). Walk through: the Plays tags step above, Suggest, Search, a commander's tags in its card sheet, selecting rules text to search, adding a role from a tag (Edit targets), Auto build lands, bracket, playtest. Some steps need a card sheet open | Nov 21, 2026 |
| Several wish lists | Named wish lists to organize wants. Schema change (show David first): `wishlists` (owner, name), each wish-list row belongs to a list; today's rows become "Wish list"; ♡ asks which list | Nov 21, 2026 |
| New-user onboarding | Today a new account lands on My decks with only a different heading. Research (Appcues, Amplitude, Userpilot): shorten the time to the first useful result, a short checklist over a long tour, no blank screens, have people do rather than watch. Proposal: a one-time welcome screen (pick a commander / Spin, import a deck, start from a precon; import a collection), a 5-step starter checklist on My decks (commander, Plays tags, add 5 suggested cards, hit the land target, playtest a hand), helpful empty states on Collection / Wish list / Packages, and the checklist's completion rate in `/admin/stats`. A welcome email series later | Nov 21, 2026 |
| Binders and boxes | Organize the collection into binders, boxes or labels matching the physical one. **Decide:** option A (recommended), copies per location (`collection_locations`; a location on each `collection_cards` row and in its unique key, so "3 in Blue binder, 1 in Trade box" is two rows, owned totals add up), or option B, labels without counts. **David chose A (Nov 25, 2026)** and asked that each binder feel like a personal space with its own layout and look. **Built Nov 25, 2026** (migration 0067): location chips, a header per binder (color, leather / canvas / plain cover, cover card art, note), Binder pages layout (4 / 9 / 12 pockets, two facing pages on wide screens) or grid / stacks / text with card size, per-binder sort and group, Move to… per printing in the card sheet, delete merges into Unsorted. Later ideas: ManaBox Binder Name column on import, page backgrounds, sleeve colors | Nov 21, 2026 |
| Search public decks | One search box on the home page ("commander, card or deck name") with **Advanced**: contains a card, commander, precons only / none, bracket, colors, sort. /browse filters commander, colors, bracket, precons and wants-feedback, but only over the newest 300 decks in memory and with no deck-name or card search; move it into one SQL function so it covers every deck | Nov 21, 2026 |
| New cards for your decks | On a visit, "N new cards since your last visit, M fit your decks", by deck. Needs a last-visit time per person, each card's first-seen date (so reprints don't count), and Suggest's scoring of the new cards against each deck's themes. New cards often have no Tagger tags for days or weeks, so it leans on wording matches at first | Nov 21, 2026 |

## v2 proposals waiting on David (Nov 8, 2026)

Everything else on the v2 backlog is built. These need a schema OK or a direction first. Each has a recommendation (★).

### Schema changes (clear items)

**Change mana cost.** Override a card's mana value for stats, per deck (X spells, cost reducers, cards you always cast for less).
- ★ **A. A column on the deck row:** `deck_cards.mana_value_override smallint null` (0-20; null = the card's own). Set from the card sheet ("Mana value for stats: Auto / number"), undoable like a category, kept by moves, versions and copies. Used by the curve, average mana value, Group and Sort by mana value, opening-hand stats and the Smart Cutter's curve. A small "≈N" mark shows on the card.
- B. Per user across all decks (a table like `preferred_printings`). Less work per deck, but an X spell's real cost differs by deck.

**Wish list.** Cards you want to buy, separate from any deck.
- ★ **A. One private list per user:** table `wishlist (owner_id, oracle_id, printing_id null, foil, quantity 1-99, note ≤200, added_at)`, owner-only. A **Wish list** page in the site header (grid and text views, total price, sort by price or date, export as a plain list or Moxfield), **Add to wish list** in the card sheet, Search and Suggest, and "on your wish list" marks in decks.
- B. Several named lists (adds a `wishlists` table). More flexible, more clicks; easy to add later on top of A.

### Decisions

**Gamer look and feel.**
- A. Tabletop: felt and wood textures, card-frame borders on panels.
- B. Arcane: deep purple, glowing runes, parchment panels.
- ★ **C. Your colors:** keep the dark base (readable, card art stands out) but take the accent from the commander's colors (hero glow, buttons, bars), frame-like borders on panels, a display font closer to card titles, playful copy and small celebrations (dice roll on Spin, mana-symbol confetti on Complete). Least risk to readability, most personal.

**Refined bracket estimate.**
- ★ **A. A transparent points model:** keep v1's floor (rules can't be undercut), then a 0-100 "power" score from fast mana, tutors, cheap interaction, combos, Game Changers, average mana value and **theme cohesion** (share of nonland cards sharing one of the top 5 themes). The score maps to "plays like N" between the floor and 4, with every point explained. Tuned on Omo and the QA decks.
- B. Calibrate against decks with known brackets (needs a labeled set we don't have).

**Collection tracking.**
- ★ **A. Per card:** table `collection (owner_id, oracle_id, quantity, foil_quantity)`. Checkmarks on deck cards you own, an "unowned" price total in the summary bar and Stats, "Hide cards I don't own" in Search, and CSV import from Moxfield / Archidekt / ManaBox collection exports.
- B. Per printing (exact set and number). Accurate for collectors but heavier, and every printing would need storing (about 110k rows; the free database can't hold them all). **Chosen Nov 8, 2026** without storing all printings: each owned row copies its printing's set, number and prices, like deck rows do.

**Mixed copies of one card.**
- ★ **A. A split on the existing row:** `deck_cards.printing_split jsonb` = list of {printing, foil, quantity} adding up to the row's quantity. Display, price and export use it; editing, undo and autosave stay as they are, since a row is still one card on one board.
- B. One row per printing (change the table's key). The truest model, but it touches every editing path (entries, undo, autosave, versions, change log).

**Multiplayer playtesting.**
- ★ **A. Shared table, each player runs their own deck:** a room code for up to 4 players over Supabase Realtime (nothing stored), each player's board, life, commander damage and hand size visible to the others, plus a shared turn order. No cross-player actions (stealing, targeting) in the first version.
- B. Full interaction (move cards between players, targeting, a stack). Much bigger; worth it only after A gets used.

### Blocked on David personally

- **EDHREC suggestions:** EDHREC's permission (their terms bar automated queries and republishing).
- **Link sign-in methods:** turn on manual identity linking in Supabase (Authentication → Providers settings).
- ~~**Pricing details (per store):** an API key from a price source.~~ Not blocked any more (Nov 11, 2026): MTGJSON's price files need no key. See "Prices from MTGJSON" below.

### Prices from MTGJSON (proposal, Nov 11, 2026; David chose A with all four stores)

**Who does what.** Scryfall stays the source for everything the builder thinks with: Tagger tags (MTGJSON has none), card images (MTGJSON has none and points to Scryfall), live search with full syntax, rules text, legality, rulings, and new spoilers (Scryfall has them within hours; MTGJSON rebuilds once a day). MTGJSON adds what Scryfall lacks: precon decklists (already used), prices **per store**, what stores pay (buylist), and **90 days of price history**. Scryfall's own USD price is TCGplayer's, so it stays the default and nothing changes for people who never open a price setting.

**Rule for a fast site:** the browser never touches MTGJSON. Its smallest price file is 5.6 MB compressed, far too much for a page load (it allows browser downloads, but that doesn't make it a good idea). The nightly GitHub Actions job reads the files, works out the few numbers each card needs, and writes them into rows the pages already load (`card_summaries`, a deck row's `printing_info`). No extra request on any page, so pages stay as fast as now.

**What the files hold (checked Nov 11, 2026):**
| File | Size (gzip) | What's in it |
| --- | --- | --- |
| `AllPricesToday.json.gz` | 5.6 MB | Today's prices for 114,658 printings, keyed by MTGJSON's own id. Paper: TCGplayer (USD, 103,000 printings), Card Kingdom (USD, retail and buylist, 100,464), Mana Pool (USD, 103,405), Cardmarket (EUR, 104,237); normal, foil and etched. MTGO: Cardhoarder |
| `AllPrices.json.gz` | 148 MB | The same for each of the last 90 days |
| `csv/cardIdentifiers.csv.gz` | 15 MB | MTGJSON id → Scryfall printing id, oracle id and illustration id (also TCGplayer and Card Kingdom product ids) |

MTGJSON publishes once a day (its files were dated 06:13 UTC on Nov 11, 2026), well before our 22:30 UTC import. License MIT; credit MTGJSON where its prices show (the footer already credits it for precons).

**Space is the limit.** The database is at **407 MB of 500** (Nov 11, 2026; the precons and wording index used most of the headroom). Storing 90 days for every printing would take roughly 100 MB, so it doesn't fit.

- ★ **A. Nightly summaries only (about 10-15 MB):**
  - `cards.store_prices` jsonb: per store, the cheapest printing's price, normal and foil (39k rows). Used for cards with no chosen printing, like today's cheapest price.
  - Chosen printings (decks, collection, wish list; about 15,000 today, mostly precons) get the same per-store prices inside `printing_info`, written by the existing nightly reprice step (no new column).
  - `cards.price_trend` jsonb: 7-day and 30-day change for the cheapest printing at the chosen reference store, worked out from `AllPrices` during the import and then thrown away.
  - `deck_price_history (deck_id, day, total_usd)`: one number per deck per day, kept a year (about 3 MB for today's 235 decks). Gives each deck its own price line without per-card history.
  - UI: Settings → **Prices from**: TCGplayer (default) / Card Kingdom / Mana Pool / Cheapest store / Cardmarket (€). The card sheet lists each store's price (and Card Kingdom's buylist, "they pay $X"). Small ↑ / ↓ trend marks on cards that moved 20%+ in 30 days. The deck total in Stats gets a line chart. Budget suggestions and the price cap follow the chosen store.
  - Cost: one new migration, about 3 minutes more in the nightly job (download plus streaming the 148 MB history file), no change to page loads.
- B. A: plus full 90-day history only for cards in someone's deck or collection. A real per-card price chart, but about 15,000 printings × 90 days ≈ 60-100 MB, so it needs the paid database tier or a slimmer `cards` table first.
- C. MTGJSON's GraphQL service for history on demand. In beta, tokens for Patreon supporters only, 500 requests an hour: too fragile to build on.

**Every place a price shows (checked in the code Nov 11, 2026), and how it follows the store setting.** One helper picks a card's price for the chosen store and finish (falling back to Scryfall's price when that store has none), and everything below calls it, so no screen keeps showing the old number.
| Where | Today's price comes from | With A |
| --- | --- | --- |
| Deck page: hero total, summary bar (incl. **Still to buy**), Stacks headings, Sort by price, card panel and floating preview, Text rows | `linesFor` in `model.ts` (already swaps in the chosen printing's price) | The store price is applied in the same place, so all of these follow with no screen-by-screen changes |
| Card sheet | the line's card | Also lists every store (normal and foil), Card Kingdom's buylist, and the 30-day trend |
| Stats: price bands, deck total | `stats.ts` from the lines | Follows the lines; adds the deck price line (from `deck_price_history`) |
| Mixed copies (`printing_split`) | `rowPrice` / `totalPriceWithSplits` in `splits.ts` | Split parts get per-store prices in the nightly reprice too (today they aren't repriced at all, an older gap this fixes) |
| Search and Suggest results, Budget style's price cap, Auto build land base's cap | `card_summaries.price_usd` | `card_summaries` gains `store_prices`; results, caps and the "cheap" score use the chosen store |
| Printing picker | live from Scryfall per printing | Scryfall knows only its TCGplayer price (and €) for printings nobody has picked, so the picker keeps those and says "TCGplayer"; the store price shows once a printing is picked |
| Collection page (value, sort by price, card sheet) | `rowUnitPrice` with `printing_info` | Follows the setting; Card Kingdom's buylist can show as "you could sell for" |
| Wish list (total, sort, rows) | `card.price_usd` | Follows the setting |
| Precons page (deck price) | SQL `precon_list` | Stays TCGplayer (one shared, cached page for everyone); labeled as such |
| Search filter "Price under $X" | Scryfall syntax (`usd<=`), answered by Scryfall | Can only use Scryfall's price, so it stays TCGplayer; labeled |
| Exports and Download my data | no prices | No change |

**Buy links:** MTGJSON's purchase links carry MTGJSON's own affiliate tags. We could build plain store links from the TCGplayer and Card Kingdom product ids in `cardIdentifiers` instead, or our own affiliate links later (an income question for David).

**David's choices (Nov 11, 2026):** option **A**, with **all four stores** (TCGplayer, Card Kingdom, Mana Pool, Cardmarket in €). Still open: buy links at all, and plain or affiliate. The schema (the `store_prices` and `price_trend` columns, `deck_price_history`) is the one described under A.

**Built Nov 11, 2026, with three changes from the proposal:** (1) Cardmarket shows in every store list but can't be the "Prices from" choice, because it's in euros and every total is in dollars (converting needs an exchange rate). (2) Card Kingdom's buylist shows only for picked printings: across all printings the highest offer was a collector printing (Sol Ring: $2,020), which misleads. (3) Mixed copies get store prices nightly, but their TCGplayer prices still aren't refreshed (the older gap stays). First run: 34,090 cards and 14,884 of 15,043 printings in use priced, about 10.5 minutes (9 of them streaming the 90-day file), 8.7 MB of new data; the database reads 429 MB because Postgres keeps the freed space for reuse.

## v3 backlog

After v2. Recorded so they aren't lost; nothing here is scheduled.

| Feature | What it means | Added |
| --- | --- | --- |
| Try the builder before signing in | Stress test (Nov 9, 2026): visitors hit the sign-in screen before seeing the builder. Guests would build one deck kept in the browser, and sign-in would be asked only on Save or Share, moving the deck into the new account. Until then, precon pages show the builder read-only to signed-out visitors. **Built Nov 15, 2026 (V3):** /try opens the full builder with one deck kept in this browser; Start building and Build your own go there for signed-out visitors. Sign in to save moves the deck into the new account (/try/save) and clears it from the browser. Playtest, Share and History wait for the saved deck | Nov 9, 2026 |
| Browse public decks | A page where anyone can find public decks by commander, colors, bracket or tag, not only precons. Both Moxfield and Archidekt have deck search. Builds on V3's public and private decks. **Built Nov 15, 2026 (V3):** /browse, by commander name, exact colors and bracket, precons optional (tag filter not yet). Reads the 300 newest matching public decks; wants a database function and index once there are thousands. Effort: medium. From the Feature gap check against Moxfield and Archidekt (Nov 14, 2026; David added all 8) | Nov 14, 2026 |
| Commander pages | A public page per commander with its tags, wording angles, archetypes, precons and public decks, readable without signing in. Gives visitors and search engines a way in. **Built Nov 15, 2026 (V3):** /commanders/[oracle id] with the card, its Scryfall tags, its precons and public decks, and Build a deck with it; listed in the sitemap. Wording angles and archetypes not on it yet. Effort: medium. From the Feature gap check against Moxfield and Archidekt (Nov 14, 2026; David added all 8) | Nov 14, 2026 |
| Packages | Save a group of cards (a ramp suite, an aristocrats core) and add it to any deck in one go; a package could start from a tag. Both Moxfield and Archidekt have packages. Effort: medium. From the Feature gap check against Moxfield and Archidekt (Nov 14, 2026; David added all 8) **Built Nov 15, 2026 (V3), needs migration 0057:** menu › Packages saves cards from a deck (the cards you picked, a role, one of your tags, the mainboard or the maybeboard) under a name, and adds any saved package to a deck or its maybeboard as one edit (Ctrl+Z undoes it), skipping cards already there. Rename, Delete, and packages in Download my data. Signed-in visitors can save a package from someone else's public deck | Nov 14, 2026 |
| Folders on My decks | Group decks into folders, created from My decks and choosable when making a deck; today the list has only search and sort. Both rivals have folders. Effort: small. From the Feature gap check against Moxfield and Archidekt (Nov 14, 2026; David added all 8) **Built Nov 15, 2026 (V3), needs migration 0056:** folder chips on My decks (All decks, each folder, No folder) with New, Rename and Delete folder (its decks stay, in no folder); Folder on a deck moves it; New deck picks a folder, the open one first. Download my data names each deck's folder | Nov 14, 2026 |
| Compare two decks | Two decks side by side: cards in both, cards in only one, and their role bars against each other (for example your build against its precon). Today Compare covers only a deck's own versions. Both rivals have it. **Built Nov 15, 2026 (V3):** menu › Compare with another deck, against your decks or any precon (the precon with your commander is picked first). Effort: medium. From the Feature gap check against Moxfield and Archidekt (Nov 14, 2026; David added all 8) | Nov 14, 2026 |
| Use the printings I own | When adding or importing a card, pick the printing in your collection first. Two of Archidekt's most-voted requests (367 and 216 points). **Built Nov 15, 2026 (V3):** a card added or imported with no printing picked shows the printing you own most copies of; a default printing you chose yourself still wins. Settings › Printings you own turns it off. Effort: small to medium. From the Feature gap check against Moxfield and Archidekt (Nov 14, 2026; David added all 8) | Nov 14, 2026 |
| Game log | Record games per deck (date, win or loss, pod) and which cards stood out or flopped, feeding the playtest flags and the Smart Cutter. Neither rival has it built (an Archidekt request). Effort: medium. From the Feature gap check against Moxfield and Archidekt (Nov 14, 2026; David added all 8) **Built Nov 15, 2026 (V3), needs migration 0058:** menu › Game log on your own deck: log a game (date, win, loss or draw, players, who you played, cards that stood out or flopped, a note), see the record and win rate, how each card has done, and every game (with Delete). Each flopped card adds a playtest flag (⚑). Games are in Download my data. Not yet in the Smart Cutter's scores: that needs a call on how much a logged game should weigh | Nov 14, 2026 |
| Card notes | A line of free text on a card in a deck ("swap for X once bought", "why it's here"), beyond My tags' labels. Archidekt has notes. Effort: small. From the Feature gap check against Moxfield and Archidekt (Nov 14, 2026; David added all 8) **Built Nov 15, 2026 (V3), needs migration 0055:** a Note box in the card sheet (saved when you leave it), a ✎ mark on the card, and the notes in Download my data. Only the owner sees them, even on shared decks. A note stays if the card leaves and comes back | Nov 14, 2026 |
| Mana base checkup | Recommend a land count from the deck's curve and cheap ramp instead of a flat 37, count lands that enter tapped, and warn when most of the ramp is artifacts that one wipe would kill. Effort: medium. From the Mythic Tools and TappedOut check (Nov 14, 2026; David added all 9) | Nov 14, 2026 |
| Finishers and graveyard hate as roles | Two more role bars beside Ramp and Removal, each with its own target and suggest button. Effort: small. From the Mythic Tools and TappedOut check (Nov 14, 2026; David added all 9). **Built Nov 15, 2026:** both roles are hidden until shown (like Tutors) with a target of 2. Finishers = `alternate-win-condition`, `automatic-win`, `extra-combat-phase`; Graveyard hate = `graveyard-hate`, `graveyard-seal` (sub-tags included). Scryfall has no single win-condition tag, so Finishers is a narrow first cut to tune on real decks | Nov 14, 2026 |
| Combos one card away | Show combos the deck is one card short of, with a button that adds the missing card to the maybeboard. Builds on the bracket panel's "need one more piece" list. Effort: medium. From the Mythic Tools and TappedOut check (Nov 14, 2026; David added all 9). **Built Nov 15, 2026** in the Bracket screen: two-card Spellbook combos (needing nothing else) where the deck has one card, grouped by the missing card (most combos, then most played), up to 12, only cards in the commander's colors and Commander-legal, each with + Add to maybeboard | Nov 14, 2026 |
| Similar decks | On a deck page, list public decks that share the most tags or cards with it. Needs Browse public decks first. Effort: medium. **Built Nov 15, 2026 (V3):** menu › Similar decks lists up to 8 public decks with the same commander, ranked by how many of this deck's cards they run (basic lands not counted), each with Compare. It looks at the 60 most recently changed public decks with that commander; more needs a database function. From the Mythic Tools and TappedOut check (Nov 14, 2026; David added all 9) | Nov 14, 2026 |
| Welcome tour | A short walkthrough on first sign-in that points out role bars, suggestions, the bracket and the playtester. Effort: small to medium. **Built Nov 15, 2026 (V3):** four steps, shown once on your own deck with a commander (also to accounts made before it); menu › Take the quick tour shows it again. From the Mythic Tools and TappedOut check (Nov 14, 2026; David added all 9) | Nov 14, 2026 |
| Import and Sync from a Moxfield or Archidekt link | Paste a deck link to import it, with a Sync button to pull later changes. Archidekt has a public API; Moxfield has none, so it may be Archidekt only. Effort: medium. From the Mythic Tools and TappedOut check (Nov 14, 2026; David added all 9) | Nov 14, 2026 |
| Monthly check-in email | Once a month, email signed-up players three quick questions (happy with your decks, easy to use, decks better) with an optional note and an unsubscribe link. David, Nov 13, 2026. **Built Nov 15, 2026 (V3), needs migration 0063 and an email service:** /checkin page from a signed link (no sign-in needed), one-click unsubscribe, a Settings switch, and /admin/checkin where David sends each month by hand (50 per press) and reads the averages and notes. Nothing sends until EMAIL_API_KEY and EMAIL_FROM are set. | Nov 13, 2026 |
| Needs help flag | Let an owner mark a public deck as wanting feedback, so other players can find it and comment. Needs V3 comments first. Effort: small. From the Mythic Tools and TappedOut check (Nov 14, 2026; David added all 9) **Built Nov 15, 2026 (V3), needs migration 0060 (run after 0059):** in About this deck, the owner of a shared deck can Ask for feedback with an optional note (up to 200 characters), which also opens comments. Visitors see the ask above the comments. Browse has a Wants feedback filter and a badge on those tiles (public decks only). Until 0060 runs, the button stays hidden and the filter finds nothing | Nov 14, 2026 |
| Suggest changes | David's own V3 sharing idea (Nov 11, 2026): a friend suggests changes to a deck. **Built Nov 15, 2026 (V3), needs migration 0061:** on a deck shared by link or public, a signed-in visitor opens menu › Suggest changes, picks up to 30 cards to add (card search inside the commander's colors) and 30 to cut (from the mainboard), adds a note and sends it (about 5 an hour). The owner sees menu › Suggestions (N) and can Apply to the deck (one change, one undo), put only the adds on the maybeboard, or Dismiss. The author sees what became of each and can withdraw an open one. Until 0061 runs, the menu item stays hidden | Nov 15, 2026 |
| Build a deck together (co-build) | David's own V3 sharing idea (Nov 11, 2026): a third sharing mode where a friend co-builds the deck. David said yes to the full version Nov 15, 2026. **Built Nov 15, 2026 (V3), needs migration 0064:** the owner opens menu › Build together and makes an invite link; a signed-in friend who opens it (/decks/cobuild/…) becomes a co-builder, up to 5 per deck. Co-builders change the deck's cards the same way the owner does (add, cut, move, categories, printings, imports, packages, autosave, undo), and their edits make the usual automatic versions and change log. The deck's name, image, sharing, roles and targets, bracket, Plays line, Smart Cutter, card notes, game log, history and deleting it stay the owner's. The owner can make a new link (the old stops), turn the link off, or take someone off the deck; a co-builder can leave. Co-built decks show under Building with friends on My decks. Edits show for everyone with the deck open a moment after they save, with no reload (undo and redo start over when someone else's edit arrives). | David, Nov 15, 2026 |
| Deck descriptions, comments and likes | David's own V3 ideas (Nov 11, 2026): a description on each deck, and comments and likes from other players. **Built Nov 15, 2026 (V3), needs migration 0059:** an About this deck section under every deck. The owner writes a description (up to 1000 characters) and can turn comments off. On a deck shared by link or public, anyone signed in can like it (not their own) and comment (up to 1000 characters, about 10 per 10 minutes). The comment author or the deck owner can delete a comment. Signed-out visitors read and get a Sign in link. Descriptions are in Download my data. Until 0059 runs, the owner can still write a description and comments and likes stay hidden | Nov 15, 2026 |
| Deck health score | One score and a small chart built from the role bars, curve and mana checks. Effort: small to medium. From the Mythic Tools and TappedOut check (Nov 14, 2026; David added all 9). **Built Nov 15, 2026, with the Mana base checkup** in Stats. Checkup: Frank Karsten's 99-card formula (31.42 + 3.13 x average mana value of nonland cards - 0.28 x cheap ramp or draw at mana value 2 or less), kept between 30 and 45, with a button to set the Lands target; lands read from oracle text as always, sometimes or never tapped; a warning when over half of 4+ ramp cards are artifacts. Score: 0-100 from roles (35), land count against the suggestion (25), curve (15, full marks at average mana value 3.2 or less), color sources (15) and always-tapped lands past 2 (10), each part shown as a bar with its reason. Weights are a first guess to tune | Nov 14, 2026 |
| Playgroups | Friends grouped into a playgroup with shared game history and win rates per deck and player. Builds on the Game log. Effort: large. From the Mythic Tools and TappedOut check (Nov 14, 2026; David added all 9) **Built Nov 15, 2026 (V3), needs migration 0062:** Playgroups in the header. Make a playgroup, copy its invite link, and friends with an account join from it (up to 30). Log a game: date, 2 to 8 seats (a member, or someone else by name), each player's deck (your own Deck Genome decks to pick from, others typed), who won and a note. The page shows standings per player and per deck and the game history. The maker can rename it, make a new invite link (the old one stops working), remove members or delete it; others can leave. Kept apart from a deck's own Game log for now. Until 0062 runs, the pages say it isn't switched on yet | Nov 14, 2026 |
| Card scanner | Add cards to the collection (or a deck) from the phone camera, in the web app. Research and plan in "Card scanner research (Nov 21, 2026)": read the bottom-left corner for the exact printing, never guess a printing silently, foil and language as batch settings, a review list with guesses first. **Experiment built Nov 21, 2026** (`/admin/scan-lab`, admin only); the real scanner waits for David's test results. A store app comes later, once the site settles (David, Nov 21, 2026) | Nov 21, 2026 |

## v4 backlog

After v3. Recorded so they aren't lost; nothing here is scheduled.

| Feature | What it means | Added |
| --- | --- | --- |
| Smart Search | Type a plain-English request ("cheap green ramp creatures", "black removal under 3 mana") and get the matching Scryfall query, like DeckCheck's Smart Search. Approach agreed: a hybrid, where a built-in word list turns common phrasing into Scryfall syntax for free and instantly, and an AI model handles only the free-form requests the list can't read. The AI part needs a paid API key, so it waits on David. | Nov 15, 2026 |

## Not intended

Considered and deliberately left out of this project.

- Moxfield's custom formats (Archon, Highlander variants and so on): Moxfield's own rules, with no Scryfall data behind them.

## Smart Cutter (v2 design)

Drafted Nov 7, 2026 from David's brief, adapted to the codebase. **Status: built Nov 7, 2026 (C1-C5); C6 tuning done on Omo and the 9 QA decks. Migration 0034 (cut reasons in History) applied Nov 7, 2026. Tested end to end on 10 decks (Omo plus copies of the 9 QA decks: over, exactly and under 100, brackets 1-4) with no failures.**

Helps a builder cut cards systematically, using the deck's roles, top themes and role targets, and explains every suggestion. Cuts are judged by **function** (what the deck needs) the same way suggestions are, never by popularity alone.

### Decisions so far (David, Nov 7, 2026)

- **"Selected tags" = the deck's roles + its top themes.** The roles are the standard roles (minus hidden ones, minus Lands) and custom roles, each a tag set with all its subtags (`resolveRoles` in `src/core/tags/roles.ts`). The themes are the top 15 gameplay themes (`themeTags` in `src/core/tags/themes.ts`, same as overall Suggest). Targets exist only on roles (`decks.role_targets`, `decks.custom_roles`), so "over target" always means a role over its slider. To give a theme a target, make it a custom role (the + in Top tags).
- **The Cutter is its own screen**, a full-screen frosted overlay like the Bracket screen (`glass-overlay.tsx`). Its **cutting-room floor** exists only on that screen: nothing is stored on a new board. **Apply** saves every cut and swap as **one** `Change` (one Ctrl+Z, one Timeline entry in History); closing with unapplied cuts asks "Apply N cuts / Discard".
- **Lands are never suggested** (land cuts come later). Spell // land MDFCs are scored like spells, and the "why" says cutting one also lowers Lands.
- **Protection = "would drop a role below target"**, not just "the only card left": a card is never suggested if cutting it puts any role under its target, and a manual cut that does so asks first.
- **The floor survives a refresh** in this tab (session storage), until Apply or Discard.
- **Apply removes the cut cards** by default, with a "Send cuts to the maybeboard" checkbox.
- **After the C1 check (Nov 7, 2026):** tutors get a **Tutors role whose default target follows the target bracket** (below); good-stuff decks that detect as Control / stax are left to the Yes / No question; nine vague tags joined the theme noise list (interrupt, intervening if clause, namesake spell, single target instant/sorcery, mini refund, refund, full refund, evasion, commander identity matters), which also cleans up Top tags and Suggest.

### Where it fits in the app

| Piece | Today | Cutter use |
| --- | --- | --- |
| Boards | `deck_cards.board`: commander, main, maybe, companion | Candidates = **mainboard** only. Commander and companion are never cut; maybe is ignored |
| Deck size | `deckSize` in `model.ts` (commander + main) | Decides the shortlist size (over / exactly / under 100) |
| Roles + targets | `buildRoleDefs`, `roleCounts`, `roleStatus` (`role-settings.ts`), manual overrides `deck_cards.category` | Role coverage, saturation, weakest-in-role. A card with a manual category counts only toward that role, as in the role profile |
| Themes | `themeTags`, `cardKeys` (`themes.ts`) | Role coverage and theme fit; commander tags count double, as today |
| Bracket | `estimateBracket`, `overTarget` (`src/core/brackets/evaluate.ts`), `decks.target_bracket` | Bracket conflict flag |
| Combos | `combos` table, `combos_within(ids)`, already loaded by `useCombosWithin` | Combo protection |
| Colors | `pipsOf`, `colorBalance` (`src/core/deck/stats.ts`) | Mana strain flag |
| Curve | `manaCurve` (`stats.ts`) | Effective curve and curve fit |
| Popularity | `card_summaries.edhrec_rank`, `popularity()` in `src/core/suggest/score.ts` | Tiebreaker only |
| Swaps | `suggestion_pool` (migration 0012) + `scorePool` | Swap suggestions; cut cards from this visit are checked first |
| Saving | `apply_deck_changes` (one transaction per edit), `deck_change_log` trigger groups an edit by transaction id | Apply = one call = one Timeline entry |

### 1. Archetype detection (drives the expected curve)

- **Config file** `src/core/cutter/archetypes.ts`: each archetype has a key, name, **detection signals** (tag slugs, each including its subtags; type-line counts; deck facts), an **expected curve** and optional **cheat rules**. A unit test fails if any slug isn't in the tag tree (like `resolveRoles` reporting `missing`).
- **Detection score** per archetype = Σ signal weight × share of nonland cards with that signal, commander's own tags × 3 (the commander is the strongest hint). The best one at or above a confidence floor is shown; otherwise **General (midrange)** with a default curve.
- **Default mode:** a label at the top of the Cutter, "Detected: Graveyard. Is this your archetype? Yes / No". **No** offers the next most likely one, in order. After the 3rd No: "Pick one from the list, or keep seeing suggestions?" Yes or a pick is saved per deck and isn't asked again (a small "Change" link stays).
- **Power user:** create and edit custom archetype profiles (name, signals, curve, cheat rules), saved per user so they work in every deck.

**Starter set** (slugs checked against our tag data Nov 7, 2026; numbers are cards in each tag's subtree). The curve is the share of nonland spells at mana value 0-1 / 2 / 3 / 4 / 5 / 6 / 7+, in percent. **The curves are starting guesses to tune with real decks.**

| Archetype | Main signals | Expected curve |
| --- | --- | --- |
| General (fallback) | none | 12 / 22 / 24 / 18 / 12 / 7 / 5 |
| Graveyard / reanimator | `reanimate` (1,130), `mill-self` (1,129), `discard-outlet` (1,402), `graveyard-fuel` (482), `loot` (443), `recursion-creature` (929) | 20 / 28 / 24 / 14 / 8 / 4 / 2 (effective) |
| Aristocrats | `sacrifice-outlet` (1,554), `death-trigger` (1,682), `drain-life` (439), `blood-artist-ability` (40) | 16 / 28 / 26 / 16 / 8 / 4 / 2 |
| Spellslinger | `cast-trigger-you` (1,364), `copy-spell` (212), `prowess-like` (84), `magecraft` (32), `storm-count-matters` (28), `cost-reducer-instant-sorcery`; instants + sorceries ≥ 35% of spells | 20 / 30 / 24 / 14 / 7 / 3 / 2 |
| Voltron | **type lines** Equipment / Aura; `synergy-equipment` (255), `synergy-aura` (200), `quick-equip` (253), `commander-matters` (54) | 18 / 30 / 24 / 14 / 8 / 4 / 2 |
| Tokens | `repeatable-creature-tokens` (1,558), `anthem` (580), `synergy-token` (240), `token-doubler` (19) | 12 / 24 / 26 / 20 / 10 / 5 / 3 |
| +1/+1 counters | `counters-matter` (1,357), `counter-doubler` (66), `counter-increaser` (88) | 12 / 26 / 26 / 18 / 10 / 5 / 3 |
| Landfall | `landfall` (308), `lands-matter` (649), `extra-land` (178), `land-count-matters` (285) | 14 / 24 / 24 / 18 / 10 / 6 / 4 |
| Artifacts | **type line** Artifact share; `artifact-count-matters` (191), `affinity-for-artifacts`, `metalcraft`, `improvise`, `artifactfall` (99), `repeatable-artifact-tokens` (209) | 22 / 26 / 22 / 14 / 8 / 5 / 3 |
| Enchantress | **type line** Enchantment share; `enchantmentfall` (73), `enchantment-engine` (22), `synergy-aura` | 14 / 28 / 26 / 16 / 9 / 4 / 3 |
| Typal | `typal-creature` (2,954) and one creature type on 30%+ of creatures (`creatureTypeCounts`) | 12 / 24 / 26 / 20 / 10 / 5 / 3 |
| Control / stax | `counterspell` (566), `tax` (490), `hate-*` subtags, `symmetrical` (939), many Board wipes | 16 / 26 / 24 / 16 / 10 / 5 / 3 |
| Big mana / ramp | Ramp role 14+ cards, `mana-increaser` (64), `mana-sink` (1,919), `x-cost-matters`; spells at 6+ ≥ 15% | 10 / 18 / 18 / 16 / 14 / 12 / 12 |
| Group hug | `group-hug` (447), `selective-group-hug` (227), `donate` (40), `symmetrical` | 10 / 22 / 24 / 20 / 12 / 7 / 5 |
| Combo | 2+ combos from `combos_within`, `tutor` (1,235), `untapper` (805), `ritual` (71) | 24 / 30 / 22 / 12 / 6 / 4 / 2 |

**Effective curve.** Cards the deck means to cheat into play don't count on the curve, so a reanimator deck is never told to cut cheap enablers because Griselbrand sits at 8.
- A **cheat target** is a nonland permanent at mana value 6+ (creature only for reanimation) in a deck with **4+ cheat enablers**: `reanimate` subtree (not `reanimate-self`), `sneak` / `sneak-from-library` / `sneak-creature`, `free-cast-another`. Enablers themselves never count as targets. Thresholds live in the config; an archetype can override them.
- The deck's effective curve = `manaCurve` over nonland spells minus cheat targets. Cheat targets get a neutral curve score, and their "why" says "Not counted on the curve: likely cheated in (5 enablers)".
- **Power user:** per card "Count on curve / Cheated in" override, saved per deck.

### 2. Keep score (per card, 0-1, higher = keep)

Weights and every threshold sit in **one config file**, `src/core/cutter/config.ts`. Power users can change the weights (saved per user; they always add up to 100%).

| Component | Default weight | How it's computed |
| --- | --- | --- |
| Role coverage | 25% | Distinct selected items the card hits: each role counts once however many of its tags match (subtags included), each top theme once, and a theme that is an ancestor of another hit theme counts once with it. Score = hits ÷ the most hits any card in the deck has. Hidden roles, Lands and noise tags (`MECHANIC_NOISE`) don't count |
| Saturation pressure | 20% | For each role the card fills (Lands excluded): overness = min(1, (count − target) ÷ 3) when over target, else 0. Pressure = average overness; halved unless **all** its roles are over. Score = 1 − pressure. No tolerance band: 8 of 7 is over. A card in no role scores neutral 0.5 |
| Weakest in role | 20% | Within each role the card fills, rank it against the other cards in that role on quality = 50% mana value (cheaper is better), 25% speed (instant or flash = 1, otherwise 0.5; permanents that stay as engines aren't penalized), 25% flexibility. Flexibility is read from subtags: e.g. removal that hits more permanent types (`removal-nonland`, `multi-removal`, `removal-creature` + `removal-artifact` …) or repeats (`repeatable-removal`), one-sided wipes (`sweeper-one-sided`), repeatable vs one-time draw. Score = average percentile across its roles. A role with fewer than 3 cards gives neutral 0.5. A card in no role is compared within its strongest theme on mana value only |
| Theme fit | 15% | Shared theme weight ÷ total theme weight (the same formula as `scorePool`), normalized to the best card, commander tags double. **Leave-one-out:** the card's own tags are taken out of the theme counts first, so a card can't hold up a theme it alone creates |
| Curve fit | 8% | For the card's mana value bucket: excess = actual share − expected share (effective curve, detected archetype). Score = 1 − min(1, excess ÷ 10 points). Buckets at or under their expected share score 1; cheat targets score 1 |
| Popularity | 12% | EDHREC rank on a log scale (rank 1 = 1, rank 100 about 0.54, 20,000 or unranked = 0). Added Nov 8, 2026 (David: staples are staples for a reason) |

**Flags** (not weighted, always shown on the card and in the "why"):
- **Bracket conflict:** the card is in an over-target finding from `estimateBracket` (Game Changer over the limit, mass land denial, extra turns, combo).
- **Mana strain:** 2+ pips of a color whose share of land sources is under 20% (from `colorBalance`).
- **Popularity:** besides its 12% weight, EDHREC rank still breaks ties (keep scores within 0.01).
- **No tags yet:** a card with no oracle tags (new cards until the nightly import, about 200 legal cards overall). It isn't suggested, because its score would be meaningless.

**Cuts are picked one at a time.** After each suggested cut the counts are re-run as if it were gone, then the next weakest is picked. Otherwise four over-target Ramp cards would all be suggested when cutting one fixes Ramp.

### 3. Suggestions

**Default mode**, sized to the situation:
- **Over 100:** exactly (size − 100) cuts, weakest first.
- **Exactly 100:** the 3 weakest cards, each with **one swap**: the best card from `suggestion_pool` for that card's roles and themes, scored with Best fit, inside the bracket target (`candidateIssues`), not dismissed from Suggest, and with a higher keep score than the card it replaces. Cards on this visit's cutting-room floor are checked first.
- **Under 100:** no cuts. "You need N more cards" and the under-target roles, each with 💡 opening the existing Suggest panel for that role.

**Power user** also gets:
- **Walkthrough:** goes through over-target roles one by one, cards side by side, weakest highlighted, "Cut" or "Keep all".
- **Head to head:** two cards from the same role; pick the one that stays. Results are saved per deck and blended 50/50 into "weakest in role" for the cards compared (win rate), so the ranking learns your taste.
- **2-for-1 swaps:** two cards that each fill a single, different role (A and B) → one pool card that fills both A and B (`rolesOf` includes both).
- **What-if preview:** role bars and the effective curve, now vs after the cuts on the floor, before Apply.

### 4. "Why" pop-up

Tapping anywhere on a suggested card opens its "why" (the whole card is the tap target; on phones a bottom sheet). In plain language:
- The selected roles and themes it hits ("Ramp, Card advantage; theme: Landfall").
- Each role's count vs target ("Ramp 12 / 10: 2 over").
- How it ranks in its role ("3rd weakest of 12 Ramp cards: costs 4, most Ramp here costs 2").
- Curve impact ("4-drops are 22% of your spells; Landfall expects 18%").
- Flags, and the score breakdown as sentences with small bars ("Role coverage: hits 2 of your items (most cards hit 3)").

### 5. Guardrails

- **Lock (pet card):** one tap in the Cutter or in the card sheet ("Never suggest cutting"). Locked cards are never suggested; a 🔒 label shows on Text rows and grid tiles, like the ⚑ flag. Both modes.
- **Combo protection:** a card in any combo from `combos_within` (both pieces in the deck, any Spellbook rating) is never suggested. Power user can turn it off. Only two-card combos are known (that's all we import).
- **Below-target protection (David, Nov 7, 2026):** a card is never suggested if cutting it would put any of its roles below target (Board wipes 3 / 3: each wipe is protected; a card in an over-target role **and** an at-target role is protected too). Lands are left out of this check, so MDFCs aren't locked by the Lands count. If you remove such a card yourself anywhere in the editor (card sheet, quick remove ✕, bulk Remove, moving it to maybe), a confirmation names the role: "Board wipes would drop to 2 / 3. Remove anyway?" with "Don't warn me again" (also a setting). Bulk Remove asks once and lists every role it drops. Both modes.
- **Dismiss:** "Not a cut" removes it from the shortlist for this deck. Power user picks a reason (combo piece, pet card, meta call, other). "Show dismissed (N)" brings them back. Separate from Suggest's `dismissed_suggestions`.
- **Cutting-room floor:** a pile on the Cutter screen. Each card keeps its cut reason (the suggestion's one-line why, or "Cut by hand"), Restore puts it back, and it's the first place swaps look. It disappears on Apply or Discard; until then it's kept in session storage (`cutter:<deckId>`, this tab only, like the playtester), so a refresh doesn't lose it. If the deck changed in the meantime, cards no longer on the mainboard drop off the floor. **Apply** removes the cut cards, or moves them to the maybeboard when "Send cuts to the maybeboard" is ticked (remembered per user). Applied cuts show in History's Timeline as **one** entry labeled "Smart Cutter", each card with its reason.

### Tutors: a role with a bracket-based target (David, Nov 7, 2026)

The C1 check suggested cutting Mystical Tutor and Enlightened Tutor: they fill no role and share no themes, so they score low. Tutors matter differently by power level, so they become a role whose **default target depends on the deck's target bracket**.

- **Tutors role**, a new standard role: the `tutor` tag (1,235 cards) and its sub-tags, **minus land tutors and destination tags** (`tutor-land` and `tutor-to` subtrees). Scryfall tags what a tutor fetches (`tutor-card`, `tutor-creature`, `tutor-land-basic`) and separately where it goes (`tutor-to-hand`, `tutor-to-battlefield`); land fetchers like Kodama's Reach and Kura carry only a land kind plus a destination, so they count as Ramp. `RoleDef` gains `except` (slugs whose subtrees don't count). **Hidden by default** since Nov 8, 2026 (David): turn it on under Hidden roles → Show.
- **Default target by bracket** (in `src/core/brackets/rules.ts` next to the other bracket data, so it's one edit to change): 1 Exhibition **0**, 2 Battlecruiser **1**, 3 Clash **3**, 4 High-Power **6**, 5 Unlimited **10** (names since the Dec 14, 2026 update). These are Deck Genome's suggestions, not WotC rules: the Oct 2025 bracket update removed tutor limits. Starting guesses to tune.
- **Follows the bracket until you move it:** with no `tutors` key in `decks.role_targets`, the target comes from the bracket and changes when the bracket does. Moving the slider saves the number, and it stays put after that; Reset brings back the bracket default. "Save as my defaults" doesn't store a tutors number, so every deck keeps following its own bracket.
- **In the Cutter:** an ordinary role. Over target, tutors feel saturation pressure (a bracket 2 deck with 5 tutors gets told to cut some); at or under target, they are protected by the below-target rule. The "why" says "Tutors 5 / 1 for bracket 2".
- **Blue Tutor label on the card image** (editor grid tiles, stacks and the card sheet image; a chip on Text rows), for cards that count as Tutors. On desktop, hovering it shows: "Tutors find the card you need, so one tutor can stand in for removal, ramp or a combo piece. They make a deck more consistent and stronger, but also more predictable. Think about how they fit your theme, your power level and your bracket: fewer in low brackets, more in high ones." **Phones:** a hover doesn't exist, and a separate tap target on the image is what David ruled out (Moxfield's ⋯), so the label is not its own button: tapping it opens the card like the rest of the image, and the card sheet shows the same explanation under its roles.
- **Not a bracket finding:** going over the tutor target never moves the bracket estimate or turns the header badge amber; it's a role like Ramp.

### Data model changes (migration 0033, applied Nov 7, 2026)

| Change | What | Why |
| --- | --- | --- |
| `decks.cutter` jsonb, default `{}` | `{ locks: [oracle_id], dismissed: {oracle_id: reason or ""}, archetype: {key, status: auto / confirmed / picked, rejected: [keys]}, curve: {oracle_id: "curve" or "cheat"}, h2h: [[winner, loser], …] (newest 300) }` | Per-deck state, like `suggest_settings`. Read defensively by `readCutterState`; saved half a second after a change, not part of Ctrl+Z (like sliders). Returned by `deck_bundle`; never shown to shared viewers |
| `profiles.cutter_prefs` jsonb, default `{}` | `{ power: bool, weights: {...}, comboProtect: true, belowTargetWarning: true, cutsToMaybe: false, archetypes: [custom profiles] }` | Per-user settings, set on `/settings` (and the weights inside the Cutter). Returned by `deck_bundle`'s profile |
| `card_summaries.instant_speed` | Appended to the view: front face is an Instant, or its oracle text has Flash | "Weakest in role" speed. `oracle_text` is in `cards` but not sent to the browser today |
| `deck_change_log.label` and `note` text + `apply_deck_changes(…, p_notes jsonb)` (**migration 0034, applied Nov 7, 2026**) | The function stores `{label, cards: {oracle_id: reason}}` in a transaction-local setting; the change-log trigger copies the label and each card's reason | The Timeline shows "Smart Cutter" with each cut's reason. Autosave also retries without the notes if a database lacks 0034, so deploy order can't break Apply |
| No new board | `deck_cards.board` check stays as it is | David's choice: the floor lives only on the Cutter screen |

### Code layout

- `src/core/cutter/config.ts`: weights, thresholds (overness divisor 3, theme count 15, cheat enablers 4 and mana value 6, mana strain 20%, shortlist 3, tie margin 0.01).
- `src/core/cutter/archetypes.ts`: the starter set (data only).
- `src/core/cutter/archetype.ts`: `detectArchetypes(deck)` (ranked, with evidence), `cheatTargets`, `effectiveCurve`.
- `src/core/cutter/score.ts`: `keepScores(ctx)` (components, flags, why facts), `protectedReason(card)` (lock, combo, a role would drop below target, commander, land, no tags), `planCuts(ctx, n)` (one at a time, re-scoring), `belowTargetWarning(deck, cards)` for the editor's removal paths.
- `src/core/cutter/explain.ts`: why facts → plain sentences.
- `src/core/cutter/swaps.ts`: one-for-one and 2-for-1 swap candidates on top of `suggestion_pool` + `scorePool`.
- Hooks: `use-cutter-state.ts` (deck), `use-cutter-prefs.ts` (profile).
- UI in `src/app/decks/[id]/`: `cutter-panel.tsx` (overlay: archetype label, shortlist or fills, floor, Apply / Discard), `cutter-card.tsx`, `cutter-why.tsx`; power user `cutter-walkthrough.tsx`, `cutter-head-to-head.tsx`, `cutter-what-if.tsx`; `src/app/settings/cutter-setting.tsx`. Entry point: **Cut** in `deck-hero.tsx` (a gold "Cut N" when the deck is over 100), plus More → Smart Cutter. Owner only.
- Tests (vitest): every `src/lib/cutter` module, with the Omo deck (`docs/test-data/omo-moxfield-plain.txt`) and small made-up decks (reanimator with fatties, over-target Ramp, a combo pair, a lone under-target wipe).

### Build order

Default mode first, power user after. Each step ends usable.

1. **C1 Engine + data (built Nov 7, 2026):** migration 0033 (0031 and 0032 went to other features), config, archetypes, detection, effective curve, keep score, guardrails, `planCuts`, all tested. No UI yet; check the results on Omo and the 10 QA decks with David.
2. **C1b Tutors role (built Nov 7, 2026):** `except` on roles, the Tutors role and its bracket defaults, slider follows the bracket until moved, Tutor label and explanation in the editor and card sheet, tests. No migration (targets already live in `decks.role_targets`).
3. **C2 Cutter screen (built Nov 7, 2026):** overlay, archetype label with the Yes / No flow, shortlist for over 100, "why" pop-up, cutting-room floor (kept across a refresh), Restore, Apply as one `Change` with notes (remove, or to the maybeboard), Discard prompt, lock and dismiss.
4. **C3 (built Nov 7, 2026) Exactly 100 / under 100 + editor guardrails:** 3 weakest with swaps, fill-the-gaps view linking to Suggest, 🔒 in the card sheet and on rows / tiles, below-target warning on every manual removal path, its setting.
5. **C4 Power user basics (built Nov 7, 2026):** Settings toggle, weight sliders, dismiss reasons, combo protection switch, curve overrides, custom archetypes editor.
6. **C5 Power user tools (built Nov 7, 2026):** walkthrough, head to head, 2-for-1 swaps, what-if preview.
7. **C6 Tuning pass (first round Nov 7, 2026):** compare cuts against how David would cut Omo and two QA decks; tune curves and weights; phone check.

**Quality check notes and tuning (Nov 8, 2026):**
- **Ramp counts:** the QA decks really do run 22-33 ramp cards (mostly mana rocks), so the Cutter is right to aim at Ramp. Path to Exile and Erode stay in Ramp as well as Removal: they can target your own creature to ramp you (David, Nov 8, 2026).
- **Fixed, cheap cards and the curve:** buckets 0-1 and 2 are never penalized (`curveFreeBuckets`), so Preordain is no longer suggested in spellslinger decks; the "why" says cheap cards never count against it.
- **Fixed, color fixing:** in decks of 3+ colors, a ramp card that makes 2+ of the deck's colors gets 2 flexibility points (`fixingPoints`). Chromatic Lantern moved from about 3rd to 9th-10th weakest Ramp card in Atraxa and Kenrith.
- **Fixed, free spells:** cards tagged `full-refund` (Frantic Search) rank as mana value 0 within their role.
- **Fixed, swaps:** a swap never adds to a role already at or over target, other than the cut card's own roles (Omo's Card advantage cuts now swap for draw cards, not Migration Path or Solemn Simulacrum).
- **Popularity gets a weight (David, Nov 8, 2026: "staples are staples for a reason"):** a sixth keep-score part, 12% by default (EDHREC rank on a log scale); the others became coverage 25, saturation 20, weakest 20, theme 15, curve 8. It shows in the "why" ("EDHREC rank #46: a staple") and as a power-user slider. In a deck made only of staples (the QA decks: every Kenrith nonland card is in the top 122) one of them still has to be suggested; in real decks with pet cards it protects staples.
- **Tutors hidden by default (David, Nov 8, 2026):** the role stays, but every deck starts with it hidden (`HIDDEN_BY_DEFAULT` in `role-settings.ts`); "Show" under Hidden roles stores `"hide:tutors": 0` and the bracket-based target applies from then on.

### Open questions and risks

| Topic | Issue | Proposal |
| --- | --- | --- |
| Protection can leave little to cut | With the below-target rule, a 100-card deck with every role exactly on target protects every card in a role; only theme cards and cards whose roles are all over target remain | Say so plainly: "Every role card holds a role at its target. Raise a target or lower one to free cards up", and still list the weakest theme cards |
| Tag gaps for archetypes | No tag for voltron, Equipment or Aura (those are type lines), +1/+1 specifically (`counters-matter` covers every counter type), cascade (a keyword, not a tag), or a solid enchantress tag (`enchantment-engine` has 22 cards). `hate` (4,706) is too broad to signal stax on its own | Mix tags with type-line counts and deck facts (as the table does); a test keeps every slug real; tune with real decks |
| Curves are guesses | No source data for curve per archetype | Start with the table, tune in C6; power users override |
| Good-stuff decks | Atraxa, Kenrith, Niv-Mizzet and Tymna detect as Control / stax (counterspells and tax pieces are common in staples) | David, Nov 7, 2026: leave it; the Yes / No question corrects it |
| Ramp role is very wide | In the QA decks Ramp counts 23-33 cards against a target of 10, because Scryfall's `ramp` tree includes cost reducers, sac outlets and mana fixers (Ashnod's Altar, Thought Vessel, Chromatic Lantern). Most suggested cuts are then ramp cards | Found in the C6 check, Nov 7, 2026. A role definition question for David, not a Cutter change |
| Same swap offered twice | At exactly 100 the first version offered one card (Solemn Simulacrum) as the swap for all three weakest | Fixed: a card offered once isn't offered again |
| Overlap of coverage and theme fit | With themes selected, a theme-heavy card scores in both | Accepted by David; coverage counts breadth (how many jobs), theme fit counts centrality (how core the themes are). Watch in C6 |
| Untagged / new cards | ~200 legal cards have no tags; new cards get tags only after the nightly import | Never suggested, flagged "No tags yet" |
| Swap pool speed | `suggestion_pool` takes 0.3-0.5 s warm and up to ~8 s on a cold database | Load swaps after the shortlist shows; retry once on timeout (as Suggest does) |
| Engine speed | 100 cards × 5 components, re-scored after each cut: well under 50 ms even for 20 cuts | Measure in C1 on a 140-card list |
| Deck edited elsewhere while cutting | The floor is saved per tab; the deck may change in another tab | On open, drop floor cards no longer on the mainboard and re-score |
| Multiple copies | Basics are lands (skipped); "any number" cards (Relentless Rats) | Suggest one copy at a time |
| Head-to-head data | Grows with use | Keep the newest 300 results per deck |
| Shared decks | Viewers can't edit | No Cutter for viewers; locks not shown to them |

### Future (not in V2)

- **V3:** "Build your first deck" guide that explains every tool, including adjusting role target sliders. **Built Nov 15, 2026 (V3):** /guide walks through eleven steps, from New deck and picking a commander to Edit targets (sliders, Hide, + Add a role from a tag, Save as my defaults), Suggest, lands, the Smart Cutter, the bracket, playtesting and sharing. The starting-targets table is read from the code. Linked from My decks, an empty deck, More › How to build a deck, the footer and the sitemap.
- **Later:** land count recommendations and land cuts; playtester flags (`decks.playtest_flags`, "dead card" feedback) feeding the keep score; an automatic version snapshot before applying cuts; collection-aware cuts (needs collection tracking).

## Technical architecture

```
Scryfall bulk files ──► Daily import job ──► Database (Supabase Postgres) ◄──► Web app (Next.js on Vercel) ◄──► Browser
(oracle cards,          (runs once a day,    (cards, tags, tag links,          (editor, playtester)            (builder's screen,
 oracle tags,            rebuilds cards        decks, users)                                                     drag from Scryfall)
 art tags)               and tags)                  ▲
Commander Spellbook ─────────┘                      │
(combo data for bracket checks)              Sign-in (Discord or Google, Supabase Auth)
```

The browser talks only to the web app, and the web app reads only its own database, so building never waits on Scryfall. Two things go to Scryfall directly: card images load from Scryfall's image servers, and the live `otag:` fallback runs for cards not yet in the database.

**Stack:** Next.js and TypeScript for the web app, hosted on Vercel; Supabase for the database and sign-in; the daily import as a scheduled job. All three have free tiers that cover testing.

## Pain points research

Done Oct 18, 2026, from each site's own feedback board (vote counts) and a 2026 comparison review. Reddit blocks automated reading, so it isn't included. The strongest validation: Archidekt users asked for cards to be auto-categorized from Scryfall oracle tags, which is this app's core idea.

| Pain point | Evidence | Status here |
| --- | --- | --- |
| No deck version history | Moxfield #2 request, 592 votes, in progress; Archidekt shipped changelogs in 2022 (332 points) | **v1, step 3h:** Version history |
| Search shows cards already in the deck | Moxfield #3, 307 votes | Search marks them with a count (built in 2d). **v1, step 3e:** add the Hide toggle |
| No bulk edits | Moxfield #5, 255 votes | **v1, step 3g:** Bulk edit |
| Categories too flat | Archidekt subcategories, 240 points | **v1, step 3e:** Role subgroups from the tag tree |
| Sections can't collapse | Moxfield, 136 votes | Built (3a): collapsible group headings |
| Slows down on big lists | Archidekt large lists, 507 points (slow past about 200 cards); Moxfield loading past about 150 | **v1 requirement:** Big-list performance (measured in 3e, re-checked before the friend test) |
| Search waits about 1 s per keystroke | Moxfield instant-search request | Quick add uses our own indexed database (2b); keep it under about 150 ms |
| Re-tagging the same card in every deck | Archidekt auto-categories, 43 points; users asked for Scryfall oracle tags | Core design (roles from tags), plus account-wide My tags (3e) |
| No combo detection | Moxfield #6, 207 votes (Commander Spellbook) | Planned in phase 5, bracket targeting |
| Deck price ignores cheaper printings | Moxfield, 161 votes | Built: a card with no chosen printing counts at its cheapest printing; a chosen one at its real price |
| Mobile: overlapping buttons, keyboard stays open, no drag, lost work | Archidekt forum, 2020 and 2022 | Built: card sheet with large buttons, whole card is the tap target, autosave. Check that the keyboard closes after Quick add on phones |
| Ads cover cards in the playtester | Moxfield feedback board | Planned: the playtester never shows ads |
| Playtester is clunky: cards shift, the battlefield clutters | 2026 review of Archidekt | Design rule for phase 6: cards stay where you put them; lands and tokens group automatically |
| Collection tracking is weak | Moxfield #1, 624 votes | On the v2 backlog |
| Print-friendly export; native mobile app | Moxfield, 165 and 140 votes | Out of scope for v1 |

**Sources:** [Moxfield top requests](https://moxfield.nolt.io/top) · [Moxfield instant search](https://moxfield.nolt.io/1181) · [Moxfield loading issues](https://moxfield.nolt.io/1201) · [Moxfield playtest ads](https://moxfield.nolt.io/1645) · [Archidekt changelogs](https://archidekt.com/forum/thread/2320849/1) · [Archidekt large decks](https://archidekt.com/forum/thread/2377567/1) · [Archidekt slowdown](https://archidekt.com/forum/thread/10643647?orderBy=-points&page=1) · [Archidekt subcategories](https://archidekt.com/forum/thread/3298946) · [Archidekt auto-categories](https://archidekt.com/forum/thread/4173294/1) · [Archidekt mobile critique](https://archidekt.com/forum/thread/418475) · [Archidekt phone usability](https://archidekt.com/forum/thread/2324250) · [Grimdeck 2026 comparison](https://grimdeck.com/blog/best-mtg-deck-builder-sites)

## Card scanner research (Nov 21, 2026)

David asked how apps like ManaBox add cards from the phone camera, what people complain about, and whether the web app could do it (no store app yet). **Status: step 1 (the experiment) built Nov 21, 2026 at `/admin/scan-lab`, on David's go-ahead; the scanner itself is on the v3 backlog.** Reddit blocks automated reading again, so complaints come from app store reviews, forums, feedback boards and the apps' own help pages; treat them as anecdotes, since no independent accuracy test exists.

### How scanners work

Every scanner runs the same four steps on each camera frame:

1. **Find the card:** look for the card's rectangle (edges against the background), then straighten it to a flat, upright image (a "perspective transform"). That's why every app asks for a plain, contrasting background.
2. **Work out which card it is**, one of three ways:
   - **Art matching (ManaBox, most apps):** a fingerprint of every printing's picture is made ahead of time (a "perceptual hash", a few bytes that stay nearly the same when the picture is blurred or darker); the camera image's fingerprint is compared against all of them and the closest wins. ManaBox's FAQ says plainly that it detects cards by their art.
   - **Reading the text (OCR):** read the card name and look it up with a forgiving name match. Open-source projects found free OCR (Tesseract) reads the Magic title font poorly.
   - **A trained recognition model:** a small neural network turns the image into a list of numbers and finds the nearest printing. More forgiving of glare and angle, but the index of every printing is large.
3. **Pick the printing** (set, collector number, foil, language). This is where most mistakes happen.
4. **Review and save:** a list of what was scanned, editable, then added to the collection.

### What people complain about

| Complaint | Why it happens |
| --- | --- |
| Right card, **wrong version** (reprint with the same art, showcase logged as regular, Unlimited vs Revised) | Art matching can't tell apart printings that share a picture. ManaBox's "Quick mode" takes the first match; users found hundreds of wrong versions only later |
| **Foil marked wrong** (nonfoil logged as foil, raised foil as plain foil) | Foil is guessed from glare, or from a "prioritize foils" setting |
| **Wrong language** (English card logged as German) | Language guessed from the art, which is the same in every language |
| **Foils, borderless and etched cards won't scan** (one reviewer: 3 of 20 borderless foils failed) | Glare and the missing border break step 1 |
| Sleeves, bad light, overlapping cards fail | Plastic glare hides the card's edge |
| **Mistakes are found long after scanning** | The review list doesn't point out guesses |
| Export files that don't import elsewhere (Delver Lens set names not matching Deckbox) | Each app names sets its own way |
| Subscriptions for scanning, crashes in long sessions | Business model; a scan session held only in memory |

### What a web app can do

- **The camera works in phone browsers** over HTTPS (deckgenome.com is HTTPS): live video (`getUserMedia`) on Android and iPhone, or simply taking a photo (a file box with `capture`), which works everywhere and asks for no camera permission. iPhone Safari asks for camera permission again on each visit unless the site is added to the home screen.
- **Recognition can run in the browser** (WebAssembly; ONNX Runtime Web runs on iPhone Safari), so photos never need to leave the phone and nothing costs per scan.
- **The card tells us its printing.** Cards since Magic 2015 print the collector number, rarity, set code and language in the bottom-left corner. Set + number names one exact printing (Scryfall `/cards/<set>/<number>/<lang>`, or our existing `/cards/collection` lookup), and showcase, borderless and extended-art versions have their own numbers. Reading that line fixes the top complaint for most cards printed since 2014, plus the language complaint. Recent cards are also said to swap the dot between set and language for a ★ on foils; **check on David's own cards** before relying on it.
- **Art fingerprints are small:** about 110,000 paper printings at 8-16 bytes each is 1-2 MB, small enough to send to the browser as one cached file (like the tag tree). Building it means the nightly job downloads each new printing's small Scryfall image once (the first run downloads all of them, roughly 1 GB). Scryfall provides images for making Magic software and doesn't rate-limit its image servers; its docs don't mention computer vision, so ask Scryfall if in doubt.
- **Pieces we already have:** `collection_cards` already stores "printing unknown" honestly (`printing_id` null) with a **Which printing?** fixer, the printing picker, `fuzzy_card_names` for misread names, Import that keeps Scryfall ids, and owned badges in decks.

### How we'd answer each complaint

- **Never guess a printing silently.** Use the collector line when it's readable. When it isn't and several printings share the art, show them side by side as pictures for one tap, or save as "printing unknown" (fixable later in the collection), not as a wrong printing.
- **Foil and language are batch settings you choose** ("these are foils", "these are Japanese"), shown big on screen, taken from the card only when the collector line says so. Never from glare.
- **The review list sorts guesses first,** each showing your photo next to the matched card, with "sure" / "check this" marks. Nothing is saved until you press Add.
- **When the camera fails,** fall back to typing the name (quick add with "Did you mean"), so a stubborn foil costs seconds, not a retry loop.
- **Long sessions survive** a crash or a closed tab (kept in the browser like the playtester's game), saved to the collection in batches.
- **Free**, no export step (it is the collection), and a scan can also go into a deck (scanning a physical deck to import it) or the wish list.
- **Possible extra:** one photo of a binder page or 9 cards laid out, instead of one card at a time.

### How ManaBox gets it fast and right (research, Nov 21, 2026)

David: the scanner must be as good as ManaBox or better. ManaBox publishes no technical details, so this comes from its guides, its App Store notes, and two open-source scanners built the same way.

- **It doesn't read text first.** ManaBox's FAQ says it detects cards "using the art". Each camera frame: find the card's outline, flatten it, turn the picture into a short fingerprint, compare it against a fingerprint of every printing stored on the phone. The comparison takes milliseconds and needs no network, so it scans as soon as a card is steady, with no tap. A later update added "more information from the card" to tell versions apart (App Store notes). Our lab does the opposite (Tesseract text reading first, about 3.8 s a scan), which is why it's slower and fragile: the small corner text is the hardest thing to read from a phone camera.
- **Where ManaBox used to fail:** same-art reprints (Quick mode takes the first match). **David's test of the current version (Nov 21, 2026): very fast at many angles, and Quick mode still got the printings right.** So the bar is: instant, tilted cards, right printing. How it does that is unknown. Angles alone don't prove a trained model: classic outline finding plus a flatten handles tilt on a plain background. The likeliest explanation that fits a 2019 app: art matching to find the card, then reading the corner or set symbol with the phone's built-in text recognition (Apple Vision, Google ML Kit), which is far better and faster than Tesseract and free to native apps but not reachable from a web page. A trained model of its own is possible (phones ran them well by 2019) but unproven.
- **Fingerprint options:**
  - **Picture hashes** (dHash / pHash plus a color grid, the code we already have): about 4 MB for every printing, matched in under 10 ms. Free and ours. Brittle when the card finding is off by a few pixels or there's glare.
  - **A trained recognition model** (an "embedding": 128 numbers per picture that stay close for the same card in any light). [CollectorVision](https://github.com/HanClinto/CollectorVision) has one that runs in a phone browser: Milo, a 5 MB ONNX model, a catalog of about 108,000 printings (29 MB at half precision), plus Cornelius, a 4 MB model that finds the card's 4 corners (replacing our edge finder, our weakest step in rounds 3-5). Under 100 ms on a laptop; the browser page uses ONNX Runtime WASM. **License AGPL-3.0** (weights too), with a paid commercial license: using it on deckgenome.com would likely mean publishing the site's source under the AGPL, or paying. [mtg-vision](https://github.com/nmichlo/mtg-vision) (MIT) shows how to train our own from Scryfall images only (ConvNeXt V2, synthetic photos, same-name other printings as hard examples); a real ML project that needs a GPU.
- **David's CollectorVision test (Nov 22, 2026, 16 s screen recording on his Android phone, Chrome):** downloads a 4.2 MB corner model, a 5 MB recognizer and the catalog once, then everything runs on the phone. The outline found cards on a towel next to keys and a wallet, tilted, with a finger over the card; each card was added about 1 s after it held still, with no tap. Stomping Ground and Captain Kathryn Janeway came in as their Star Trek (TRK) printings at scores 0.77-0.79, so its July catalog does include Star Trek. One likely miss: a Gate land added as Catch // Release (DGM) at score 0.55; low scores need a confirm step.
- **[CardVision](https://app.mtgscan.org/) (free native beta, iPhone now, Android Dec 1, 2026) publishes its design:** a YOLO pose model finds the 4 corners (it can place a corner under a finger), a ResNet-50 recognizer trained with ArcFace (the face-recognition training method) matches the art, then the set symbol and collector number pick among about 100,000 printings, showing candidates when unsure. Runs on the phone with Core ML; foil is one tap; no account; not open source. Same design as CollectorVision plus our corner reading. For a browser it needs a smaller recognizer than ResNet-50 (about 100 MB), and Ultralytics YOLO is AGPL-3.0 too. David's PC has a GTX 1660 Ti (6 GB), enough to train small models slowly.
- **Decided (David, Nov 22, 2026): train our own two models on his laptop.** Plan: `docs/scanner-model-spec.md`.
- **Proposed next step (done):** David tries CollectorVision's free web scanner (hanclinto.github.io/CollectorVision) on his phone with the same Star Trek foils. If it reaches ManaBox quality in a browser, choose: AGPL, commercial license, or train our own. If not, train our own (the mtg-vision way); picture hashes alone can't reach the bar David set.

### Proposed steps (not scheduled)

1. **Experiment first:** a hidden test page; David photographs 30-50 of his own cards (foils, showcase, borderless, sleeved, pre-2014, non-English) and we measure how often each method gets the card and the printing right. Decides between free OCR in the browser and art fingerprints, and confirms the foil ★. **Built Nov 21, 2026:** `/admin/scan-lab` (admin only). Camera with a card-shaped guide (or a phone photo); reads the name and the corner with Tesseract.js in the browser, looks both up on Scryfall, and ranks every printing of the card by picture likeness (16 × 16 difference hash plus a 4 × 4 color grid, whole card and art box). David taps the printing he really scanned; results stay in the browser and **Copy results** gives a text summary to paste back. First run on 6 simulated photos (Scryfall images blurred, tilted 1.5°, JPEG 70%): name right 4 of 6, corner gave the right printing 2 of 6, picture match top 1 for 4 of 6. A misread corner digit pointed at another card twice and the name check caught both. The Sol Ring miss shows the known problem: many Commander printings share its art and frame, so only the corner could tell them apart. Pre-2014 frames (7th Edition Counterspell) failed both text reads. **David's first real scans (Nov 22, 2026):** 3 Star Trek foils (one printing each, so the picture test was trivial): corner unreadable on all 3 (it read the artist line but not set and number), name right 1 of 3; "Cotacean Ons" found nothing because Scryfall's fuzzy search gives up on a wrong first letter. **Round 2 changes (Nov 22, 2026):** closest name by letter edits against Scryfall's full name list (`/catalog/card-names`, 35,600 names) when fuzzy search fails; tap the camera preview to scan, taking a full-resolution photo where the browser can (ImageCapture, Chrome on Android; iPhone Safari still uses the video frame); each saved scan keeps small pictures of the card, name and corner crops, shown under **Show failed reads**; the corner box is taller (it cut off the number line); "*" no longer counts as the foil star, because the reader also turns the dot into "*". On the simulated photos the corner then gave the right printing 3 of 4 times (was about 1 in 4). **Round 3 (Nov 22, 2026), from David's 6 scans and his photo of a foil Worf (SDS #26, a Mogis printing with Worf as its flavor name):** name 1 of 6, corner 0 of 6, because the card filled only the middle of the photo, tilted and shot at a slight angle, and the old edge finder only looked near the photo's edges. Card finding is now `houghCorners`: the four edges as long straight lines (each side its own angle, within 12°), counting only "lighter outside, darker inside" changes first so fabric stripes score low, the outermost strong line per side, a second pass limited to the card's span, then a perspective flatten from the four corners (`homography`, `warp`). Tried and dropped on the way: colour or darkness masks (the fabric's weave and uneven light joined the card) and OpenCV's largest-outline method (the card's edge against fabric isn't one closed outline). On David's photo all three methods now get it right: name ("Worf. Regent of Terok Nor" finds Mogis; trailing junk is cut and the last word retried), corner ("M0026 / SDS *EN", a rarity touching the number is read), and the picture match. Foils do print ★, but Tesseract reads it as "*" like the dot. **Wrong card?** now lists matching cards when a name fits many ("Worf"), flavor names included. **Round 4 (Nov 22, 2026), David: make the text reading work.** His next 7 scans (6 Star Trek foils): name 1 of 7, corner 1 of 7 exact plus 2 near misses (SDS read as SOS, TRK as TREK). Changes: names may only contain letters and name punctuation and the corner only capitals, digits and marks (the reader had produced "11S S" for "U.S.S." and "sDS"); a bar in a name reads as L; three name crops and four corner crops are tried in turn; the closest-name list adds about 1,000 printed flavor names; a corner set code that isn't real, or doesn't fit, is retried as every real code one lookalike slip away (O/D/0, I/1/L, S/5, an extra letter...), picking the printing of the card the name found, otherwise the one whose picture is most like the photo, and the review says when a code was corrected. On David's Worf photo the name now reads exactly. About 3.8 s a scan once the lists are loaded. **Round 5 (Nov 22, 2026):** David's 8 scans after round 4: name 6 of 8, right printing 8 of 8 (TREK corrected to TRK twice). Changes: when the name found the card, the corner only has to pick among that card's own printings (set and number, else the only printing with that number, else the only one or nearest number in that set; fixes "C002" for 0012 and "TEV" for TRK); a four-digit number with a leading zero anywhere in the read wins (Sulu's "0185" in a jumbled line); the set code is found by the language code after it, so it works when both lines run together; T and I are lookalikes (IRC for TRC). David shoots at an angle so his shadow stays off the card, so the camera view now finds the card live (about 3 times a second on a 240 px copy) and draws the gold outline on the card at its own angle; tapping searches around that outline. Lines may lean up to 15°. **Round 6 (Nov 22, 2026):** David's 9 scans after round 5: name 5 of 9, corner readable 3 of 9, right printing 7 of 9 once the card is known, but on its own the scanner named the right card only 6 of 9 and one wrong card (junk read off Zenos, a Final Fantasy double-faced card, came back from Scryfall's fuzzy search as Vadrok). He also said the outline didn't snap well and scans felt slow. Changes: **steadier outline** (`src/core/scan/track.ts`, tested): a find must show up in two frames before it's drawn, follows the card smoothly, survives a few missed frames, ignores one-frame jumps, drops skewed shapes, and turns solid ("Locked") once held still; found on a 320 px copy about 7 times a second. At the tap the outline's corners go along and are used when the photo's own edges aren't found, or are much smaller (an inner line). **Faster:** two Tesseract readers read the name and the corner at the same time; the closest name in the local list is tried before Scryfall's fuzzy search; the corner is matched against the named card's printings before any extra Scryfall call, and set-code variants stop at the first hit (round 5 tried all, up to 12 calls); Scryfall calls wait only when the last one was under 100 ms ago; edge finding works on 500 px. Each scan shows and saves its time from the tap and per step (photo, find, name, corner, lookup, pictures) and how the card was found. A **Fast capture** switch uses the video picture instead of a full photo, to compare. **No wrong cards from junk:** a fuzzy match counts only if the read looks like the card's name, a face or a flavor name (`nameFits`). Results add "On its own: right card / right printing / named a wrong card". **Save pictures** downloads one image of the failed scans (card, name crop, corner crop, reads) to attach in the chat. Found while testing: on a Scryfall image with no surface around it the edge finder took the name bar and text box for the card's edges, so image-link tests now lay the image on white first. On desktop, warm scans of Zenos and Fortified Village took about 2 s with both read right. **Round 7 (Nov 22, 2026), David: use every frame to build a better picture, and scan automatically like fast mode.** **Auto scan** switch: no tap. While the outline is on a card, each video frame's name and corner strips are flattened onto the same upright card grid (`warpGray` through the tracked corners), nudged into line with the first frame (`alignShift`, a whole-pixel search on half-size copies then one pixel at full size), and stacked; a read uses the per-pixel median of up to 15 frames (`StripStack`, `src/core/scan/stack.ts`, tested), plus the black-and-white version and the newest single frame. Median, not average, so glare that moves with the hand and random noise are outvoted; frames land a fraction of a pixel apart, so stacked text can be a little sharper than one frame. The first read comes at 5 frames; if neither the name nor the corner gives a card, it keeps collecting and reads again every 4 more frames, up to about 6 s, then shows what it has. It beeps (high when found, low when it gave up), buzzes on Android, and waits until the card leaves the view before the next one. Browser side in `src/lib/scan/frames.ts` (`FrameCollector`: the card is drawn at most 1,600 px tall from the video). Results save `frames` and the time from the first frame. Limit: it uses the video picture, usually smaller than a full photo, so the corner may still be too small; each scan records the video size. Tested with a fake camera in the desktop browser (Fortified Village on a striped surface, 1080 × 1920, moving, noise and a glare spot sweeping the bottom): 5 frames, name and corner right, 2.8 s from the first frame; the stacked corner showed no glare though the newest frame did. **Round 8 (Nov 22, 2026):** David's first 5 auto scans (all Final Fantasy and Star Trek, 4K video, 5 frames each): corner readable 4 of 5 (the best yet), name 0 of 5, two wrong cards, and a "71 s" average. His picture sheet showed why: the live outline sat a little off the card (above the top edge, so the fixed name box cut the name in half or missed it; past the bottom onto the table on Zenos, so the corner box showed only table). Also two bugs of mine: round 6's wait for the name list raced an already-settled promise and always gave up, so the list (closest names, and the wrong-card check) was never used; and the time counted from page load whenever the outline dropped mid-read. Fixes: the first frame of each card measures the edges again at 640 px and the difference corrects the outline for every later frame (`FrameCollector`); the name and corner strips are cut taller than the card itself (`TALL`, a few percent past its top and bottom, since on a dark surface the measured bottom edge landed inside the card) and trimmed to the rows that hold text (`textBand` in `stack.ts`: rows with many sharp changes, so frame lines and plain art don't count; the corner's two lines are joined; runs too tall to be text or touching the strip's edge are the surface; the corner takes the lowest text, because the busiest was Rabanastre's flavor text), in manual scans too; the name list waits up to 4 s; names under 6 letters need an exact spelling for a closest match ("Hen" became "Hex"); a "T" rarity tries the token set ("FIN" on a token is Scryfall's TFIN; set-code variants include T + code); auto scan stops when the name and the corner agree, reads again with more frames when only one was found (up to 3.5 s or 3 reads), starts a fresh stack when neither was, and gives up after 6 s, timed from when the card came into view (a blink of the outline no longer restarts it). David's sheet also confirmed the foil ★ ("SDS ★ EN" on his foil Worf). Fake-camera checks on a dark surface (4K, black-bordered cards, the hard case): Rabanastre, Hero (corner corrected to TFIN #5) and Mogis (SDS #26) all right by name and corner. With the browser pane hidden the fake video froze with its glare spot on the corner, which stacking can't remove; real hands move. **Round 9 (Nov 22, 2026):** David's 14 scans after round 8 (13 auto, mostly Star Trek and Final Fantasy, 4K video): on its own the right card 9 of 14 (round 7: 2 of 5) and **no wrong cards**, corner readable 6 of 14, right printing once the card is known 12 of 14, 4 to 11 s. His picture sheet showed three problems. (1) Ghosted corners (Blood Crypt TRK #394, Stomping Ground, Arcum): the stacked frames didn't line up, because the live outline wobbles a little each frame (a pixel on the 320 px copy is about 10 strip pixels) and a plain shift can't line up a slight turn across a long strip. Now each frame's left and right halves are lined up separately and the frame is moved in proportion between them (`shiftTilted`), the reach is 28 strip pixels, the search starts on quarter-size copies and refines the best few candidates (text repeats, so the single best rough match can be wrong), and the median leaves out frames that still don't fit well (more than 1.6 times the typical misfit). The sharpest single frame is offered to the reader too. About 30 ms per frame for the corner strip on desktop. (2) The collector line below the strip (Talon Gates, Scorched Geyser, Birds of Paradise): the measured bottom edge still landed inside some cards, so the corner strip now reaches from 82% to 112% of the card's height (the name strip from -5% to 13%), and the lowest text needs only a fifth of the busiest run's strength. (3) Slow failed names (the Star Trek block letters on Steam Vents, Stomping Ground, Janeway; 4 to 6 s): the local closest name is tried on every read first and Scryfall's fuzzy search only on the two longest reads at the end. Gray crops are stretched so the darkest and lightest 2% become black and white (faint corners such as Arcum's), and the text margin is half the line height (Talon Gates lost the top of "Starbase Yorktown"). Also: the corner's two lines join across up to 2% of the card's height (Scorched Geyser lost its number line at 1.2%); a read is also tried without a stray letter in front (the name bar's swoosh read as "A": "A Hirod" for HERO); a short name may have one stray letter on the end ("Herod" finds Hero; "Hen" still doesn't find Hex); auto scan reads the name from 3 crops (failed name reads were the slowest part). Fake-camera checks on a dark surface: Scorched Geyser (TRC #398), Hero (TFIN #5), Rabanastre and Mogis right by name and corner; Talon Gates and Kraum aren't found on that dark fake surface at all. The Star Trek block-letter names still mostly won't read; their corners carry those cards.
2. **Photo scan into the collection:** one card per photo, collector line plus name, review list, Add.
3. **Live camera:** continuous scanning with a beep per card, batch foil and language switches.
4. **Art fingerprints** for older cards and unreadable collector lines (nightly job plus the cached file).
5. **Scan into a deck or the wish list**, then multi-card photos.

A paid vision AI (send the photo, get name, set and number back) would likely be the most accurate, but costs per scan and needs an API key, like Smart Search; at most a fallback for failed scans.

**Sources:** [ManaBox scanner FAQ](https://manabox.app/guides/scanner/faq) · [ManaBox getting started](https://manabox.app/guides/scanner/getting-started/) · [Scrytics 2026 scanner comparison (a competitor's page)](https://scrytics.com/blog/best-mtg-card-scanner-app-2026) · [TCGplayer app reviews](https://apps.apple.com/us/app/tcgplayer/id1247645833) · [Deckbox forum: foil and language misreads](https://deckbox.org/forum/posts/129676) · [Deckbox forum: Delver Lens set names](https://deckbox.org/forum/topics/31175) · [TappedOut: Delver Lens CSV errors](https://tappedout.net/mtg-forum/tappedout/delver-lens-csv-file-errors) · [CardNexus: raised foils mapped wrong](https://cardnexus.featurebase.app/p/cards-are-mapped-incorrectly) · [CSC100 scanner listing (showcase review)](https://shop.app/products/10822078759105/csc100) · [Card detector write-up (pHash pipeline)](https://tmikonen.github.io/quantitatively/2020-01-01-magic-card-detector) · [mtgscan (OCR approach)](https://github.com/fortierq/mtgscan) · [Yet Another Magic Card Recognizer](https://github.com/ForOhForError/Yet-Another-Magic-Card-Recognizer) · [ONNX Runtime Web](https://npmjs.com/package/onnxruntime-web) · [Camera access in the browser](https://dynamsoft.com/codepool/web-browser-javascript-camera-access.html) · [Scryfall rate limits](https://scryfall.com/docs/api/rate-limits) · [Collector number (MTG Wiki)](https://mtg.wiki/page/Card_number)

## Suggestion check against EDHREC (Oct 19, 2026)

The spec's success test, run on the Omo test deck (overall suggestions, top 24) against EDHREC's Omo page (13,232 decks).

| | First run (as ported) | After the fix |
| --- | --- | --- |
| Best fit | 14/24 also on EDHREC, 10 new. Good picks, plus a few pulled in by vague tags | 13/24 on EDHREC, 11 new: Urborg, Reflections of Littjara, Chronicle of Victory, Snap / Rewind / Unwind, all real Omo synergies EDHREC doesn't list |
| Hidden gems | 22/24 new, mostly filler (Reckless Pangolin, Street Sweeper) matched on one vague tag | No filler; 15 picks, each sharing 2+ themes |

**Fix (David chose "both"):** vague tags (unique type line, multiple targets, attacking matters-self, repeatable crime, per-player, donate token, plus the ability kinds activated / triggered ability) no longer count as themes, and Hidden gems needs 2+ shared themes.

**Still open:** Hidden gems now overlaps Best fit a lot (few rarely-played cards share two themes), and "single target instant/sorcery" is broad and drives several picks. Worth revisiting with the friend test.

## Prototype findings

The single-page prototype (`prototype/tag-deck-builder.html`) confirmed the core bet: on a Meren deck, tag-based suggestions surfaced on-theme cards like Yahenni, Erebos and Nemata, with clear reasons on each.

| Finding | What it changes in the build |
| --- | --- |
| Scryfall's tag files are JSONL (one tag per line), and the listing names the link `jsonl_download_uri` | The import job reads JSONL and looks for either link field |
| A browser page can't download the bulk tag files directly, but can call Scryfall's search API | Tag files must be downloaded by the server's daily job, never by the browser |
| Tags form a tree (about 4,600 parent links), but each card is tagged at one level only | Store parent links; Broad mode rolls tags up to their parents |
| Broad tags like *activated ability* crowd the theme list | **Specific** mode keeps every tag but lists the deepest first; **Broad** rolls up; a Sort switch picks Relevance or Count |
| Some oracle tags describe names and wording, not gameplay | A **Gameplay / Flavor** switch; Flavor adds art tags (keyed by illustration) |
| Generic tags still slip through | Each user can hide tags, saved to their profile |
| A hover card showing the tag's tree (parents, the tag, its subtags with deck counts) makes the tree understandable | Keep it in the full app |

Decided in testing: default role targets don't change with bracket, and each user can save their own default targets.

## Build phases & risks

Build in this order. Each phase ends with something usable, so the tool is worth testing early.

1. **Data foundation:** build the daily import (oracle tags, art tags, card data) and load the cards and tags tables.
2. **Core editor:** search, quick add, import/export, drag from Scryfall, sign-in, autosave.
3. **Tag layer:** auto-categories, role profile and sliders, top-tags panel.
4. **Suggestions:** candidate pool, scoring, the four ranking styles, a "why" on each pick.
5. **Bracket targeting:** checks, alerts, estimated-bracket badge, filtered suggestions.
6. **Playtester:** zones, mulligans, shortcuts, flags, opening-hand stats.
7. **Friend test:** share links, a feedback button, fixes from the first round.

**Risks**

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Tag file format changes | The whole design depends on it | Parse defensively (JSON or JSONL, either link field); fall back to cached live `otag:` searches |
| Uneven tag quality | Obscure cards can be under-tagged, so they'd never get suggested | Let builders assign roles by hand; flag untagged cards in the deck |
| Scryfall terms | Attribution and rate limits apply to all their data and images | Credit Scryfall on every page; use bulk data, not repeated API calls |
| Fan Content Policy | Decides whether ads are allowed if it goes public | Check the current policy before any public launch |
| Playtester size | The largest single feature; it could stall the rest | Built after the core is usable, as phase 6 |
