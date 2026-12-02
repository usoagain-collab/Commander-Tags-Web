# Play vs bots (`src/app/decks/[id]/table/`)

Alpha, admins only: a real game on the rules engine against 1-3 bots. Bots, driver and coverage are pure in
`src/core/engine-table/`; card data loads server-side in `src/lib/engine-table/load.ts`.

| File | What |
| --- | --- |
| `page.tsx` | Admin check, loads faces and scripts |
| `engine-table.tsx`, `engine-table-parts.tsx` | Game loop, Undo (rewind), bug report download |
| `table-parts.tsx`, `table.module.css` | The felt table, mats, piles, hand, big action button |
| `decisions.tsx`, `decision-helpers.tsx` | One control per engine decision kind |

- `next.config.ts` `outputFileTracingIncludes` ships `engine-cards/` only with this page and the coverage route; keep it if they move.
- Original look on purpose. History: `docs/features/playtester.md` (Playtester alpha).
