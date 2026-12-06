# Deck page (`src/app/decks/[id]/`)

The deck editor and every panel it opens. The editor's state and layout live in `editor/` (README there); the files
here are the panels and pieces it renders. Sub-pages: `playtest/` (goldfish) and `table/` (play vs bots).

- **Loading:** `page.tsx` + `load-deck.ts` (one `deck_bundle` call, cached, shared with metadata) → `deck-page-parts.tsx` (metadata and props) → `deck-editor.tsx` (the shell). The page streams (M8): `deck-skeleton.tsx` shows while the deck loads, so the code downloads meanwhile.
- **Public deck cache:** signed-out visitors are rewritten by the middleware to `view/page.tsx`, the same editor read with no cookies and cached at the edge. Every deck write refreshes it (`src/lib/deck/public-cache.ts`). Never read the user or cookies under `view/`.
- **Deck views:** `deck-views.tsx`, `deck-tiles.tsx`, `card-line.tsx`, `deck-toolbar.tsx`, `summary-bar.tsx`, `deck-hero.tsx`, `plays-line.tsx`, `plays-editor.tsx`.
- **Left panels:** `role-profile.tsx` + `role-parts.tsx`, `top-tags.tsx`, `my-tags-ui.tsx`.
- **Card sheet and preview:** `card-sheet.tsx` + `card-sheet-parts.tsx`, `card-details.tsx`, `card-tags.tsx`, `card-panel.tsx`, `printing-picker.tsx`, `card-note-field.tsx`, `owned-badge.tsx`, `tutor-label.tsx`, `status-badge.tsx`.
- **Find cards drawer:** `find-cards.tsx`, `suggest-panel.tsx` + `suggest-parts.tsx`, `card-search.tsx` + `card-search-parts.tsx`, `result-card.tsx`, `filters-box.tsx`, `filter-fields.tsx`, `wording-ui.tsx`, `quick-add.tsx`, `tag-autocomplete.ts`.
- **Overlays:** `bracket-panel.tsx` (+ `near-combos`), `bracket-badge.tsx`, `stats-panel.tsx` (+ `stats-sections`, `stats-checks`, `stats-shared`), `cutter-panel.tsx` (+ `cutter-parts`, `cutter-tools`), `land-base-panel.tsx`, `history-panel.tsx`, `change-timeline.tsx`, `price-history.tsx`, `glass-overlay.tsx`.
- **Friends and sharing:** `share-panel.tsx`, `compare-panel.tsx`, `similar-panel.tsx`, `packages-panel.tsx`, `suggestions-panel.tsx`, `cobuild-panel.tsx`, `game-log-panel.tsx`, `deck-social.tsx`.
- **Other:** `bulk-bar.tsx`, `deck-text-panel.tsx` (import/export), `drop-overlay.tsx`, `scan-panel.tsx`, `spin-panel.tsx`, `welcome-tour.tsx`, `alpha-play.tsx`, `mana-confetti.tsx`.

Rules: keep `/decks/[id]` JavaScript at or under 200 KB gzipped, so a new panel loads lazily through a group in
`editor/overlays.tsx`; no file over 500 lines; owner-only controls gate on `ownerOnly`. History: `docs/features/editor.md`
and the other `docs/features/` files.
