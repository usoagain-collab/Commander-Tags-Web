# Shared UI (`src/components/`)

Components used by more than one page. Page-specific UI lives with its page in `src/app/`.

| File | What |
| --- | --- |
| `site-header.tsx`, `nav-links.tsx`, `header-menu.tsx`, `header-avatar.tsx`, `avatar.tsx` | Site header; both signed-in and signed-out halves are in the HTML, `.auth-in` / `.auth-out` pick one |
| `look-sync.tsx` | Refreshes the `dg-look` cookie once per tab |
| `feedback-button.tsx` | Feedback dialog (posts to `/api/feedback`, works signed out) |
| `trade-badge.tsx` | Header link to Trades with how many trades have news (asked after load, signed in only) |
| `card-scanner.tsx`, `scan-printing-fix.tsx` | The camera scanner used by Collection and the deck page (state in `src/lib/scan/use-card-scanner.ts`); the tray's change-printing list |
| `printing-variants.tsx` | `VariantLine`: Prerelease, Surge foil and so on under a printing, in every printing list |
| `panel-layout/` | Movable panels shell (README inside) |
| `anchored-popover.tsx` | Floating popovers in a portal, so scrolling columns can't clip them |
| `art-credit.tsx` | Artist and copyright line, required wherever an art crop shows |
| `store-prices.tsx` | Store price list and trend chip |
| `mana-cost.tsx` | Mana symbols |
| `genome-strip.tsx` | The deck's genome: one stripe per card colored by role, each role group a highlight button |
| `icons/` | Drawn icons, one file per icon (lucide shapes as plain SVG, no package); `DnaIcon` for Suggest (README inside) |
| `add-card-box.tsx`, `card-drop-target.tsx` | Find-any-card name box and Scryfall drop target for Collection and Wish list (the deck page has its own) |
| `public-deck-tile.tsx`, `deck-unavailable.tsx`, `deleted-notice.tsx` | Deck tiles and notices |
| `home-hero.tsx` | Home first screen: Scan, Build and Playtest pictures made of real cards |
