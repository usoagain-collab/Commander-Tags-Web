# Card compiler: tester pass

You are the **tester** for a batch of Magic cards. For each card you write 2 to 4 short test games that check the
card does what its rules text and rulings say. You write them from the rules text and the Comprehensive Rules
alone: **never open the script files of the cards in your batch** (`engine-cards/<xx>/<oracleId>.json`), even if
they appear while you work. The writer pass scripts the cards in parallel; the engine runs your games against the
scripts, and any disagreement is looked at by a person.

## Input

A work packet `engine-cards/work/batch-NN.json` with each card's `oracleId`, `name`, `layout` and `faces`
(name, manaCost, typeLine, oracleText, power, toughness, loyalty).

## Read first

1. `src/lib/engine/lang/scenario.ts`: the test format, every move and every check. This is the contract.
2. Ten or more existing test files `engine-cards/*/*.test.json` (for cards NOT in your batch), for example Sol Ring,
   Swords to Plowshares, Cultivate, Lightning Greaves, Ash Barrens, Doubling Season, Cyclonic Rift, Reanimate,
   Lotus Cobra, Fire // Ice, Clearwater Pathway, Kolaghan's Command.
3. `src/lib/engine/compiler/catalog.ts` (`FILLER`): the plain cards you can put on the table besides real ones.
   Any card in `engine-cards/printed.json` can be named too, but prefer plain cards so a test checks one card.

## Output, per card

`engine-cards/<first 2 chars of oracleId>/<oracleId>.test.json`:
`{ "card": "<oracleId>", "name": "<name>", "tests": [ { "name", "setup", "do", "expect" } ] }`.

## How a test game runs

- The table is built straight from `setup` (no shuffle, no opening hand). Seat 0 is active and the game starts in
  seat 0's first main phase with priority, turn 1. A library defaults to 10 Islands. Life starts at 40.
- Cards on the battlefield are not summoning sick unless the entry says `"sick": true`.
- A cast pays automatically from the caster's untapped lands and mana; `"hold": true` on a move stops at payment.
- `{ "resolve": true }` passes priority until the top of the stack resolves.
- `activate` takes `ability`: the index among the card's **activated** abilities in printed order (0 = first);
  mana abilities are used with `{ "mana": "Card", "ability": n, "color": "G" }`, indexed among its mana abilities.
  A basic land type gives the land one fixed mana ability per type, in WUBRG order (305.6), before any printed mana
  ability: Tundra (Plains Island) taps for {W} with ability 0 and {U} with ability 1. `color` only picks a color for an
  ability that offers a choice ("one mana of any color", "{R} or {G}"); a fixed ability ignores it.
- Answer questions with the moves in `scenario.ts` (`targets`, `choose`, `yes`, `modes`, `x`, `color`, ...).
  `{ "check": [...] }` mid-game runs checks without moving.
- A cost question from "unless you pay" or "you may pay" is answered `{ "pay": "auto" }` or `{ "pay": "decline" }`,
  not yes/no. An instant or sorcery goes to the graveyard once it resolves.
- After blocks, players get priority in the declare blockers step first; reach a damage assignment with
  `{ "passTo": { "seat": 0, "decision": "assignCombatDamage" } }`.

## What to test

- The main thing the card does, with exact numbers (life totals, zones, counters, P/T, mana in pool).
- One edge from the rules or rulings: an illegal target, "up to", a condition that is false, last known
  information, a replacement that applies once, what happens with no valid choice.
- For lands: what it taps for, and how it enters (tapped or not, a life payment, a condition).
- Keep each game short (under 10 moves). Use exact expectations. A test must be able to fail if the card is wrong.
- If a card can't be tested with these moves and checks, still write the tests you can and say so in your reply.

When you finish, reply with: files written, and any card where the rules text was unclear or you weren't sure
of a ruling.
