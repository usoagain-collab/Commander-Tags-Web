# My decks (`src/app/decks/`)

The My decks list and the server actions every deck page uses. The deck page itself is in `[id]/`; the co-build
invite page in `cobuild/[code]/`.

| File | What |
| --- | --- |
| `page.tsx`, `deck-list.tsx`, `deck-row.tsx` | My decks: search and sort, tiles with the Public / Private switch |
| `folder-bar.tsx`, `folder-actions.ts` | Folders (`?folder=<id>`, `?folder=none`) |
| `actions.ts` | Server actions: create, rename (also from the deck page), delete, copy, join a co-build, visibility (revalidates the `browse` tag) |
| `use-deck-drop.ts`, `drop-hint.tsx` | Drop a card from Scryfall onto a deck tile |

New decks are inserted as `visibility: "public"` on purpose (the column default is still private).
