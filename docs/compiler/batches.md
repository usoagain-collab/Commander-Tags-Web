# Card compiler: batches past the first 500

Each batch is 125 cards by play rank (EDHREC), run as 5 writer and 5 tester agents in Claude Code sessions on
David's subscription. No Anthropic API use (David, Nov 29, 2026). Card rows come from `card_faces` through
`npm run compiler -- export` (or `--from rows.json`); only the cards attempted so far go into `printed.json`.

| Batch | Ranks | Scripted | Manual | Running total (scripted of attempted) |
| --- | --- | --- | --- | --- |
| PR 6 + 6b | 1-500 | 348 | 152 | 348 of 500 (69.6%) |
| B1 | 501-625 | 71 | 54 | 419 of 625 (67.0%) |
| B2 | 626-750 | 64 | 61 | 483 of 750 (64.4%) |
| B3 | 751-875 | 66 | 59 | 549 of 875 (62.7%) |
| Engine 0.8.0 (PR 192) | earlier manual | +19 | -19 | 568 of 875 (64.9%) |
| B4 | 876-1000 | 66 | 59 | 634 of 1000 (63.4%) |
| B5 | 1001-1125 | 73 | 52 | 707 of 1125 (62.8%) |
| B6 | 1126-1250 | 62 | 63 | 769 of 1250 (61.5%) |
| Engine 0.9.0 (PR 198) | earlier manual | +73 | -73 | 842 of 1250 (67.4%) |
| B7 | 1251-1375 | 65 | 60 | 907 of 1375 (66.0%) |
| B8 | 1376-1500 | 65 | 60 | 972 of 1500 (64.8%) |
| Engine 0.10.0 (PR 201) | earlier manual | +86 | -86 | 1058 of 1500 (70.5%) |
| B9 | 1501-1625 | 71 | 54 | 1129 of 1625 (69.5%; one rank had no printed card) |
| B10 | 1626-1750 | 60 | 65 | 1189 of 1750 (67.9%) |
| B11 | 1751-1875 | 69 | 53 | 1261 of 1875 (67.3%; three ranks had no printed card) |
| B12 | 1876-2000 | 70 | 54 | 1331 of 2000 (66.6%; one rank had no printed card) |
| Engine 0.11.0 | earlier manual | +83 | -83 | 1414 of 2000 (70.7%) |
| Engine 0.12.0 (PR 211) | earlier manual | +36 | -36 | 1450 of 2000 (72.5%) |
| Engine 0.13.0 (PR 214) | earlier manual | +48 | -48 | 1498 of 2000 (74.9%) |
| Engine 0.14.0 (PR 215) | earlier manual | +46 | -46 | 1544 of 2000 (77.2%) |
| Engine 0.15.0 (PR 217) | earlier manual | +79 | -79 | 1623 of 2000 (81.2%) |
| Engine 0.16.0 (PR 218) | earlier manual | +43 | -43 | 1666 of 2000 (83.3%) |
| Engine 0.17.0 (PR 219) | earlier manual | +45 | -45 | 1711 of 2000 (85.6%) |
| Engine 0.18.0 (PR 220) | earlier manual | +37 | -37 | 1748 of 2000 (87.4%) |
| Engine 0.19.0 (PR 223) | earlier manual | +25 | -25 | 1773 of 2000 (88.7%) |
| Engine 0.20.0 (PR 226) | earlier manual | +32 | -32 | 1805 of 2000 (90.3%) |
| Engine 0.21.0 (PR 228) | earlier manual | +22 | -22 | 1827 of 2000 (91.4%) |
| Engine 0.22.0 (PR 230) | earlier manual | +20 | -20 | 1847 of 2000 (92.4%) |
| Engine 0.23.0 (PR 231) | earlier manual | +12 | -12 | 1859 of 2000 (93.0%) |
| Engine 0.24.0 (PR 232) | earlier manual | +22 | -22 | 1881 of 2000 (94.1%) |
| Engine 0.25.0 (PR 233) | earlier manual | +20 | -20 | 1901 of 2000 (95.1%) |
| Engine 0.26.0 (PR 234) | earlier manual | +21 | -21 | 1922 of 2000 (96.1%) |
| Engine 0.27.0 (PR 235) | earlier manual | +21 | -21 | 1943 of 2000 (97.2%) |
| Engine 0.28.0 (PR 236) | earlier manual | +21 | -21 | 1964 of 2000 (98.2%) |
| Engine 0.29.0 (PR 237) | earlier manual | +19 | -19 | 1983 of 2000 (99.2%) |
| Engine 0.30.0 (PR 239) | earlier manual | +10 | -10 | 1993 of 2000 (99.7%) |
| Engine 0.31.0 (PR 240) | earlier manual | +6 | -6 | 1999 of 2000 (99.95%) |

## Engine fixes found by the batches

- B1: a cleanup discard now reports the card's graveyard object (400.7), so Necropotence can exile "that card".
- B1: `greatestPower` can be negative when every creature's power is (Overwhelming Stampede); 0 with no creatures.
  Cost reductions and draws already treat a negative number as 0.
- B2: a mana choice with only one color ("add {B} for each charge counter") no longer asks (Black Market).

- B3: shroud is a keyword now (702.18). Lightning Greaves granted it but nothing enforced it, and one of its tests
  targeted the equipped creature with Swords to Plowshares; that test now uses Wrath of God, and new ones check shroud.
  Argothian Enchantress (rank 3,839) is added early so a card prints the keyword.
- B3: a target count written as a number expression (`{ "x": true }`, "X target creatures") is exact; only
  `{ min, max }` is a range. It used to read as 0 to 1 (Curse of the Swine).
- B3: setting or removing card types drops the subtypes of the types that are gone (205.1a), so Kenrith's
  Transformation on an Equipment creature leaves no Equipment.

- B5: an emblem's triggered abilities work in the command zone without the ability naming that zone (114.4);
  they used to be skipped (Tezzeret, Cruel Captain). Engine 0.8.1.

## Known gaps to fix in a block PR

- B9: a target `count` written as an object expression (`{x: true}`) is read as min/max and comes out "0 to 1"; write `{min: X, max: X}` (`planFor` in play.ts; Heliod's Intervention).
- B9: `additionalLands` covers only its controller (Rites of Flourishing); `protectedFrom` can't say multicolored (Stonecoil Serpent); only poison counters exist on players (Meren).
- B9: `compiler check --batch` reports only "needs 2 or more tests" for a script that has no tests yet, hiding schema errors.
- B10 (fixed in 0.17.0: `perPlayer`): "one or more creatures deal combat damage" is not grouped per player (Professional Face-Breaker is wrong in multiplayer). Still open (trigger once per counter put fixed in 0.24.0: `each`): rule effects that cover objects arriving later (Orim's Chant, Gingerbrute).
- B11: modes sharing one target id ask only one target (Casualties of War, use distinct ids).
- B11: no "if you cast it" condition (Zacama is written as a nontoken moving from the stack to the battlefield); cost increases can't be written (reductions clamp at 0); toxic, explore, discover, impending, encore (warp added in 0.13.0).
- B12: cards put on the bottom "in any order" go in engine order with no question (Teferi's Puzzle Box, like Thassa's Oracle); a damage source that left reads its owner as controller (Phyrexian Obliterator edge case); no choose-a-basic-land-type question.
- B12 (fixed in 0.24.0): a spell that moves itself to the library stops resolving (Black Sun's Zenith). Still open: no per-player count of exiled objects by last controller (Winds of Abandon).

- B8: a granted replacement ability never applies; only printed ones are read (Caduceus).
- B8: tapForMana triggers resolve at once like mana abilities, so one that uses the stack can't be written (Treasure Nabber).

- B7 (fixed in 0.21.0): a target list of several players reads only the first player in `seatsOf`, `relation` and `controller` (Priest of Forgotten Gods).
- B7: an ordered `choose` asks even when only one answer is possible (Experimental Augury, Scroll Rack); Scapeshift's search asks with max 0.
- B7: protection from colorless never matches a colorless source (Giver of Runes).

- B6: a mana ability's amount must be a fixed number (Marwyn, Cabal Stronghold: "mana amount from a count").
- B6: auto-pay sometimes taps a mana source whose other ability the player wants next (Dragon's Hoard, Homeward Path).

- B5 (fixed in 0.13.0): player hexproof, shroud and protection now stop targets (Shalai, Crystal Barricade). Still: protection doesn't prevent damage to a player (702.16e), and there is no "hexproof from <color>" (Veil of Summer).
- B5: `"defending"` passes the schema as a player but resolves to no one; use the attack target instead (Kozilek).

- 0.14.0: the city's blessing (ascend) is given by the state checks, so it can wait for the next check; turn memory (life, damage, deaths, tokens, attackers, entered) is fed from the trigger flush, so a manual change made with "Don't apply card effects" isn't noted; a script-level token can't use `$` variables in `pt`; B4's token id from a source that left now works when it left the battlefield (Idol of Oblivion) but still not from the hand (Sokenzan). Still open from 0.13.0 and 0.12.0: the attack-tax question, hexproof from a color, protection preventing damage to players (702.16e), "whenever you attack a player" once per player, a cost asking for more than one object choice (Jarad), improvise with artifacts that have mana abilities, "bottom in any order". Top missing now: repeat, spend mana as though any color, choice of additional costs, face-down cards, gift, discover, reveal until.
- 0.19.0: cost parts (mill, counters on the source, return to hand, discard the hand), instant-speed mana abilities, devotion mana, spells and abilities by what they target, `activates` triggers, excess damage and fight excess, Auras returned attached (and 400.7f for an Aura's own triggers), moving, copying and doubling counters, revealed library tops. Open: a cost with one possible choice still asks; hideaway can't play a land; suspend's haste after a control change; delve's card choice; Abundance, Open the Way's X limit, Underworld Breach, the attack-tax question, 702.16e, Jarad's two-object cost, improvise with mana-ability artifacts and "bottom in any order" are unchanged. Top missing now: face-down cards, gaining another object's activated abilities, the Ring tempts you, exert, pay life rather than the mana cost.
- 0.25.0: the monarch (`becomeMonarch`, condition `monarch`, event `becomesMonarch`, 726.4 on leaving), energy costs, crimes (`commitsCrime`), `explore` and Map tokens, `randomNumber`, extra-turn tags on `beginStep`, aftermath, bargain, miracle, impending, `grantEscape`, `group` on search / choose / targets, `notChosen` modes, `graveyardSize`, `$it` in selector numbers. Open: miracle's reveal is folded into the yes; a blocker blocking several attackers can't divide its damage (Brave the Sands); secret simultaneous choices (Wheel of Misfortune). Top missing now: control another player (2); everything else is one card each.
- 0.26.0: `anyOf` triggers and `onlyIf` trigger conditions, `state` triggers (603.8), `putCounters` `by` and `setCount`, compleated, mayhem, boast and `boastTwice`, encore and `attackPlayer`, `grantRetrace`, permission `anyType`, `skipExtraTurns`, `choose { cardName }` and selector `named`, `drawnThisTurn`, `castThisGame`, `move` `position: N`, several chosen cost parts (Jarad). Open: loyalty-cost counters aren't replaceable; mayhem with no cost; graveyard statics read only for a card's own retrace; control another player (Emrakul, the Promised End; Opposition Agent); secret simultaneous choices (Wheel of Misfortune); a blocker blocking several attackers can't divide its damage (Brave the Sands). 78 manual cards left, each needing its own block.
- 0.27.0: `paidConvoked`, mill as a replacement event, divided counters, protection from colors outside the commander's identity, `blockAdditional` with divided blocker damage (510.1d, Brave the Sands), rule `searchTop`, `flash` `ifTargets`, sacrifice `count: "any"` and `paidCount`, life in `costIncrease`, selectors `castFrom` / `firstCastFrom` and triggers granted to stack spells, rule `cantBeAttacked`, `let` `test` with `equals` and `collect` from inside an `if`, `"thisAbility"` in copies, `fight` `pairs`. Open: searches in a `forEach` run player by player; several type choices are asked one at a time; conditional flash checks every target rather than at least one; mill can't trigger; control another player (Emrakul, the Promised End; Opposition Agent); secret simultaneous choices (Wheel of Misfortune). 57 manual cards left, each needing its own block.
- 0.28.0: `harness` and `infinity`, `toSolve` and `solved`, speed (`startYourEngines`, `increaseSpeed`, number `speed`), conditional mana `add`, `beginOnBattlefield` `notStarting` / `counters` / `exileFromHand`, `costReduction` `colored`, rule `lifeForMana`, `spendOnly`, `tapForMana` `mana: "chosen"` and the trigger-color question (Fertile Ground; fixes the 0.20.0 gap), target `group` `distinct: "controller"`, `owner` as a player expression, `putOnBottom` `order` (fixes "bottom in any order"), `move` `link`, granted replacement abilities (fixes B8 Caduceus), `maxAttackers` `self`, player variables in trigger patterns, selector `wasCastFrom`, rules `equipInstant` and `freeFirstEquip`. Four tester tests were corrected: a `targets` move that needed `hold` (K'rrik), a one-card order question (Abundance), one-candidate choices that are made without a question (Kodama), a `notChoices` "Forest@1" the scenario reads by name only (Badgermole Cub), and a `passTo` that needed the opponent's turn first (Forge Anew). Open: a copy of a start-your-engines permanent isn't seen; Caged Sun watches tapping only; Forge Anew's {0} covers only mana; control another player (Emrakul, the Promised End; Opposition Agent); secret simultaneous choices (Wheel of Misfortune). 36 manual cards left.
- 0.29.0: `copySpell` replacements (`addCount`, new targets for each extra copy), `gainControl` of a spell, copies from last known information, `castSpell` `copy` (707.12, 704.5e), cost parts with `reduceEach`, `tapUntapped` `upTo` / `reducePower`, harmonize, fuse, static `optionalCost`, `plot`, `airbend`, permission `altCost` / `additional` / `anyOwner` / `exileAfter` and `ruleEffect` `permission`, `createToken` `attachTo` and the Role rule (704.5s), `transforms` replacements (614.1c), number `damageDealtThisTurn`, zone lists in `castFrom` selectors. Two tester tests were corrected: Sephiroth's opponent-target triggers needed explicit `targets` moves, and Ojer Axonil's test tapped Mountains by hand so auto-pay doesn't tap the Temple. Open: As Foretold doesn't cover a commander cast from the command zone; mana spent from a particular source (Rain of Riches, Tecutlan); Auras on graveyard cards and becoming an Aura (Animate Dead, Necromancy); enchant player and attach to a player (Curse of Opulence, Ardenn); soulbond, splice, bestow, siege, Room doors; continuous effects outside the battlefield (Maskwood Nexus); removing counters from among permanents as a cost (Tekuthal); prepared (Grave Researcher); control another player (Emrakul, the Promised End; Opposition Agent); secret simultaneous choices (Wheel of Misfortune). 17 manual cards left.
- 0.30.0: keywords `splice`, `soulbond` and `bestow` (98 keywords), `proliferate` as a replaceable event, cost part `removeCounters` with `from` (counters from among permanents, the player picks), mana origins (selectors `manaFrom` / `firstManaFrom`), condition `descended`, `discard` `upTo`, Auras enchanting a player (`attachedPlayer`, trigger `playerAttacks` `defender: "enchanted"`) and Gold tokens, `attach` with several objects and attach legality (701.3b), Auras on cards in a graveyard, `flash` `asThough` / `cleanupSacrifice`. Scripted: Desperate Ritual, Tekuthal, Rain of Riches, Brass's Tunnel-Grinder, Curse of Opulence, Ardenn, Deadeye Navigator, Springheart Nantuko, Animate Dead, Necromancy. Open: prepared (Grave Researcher), siege and combat damage as though not blocked (Invasion of Ikoria), Room doors (Walk-In Closet), continuous effects outside the battlefield (Maskwood Nexus), control another player (Emrakul, the Promised End; Opposition Agent), secret simultaneous choices (Wheel of Misfortune). 7 manual cards left.
- 0.31.0: controlling another player (`controlPlayer` with `extraTurnAfter`, 724.1; decisions carry `by` and are answered by the controlling seat, 724.5; views show the controller the controlled player's hand and decisions, 724.4), rules `controlSearches` and `exileFound` (Opposition Agent, 724.2, cards found noted on the Agent as `found`), `secretNumber` (secret simultaneous numbers), Rooms (doors unlocked as a cast half enters, 709.5d, and by the `unlockRoom` special action, 709.5e; trigger `unlocksDoor`, 709.5h), preparation cards (`prepare` / `unprepare`, the prepare spell's copy in exile, 723.3), and continuous effects outside the battlefield through `kind: "card"` selectors (Maskwood Nexus, no engine change). Scripted: Maskwood Nexus, Emrakul, the Promised End, Opposition Agent, Wheel of Misfortune, Walk-In Closet // Forgotten Cellar, Grave Researcher // Reanimate. Grave Researcher's tester tests were corrected: their library lists had the surveilled card second instead of on top, and the pending prepared test now casts the copy. A scenario `cast` that names one half of a split card casts that half. Open: battles and Sieges, a search of the library and/or graveyard, and combat damage as though not blocked (Invasion of Ikoria); "fully unlock" triggers (709.5i) and locking a door (709.5g) aren't built; a controlled player's auto-yield preferences are the controller's. 1 manual card left.
- 0.23.0: face-down cards (morph and megamorph, manifest, foretell; turnFaceUp and foretell special actions; faces hidden in views), `gainActivatedOf` (613.1f), exert (cost part, keyword chosen while declaring attackers, `exertedThisTurn`), rider `haste`, the Ring tempts you (`ringTempts`, `ringBearer`, `ringTempts` / `ringBearerChosen` events, `blocks` `attacker`, `$attacker` in `exceptBy`), hideaway playing a land (`castSpell` `lands`). Open: a Ring-bearer that changes control and comes back counts again; disguise and cloak; exert isn't used by auto-pay; rider mana can't pay `unless` costs, the companion's {3} or Signet activations; life paid as a cost isn't replaced; auto-pay skips limited mana abilities. Top missing now: control another player (2); everything else is one card each.
- 0.22.0: pay life rather than the mana cost (`payLife` permissions, `via: "lifeInstead"`), linked exile (`moveTo` `link`, permission `linked`), mana riders (106.6: an effect or counters), `commanderCasts`, zone `anywhere`, life loss replacements (119.3, also from damage), `powerAboveBase`, `hasManaAbility`, `setName`, mana abilities once each turn and with counters removed, `notTo` on zoneChange, `untapTapped` costs, `nextSpell`, permissions from the card's own graveyard. Open: rider mana can't pay `unless` costs, the companion's {3} or Signet activations; life paid as a cost isn't replaced; auto-pay skips limited mana abilities. Top missing now: face-down cards (4), gaining another object's activated abilities (3), the Ring tempts you (3), exert (2), control another player (2); everything else is one card each.
- 0.21.0: extort, modular, decayed, mobilize, cumulative upkeep, echo, riot (also granted), dash, blitz, escalate, strive, `unless` `times`, `controlSinceUpkeep`, `forEach` `collect`, `draw` `as`, several target players, `cardsDrawnThisTurn` / `landsEnteredThisTurn` player selectors, `lifeFloor`, stun counters, X in an additional cost. Open: "each player discards / mills" runs player by player (APNAP) rather than at once; a stun counter doesn't stop an {Q} untap cost. Top missing now: face-down cards (4), gaining another object's activated abilities (3), the Ring tempts you (3), exert (2), mana that changes what it is spent on (2), pay life rather than the mana cost (2), control another player (2); everything else is one card each.
- 0.20.0: mana multipliers (106.12), triggered mana abilities that use the stack (605.1b) and mana of a type the land produced, draws past the first in the draw step (504.1), `maxDraws` / `maxSpells`, target-player `cantCastSpells`, `hasteForAbilities`, `cantBeBlocked` `exceptBy`, `noEnterTriggers`, `live` restrictions (611.2c), `removeFromCombat`, eternalize, amass, equip with `select`, player protection from damage (702.16e), `chosenNumber`, `wasCast`, until your next end step. Open: a choice inside a triggered mana ability takes its default (Fertile Ground); a two-type tap gives the first type to "produced" mana. Top missing now: face-down cards, gaining another object's activated abilities, the Ring tempts you, count of players who did something, exert, choices gathered across forEach, mana that changes what it is spent on, pay life rather than the mana cost.
- 0.18.0: repeated modes and pawprints, lasting and kept mana, mana abilities in the hand, attack and block limits, "whenever a player attacks", can't-have in layer 6, optional replacements, dredge, umbra armor, exile until this leaves, hideaway, reconfigure, multikicker (`timesKicked`), rebound, suspend, granted flashback, player counters, spend mana as though any color. Open: hideaway can't play a hidden land; suspend's haste isn't ended by a control change; a "discard a card" cost with one card in hand still asks which. Top missing now: face-down cards, the Ring tempts you, gaining another object's activated abilities, exert, cards drawn this step, pay life rather than the mana cost.
- 0.17.0: connive, `lki`, cast-from triggers, `perPlayer`, chosen words and card types, no legend rule, life can't change. Top missing now: spend mana as though any color, face-down cards, mana that stays as steps end, reconfigure, the Ring tempts you, attack and block count limits, gaining another object's activated abilities.
- 0.16.0: multikicker (Comet Storm, Everflowing Chalice) needs the number of kicks readable while targets are chosen; Delina's token copies get "At end of combat, exile this token" as a copied ability, and her roll-again test covers only rolls under 15; a choice of additional costs is asked as a mode choice (`modes` in tests), and a single payable option is taken without a question; delve exiles graveyard cards in the order auto-pay finds them, with no choice of which. Top missing now: spend mana as though any color, face-down cards, mana that stays as steps end, reconfigure, the Ring tempts you, attack and block count limits, gaining another object's activated abilities.
- 0.15.0: an optional ("you may instead") replacement and a mode choice inside a replacement (Abundance); an X limit (Open the Way); a "shares a card type" selector (Wild Magic Surge); granting escape to other cards (Underworld Breach); player counters as a number (Skrelv's Hive); "bottom in any order" is still random. Top missing now: repeat, spend mana as though any color, choice of additional costs, face-down cards, gift, mana that stays as steps end, token replacements by kind, modes not chosen this turn, reconfigure, the Ring tempts you.
- 0.13.0: attack taxes (Ghostly Prison, Norn's Annex) are paid automatically on declaration, with no question; a token entering "tapped and attacking" with no named player attacks what its source attacks, else the first opponent, with no choice (508.4, Anim Pakal); "whenever you attack a player" once per player attacked can't be written (Horizon Explorer).
- 0.12.0 (still open): a cost asks for only one object choice, so two different sacrifice costs ("Sacrifice a Swamp and a Forest", Jarad) can't be written; improvise can't tap an artifact that has a mana ability (it taps for mana instead).

- B4: a token id from a script's `tokens` list makes nothing when the source card already left (Sokenzan's channel
  discards itself as a cost); Sokenzan uses an inline token definition instead.
- B4 (fixed in 0.17.0, `perPlayer`): "one or more ... deals combat damage to a player" groups into one trigger in total, but the card should trigger
  once per player (Grim Hireling, Thopter Spy Network).
- B4 (fixed in 0.17.0): trigger bindings (`$o`) aren't available while the trigger's targets are chosen (Scrap Trawler).
- B4: auto-pay can't cast a spell through a filter-style `{1}, {T}` land (Desolate Mire); activate it by hand.
- B4: tokens listed in a test setup aren't tokens (`isToken` unset); make them with a card instead (Jaheira).

- Auto-pay never sacrifices a Treasure; a test has to tap it by hand.
