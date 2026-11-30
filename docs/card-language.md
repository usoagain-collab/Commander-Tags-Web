# Card language spec, version `dg-card/1` (Gate 0)

Written Nov 27, 2026. Status: **signed off by David, Nov 27, 2026 (8:26 PM HST).** The 20 hard cards written in this language are in `docs/engine-hard-cards.md`.

## What it is, in plain words

A card script is **data, not code**: a JSON file that says what a card does using a fixed set of building blocks. The engine reads it and does the work. Because scripts can't run arbitrary code:

- a script can't crash the engine, read hidden cards it shouldn't, or cheat;
- the compiler (Claude) can only write things the engine understands, and a schema check rejects anything else;
- a block that's wrong is fixed once and every card using it is fixed.

Examples in these docs are written in **YAML** because it's easier to read. The stored files are JSON with the same shape.

## File shape

```yaml
schema: dg-card/1           # language version; see Versioning
oracleId: 5a6f...           # the card
name: Swords to Plowshares
oracleHash: 9c1e...         # hash of the oracle text it was written from; errata re-queues the card
faces:                      # one entry per face, same order as card_faces.face_index
  - abilities: [ ... ]
tokens: [ ... ]             # token definitions this card makes, if not a standard one (Treasure etc. are built in)
notes: "..."                # optional, for people; ignored by the engine
```

Printed facts (name, cost, types, P/T, colors) are **not** in the script. They come from `card_faces`, so a script can't disagree with the printed card.

## Abilities

Each face has a list of abilities. Every ability is one of these kinds:

| Kind | Rule | Example |
| --- | --- | --- |
| `keyword` | 702 | `{ keyword: flying }`, `{ keyword: ward, cost: "{2}" }` |
| `spell` | 608 | what an instant or sorcery does when it resolves |
| `activated` | 602 | `cost` + `effect`, optional `timing` (sorcery speed), `limit` (once each turn), `if` ("Activate only if", 602.5b), `reduce` (costs that much generic less, 601.2f) |
| `mana` | 605 | `cost` + `add`; optional `effect` (what else it does, run at once: a pain land's damage, 605.1a) and `if` ("Activate only if"). A mana cost in `cost` ("{1}{T}") is paid from the pool; auto-pay uses such abilities (Signets, filter lands) and ones with an `effect` only when plain sources can't pay |
| `triggered` | 603 | `when` (event pattern), optional `if` (intervening if, 603.4), `effect` |
| `static` | 604 | a continuous effect, a rule change, or a permission, active while the source is in the right zone |
| `replacement` | 614 | `replaces` (event pattern) + `with`; `self: true` for self-replacement (614.15) |
| `cda` | 604.3 | characteristic-defining ability (Tarmogoyf's P/T); applies in all zones |
| `loyalty` | 606 | planeswalker ability with a loyalty cost |
| `cost` | 118, 601.2f | alternative or additional costs offered when casting (overload, kicker, convoke is a keyword), or `reduce`: "this spell costs {N} less" (generic only, with an optional `if`) |

Every ability can have `zone` (where it works, default battlefield for permanents, stack for spells), and `id` (a name other abilities on the card can refer to, for linked abilities, 607).

## Building blocks

### Selectors (which objects or players)

A selector describes a set, checked against **derived** characteristics:

```yaml
{ type: creature, controller: you }                    # creatures you control
{ type: [artifact, enchantment], controller: opponent } # artifacts and enchantments your opponents control
{ type: enchantment, not: { subtype: Aura }, other: true }   # each other non-Aura enchantment
{ type: land, not: { supertype: basic } }               # nonbasic lands
{ zone: graveyard, type: creature, kind: card }         # creature card in a graveyard
{ player: opponent }                                    # an opponent
```

Fields: `type`, `subtype`, `supertype`, `color`, `controller`, `owner`, `zone`, `kind` (permanent / card / spell / ability / token / player), `name`, `manaValue` (with comparisons), `power`, `tapped`, `other` (not the source), `not`, `anyOf`, `allOf`, `with` (has a keyword or counter), `self`.

### Targets

```yaml
targets:
  - id: t                       # bound as $t
    select: { type: creature }
    count: 1                    # or { min: 0, max: 1 } for "up to one"
```

Targets are chosen while casting (601.2c) and rechecked on resolution (608.2b). If every target is illegal the spell or ability does nothing, unless the ability says `resolvesWithoutTargets: true` (Gilded Drake's text says so).

### Effects

An `effect` is a list of steps done in order. Core steps in v1:

| Group | Steps |
| --- | --- |
| Cards | `draw`, `discard`, `mill`, `reveal`, `look`, `search` (library, with filter; can fail to find, 701.23), `shuffle`, `scry`, `surveil`, `putOnTop`, `putOnBottom` (with `random: true`) |
| Moving | `move` (any zone to any zone, with `tapped`, `faceDown`, `underControlOf`, `attachTo`), `destroy` (`noRegenerate: true` for "can't be regenerated", 701.19c), `exile`, `sacrifice`, `bounce` (to owner's hand), `returnToBattlefield` |
| Making | `createToken` (definition + count), `copy` (a spell or permanent), `createEmblem` |
| Numbers | `gainLife`, `loseLife`, `dealDamage`, `addCounters`, `removeCounters`, `addMana`, `payLife` |
| State | `tap`, `untap`, `attach`, `phaseOut`, `exchangeControl`, `gainControl`, `transform`, `turnFaceUp` |
| Lasting | `continuous` (a layer effect with a duration), `ruleEffect` (a rule change with a duration), `grantPermission`, `addReplacement` (a shield: "the next time...") |
| Delayed | `delayed` (a delayed triggered ability: `when` + `effect`, 603.7) |
| Game | `winGame`, `loseGame`, `extraTurn`, `skipStep` |
| Choices | `may` (the controller or a named player chooses yes/no), `unless` (a named player may pay a cost to stop it), `choose` (objects, a mode, a number, an opponent, a color, a card type), `splitPiles` + `choosePile`, `vote` |
| Control flow | `if` / `else` (conditions), `forEach` (over a selector or a list), `repeat` (a number of times) |

Each step can bind its result: `{ exile: $t, as: exiled }` makes `$exiled` the list of objects that actually moved (their new ids), which later steps and delayed triggers can use.

### Expressions (numbers and values)

```yaml
3
{ count: { type: [artifact, enchantment], controller: opponent } }   # Dockside
{ devotion: blue }                                                     # Thassa's Oracle
{ x: true }                                                            # the X paid
{ power: $t, lki: true }                                               # Swords: last known power
{ manaValue: self }
{ add: [ ..., ... ] }, { times: [ ..., 2 ] }, { min: [...] }
{ librarySize: you }
{ totalPower: { type: creature, controller: you } }                   # Ghalta
{ greatestPower: { type: creature, controller: you } }                # The Great Henge
```

Expressions are worked out **when the step runs**, unless the text locks them earlier (an X chosen while casting is fixed then).

### Conditions

`{ compare: [expr, ">=", expr] }`, `{ exists: selector }`, `{ zoneOf: $t, is: battlefield }`, `{ castWith: overload }` (what was chosen while casting), `{ isTurnOf: you }`, `{ paid: false }` (after an `unless`), `{ and/or/not: [...] }`.

### Event patterns (for triggers and replacements)

```yaml
{ event: zoneChange, from: battlefield, to: graveyard, object: { type: creature } }   # dies
{ event: enters, object: self }                                                        # ETB
{ event: cast, by: opponent }
{ event: draw, player: opponent }
{ event: discard, player: you }
{ event: beginStep, step: end, turnOf: you, next: true }
{ event: attacks, object: { controller: you } }
{ event: createTokens, controller: you }        # for replacements like Doubling Season
{ event: putCounters, on: { controller: you, kind: permanent } }
{ event: lifeChange, player: you }
```

A trigger can bind what it saw: `as: { player: p, object: o }` makes `$p` and `$o` available in its effect, with LKI for objects that already moved.

### Continuous effects

```yaml
continuous:
  layer: 4                 # 1, 2, 3, 4, 5, 6, 7a, 7b, 7c, 7d
  affects: { type: land, not: { supertype: basic } }
  lockSet: false           # static abilities: false (re-check each time). Resolved spells: true (611.2c), the default for effect steps
  do: { setLandSubtypes: [Mountain] }    # or addTypes, removeAllAbilities, setBasePT, modifyPT, gainAbility, setController, copyOf...
  duration: whileSource     # whileSource (static), endOfTurn, untilYourNextTurn, untilLeaves: $x, forever
```

The engine, not the script, decides the order effects apply in (timestamps and 613.8 dependency). Scripts only say what an effect does and which layer it's in. The schema checks that each `do` matches its layer (no `setBasePT` in layer 4).

### Permissions and rule effects

```yaml
permission: { castFrom: { zone: library, position: top }, who: you, also: [playLands] }   # Bolas's Citadel
permission: { lookAt: { zone: library, position: top }, who: you, anyTime: true }        # also changes the seat view
permission: { castFrom: { zone: graveyard }, perTurn: { onePerPermanentType: true }, playLand: 1, duringTurnOf: you }  # Muldrotha
ruleEffect: { skipStep: draw, player: you }                                               # Necropotence
ruleEffect: { doesntUntap: self }                                                         # Basalt Monolith (also cantAttack, cantBlock, cantAttackOrBlock)
ruleEffect: { cantBlock: { select: { type: creature, power: { "<": { power: self } } } }, blocking: { select: { type: creature, controller: you } } }  # Champion of Lambholt
ruleEffect: { cantBeBlocked: $t, duration: endOfTurn }                                    # Rogue's Passage
ruleEffect: { noMaxHandSize: you }                                                        # Reliquary Tower
ruleEffect: { lifeCantChange: you }                                                      # Teferi's Protection
ruleEffect: { triggerAgain: { when: { event: enters, object: { type: [artifact, creature] } }, controller: you } }  # Panharmonicon
alternativeCost: { payLife: { manaValue: spell } }                                       # Bolas's Citadel's cast
costReduction: { select: { color: red }, amount: 1 }                                     # Ruby Medallion ("spells you cast"; player: opponents for the other side)
```

Permissions are what the priority decision reads to offer "cast from top of library" and so on. A `perTurn` permission keeps its usage in `turnMemory`, tied to the source object's id (so a Muldrotha that leaves and returns is a new object with fresh uses).

## v1 as built (PR 2, Nov 28, 2026)

- **Code:** `src/lib/engine/lang/` (`blocks.ts` the block and keyword table, `validate.ts` the schema check, `eval.ts` selectors and numbers, `run.ts` the block runtime, `abilities.ts` costs and keyword expansions, `tokens.ts`, `scenario.ts` the card test runner) and `src/lib/engine/play.ts` (casting and activating: modes, kicker, X, targets, divide, cost choices, payment, rollback).
- **Blocks:** 60 in the table. The 41 core blocks run now (one more than the plan's 40). The other 19 pass the schema check and say when they run (PR 3, 4a, 4b, 4c, later); a card that reaches one gets a `notYet` event instead of a wrong result.
- **What runs now:** one-shot effects (spells, activated abilities, mana abilities), casting from hand, graveyard (flashback) and exile (Adventures), alternative and additional costs (overload, kicker, convoke, affinity, crew, equip, cycling), targets rechecked on resolution (608.2b), Auras attaching on resolution, extra turns, and new state checks 704.5d, h, m, n, q. Hexproof and protection count only on the battlefield (113.6).
- **What waits:** nothing from Phase 1's plan since PR 4c. Still `later`: `phaseOut`, `turnFaceUp`, `vote`, `repeat`.
- **Triggered abilities (PR 4a, Nov 28, 2026):** `triggers.ts` matches each event against every triggered ability (battlefield abilities look back in time for leaves-the-battlefield events, 603.10a; other zones only when the pattern names that zone), `trigger-stack.ts` puts waiting ones on the stack in APNAP order and asks a player with two or more for their order (603.3b). Intervening if checked at trigger time and on resolution (603.4), `optional` wraps the effect in a may (603.5), modes and targets chosen as it goes on the stack with no cancel, removed when it has no legal target (603.3d). A pattern whose `as` binds `count` triggers once per batch (603.2c). Now running: ward (a `becomesTarget` trigger), landfall, cascade, storm (the trigger runs; the copy waits for 4c), `delayed` (603.7, triggers once) and `link` / `{linked: name}` (607). Card tests: 135, 129 run and pass, 6 pending.
- **Replacement and prevention effects (PR 4b, Nov 28, 2026):** `replace.ts` runs every event that can be replaced (moves, destroy, draw, damage, life gain, counters, tokens) through one function, `replaceEvent`. It gathers the effects that apply: printed `replacement` abilities (on the battlefield unless `zone` says otherwise, plus a card's own self-patterns), the entering object's own "as this enters" abilities read as it will be on the battlefield (614.12), shields made by resolving spells (`addReplacement`, `regenerate`; with `uses`, `shield` and a duration) and 903.9b. Self-replacement effects (`self: true`) go first (614.15, 616.1a); then the affected player (the player, or the object's controller, or its owner for a card not on the battlefield) picks one when two or more different ones apply (616.1, decision `orderReplacements` with `replacements: [{ name, source }]`), and the rest are checked again against the changed event (616.1f, 616.2). Each effect applies once per event (614.5). A replacement's `with` is a list of steps, or an object of the new replace blocks: `enterTapped`, `enterWithCounters`, `multiplyCount`, `addCount`, `prevent` (binds `$prevented`, 615.5), `moveTo`, `instead`. A question in the middle of an action (which replacement, the 903.9b yes or no) is asked by replaying the action from the state before it with the answers so far, so the engine stays a pure function. 903.9b is now a question each time (yes by default) instead of a standing setting. Core blocks: 50. Cards: 54 (Doubling Season, Hardened Scales, Rest in Peace, Furnace of Rath, Drudge Skeletons, Laboratory Maniac, Fog and Kalonian Hydra added); 154 tests, 149 run and pass, 5 pending on 4c. Worked examples: `replace.test.ts` (28 from rules 614-616, plus both orders of Doubling Season and Hardened Scales: 9 and 10 counters). Waiting for 4c: copy effects as an object enters (Clone, 614.1c's "as a copy of") and replacements that depend on layers.
- **Continuous effects and the layer system (PR 4c, Nov 29, 2026):** `layers.ts` works out every object's characteristics in the 613 order: copy (1), control (2), text (3), type (4), color (5), abilities (6), then P/T in 7a (CDAs), 7b (setting), 7c (counters and modifying), 7d (switching). Characteristic-defining abilities go first in each layer (613.3); the rest go in timestamp order (613.7) unless one depends on another, which the engine finds by trial: apply the other effect to a copy and see whether this one's existence, objects or values change (613.8a, re-checked after each, 613.8c; a loop falls back to timestamps). An effect that started applying keeps going in its later layers to the same objects even if its ability is gone by then (613.6, Humility and Opalescence). `chars(state, id)` computes the whole table once per state on first read and keeps it in a `WeakMap`; states with no static effect, CDA or resolved effect skip it. Abilities are now instances (`AbilityInstance`: ability, the card it came from, face, index, key), so a granted ability can be activated or trigger like a printed one. New `do` actions: `setTypes`, `addSupertypes`, `removeSupertypes`, `removeSubtypes`, `allCreatureTypes`, `allLandTypes`, `setCreatureTypes`; `setLandSubtypes` removes the land's rules-text abilities (305.7) and basic land types give their mana abilities (305.6); `$each` in `setBasePT` / `modifyPT` is the object being changed (Opalescence). Resolved effects live in `state.effects` (`effects.ts`): numbers, players and copied values are fixed when they're made (611.2c, 611.2d, 707.2), `duration` is `endOfTurn` (514.2), `untilYourNextTurn`, `whileSource` or `{ untilLeaves: $x }` (611.2b). Now running: `continuous`, `gainControl`, `exchangeControl` (701.12a, all or nothing), `copy` (a spell or ability on the stack with its choices, 707.10, which ceases to exist off the stack; a permanent becomes a token copy), `createEmblem` (114, its abilities work from the command zone), `ruleEffect` (613.11; `cantCastSpells` is read by casting), `skipStep` (614.10), static abilities and CDAs. "Enters as a copy" goes with the move (`opts.effects`, 614.1c). A control change makes the permanent new to its controller (302.6) and removes it from combat (506.4). Player keywords (613.10) are worked out per seat. 104.4b: the third time the same position (stack, battlefield, life totals and zone sizes, with ids left out) comes up with nothing but passes in between, the game is a draw; the old loop guards draw the game too instead of throwing. 800.4a in full: owned objects leave, effects giving the leaver control end (stolen creatures go back), their copies and abilities on the stack cease to exist, anything still theirs is exiled; their "until your next turn" effects end as that turn would have begun (800.4m). Cards: 77 (23 added), 202 tests, all run and pass, nothing pending. Worked examples and puzzles: `layers.test.ts` (rule 613's printed examples, dependency, lock-in, the cache, a mandatory loop) and the card tests (Humility with Opalescence both ways, Blood Moon with Urborg both ways, Giant Growth under Humility, Omo's everything counter with Nightmare and Blood Moon, Gray Ogre, Honor of the Pure and Turn to Frog, Twisted Image, Mycosynth Lattice with March of the Machines, Nightmare with Urborg, Clone copying a pumped creature).
- **Restrictions, hand size, shroud, Phyrexian mana and creature types (engine 0.8.0, Nov 29, 2026):** rule changes in `ruleEffect` (a static ability's effect, or the `ruleEffect` block for "this turn"), read by `restrictions.ts`: `doesntUntap: <objects>` (502.3, the untap step skips them), `cantAttack`, `cantBlock`, `cantAttackOrBlock` (508.1c, 509.1b: they're never offered), `cantBlock` with `blocking: <objects>` for "X can't block Y" (Champion of Lambholt), `cantBeBlocked: <objects>` (509.1b) and `noMaxHandSize: you | opponents | each` (402.2, the cleanup discard skips that player). In a static ability the objects are found again each time (Whispersilk Cloak's `{ attachedTo: self }`); from a resolving spell or ability they are fixed as it resolves (611.2c: Rogue's Passage's target keeps the effect, and a new object after a zone change doesn't). `shroud` is a keyword (702.18a; Lightning Greaves already granted it, and it now stops targeting). Phyrexian symbols `{W/P}` and `{W/U/P}` are mana symbols (107.4f): the cost is paid with mana where it can be, and auto-pay pays 2 life for a symbol only when the mana runs out (fewest symbols with life first; never more life than the player has, 119.4); the answer `{ pay: "auto" | "pool", life: N }` pays N of them with life on purpose. `choose: { creatureType: true, as: t }` asks for a creature type (205.3m, decision `chooseCreatureType`, answer `{ creatureType: "Elf" }`, any letter case, checked against the rule's list in `creature-types.ts`; the default is the type most common among the player's creature cards). Asked in an "as this enters" replacement (614.12) it rides on the move, so the new permanent has it; asked while resolving it stays on the source. The source remembers it (`GameObject.chosen`, 607.2d) and the selector `chosenType: true` matches objects of that type ("creatures you control of the chosen type", "creature spells of the chosen type"). Scenario setups take `{ card, chosenType: "Bear" }`, and `{ mana: "Island" }` taps an untapped Island first. Unit tests: `blocks-080.test.ts`. 19 manual cards became scripts (Access Tunnel, Rogue's Passage, Basalt Monolith, Mana Vault, Carrion Feeder, Champion of Lambholt, Whispersilk Cloak, Decanter of Endless Water, Reliquary Tower, Thought Vessel, Gitaxian Probe, Mental Misstep, Mondrak, Banner of Kinship, Patchwork Banner, Herald's Horn, Kindred Discovery, Urza's Incubator, Vanquisher's Banner).
- **Counts, commanders, conditions and more (engine 0.9.0, Nov 29, 2026):** unit tests in `blocks-090.test.ts`.
  - *Mana from a count (106.1b):* a mana ability's `add` takes `{ oneOf: ["G"], amount: <number> }` or `{ anyColor: <number> }` (Gaea's Cradle, Cabal Coffers, Gyre Sage). An amount of 0 still activates and adds nothing. `oneOf` may list `"chosen"` for the source's chosen color.
  - *Commanders (903.3, 903.4):* the selector field `commander: true` matches a commander, and `add: { commanderColors: true, amount? }` adds a color of your commanders' color identity (Arcane Signet, Command Tower). With no commander there is nothing to add, so it can't be activated (903.4f). The number `{ commanderColors: <player> }` counts those colors (War Room). `colorIdentity(def)` in `eval.ts` reads mana symbols in costs and rules text, leaving out reminder text, plus the face colors. Scenario setups take `command: [...]` and `{ card, commander: true }`. `devotion` also takes a list of colors and counts each symbol once (700.5a, Xenagos).
  - *Static `if` (604, 611.3a):* a static ability with `if: <condition>` applies only while the condition holds; it is checked each time characteristics are worked out (Serra Ascendant, the Theros gods, Puresteel Paladin). Cost reductions, permissions and rule changes follow the same `if`. A `payLife` cost may be a number expression.
  - *Proliferate (701.34):* `{ proliferate: {} }` lets the controller choose any permanents with counters (decision `chooseObjects`, purpose `choose`) and gives each one more of every kind it has. Opponents who already have poison counters always get one more (a simplification).
  - *Searches (701.23):* `search.player` is whose library it is, and that player searches and decides, unless `searcher` names someone else (Path to Exile: the exiled creature's controller searches). The pattern `{ event: "searched", player }` triggers when a player searches (Archivist of Oghma).
  - *Extra land drops (305.2a):* `ruleEffect: { additionalLands: N }` in a static ability (Exploration, Azusa) or with `duration: "endOfTurn"` from a spell (Explore).
  - *Each player sacrifices at once (701.21a):* `sacrifice: { players: each | opponents | others, select, count, none? }`. Players choose in APNAP order, then everything chosen leaves together, so one leaves-the-battlefield trigger sees it all. `none` binds the players who had nothing to sacrifice (Plaguecrafter's discard).
  - *A chosen color (607.2d):* `choose: { color: true, except?, as }` remembers the color on the source. In an "as this enters" replacement it rides on the move, like a creature type (Thriving lands, Heraldic Banner). The selector field `chosenColor: true`, mana `oneOf: [..., "chosen"]` and protection `from: "$c"` read it (Mother of Runes).
  - *Once each turn (603.2h):* a triggered ability with `limit: "oncePerTurn"` triggers only the first time each turn (Morbid Opportunist, Tataru Taru). An intervening `if` that fails doesn't use it up.
  - *Tapped for mana (106.12a, 605.4a):* `{ event: "tapForMana", object, mana? }` triggers when a permanent is tapped for mana with a {T} ability. It runs at once as a triggered mana ability, with no stack and no questions. `mana: "C"` requires that type among what it made (Forsaken Monument). Binding `object` lets the effect add mana for `{ controllerOf: "$land" }` (Wild Growth, Utopia Sprawl).
  - *`unless` with sacrifice or discard (118.12):* the payer chooses what to sacrifice or discard after any mana and life. If a cost with no mana in it can't be paid, nothing is asked (118.3), as with The Gitrog Monster with no land.
  - *`choose` with both `from` and `select`* offers only the cards among `from` that match `select` ("a creature card from among them": Growing Rites of Itlimoc, Loot).
  - 73 manual cards became scripts, and 42 manual records lost the names these blocks cover.
- **Other zones, flash, free casts, combat selectors, extra combats and new targets (engine 0.10.0, Nov 29, 2026):** unit tests in `blocks-0100.test.ts`.
  - *Permissions (601.3, 305.1, 116.2a):* a static `permission: { from, what?, select?, turn?, limit?, free? }` lets its controller cast or play cards they own from `from` (graveyard, exile, library (top card only, 401.2), hand). `what` is `cards` (default), `spells` or `lands` (Crucible of Worlds). `select` narrows it; `kind: permanent` there means a permanent card. `turn: yours` (Muldrotha), `limit: oncePerTurn` or `eachPermanentType` (one use of each permanent type a turn, kept in `turnMemory` by the source's id). `free: true` lets the card be cast without paying its mana cost (118.9, Omniscience): the cast move is `{ cast, via: "free" }`, and casting normally still works. Code: `permissions.ts`, read by casting and land plays; the old `castFrom` spelling still works.
  - *`grantPermission: { objects, what?, free?, player?, duration? }` (611.2c):* "you may play those cards this turn". It is fixed to the objects found as it resolves, so a card that changes zone loses it (400.7). Durations: `endOfTurn` (default), `untilEndOfYourNextTurn`, `untilYourNextTurn`, `forever`. Jeska's Will, Bonehoard Dracosaur, Expressive Iteration, Chandra, Atsushi, Emry and Professional Face-Breaker use it.
  - *As though it had flash (702.8a, 601.3e):* `ruleEffect: { flash: true | <selector> }` in a static ability (Vedalken Orrery; Shimmer Myr's `{ type: artifact }`) or from a spell with `duration: endOfTurn` (Borne Upon a Wind, Alchemist's Refuge). Only its controller gets it.
  - *`castSpell: { objects? | from?, select?, free?, optional?, count?, player?, as }` (608.2g):* cast a spell while another resolves (Electrodominance, Etali-style free casts, Chandra's "you may cast that card"). The player picks one card at a time (decision `chooseObjects`, purpose `cast`, none allowed unless `optional: false`); `count: "any"` keeps offering the rest. A cast that is cancelled or can't be paid counts as not cast. `as` binds whether one was cast.
  - *Attacking and blocking selectors (508.1, 509.1g, 509.1h):* `attacking: true | false | <player relation>` (whom it attacks: the player, or a planeswalker's controller), `blocking`, `blocked`, `unblocked` (only once blockers are declared). The condition `firstCombatPhase: true` reads the turn's combat count (Karlach, Genji Glove).
  - *Mixed bundles (106.1):* mana `add: { combination: [letters] | "any", amount }` adds that many mana in any mix of those colors. Each mix is its own mana action (`{ mana, bundle: "{R}{G}" }` in scenarios, up to 500 mixes), and while resolving it asks for one color per mana (filter lands, Culling Ritual, Cascading Cataracts).
  - *Mana abilities that cost life or a sacrifice (605.1a, 118.3):* `payLife` parts are paid as the ability is activated (never more than the player's life); a `sacrifice` part with `select` asks which permanent (decision `chooseObjects`, purpose `sacrifice`, answered before the mana is added) and refuses when there are too few. A mana ability without a `tap` part doesn't tap its source (Ashnod's Altar, Phyrexian Tower, Krark-Clan Ironworks, Gilded Goose).
  - *X in enters-with counters (107.3m):* `enterWithCounters: { amount: { x: true } }` reads the X the spell was cast with (Walking Ballista, Hangarback Walker). `counters` on a bound object reads its last known counters after it left (Hangarback's Thopters).
  - *Triggers an additional time (603.2d):* `ruleEffect: { triggerAgain: true | { when?, source? } }`. Only abilities of permanents its controller controls; `when` is the event that must have caused the trigger, `source` what the ability's source must be. Effects are read as the event happened, so a Teysa dying with the creature still counts (603.10a). Panharmonicon, Teysa, Isshin, Ancient Greenwarden, Annie Joins Up, Cloud, Delney, Echoes of Eternity.
  - *Additional combat phases (500.8):* `additionalCombat: { main? }` adds a combat phase (and a main phase with `main: true`) right after the phase in progress; the newest one comes first. 508.8 still skips blockers and damage when nobody attacks. Aggravated Assault, Karlach, Aurelia, Genji Glove.
  - *A modal trigger with no mode (603.3c):* answering a trigger's `chooseModes` with no modes removes it from the stack.
  - *New targets (115.7, 707.10c):* `chooseNewTargets: { object, change?, to?, single?, player? }`. Without `change` the player may keep or change each target (a copy's "you may choose new targets", Deflecting Swat). `change: true` must change it if another legal target exists (115.7a, Imp's Mischief). `to: self` makes that object the new target if it is legal, with no question (115.7c, Spellskite, Hydroelectric Specimen). `single: true` does nothing unless it has exactly one target. The number of targets never changes. The selector field `targetCount` (115.9a, "a spell with a single target") counts a stack object's chosen targets. `copy` takes `controller` for a copy another player controls (Chain of Vapor).
  - *Reflexive triggers (603.12):* `reflexive: { if?, targets?, effect }` triggers when the step runs if `if` holds ("When you do, ..."); its targets are chosen as it goes on the stack (the sac lands, Brokers Hideout).
  - 86 manual cards became scripts, and 64 manual records lost the names these blocks cover.
- **Sacrifice, restricted mana, X costs, copies with changes, turn counts, attack requirements and attacking tokens (engine 0.11.0, Nov 30, 2026):** unit tests in `blocks-0110.test.ts`.
  - *Sacrificed (701.21a):* `{ event: "sacrificed", player?, object? }` triggers when a permanent is sacrificed (costs, effects, mana abilities). The object is read as it last was on the battlefield; it binds `object` and `player` (Mayhem Devil, Korvold, Juri). Every sacrifice goes through `sacrificeObject` in `replace.ts`.
  - *Mana with a spending restriction (106.6):* a mana ability's `spend: { spells?: <selector>, abilities?: <selector>, uncounterable?: true }`. That mana goes to the player's `restrictedMana` list, one entry per mana, and pays only for a spell that matches `spells` or an activated ability whose source matches `abilities` (never a trigger, never an unless cost). "The chosen creature type" and "the chosen color" are written in as the mana is made (607.2d). Restricted mana is spent first; it empties with the pool (106.4). `uncounterable: true` makes the spell it pays for impossible to counter (Cavern of Souls). Code: `spend.ts`.
  - *X in activated costs (107.3, 606.4):* `{X}` in an activated ability's mana cost, a cost part `count: { x: true }`, or loyalty `"-X"` asks X before paying (`chooseX`); `-X` is capped at the loyalty and removes X counters. `{ x: true }` reads it while resolving.
  - *Copies with exceptions (707.9):* `copy: { object, except?, tapped?, attacking? }` and `copyOf: { of, except }` in a continuous effect ("enters as a copy, except ..."). `except` takes `name`, `legendary` (true / false), `addTypes`, `addSubtypes`, `creatureTypes` (set), `colors`, `power`, `toughness` and `abilities` (added abilities, as script abilities or keywords); numbers are fixed as the copy is made. A source that already left is copied as it last existed (608.2h), and a card in a graveyard or exile can be copied.
  - *Mana spent (601.2h):* the number `manaSpent: <spell>` or `{ of, color?, colors: true }` (converge: how many colors were spent). Numbers `halfUp` and `halfDown` round a half up or down (107.1a).
  - *Conditions over players:* `anyPlayer` / `eachPlayer: { players?, as, if }` (default players: opponents) bind each player in turn (Land Tax, Knight of the White Orchid). `samePlayer: [a, b]` compares two player references; `"defending"` is the player this creature attacks.
  - *This turn (121.2, 601.2i):* `nth: N` on a draw or cast pattern ("whenever you draw your second card each turn", "casts their second spell each turn"). Numbers `cardsDrawn: <player>` and `castThisTurn: { by?, types?, notTypes?, colors?, before?, sum? }` (by defaults to you, `"anyone"` for everyone; `before: "$spell"` counts only spells cast before it, Thousand-Year Storm; `sum: "manaValue"` totals mana values). Each spell is recorded with its types, colors and mana value as it became cast.
  - *Attack requirements (508.1d, 701.15):* `ruleEffect: { mustAttack: <objects> }` ("attacks each combat if able"; static or with a duration) and `goad: <objects>` (until your next turn; a goaded creature must attack a player other than the goader when it can, 701.15b). `ruleEffect: { goaded: <objects> }` is the same as a lasting effect (Kardur, Shiny Impetus). A declaration that leaves one out is refused, and the default declaration obeys them. Attack costs don't exist yet, so every requirement can be obeyed.
  - *Costs (701.26a, 118.3):* cost part `tapUntapped: { select, count? }` taps untapped permanents you control (summoning sick ones too), in activated abilities, mana abilities (Springleaf Drum) and alternative costs (Sephara). With `{T}` in the same cost the source itself isn't one of them. Too few rolls the activation back. `exile: { select: { zone: "hand", ... } }` exiles cards from your hand (Force of Will).
  - *Entering attacking (508.4):* `createToken` and `copy` take `attacking: true` (attacking what the source attacks, else the first opponent), a `$player` or an `$attacker` to follow. They never "attacked": no attack triggers or requirements. Keyword `myriad` (702.116) is built on it, with one yes/no per other opponent and an exile at end of combat.
  - 83 manual cards became scripts, and 49 manual records lost the names these blocks cover.
- **Phasing, Sagas, Classes, station, spree, improvise and what a cost used (engine 0.12.0, Nov 30, 2026):** unit tests in `blocks-0120.test.ts`.
  - *Phasing (702.26):* `phaseOut: <objects>` (also `select`). Phased-out permanents move from `zones.battlefield` to `zones.phased` (same object id, 702.26d), so every "each permanent", state-based action, combat and static ability looks past them, and selectors refuse them (702.26b). Auras and Equipment attached phase out indirectly with them (702.26g-h) and come back with them. They phase in during their controller's next untap step before untapping (702.26a, `phaseInFor` in `phasing.ts`); views show them with `phasedOut`.
  - *Sagas (715):* a chapter ability is a triggered ability `when: { event: "chapter", chapter: N | [N, ...] }`; it triggers when lore counters bring the count from below N to N or more (715.2b; counters events carry `total`). A Saga with chapter abilities enters with a lore counter (715.3a), gets one as its controller's precombat main phase begins (715.3c), and is sacrificed once it has as many as its final chapter and no chapter ability of it is waiting or on the stack (715.4, `saga.ts`). Read ahead isn't supported.
  - *Classes (717):* keyword `classLevel: { to: N, cost }` is the level bar (activate only at level N-1, as a sorcery, 717.2a); the level is `GameObject.classLevel` (a designation, not copied, missing = 1, 717.2b). Any ability with `level: N` exists only at level N or more. Trigger `{ event: "levelUp", level: N }`.
  - *Station (702.184, 722):* keyword `station` (tap another untapped creature you control: charge counters equal to its power, as a sorcery). Any ability with `station: N` exists only with N or more charge counters (722.2a).
  - *Spree (702.172):* a mode's `cost` is added when that mode is chosen (also when cast without paying the mana cost).
  - *Improvise (702.126):* keyword; each untapped artifact without a mana ability can be tapped to pay {1}.
  - *What the costs used (118.3, 608.2h):* spells, activated and loyalty abilities bind `$paidTapped`, `$paidSacrificed`, `$paidDiscarded` and `$paidExiled` (old object ids, read as they last were): "the sacrificed creature's power" is `{ power: "$paidSacrificed" }`.
  - Also: `discard` takes `objects` (discard those) and `select` (choose among matching cards, Thirst for Knowledge); `returnToBattlefield: { transformed: true }` (712.11a); number `totalManaValue`; selector `with: { counter: "any" }`; a replacement's damage pattern `combat: false` matches noncombat damage, and its `to` can be a full selector for players ("an opponent or a permanent an opponent controls").
  - 36 manual cards became scripts (1450 of 2000 pass), and 9 manual records lost the names these blocks cover or got a narrower one.
  - Not done yet from the list: looking at the top card any time, activated ability and tap restrictions, attack tax, "can't be countered" for other spells, return with a type change, warp, and the smaller items.
- **Top card, attack taxes, can't-activate, split second, evoke, warp, player hexproof and more (engine 0.13.0, Nov 30, 2026):** unit tests in `blocks-0130.test.ts`.
  - *Look at the top card any time (401.5):* rule effect `lookAtTop: "you"`. After every step, while nothing is being cast or activated, the rule's controller knows the top card of their library (`noteKnowledge` in `views.ts`), so their view shows it and nobody else's does. Pairs with a library permission for Mystic Forge, Elven Chorus and Crystal Skull.
  - *Attack taxes (508.1g):* rule effect `attackTax: { cost: "{2}", planeswalkers?: true }` (`amount` adds generic per attacker). Each creature attacking the rule's controller (or their planeswalker with `planeswalkers`) adds the cost. The engine pays it right away on declaration (pool, then auto-pay; each Phyrexian symbol with mana if it can, else 2 life); a declaration it can't pay is refused, and a creature whose every target is taxed is excused from attack requirements. There is no separate payment question yet.
  - *Can't activate (602.5):* rule effect `cantActivate: <objects or { select }>`, mana abilities included (Grand Abolisher, Koma's tap mode).
  - *Split second (702.61):* keyword; while such a spell is on the stack nobody can cast spells or activate non-mana abilities. Mana abilities and special actions still work.
  - *Modes on activated abilities (700.2):* `activated` takes `modes` like a spell (then `effect` may be left out).
  - *Evoke (702.74):* keyword `evoke` with `cost`; cast with `via: "evoke"`. It brings its own enters trigger "sacrifice it" with the intervening if `castWith: "evoke"`. An enters trigger now reads the permanent's own X and `castWith` (`triggerSourceCast` in `play.ts`), so "if it was kicked" and "X counters" on an enters trigger work.
  - *Warp (702.185):* keyword `warp` with `cost`, from the hand only (`via: "warp"`). On resolution a delayed trigger exiles it at the next end step; its owner may cast it from exile on a later turn (a permission with `afterTurn`).
  - *Can't be countered by a rule (101.2):* rule effect `cantBeCountered: <selector>` ("green spells you control"), read from the rule's controller; a spell's own text stays `cantBeCountered: true`.
  - *Card types among cards (205.2a):* number `cardTypes: <selector>` (Dragon's Rage Channeler, Nighthawk Scavenger).
  - *Cast or copy (707.10):* `orCopy: true` on a cast pattern also matches a spell being copied (Archmage Emeritus, Veyran).
  - *Return changed (614.1c):* `returnToBattlefield: { becomes: { ...continuous do } }` returns it with that change (the Enduring cycle: an enchantment, not a creature).
  - *Player hexproof (613.10, 702.11d):* a static `continuous: { player: "you", do: { gainAbility: [{ keyword: "hexproof" }] } }` now stops opponents' targets; shroud and protection on a player stop all or matching targets. Protection doesn't prevent damage to a player yet (702.16e).
  - *"Whenever you attack" needs no new block:* an `attacks` pattern over your creatures with `as: { count: "n" }` triggers once per declaration (603.2c), with an `if` on `$n` for "two or more" (Adeline, Anim Pakal).
  - 48 manual cards became scripts (1498 of 2000 pass), and 22 manual records lost the names these blocks cover or got a narrower one.
  - Known gaps: a token entering "tapped and attacking" with no named target attacks what its source attacks, else the first opponent, with no choice (508.4); attack taxes are auto-paid with no question; a cost that asks for one object choice only (Jarad), improvise against artifacts with mana abilities, "put them on the bottom in any order", hexproof from a color, and "whenever you attack a player" once per player are still missing.
- **Turn memory, landwalk, dice, X/X tokens, ascend, leylines, becomes-tapped and more (engine 0.14.0, Nov 30, 2026):** unit tests in `blocks-0140.test.ts`.
  - *Turn memory (`turn-memory.ts`):* every event the trigger flush reads also updates `turnMemory` (reset each turn): life gained and lost (119.3), damage dealt to each player (120.3), creatures that died with their controller and whether they were tokens (700.4, from last known information), tokens created (111.1), each player's attackers (508.1) and what entered the battlefield. Numbers `lifeGained`, `lifeLost`, `damageTaken`, `tokensCreated`, `attackersThisTurn` (each takes one player), `creaturesDied` (`true`, a player, or `{ controller?, tokens? }`); condition `attacked: <player>` (raid, Alesha, Chart a Course); selector fields `attackedThisTurn` and `enteredThisTurn` (Relentless Assault, Oran-Rief, Renewed Solidarity).
  - *Greatest mana value:* number `greatestManaValue: <selector>` (Flare of Malice, Soul Shatter, Padeem).
  - *Untap during each other player's untap step (502.3):* rule effect `untapDuringOthers: <objects>` (Seedborn Muse, Unwinding Clock); a "doesn't untap" rule still wins.
  - *Landwalk (702.14):* keyword `landwalk` with `of: <selector>` for the land ("islandwalk" is `{ subtype: "Island" }`, "nonbasic landwalk" `{ not: { supertype: "basic" } }`).
  - *Rolling a die (706):* block `rollDie: { sides, player?, as }` (shorthand: the sides) binds the natural result from the game's seeded random numbers and logs `dieRolled` (the Ancient dragons).
  - *X/X tokens (111.3):* a token's `pt` may hold number expressions, worked out once as the token is created (Ghalta and Mavren, Chasm Skulker's Squids). Only expressions without `$` variables: a script-level token has no scope.
  - *Ascend (702.131):* keyword `ascend`; the state checks give its controller the city's blessing once they control ten or more permanents (`PlayerState.cityBlessing`, event `cityBlessing`), and condition `cityBlessing: <player>` reads it (Tendershoot Dryad, Twilight Prophet, Wayward Swordtooth, Ocelot Pride).
  - *"When you cycle this card" (702.29c):* event pattern `cycled` (`object`, `player`, binds `x` for the X paid), on a triggered ability with `zone: "graveyard"` since the card is there by then (Decree of Pain, Shark Typhoon).
  - *Begin the game on the battlefield (103.6a):* keyword `beginOnBattlefield`. Once every hand is kept, the starting player and then each other player in turn order get a `chooseObjects` decision with `purpose: "openingHand"` (0 to all such cards, hidden from others) and the chosen cards go onto the battlefield (the leylines).
  - *Becomes tapped (701.26a):* event pattern `becomesTapped` (`object`), for any reason: a cost, mana, an effect or attacking (City of Brass, Magda, Legolas's Quick Reflexes).
  - *A source sacrificed as a cost still makes its own tokens:* `createToken` by id finds the script through the source's last known information (Idol of Oblivion).
  - 46 manual cards became scripts (1544 of 2000 pass), and the manual records that named these blocks now name only what is still missing.
  - Known gaps: the city's blessing is checked with the state checks, so it can wait for the next check; turn memory is fed from the event flush, so a manual change made with "Don't apply card effects" isn't noted; script-level tokens can't use `$` variables in `pt`; still missing from earlier: the attack-tax question, hexproof from a color, protection preventing damage to players (702.16e), "whenever you attack a player" once per player, a cost asking for more than one object choice (Jarad), improvise with artifacts that have mana abilities, "put them on the bottom in any order".
- **Keywords, poison, discover, reveal until, delayed triggers this turn, graveyard statics and more (engine 0.15.0, Nov 30, 2026):** unit tests in `blocks-0150.test.ts`.
  - *New keywords (54 in all):* `changeling` (702.73a, a characteristic-defining ability: every creature type, in every zone), evasion `fear` (702.36b), `intimidate` (702.13b), `shadow` (702.28b-c, both ways), `skulk` (702.118b), damage keywords `infect` (702.90b: -1/-1 counters on creatures, poison counters on players), `wither` (702.80b), `toxic` with `amount` (702.164c: poison on combat damage to a player), triggers `annihilator` with `amount` (702.86a), `exalted` (702.83a), `undying` (702.93a) and `persist` (702.79a), and `escape` with `cost` (702.138a: cast it from your graveyard; "escapes with" and "unless it escaped" read `castWith: "escape"`, also in an enters replacement's `with`). Keywords granted by a resolved continuous effect or written on a token count toward the keyword coverage check.
  - *Hexproof and protection (702.11d, 702.16):* `hexproof` takes `from` (colors); protection `from` also takes `colorless`, `multicolored` and a selector.
  - *Numbers and selectors:* counters `kind: "any"` (122.1), `greatestToughness`, manaValue `{ even: true }` / `{ odd: true }`, `sharesCreatureType: <objects>` and `sameName: <objects>` (never the object itself), `castThisTurn` by `opponents`.
  - *Costs (601.2f):* static `costIncrease: { select, amount, player?, notOnCastersTurn? }`, applied before reductions; `costReduction` takes `abilities` (activated abilities of matching sources) and `minOne`.
  - *Rule effects:* `cantCast: { players, select }` (Void Winnower), `sorceryTimingOnly: <players>` (Teferi, Time Raveler), `maxHandSize: { players, set?, add? }` (402.2, used by cleanup), `cantLose` / `cantWin` (104.3, Platinum Angel; losers are filtered before the state checks repeat), `additionalLandsFor: <players>` with `additionalLands`. A legendary sorcery needs a legendary creature or planeswalker (205.4d).
  - *Discover (701.57):* block `discover: { amount, player?, as }` (shorthand: the amount): exile until a nonland card with mana value N or less, a yes/no to cast it free, otherwise it goes to hand, the rest to the bottom in a random order; `as` binds the discovered card (nothing when none), read with last known information after it's cast (Hit the Mother Lode).
  - *Reveal until (701.20):* block `revealUntil: { select, count?, player?, exile?, as, rest }` binds the matching cards and the others for the steps that say where they go (Consuming Aberration).
  - *Delayed triggers this turn (603.7):* `delayed` takes `thisTurn: true` ("whenever a creature dies this turn"): it triggers every time until the turn ends. A delayed trigger's `when` is now checked as an event pattern, so its `as` binds names for its effect ("draw that many cards", Hunter's Insight). Trigger patterns accept a player variable (`to: "$p"`, Great Train Heist).
  - *New events:* `becomesUntapped` (701.26a), `attacks` with `alone: true` (506.5).
  - *Graveyard statics (113.6b):* a static ability with `zone: "graveyard"` works from its owner's graveyard, with `if` read from the owner's side (Anger, Brawn, Wonder).
  - *Counters in exile:* `moveTo` takes `counter` ("exile it with a void counter on it", Dauthi Voidwalker); counters can be put on cards in exile.
  - *Other:* condition `combatPhaseOf: <player>` (506.1), `counter` takes `to` (701.6, "exile it instead"), `choose` with `color` takes `orColorless`.
  - 79 manual cards became scripts (1623 of 2000 pass), and the manual records that named these blocks now name only what is still missing.
  - Known gaps: Abundance needs an optional replacement with a mode choice inside it; Open the Way's X limit; a "shares a card type" selector; "put them on the bottom in any order" is still random; still missing from earlier: the attack-tax question, protection preventing damage to players (702.16e), "whenever you attack a player" once per player, a cost asking for more than one object choice (Jarad), improvise with artifacts that have mana abilities.
- **Repeat, gift, offspring, delve, cost choices, token replacements, colors lands could make and turn limits (engine 0.16.0, Nov 30, 2026):** unit tests in `blocks-0160.test.ts`.
  - *Repeat (608.2c):* block `repeat: { do, times? | while? | until?, collect? }`. `times` is a number (X: Torment of Hailfire); `while` is checked after each pass ("you may repeat this process": Ad Nauseam, Cultivator Colossus, Delina); `until` stops once its condition holds (Tainted Pact). `collect: { name: variable }` gathers a variable's objects across passes (`$pact`, the cards exiled so far). A repeat with none of the three is refused; a hard limit of 200 passes guards against loops.
  - *New keywords (57 in all):* `gift` with `gift: "card" | "tappedFish" | "food" | ...` (702.174: a yes/no and an opponent while casting; the gift is given first on resolution, and `castWith: "gift"` reads whether it was promised, also in `if` before targets are chosen: Into the Flood Maw), `offspring` with `cost` (702.175: an optional additional cost asked like kicker, and an enters trigger that makes a 1/1 token copy), `delve` (702.66a: each graveyard card exiled while paying pays {1}; auto-pay uses them after untapped lands).
  - *A choice of additional costs (601.2b):* an ability `{ kind: "cost", choice: [cost, cost] }` asks which one as a `chooseModes` decision; an option that can't be paid (its mana included) isn't offered, and with one left it's taken without a question (Bitter Triumph, Demand Answers, Redirect Lightning). Tiered spells (702.183a) are one-mode `modes` whose options carry `cost` (Restoration Magic).
  - *Unless with a choice (118.12):* `unless` takes `payOptions: [cost, ...]` instead of `cost`; the player picks one they can pay or takes `then` (Torment of Hailfire, Tergrid's Lantern).
  - *Moves:* `move` and `returnToBattlefield` take `counters: { kind: n }` ("with a +1/+1 counter on it": Parting Gust, Luminous Broodmoth's flying counter).
  - *Tokens (111.10):* built-in `Food`, `Clue`, `Fish` (1/1 blue) and `Octopus` (8/8 blue). Replacement `createTokens` patterns take `token: { type?, subtype?, name? }` and count only matching tokens; `with` steps `addTokens: { token, count? }` ("those tokens plus a Food": Academy Manufactor, Chatterfang) and `swapToken: { token, only? }` ("create that many Treasures instead"); the `createTokens` trigger takes the same `token` filter.
  - *Mana (106.7):* `add: { landsCouldMake: "you" | "opponents", colorsOnly?, amount? }` (Fellwar Stone, Exotic Orchard, Reflecting Pool, Horizon of Progress), `add: { colorsAmong: <objects> }` (one mana of a color among them: Bloom Tender's choice) and `add: { eachColorAmong: <objects> }` (one of each: Bloom Tender, Faeburrow Elder); `landsCouldMake` skips lands already being asked, so two Reflecting Pools don't loop. Number `colorsAmong`. A mana activation naming a color the ability can't make is refused instead of quietly making another.
  - *Turn limits:* triggered `modes` take `notThisTurn: true` ("choose one that hasn't been chosen this turn", Gala Greeters; with no free mode left the trigger does nothing, 603.3c); `may` takes `onceEachTurn: true` ("do this only once each turn": only a yes counts), and the condition `doneThisTurn: true` reads it (Carpet of Flowers). `beginStep` patterns take a list of steps (`["main1", "main2"]`).
  - *Triggers:* `discard` patterns take `object` (the discarded card in the graveyard: "discards a permanent card", Tergrid).
  - 43 manual cards became scripts (1666 of 2000 pass), and the manual records that named these blocks now name only what is still missing (Chromatic Orrery, Etali).
  - Known gaps: multikicker (Comet Storm, Everflowing Chalice: the count of kicks must be readable while choosing targets), spend mana as though any color, mana that stays as steps end, face-down cards, reconfigure, the Ring tempts you, attack and block count limits, gaining another object's activated abilities.
- **Connive, last known information, cast-from triggers, per-player triggers and chosen words (engine 0.17.0, Nov 30, 2026):** unit tests in `blocks-0170.test.ts`.
  - *Connive (701.50):* block `connive: <object> | { object, amount? }`: draw N, discard N, then a +1/+1 counter for each nonland card discarded (read from last known information), even if the conniver left (Ledger Shredder, Spymaster's Vault).
  - *Selectors:* `lki: true` matches an object that already left its zone by its last known characteristics (608.2h: "if the discarded card was a land", Grab the Prize, Nasty End); `sharesCardType: <objects>` (Wild Magic Surge); `modified: true` (700.9: a counter, an Equipment or an Aura you control: Kodama of the West Tree); `chosenCardType: true` (the source's `choose: { option }` answer as a card type: Cloud Key).
  - *Cast from a zone:* `cast` patterns take `from: <zone> | [zones] | { not: zone }` (Ghostly Pilferer: "spells from anywhere other than their hands"), and the condition `castFrom: <zone>` reads where this spell was cast from (Sevinne's Reclamation). Copies are never cast (707.10), so neither reads true for them. `castWith: "mainPhase"` is true for a spell cast during a main phase (Unbreakable Formation).
  - *Triggers:* `damage` patterns take `perPlayer: true` with `as: { count }`: "one or more creatures deal combat damage to a player" triggers once for each player dealt damage (603.2c; Professional Face-Breaker, Grim Hireling, Thopter Spy Network, Frostcliff Siege). New event `playsLand` (305.1: played, not put onto the battlefield; Burgeoning). `cast` patterns with `nth` take `nthOf: { types?, notTypes? }` ("each opponent's first noncreature spell each turn", Esper Sentinel). `becomesTarget` takes `targetedBy: <selector>` (Goldspan Dragon: "becomes the target of a spell"). A trigger's `as` bindings are readable while its targets are chosen (Scrap Trawler, Kogla).
  - *Numbers:* `distinct: { of, by: power | toughness | name | manaValue }` (Field of the Dead), `greatest: { players, as, of }` (the most of something any one player has: Cavern-Hoard Dragon, Jace's Archivist), `startingLife: true` (Righteous Valkyrie), `turnsTaken: <player>` (Starting Town), `resolvedThisTurn: true` (how many times this ability has resolved this turn, counting this one: Rumor Gatherer, Tannuk).
  - *Choices:* `choose: { option: [words], prompt, as }` asks a word as a mode choice and remembers it on the source; condition `chosenOption: <word>` (Frostcliff Siege, Windcrag Siege). `addSubtypes: { chosenType: true }` gives the chosen creature type (Adaptive Automaton, Metallic Mimic). A target spec with `count` takes `share: "creatureType"` (Secret Tunnel).
  - *Rules and durations:* `ruleEffect: { noLegendRule: "you" | "each" }` (704.5j off: Mirror Box, Sakashima), `ruleEffect: { lifeCantChange: <players> }` (119.10: no gain, no loss, and life can't be paid: Flare of Fortitude), duration `nextUntapStep` ("doesn't untap during its controller's next untap step", Junk Winder).
  - *Other:* `unless` takes `payGeneric: <number>` (pay {N} for a number read on resolution: Esper Sentinel); `dealDamage` takes `as` (the damage dealt: Creeping Bloodsucker).
  - 45 manual cards became scripts (1711 of 2000 pass), and the manual records that named these blocks now name only what is still missing (Ashling, Sephiroth, Teferi's Protection, Vorinclex, Avatar's Wrath, Chainer, Lethal Scheme).
  - Known gaps: spend mana as though any color, face-down cards, mana that stays as steps end, reconfigure, the Ring tempts you, attack and block count limits, gaining another object's activated abilities.
- **Repeated modes, lasting mana, attack limits, graveyard and exile keywords, suspend and any-color mana (engine 0.18.0, Nov 30, 2026):** unit tests in `blocks-0180.test.ts`.
  - *Modes:* `repeat: true` lets a mode be chosen more than once (700.2d: Fiery Confluence, Mystic Confluence); `pawprints: N` on the modes with `pawprints` on each option spends up to N (700.2i: Season of Gathering).
  - *Mana:* `addMana` takes `lasts: "endOfTurn" | "endOfCombat"` (106.4: the mana isn't lost as steps end); `ruleEffect: { keepMana: { players?, mana? } }` ("you don't lose unspent red mana", Electro's text); a `mana` ability can have `zone: "hand"` (605.1a: Simian and Elvish Spirit Guide); `ruleEffect: { spendAnyColor: { players?, spells?, abilities? } }` (609.4b: spend mana as though it were any color; `{}` = everything its controller pays, Chromatic Orrery; `players: "each"`, Mycosynth Lattice). A colored or hybrid symbol is then paid as generic; {C} still needs colorless mana. `grantPermission` and static permissions take `anyColor: true` (Grenzo, Havoc Raiser).
  - *Combat:* `ruleEffect: { maxAttackers: { count, you? } }` and `{ maxBlockers: { count } }` (508.1c, 509.1b: Crawlspace, Silent Arbiter); event `playerAttacks { player, defender? }` (508.3d: "whenever a player attacks", once per declaration, or with `defender` once per player attacked: Breena, Mangara); keyword `firebending: N` (702.189: Ashling, Fire Nation Palace).
  - *Layer 6:* `continuous ... do: { cantHave: [abilities] }` ("can't have or gain"), applied after every other layer 6 effect (613.1f).
  - *Replacements and graveyard:* a `replacement` ability takes `optional: true` (its controller is asked, 614); keyword `dredge: N` (702.52, needs N cards in the library: Dakmor Salvage, Life from the Loam); `umbraArmor` (702.89a: Bear Umbra, Snake Umbra) with the block `removeDamage` (120.6); `grantFlashback: { objects, duration? }` (702.34a, flashback cost = its mana cost, fixed to the cards found then: Snapcaster Mage, Past in Flames, Flashback).
  - *Exile and casting:* `exile` takes `untilLeaves: true` (610.3: the card comes back when the source leaves the battlefield; if the source already left, nothing is exiled, 610.3c: Touch the Spirit Realm, Sheltered by Ghosts); keyword `hideaway: N` (702.75: Spinerock Knoll, Windbrisk Heights); `castSpell` with `optional: false` and one card casts it without a question, and `gainsHaste: true` gives the permanent haste (702.62a); `attach: { to: "none" }` unattaches.
  - *Keywords:* `reconfigure` (702.151: two abilities, attach and unattach; attached to a creature it isn't a creature: Lion Sash, Lizard Blades, The Reality Chip); `multikicker` with the number `timesKicked` (702.33c: Comet Storm, Everflowing Chalice); `rebound` (702.88: Ephemerate); `suspend { count, cost }` (702.62: a special action from the hand; time counters come off each upkeep; event `countersRemoved { object, kind, last? }` (122.1) fires the cast with the last). One keyword can now make two abilities (`part` on the ability).
  - *Players:* counters on players other than poison (`addCounters` on a player, the `counters` number reads a player; proliferate adds them: Meren of Clan Nel Toth, Skrelv's Hive).
  - 37 manual cards became scripts (1748 of 2000 pass), and the manual records that named these blocks now name only what is still missing (Birgi, Quantum Misalignment, Electro, The Last Agni Kai, Abundance, Agatha's Soul Cauldron, Drana and Linvala, Opposition Agent).
  - Known gaps: face-down cards, the Ring tempts you, gaining another object's activated abilities, exert; hideaway casts only spells (a hidden land can't be played through `castSpell`); suspend's haste stays on the permanent even after a control change; a "discard a card" cost with one card in hand still asks which card (legal, one extra click).
- **Cost parts, counters between objects, excess damage and revealed tops (engine 0.19.0, Nov 30, 2026):** unit tests in `blocks-0190.test.ts`.
  - *Costs:* `{ mill: N }` (701.17b: can't be paid with fewer than N cards in the library: Millikin), `{ putCounters: { kind, amount? } }` on the source (Devoted Druid), `{ returnToHand: { object | select, count? } }` (permanents you control, chosen like a sacrifice: Multani, Shigeki), `{ discard: { all: true } }` (the whole hand: Lion's Eye Diamond). They work on mana abilities and on activated abilities.
  - *Mana:* a `mana` ability takes `instant: true` (602.5d: only while its controller has priority, never in the middle of casting or resolving: Lion's Eye Diamond); `add: { devotionColor: true }` asks a color and adds one of it per mana symbol of that color among your permanents (a color with no devotion is a legal choice that adds nothing: Nykthos, Nyx Lotus).
  - *Selectors:* `targets: <selector>` on a stack object (a spell or ability with a chosen target matching it: Rebuff the Wicked, Siren Stormtamer), `abilityKind: "triggered" | "activated"` (Strionic Resonator). Event `activates { player?, source? }` (603.2: an activated ability is put on the stack; mana abilities don't use the stack and never fire it: Rings of Brighthearth, Illusionist's Bracers).
  - *Damage:* `dealDamage` takes `excessTo: <player>` (120.4a: lethal damage to the permanent, the rest to that player: Ram Through); `fight` takes `excess: name`, binding the damage dealt past lethal to the second creature (The Last Agni Kai). Deathtouch makes 1 lethal.
  - *Auras returned attached:* `move` and `returnToBattlefield` take `attachTo` (303.4h-i: an Aura that can't legally enchant it stays where it was; an Equipment attaches only to a creature it can equip, otherwise it enters unattached: Gift of Immortality, Mantle of the Ancients). An Aura put into the graveyard by state checks takes its waiting triggers along (400.7f), so "return this card" finds it.
  - *Counters:* `moveCounters { from, to, kind?, amount? }` (one counter by default, `"all"`, or `"any"` asks how many of each kind: Nesting Grounds, The Ozolith, Resourceful Defense), `putCountersOf { from, on }` (the counters a creature had as it left, 122.8), `doubleCounters` (each kind doubles: Deepglow Skate), and `removeCounters` with `kind: "any"` and `upTo: true` (asks a number per kind: Glissa Sunslayer).
  - *Views:* `ruleEffect: { topRevealed: "you" }` (401.3: every player knows your top card: Courser of Kruphix, Oracle of Mul Daya).
  - 25 manual cards became scripts (1773 of 2000 pass).
  - Known gaps: gaining another object's activated abilities (Agatha's Soul Cauldron, Drana and Linvala, Marvin), face-down cards, the Ring tempts you, exert, pay life rather than the mana cost; a single-candidate cost choice (one land to return, one card to discard) still asks.
- **Cards:** 46 hand-written scripts in `engine-cards/<first 2 characters>/<oracle id>.json`, each with a `.test.json` beside it, covering every core block and all 30 keywords. `engine-cards/printed.json` holds their printed faces until `card_faces` is migrated. 130 tests: 118 run now and pass, 12 are pending.
- **Gate proofs:** `src/lib/engine/engine-cards.test.ts` (every script valid and in the right file, every card 2+ running tests that pass, coverage of blocks and keywords, bad scripts refused with the path and reason: unknown block, field or keyword, missing field, unbound `$var`, wrong layer, wrong version, wrong name or face count).
- **Test file format:** `{ card, name, tests: [{ name, setup: { seats: [{ hand, battlefield, library, graveyard, exile, life }] }, do: [...], expect: [...], pending? }] }`. Moves in `do` are `cast`, `play`, `activate`, `mana`, `pass`, `resolve`, `targets`, `choose`, `modes`, `x`, `yes`, `pay`, `divide`, `arrange`, `cancel`, `refused` and `check`; checks cover zones, life, tapped, counters, characteristics, damage, decisions, events and winners (see `scenario.ts`).

## Bound variables and last known information

- Names start with `$`. They come from targets (`$t`), trigger bindings (`$p`, `$o`), and `as:` on effect steps (`$exiled`, `$returned`, `$found`).
- **Scope:** an ability's variables live while it resolves. A `delayed` trigger created by that ability **captures** the variables it uses (Necropotence's exiled card), so it still knows which card at the end step.
- **Zone changes:** a variable holds an object id. If that object has since changed zones, it's a different object (400.7); reading it gives its **last known information** (`lki: true`, or automatically for "its power", "its controller" after it left). Acting on it ("return that card") does nothing unless the script followed it: `{ follow: $t, to: graveyard }`, which finds the new object only if it went where the text says.
- **Linked abilities (607):** an ability with `link: name` stores the objects in `obj.linked.name`, and another ability on the same object reads them (`{ linked: name }`). Animate Dead uses this for "the creature put onto the battlefield with this Aura".

## Keywords

About 150 keywords will be one entry each. v1 has **30** (31 since engine 0.8.0 added shroud), picked from the 500 most played cards: flying, first strike, double strike, deathtouch, lifelink, trample, vigilance, haste, reach, menace, hexproof, indestructible, flash, defender, ward, protection, flashback, cycling, kicker, convoke, overload, cascade, equip, enchant, landfall (ability word, a trigger helper), affinity, storm, crew, partner variants (partner, partner with, friends forever, choose a Background, Doctor's companion), companion. The PR 2 gate checks the 30 hand-written cards use each of them.

## Versioning

- `schema: dg-card/1` on every file. **Adding** a block or field is a minor change: old scripts stay valid, the version stays `dg-card/1`.
- **Changing what a block means** is a new major version (`dg-card/2`). It ships with either an automatic migration of every script that uses the block, or a re-check (rerun tests, re-queue failures). Old scripts never silently change meaning.
- The engine declares which language versions it can run. The manifest lists each script's version, so a game knows up front if it can't run a card (it plays it as manual instead).
- Every block in the schema carries the rule numbers it implements, so the rules cut list can tell which cards a later rule unlocks.

## What makes a card "fit"

A card fits `dg-card/1` when every sentence of its oracle text maps to blocks above, its tests (written by the separate tester pass) pass, and no `notes` say "approximation". A card that needs a block the language doesn't have yet stays **manual** with `missing_blocks` filled in ("needs: copy a spell"); the top of that tally is what the language learns next.
