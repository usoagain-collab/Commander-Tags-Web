# Pages and routes (`src/app/`)

Next.js App Router. Each folder is a route; `layout.tsx` is the site shell (header, footer with the Scryfall and
Fan Content Policy notices, `LookSync`), and reads no database (theme, name and picture come from cookies).

| Route | Folder |
| --- | --- |
| Home, 404, robots, sitemap, icons | files here (`page.tsx`, `not-found.tsx`, `robots.ts`, `sitemap.ts`) |
| My decks, deck page, playtester, bots table | `decks/` (READMEs inside) |
| Collection | `collection/` |
| Settings | `settings/` |
| Browse, Commander pages, Precons, Market movers | `browse/`, `commanders/`, `precons/`, `market/` (edge-cached) |
| Guide, Terms, Privacy, Login, Try | `guide/`, `terms/`, `privacy/`, `login/`, `try/` (static) |
| Playgroups, wish list, check-in | `playgroups/`, `wishlist/`, `checkin/` |
| Trading (your trades, Traders, trade pages) | `trades/`, `traders/` |
| Admin (unlinked, `requireAdmin()`) | `admin/` |
| Sign-in callbacks, dev login | `auth/` |
| API routes | `api/` |

- A page or route that reads the signed-in user must be in the `src/middleware.ts` matcher.
- Cached public pages use `anonApi()` and never read cookies; check `npm run build` shows them as `○` or `●`.
- Never name a non-route file `layout`, `page`, `loading`, `error` or `template` anywhere under here.
