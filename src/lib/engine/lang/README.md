# Card language (`src/lib/engine/lang/`)

`dg-card/1`, the JSON language card scripts in `engine-cards/<xx>/<oracle id>.json` are written in. Full reference:
`docs/card-language.md`.

| File | What |
| --- | --- |
| `script-types.ts` | The shapes of a card script |
| `validate.ts` | The schema check every script passes before the engine uses it |
| `blocks.ts` | Every building block as data (what it takes, where it may appear) |
| `pieces.ts` | Shared pieces: standard abilities written once by name, expanded before validation |
| `abilities.ts` | Which abilities an object has, read from its script |
| `eval.ts` | References, selectors, numbers and conditions against a game state |
| `run.ts` | Resolving an effect one block at a time (608.2) |
| `tokens.ts` | Built-in and script-defined tokens |
| `scenario.ts` | Card tests (`*.test.json`): a small table, moves, expected results |

After editing scripts: `npx vitest run src/lib/engine/engine-cards.test.ts`.
