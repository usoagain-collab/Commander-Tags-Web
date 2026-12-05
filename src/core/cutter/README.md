# Smart Cutter engine (`src/core/cutter/`)

Picks which cards to cut from a deck over 100 (or the weakest at 100), explained card by card. Screen:
`src/app/decks/[id]/cutter-panel.tsx`.

| File | What |
| --- | --- |
| `config.ts` | Every weight and threshold |
| `archetypes.ts`, `archetype.ts`, `archetype-key.ts` | Starter archetypes (signals, curves), detection, the Yes / No choice |
| `score.ts` | `keepScores`, `planCuts`, `suggestCuts` |
| `explain.ts` | The why sheet and the saved cut reason |
| `swaps.ts` | 2-for-1 swaps |
| `below-target.ts` | The editor's "Remove anyway?" check |
| `state.ts` | Reading `decks.cutter` and `profiles.cutter_prefs` |

Check changes with `npm run cutter:check -- <deck ids>` (precons have known themes). History: `docs/features/smart-cutter.md`.
