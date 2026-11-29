# Card compiler: batches past the first 500

Each batch is 125 cards by play rank (EDHREC), run as 5 writer and 5 tester agents in Claude Code sessions on
David's subscription. No Anthropic API use (David, Nov 29, 2026). Card rows come from `card_faces` through
`npm run compiler -- export` (or `--from rows.json`); only the cards attempted so far go into `printed.json`.

| Batch | Ranks | Scripted | Manual | Running total (scripted of attempted) |
| --- | --- | --- | --- | --- |
| PR 6 + 6b | 1-500 | 348 | 152 | 348 of 500 (69.6%) |
| B1 | 501-625 | 71 | 54 | 419 of 625 (67.0%) |
| B2 | 626-750 | 64 | 61 | 483 of 750 (64.4%) |

## Engine fixes found by the batches

- B1: a cleanup discard now reports the card's graveyard object (400.7), so Necropotence can exile "that card".
- B1: `greatestPower` can be negative when every creature's power is (Overwhelming Stampede); 0 with no creatures.
  Cost reductions and draws already treat a negative number as 0.
- B2: a mana choice with only one color ("add {B} for each charge counter") no longer asks (Black Market).

## Known gaps to fix in a block PR

- Copies don't offer new targets ("you may choose new targets for the copy"): Twincast's hand-written script copies
  with the same targets. Dualcaster Mage, Narset's Reversal, Strionic Resonator and Return the Favor wait on it.
- Auto-pay never sacrifices a Treasure; a test has to tap it by hand.
