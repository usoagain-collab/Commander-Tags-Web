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

## Shared pieces (engine 0.33.0)

Standard abilities have a named piece in `src/lib/engine/lang/pieces.ts`: write `{ "kind": "piece", "piece": "entersTapped" }`
or `{ "kind": "piece", "piece": "manaOneOf", "colors": ["B", "G"] }` instead of the full ability. Use a piece whenever one says
exactly what the card says (its `says` line is the Oracle wording); write the ability out only when no piece fits.
`attachedTo: X` beside other selector fields means "attached to X"; `{ attachedTo: "self" }` alone is what this is attached to.

## Rerunning manual cards

A packet made by `next --manual` carries `wasManual` (what the card was missing and why). Its tests are already beside the
script path (`<oracleId>.test.json`); read them only after your script is written, to run `check --batch`. If the engine
still can't say every sentence, record the card manual again with an up-to-date `missing` and `why`.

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
- **Counts, commanders, conditions, searches, sacrifices, colors, limits and mana triggers (engine 0.9.0):**
  - "Add {G} for each ..." is `add: { oneOf: ["G"], amount: <number> }`; "X mana of any one color" is `{ anyColor: <number> }`.
  - "a commander" is the selector field `commander: true` ("if you control a commander": `exists: { commander: true, controller: "you", zone: "battlefield" }`). "One mana of any color in your commander's color identity" is `add: { commanderColors: true }`, and the number `{ commanderColors: "you" }` counts those colors. `devotion` takes one color or a list.
  - A static ability takes `if` ("as long as ...", "if your devotion to white is less than five").
  - "Proliferate" is `{ proliferate: {} }`.
  - "Its controller may search their library" is `may: { player: { controllerOf: "$t" }, do: [{ search: { player: { controllerOf: "$t" }, ... } }, ...] }`; "search target opponent's library" adds `searcher: "you"`. "Whenever an opponent searches their library" is `{ event: "searched", player: "opponent" }`.
  - "You may play an additional land on each of your turns" is a static `ruleEffect: { additionalLands: 1 }`; "this turn" is the step with `duration: "endOfTurn"`.
  - "Each player sacrifices a creature of their choice" is `sacrifice: { players: "each", select, count? }` (`"opponents"`, `"others"`); `none: "x"` binds the players who couldn't ("each player who can't discards a card").
  - "As this enters, choose a color [other than green]" is `with: [{ choose: { color: true, except: "G", as: "c" } }]`; "the chosen color" is `chosenColor: true` in a selector or `"chosen"` in a mana `oneOf`. "Protection from the color of your choice" is a `choose` step followed by `gainAbility: [{ keyword: "protection", from: "$c" }]`.
  - "This ability triggers only once each turn" is `limit: "oncePerTurn"` on the triggered ability. "Do this only once each turn" (an effect limit) is not yet expressible.
  - "Whenever enchanted land is tapped for mana, its controller adds ..." is `when: { event: "tapForMana", object: { is: { attachedTo: "self" } }, as: { object: "land" } }` with `addMana: { mana, player: { controllerOf: "$land" } }`. "Whenever you tap a permanent for {C}" adds `mana: "C"`. These triggers resolve at once and can't ask questions (no "mana of any color" choice), see what a nonland ability added, or be created until end of turn.
  - `unless` pays sacrifice and discard costs too ("sacrifice it unless you sacrifice a land").
  - `choose` takes `from` and `select` together ("a creature card from among them").
  - Not yet: protection from anything but colors, mana "of any type that land produced", and "equip commander".
- **Other zones, flash, free casts, combat, extra combats and new targets (engine 0.10.0):**
  - "You may play lands from your graveyard" is a static `permission: { from: "graveyard", what: "lands" }`; `what: "spells"` or `"cards"` (default), `select` for which cards (`kind: "permanent"` means permanent cards), `turn: "yours"`, `limit: "oncePerTurn"` or `"eachPermanentType"` (Muldrotha). "You may cast spells from your hand without paying their mana costs" adds `free: true` (tests cast with `via: "free"`).
  - "Exile the top N cards. You may play them this turn" is `look: { top: N, as: "seen" }`, `exile: { objects: "$seen", as: "ex" }`, `grantPermission: { objects: "$ex" }` (`duration: "untilEndOfYourNextTurn"` for longer; `what: "spells"` for "cast").
  - "You may cast spells as though they had flash" is `ruleEffect: { flash: true }` (or a selector: `{ type: "artifact" }`, `{ not: { type: "creature" } }`); "this turn" adds `duration: "endOfTurn"`.
  - "You may cast a spell with mana value X or less from your hand without paying its mana cost" is `castSpell: { from: "hand", select: { manaValue: { "<=": ... } }, free: true }`; "you may cast that card" is `castSpell: { objects: "$ex", as: "cast" }` (bind with `let` first if a later step reads it). It asks with `chooseObjects`, purpose `cast`.
  - "attacking creatures" is `attacking: true` in a selector; also `blocking`, `blocked`, `unblocked`. "If it's the first combat phase of the turn" is `if: { firstCombatPhase: true }`.
  - "Add {U}{U}, {U}{R}, or {R}{R}" is `add: { combination: ["U", "R"], amount: 2 }`; "N mana in any combination of colors" is `combination: "any"`. Mana costs may include `{ payLife: N }` and `{ sacrifice: { select } }`; leave out `tap` when the cost has no {T}.
  - "enters with X +1/+1 counters" is `enterWithCounters: { kind: "+1/+1", amount: { x: true } }`.
  - "If [an event] causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time" is `ruleEffect: { triggerAgain: { when: <event pattern> } }`; "a triggered ability of a legendary creature you control" is `{ source: <selector> }`.
  - "After this main phase, there is an additional combat phase followed by an additional main phase" is `additionalCombat: { main: true }`; "after this phase, there is an additional combat phase" is `additionalCombat: {}`.
  - "You may choose new targets for the copy" is `chooseNewTargets: { object: "$c" }` after `copy: { object, as: "c" }`; "change the target of target spell with a single target" is the target selector `targetCount: 1` and `chooseNewTargets: { object: "$t", change: true, single: true }`; "change the target ... to this creature" is `to: "self"`. `copy` takes `controller` ("that player may copy this spell").
  - "When you do, ..." is `reflexive: { if: "$done", targets?, effect }` right after the step that binds `$done`.

- **Sacrifice, restricted mana, X costs, copies, turn counts, attacks and costs (engine 0.11.0):**
  - "Whenever you sacrifice a permanent" is `when: { event: "sacrificed", player: "you", object: <selector> }`.
  - "Spend this mana only to cast creature spells" is `spend: { spells: { type: "creature" } }` on the mana ability (`abilities: <selector>` for "or activate abilities of creatures"; `chosenType: true` / `chosenColor: true` inside it; `uncounterable: true` for "that spell can't be countered"). Tests: tap it with `{ mana }`, then cast; a spell it can't pay for rolls back.
  - "{X}, {T}: ..." works in activated abilities and loyalty `"-X"`; tests answer `{ x: N }`.
  - "Create a token that's a copy of it, except it has haste" is `copy: { object, except: { abilities: [{ keyword: "haste" }] } }`; also `name`, `legendary: false`, `addTypes`, `addSubtypes`, `colors`, `power`, `toughness`. "Enter as a copy of a creature, except it's an Illusion" is `continuous: { affects: "self", do: { copyOf: { of: "$orig", except: { ... } } } }` in the enters replacement.
  - "If no mana was spent to cast it" is `{ compare: [{ manaSpent: "$sp" }, "==", 0] }`; converge is `{ manaSpent: { of: "self", colors: true } }`; "half X, rounded up" is `{ halfUp: ... }`.
  - "If an opponent controls more lands than you" is `if: { anyPlayer: { players: "opponents", as: "p", if: { compare: [...] } } }`; "each" is `eachPlayer`.
  - "Whenever an opponent draws their second card each turn" is `when: { event: "draw", player: "opponent", nth: 2 }`; "casts their second spell each turn" is `{ event: "cast", by: "opponent", nth: 2 }`. "For each card you've drawn this turn" is `{ cardsDrawn: "you" }`; "for each other instant and sorcery spell you've cast before it this turn" is `{ castThisTurn: { types: ["instant", "sorcery"], before: "$sp" } }`.
  - "Attacks each combat if able" is a static `ruleEffect: { mustAttack: "self" }` (or with `duration`). "Goad target creature" is `goad: "$t"`; "enchanted creature is goaded" is a static `ruleEffect: { goaded: { attachedTo: "self" } }`.
  - "Tap an untapped creature you control" is the cost part `{ tapUntapped: { select: { type: "creature" }, count? } }`; "exile a blue card from your hand" is `{ exile: { select: { zone: "hand", owner: "you", kind: "card", color: "blue", other: true } } }`. Tests answer with `{ choose: [...] }`; too few rolls back (`castRolledBack`), it isn't refused.
  - "Create two tokens that are tapped and attacking" is `createToken: { token, count: 2, tapped: true, attacking: true }`; `attacking: "$p"` attacks that player. `myriad` is a keyword.
  - "Target creature phases out" is `{ phaseOut: "$t" }` (also `select`); auras and equipment on it go with it, and it comes back in its controller's untap step.
  - A Saga's chapters are triggered abilities `when: { event: "chapter", chapter: N }` (`chapter: [1, 2]` for "I, II —"). Lore counters, the precombat main phase counter and the sacrifice after the last chapter are automatic. Tests that set a Saga up with `counters: { lore: N }` start with exactly N, and the first new counter comes at that player's next precombat main phase (pass to the other seat's main1, then back).
  - A Class: `{ keyword: "classLevel", to: 2, cost: "{2}{G}" }` is "{2}{G}: Level 2"; put `level: 2` on each ability the level adds. "When this Class becomes level 2" is `when: { event: "levelUp", level: 2 }` (also with `level: 2`). Level bars are activated abilities in order (bar 2 is `ability: 0`, bar 3 `ability: 1`).
  - Station: `{ keyword: "station" }`; put `station: 12` on each "12+ |" ability (keywords too). "It's an artifact creature at 8+" is `{ kind: "static", station: 8, effects: [{ continuous: { affects: "self", do: { addTypes: ["artifact", "creature"] } } }] }`.
  - Spree: `modes: { count: { min: 1, max: N }, options: [{ cost: "{2}", effect }, ...] }`; each chosen mode adds its `cost`.
  - Improvise: `{ keyword: "improvise" }`.
  - "The sacrificed creature's power": costs bind what they used as `$paidSacrificed`, `$paidTapped`, `$paidDiscarded`, `$paidExiled` in spells, activated and loyalty abilities (read as it last was): `{ power: "$paidSacrificed" }`.
  - `discard: { objects: "$d" }` discards those cards; `discard: { select, amount }` chooses only among matching cards. `returnToBattlefield: { object, transformed: true }`. Number `totalManaValue: <selector>`. Selector `with: { counter: "any" }` ("with counters on it").
## Naming missing blocks

`missing` entries start with `needs: ` and name the smallest language feature that would unlock the card, so the
tally groups well. Reuse these names when they fit; make a new one only when none does:

- `needs: mana an opponent's lands could make`
- `needs: face-down cards` (morph, manifest, foretell)
- `needs: repeat`
- `needs: vote`
- `needs: chosen card name`
- `needs: damage redirection`
- `needs: player keywords` (hexproof for players, etc.)
- `needs: activated ability restriction` (can't be activated, split second)
- `needs: whenever you attack trigger`
- `needs: mana that changes what it is spent on` (Opal Palace, Path of Ancestry)

When you finish, reply with: scripted N, manual M (each manual card with its missing names), and anything you
weren't sure of.
