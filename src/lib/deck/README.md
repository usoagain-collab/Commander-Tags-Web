# Deck hooks and loaders (`src/lib/deck/`)

React hooks and loaders for deck features. Their pure logic is in `src/core/deck/` under the same file name when
there is any (for example `card-notes.ts` here loads and saves, `src/core/deck/card-notes.ts` cleans and reads).

| File | What |
| --- | --- |
| `use-autosave.ts` | Queues each `Change` through `apply_deck_changes` in order; a failure stops the queue and shows Retry |
| `use-cobuild.ts`, `use-cobuild-live.ts` | Co-builders and invite link; the Realtime `changed` ping that refreshes other editors |
| `use-commander-wording.ts` | The commanders' wording for Search chips and overall Suggest; loads the wording code after the page is up (deck budget) |
| `use-collection.ts`, `use-locations.ts` | Collection rows (with for-trade counts) and binders, boxes and trade binders (optimistic saves in batches of 500) |
| `use-wishlist.ts`, `use-preferred-printings.ts`, `use-localized.ts`, `use-land-text.ts` | Wish list, default printings, card language images, land oracle text |
| `card-notes.ts`, `deck-social.ts`, `game-log.ts`, `packages.ts`, `suggestions.ts`, `similar.ts` | Hooks for notes, comments and likes, game log, packages, suggested changes, similar decks |
| `tokens.ts` | Tokens a deck makes and their CDN images |
| `add-to-deck.ts` | Adds a card to a deck that isn't open (drops on My decks, Add to another deck) |
| `public-cache.ts` | Server only: `refreshPublicDeck(id)` drops a deck's edge-cached public copy after a change |

Hooks for a table that may not exist yet fail quietly, so the screen hides the feature until the migration runs.
