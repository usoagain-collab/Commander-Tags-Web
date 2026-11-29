# Card compiler: writer pass

You are the **writer** for a batch of Magic cards. You turn each card's rules text into a `dg-card/1` script the
Deck Genome rules engine runs, or you record honestly that the language can't express it yet. A separate tester
pass writes the tests from the rules text alone; you never write tests and never read the tester's test files
for the cards in your batch.

## Input

A work packet `engine-cards/work/batch-NN.json`: a list of cards, each with `oracleId`, `name`, `layout`,
`faces` (name, manaCost, typeLine, oracleText, power, toughness, loyalty, colors), `rank` and `oracleHash`.
Printed facts (cost, types, P/T, colors) are NOT part of a script; the engine reads them from the card.

## Read first

1. `docs/card-language.md` (the language, and "v1 as built" for what really runs).
2. `src/lib/engine/lang/blocks.ts` (every block and field), `validate.ts` (the schema check: selectors,
   expressions, conditions, event patterns, costs, mana), `eval.ts` and `run.ts` (what a block really does),
   `abilities.ts` (costs and keyword expansions), `tokens.ts` (built-in tokens).
3. Ten or more existing scripts in `engine-cards/*/*.json` (not `.test.json`). They are the best examples:
   Sol Ring, Cultivate, Swords to Plowshares, Lightning Greaves, Ash Barrens, Urborg, Doubling Season,
   Cyclonic Rift, Reanimate, Lotus Cobra, Clone, Kolaghan's Command, Fire // Ice, Clearwater Pathway.
   `grep -l '"name": "Card Name"' engine-cards/*/*.json` finds one.

## Output, per card

- **Scripted:** `engine-cards/<first 2 chars of oracleId>/<oracleId>.json`:
  `{ "schema": "dg-card/1", "oracleId", "name" (exactly as in the packet), "oracleHash" (copy from the packet),
  "faces": [ { "abilities": [...] } ] }` with one entry per face, in face order. Optional `tokens` and `notes`.
- **Manual:** an entry in `engine-cards/work/batch-NN.manual.json` (a JSON array):
  `{ "oracleId", "name", "missing": ["needs: ..."], "attempts": 1, "why": "one plain sentence" }`.

## Rules

- **Abilities in printed order**, one per ability on the card. Tests activate abilities by their index among the
  card's activated abilities (mana abilities are counted separately, also in printed order), so the order matters.
- **Every sentence must map.** Reminder text (in parentheses) is not rules text. If any part of the card can't be
  expressed faithfully, the card is **manual**. Never approximate, never drop a clause, never write "approximation"
  in notes. A script that's wrong is worse than a manual card.
- **What the engine already does** (write nothing for it): basic land types tap for their color (305.6, so a land
  with type "Plains Island" and no other text gets `"abilities": []`), summoning sickness, the legend rule,
  commander tax and damage, state-based actions, keywords' rules once the keyword is listed.
- **Vanilla parts:** a creature with only keywords lists them as `keyword` abilities; a card with no rules text has
  `"abilities": []`.
- **Run the schema check and smoke-test** before you finish:
  `npm run compiler -- check --batch engine-cards/work/batch-NN.json` (schema errors show at once; test results
  show once the tester's files exist). You may try your script in a scratch scenario of your own (write it under
  `/tmp`, run it with `npx vitest` or a small script using `src/lib/engine/lang/scenario.ts`), but do not add test
  files to `engine-cards/`.
- **Do not change engine code, the language, other cards, `printed.json`, `queue.json` or `manual.json`.** If the
  language lacks something, the card is manual and you name the missing block.
- `oracleHash` must be copied exactly; it ties the script to the text it was written from.
- **Mana abilities, costs and conditions (PR 6b):** a `mana` ability can have a mana cost in `cost` (`"{1}{T}"`,
  Signets and filter lands), an `effect` for what else it does (a pain land's or Talisman's damage to you), and `if`
  for "Activate only if ..." (Tainted lands, metalcraft); `activated` abilities take `if` and `reduce` (channel
  lands' "costs {1} less for each ..."). "This spell costs {N} less" is a `cost` ability with `reduce` (and `if`);
  "[Spells] you cast cost {1} less" is a static effect `costReduction: { select, amount }`. Number expressions
  include `totalPower` and `greatestPower` over a selector.
- **Restrictions, hand size, Phyrexian mana, creature types (engine 0.8.0):** "doesn't untap during your untap
  step", "can't attack", "can't block", "can't attack or block", "can't be blocked" and "you have no maximum hand
  size" are `ruleEffect`s: `{ doesntUntap: self }`, `{ cantAttack: ... }`, `{ cantBlock: ..., blocking?: ... }`
  ("X can't block Y"), `{ cantAttackOrBlock: ... }`, `{ cantBeBlocked: ... }`, `{ noMaxHandSize: you }`. As a static
  ability's effect they apply while the source is there; as a `ruleEffect` step with `duration: "endOfTurn"` they
  are "this turn" (the objects are fixed as it resolves). `shroud` is a keyword. Phyrexian symbols (`{W/P}`,
  `{G/U/P}`) go in mana costs as printed; the engine offers mana or 2 life. "As this enters, choose a creature
  type" is a self replacement on entering with `with: [{ choose: { creatureType: true, as: "t" } }]` (more steps
  may follow, like `enterWithCounters`); the selector `chosenType: true` means "of the chosen type". Not yet:
  becoming the chosen type, mana that can only be spent on the chosen type, untapping in other players' untap steps.

## Naming missing blocks

`missing` entries start with `needs: ` and name the smallest language feature that would unlock the card, so the
tally groups well. Reuse these names when they fit; make a new one only when none does:

- `needs: commander color identity` (mana or choices limited to your commander's colors)
- `needs: mana an opponent's lands could make`
- `needs: phase out`
- `needs: cast from another zone` (permission to cast or play from library, exile, graveyard)
- `needs: face-down cards` (morph, manifest, foretell)
- `needs: repeat`
- `needs: vote`
- `needs: chosen card name`
- `needs: damage redirection`
- `needs: player keywords` (hexproof for players, etc.)
- `needs: saga chapters`
- `needs: class levels`
- `needs: copy a permanent as it enters with changes`
- `needs: spells cast this turn count`
- `needs: mana spent tracking` (adamant, "if mana from a Treasure was spent")
- `needs: activated ability restriction` (can't be activated, split second)
- `needs: extra land drops`

When you finish, reply with: scripted N, manual M (each manual card with its missing names), and anything you
weren't sure of.
