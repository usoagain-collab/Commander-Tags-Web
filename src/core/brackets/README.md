# Brackets (`src/core/brackets/`)

The Commander bracket estimate. It shows only what the cards prove and never claims bracket 5.

| File | What |
| --- | --- |
| `rules.ts` | WotC's bracket rules as data (Game Changers, mass land denial, extra turns, combos, turn expectations, tutor targets) |
| `evaluate.ts` | `estimateBracket` (a floor plus findings), `estimateLabel`, `candidateIssues` for Suggest, `bracketSections` |
| `power.ts` | Refined estimate: points model, `bracketRolesOf` (never the deck's own role settings) |
| `speed.ts` | Speed from 1,000 sample games, `FAST_MANA` amounts |
| `one-away.ts` | Combos one card away |

Tune with `npm run bracket:check` (Omo must stay at 2; precons 85%+ at 2, none at 4). Keep `rules.ts` in step with
WotC's posts. History: `docs/features/brackets.md`.
