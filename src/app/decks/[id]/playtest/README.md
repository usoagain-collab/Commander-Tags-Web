# Goldfish playtester (`src/app/decks/[id]/playtest/`)

Solo (or multiplayer room) playtesting in the browser. Game logic is pure in `src/core/playtest/` (`game.ts`,
`room.ts`); nothing about the game is saved to the database, only to session storage `playtest:<deckId>`.

| File | What |
| --- | --- |
| `page.tsx` | Loads commander + mainboard (signed in); picks the desktop or phone table |
| `playtest-view.tsx`, `view/page.tsx` | Cards for the table, shared with the edge-cached copy signed-out visitors get (never read the user under `view/`) |
| `playtest-table.tsx`, `table-zones.tsx`, `table-menus.tsx`, `table-dialogs.tsx` | Desktop table (HTML5 drag, keyboard shortcuts, right-click menus) |
| `mulligan-dialog.tsx` | Opening hand dialog (desktop and phones): mulligan, keep, pin a card with its odds (`src/core/playtest/pin-odds.ts`) |
| `phone-table.tsx`, `phone-parts.tsx`, `phone-sheets.tsx` | Phone and touch table (pointer events, sheets) |
| `multiplayer.tsx` | Room code, seats, other players' boards (`src/lib/playtest/use-room.ts`) |
| `card-picture.tsx` | Card image, card back, flip |

- The phone table is used under 768 px wide, under 520 px tall, or on any touch screen.
- The table forces the dark theme. History and every shortcut: `docs/features/playtester.md`.
