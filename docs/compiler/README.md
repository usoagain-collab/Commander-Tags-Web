# Card compiler

The card compiler turns a card's rules text into a `dg-card/1` script the rules engine runs, or records honestly that
the language can't express it yet. Plan: the Claude Doc "Deck Genome Table: the ambitious plan", tab 2 (pipeline),
tab 6 (PR 6) and tab 7 (gate). Results of the first 500 cards: [report-pr6.md](report-pr6.md).

## Files

| File | What it holds |
| --- | --- |
| `engine-cards/printed.json` | Every card the compiler knows: name, layout, and per face the cost, type line, rules text, P/T, loyalty, colors (from `card_faces`) |
| `engine-cards/queue.json` | The compile order, most played first (EDHREC rank when exported) |
| `engine-cards/<xx>/<oracleId>.json` | A card's script (`xx` = first 2 characters of the oracle id). `oracleHash` ties it to the text it was written from |
| `engine-cards/<xx>/<oracleId>.test.json` | The tester's games for a scripted card |
| `engine-cards/manual.json` | Cards the language can't express yet, each with the missing blocks named (`needs: ...`) and why |
| `engine-cards/manual-tests/<xx>/` | The tester's games for manual cards, kept for when their blocks land |
| `engine-cards/report.json` | The last full check: pass rate, missing-block tally, failures |
| `engine-cards/work/` | Work packets and the writers' manual records for a batch in progress (git-ignored) |

`src/lib/engine/engine-cards.test.ts` is the gate in CI: every printed card has a script or a manual record (never
both), every script matches its card's current text (`oracleHash`, so errata show up), every scripted card passes 2 or
more running tests, and no test reaches a "not yet" part of the engine.

## Running a batch (Claude Code, on the Max plan)

1. `npm run compiler -- next 100 --split 25` writes `work/batch-01.json` ... (cards sorted by type, then rank).
2. For each batch, two separate passes, run as two agents at the same time:
   - **Writer** with [writer.md](writer.md): writes scripts, or `work/batch-NN.manual.json`.
   - **Tester** with [tester.md](tester.md): writes `.test.json` files from the rules text alone, never seeing the script.
3. `npm run compiler -- check --batch engine-cards/work/batch-NN.json` runs the tests against the scripts.
   A failure goes back to the writer with the check output (up to 2 retries). When the test is the one that's wrong
   (a move the engine asks differently, a ruling misread), a person fixes the test, and when the same mistake
   comes up twice it goes into tester.md.
4. `npm run compiler -- tidy` merges the manual records into `manual.json` (renaming each work file to
   `.manual.merged` so it is read once), moves manual cards' tests to `manual-tests/`, and skips a record for a card
   that now has a script (it never deletes a script).
5. `npm run compiler -- check` writes `report.json` and prints the pass rate and the top missing blocks;
   `--push` also fills `card_script_status` (needs `SUPABASE_DB_URL`).
6. `npm run compiler -- spot 25` writes [spot-check.md](spot-check.md), 25 random passing cards for a person to read
   against the rules text and rulings.

7. After every batch, a fresh agent reads 10 random cards scripted in that batch against their oracle text and
   rulings and reports any mismatch (David, Nov 30, 2026).
8. `npm run compiler -- shared` writes [shared.md](shared.md): built-in tokens defined by hand, the same token
   defined in 2+ scripts, and the same ability (ignoring printed text) written out in 3+ scripts. Keywords and plain
   "{T}: Add one mana" abilities are already shared and left out. Each find is a candidate for one named, shared
   rules piece in the next engine round, so standard wording calls one piece of the rules instead of a copy.

Five batches (10 agents) at once worked well in PR 6; more than that only adds waiting on the batch checks.

## When the language grows

When a missing block lands in the engine, the cards that name it in `manual.json` go back through the writer
(their tests are already in `manual-tests/`; move them back beside the new script and take the cards out of
`manual.json`, then run only the writer: PR 6b did this for 49 cards). The tally in `report.json`
says how many cards each block unlocks, and how many it alone would finish.

## Getting cards out of the database

`npm run compiler -- export 500` reads the top 500 Commander-legal cards by EDHREC rank from `card_faces`
(`SUPABASE_DB_URL`). Without a database URL, run `EXPORT_SQL` (in `scripts/compiler/compile.mts`) in the Supabase SQL
editor, save the rows as JSON and use `export 500 --from rows.json`.

## The API runner (off)

`npm run compiler -- api N` runs the same two passes through the Anthropic API, one card at a time, with the engine
check and up to 2 retries, and prints the cost of each card. It refuses to start without `ANTHROPIC_API_KEY` and
`COMPILER_API_OK=1`: it is for when David approves an API bill (docs/engine-terms.md, section 3).
