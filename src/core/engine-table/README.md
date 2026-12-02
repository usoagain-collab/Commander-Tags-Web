# Bot table logic (`src/core/engine-table/`)

Pure logic for playing against bots on the rules engine (`src/lib/engine/`). Screen: `src/app/decks/[id]/table/`.

| File | What |
| --- | --- |
| `coverage.ts` | Share of a deck the engine can play automatically (cards with a script; basic lands always) |
| `defs.ts` | Card definitions from printed faces and scripts (a failing script plays as a manual card) |
| `bot.ts` | The bot: lands, biggest affordable spell, safe attacks, good blocks, default answers |
| `afford.ts` | Look-ahead: can auto-pay cover this? |
| `driver.ts` | `advance`: runs bots and your auto-passes until you have a real choice |
| `labels.ts` | Plain-language labels for decisions and events |

History: `docs/features/playtester.md` (Playtester alpha).
