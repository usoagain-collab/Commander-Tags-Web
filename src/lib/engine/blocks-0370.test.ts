// Engine 0.37.0: the engine round after cards 6001-7000. Rule fixes (last known power of a dies trigger's own
// source, spells moved off the stack bound and linked, link adding to the list, a tap cost in a choice of
// additional costs, a static ability granted in the layer it works in, "unless you sacrifice it", an exile cost
// on a mana ability) and more blocks for manual cards.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { face } from "./cards";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, GameState } from "./types";

const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effects: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "static", effects, ...extra });
const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const act = (cost: unknown, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "activated", cost, effect, ...extra });
const creatureTarget = { id: "t", select: { type: "creature" } };
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });

const withLoyalty = (d: CardDef, loyalty: string): CardDef => ({ ...d, faces: [{ ...d.faces[0], loyalty }] });

const room: CardDef = {
  oracleId: "test-room-37",
  layout: "split",
  faces: [face({ name: "Test Hall", typeLine: "Enchantment — Room", manaCost: "{1}" }), face({ name: "Test Attic", typeLine: "Enchantment — Room", manaCost: "{2}" })],
  script: { schema: "dg-card/1", oracleId: "test-room-37", name: "Test Hall // Test Attic", faces: [{ abilities: [] }, { abilities: [] }] } as unknown as CardDef["script"],
};
const flipper: CardDef = {
  oracleId: "test-flip-37",
  layout: "transform",
  faces: [face({ name: "Test Dawn", typeLine: "Creature — Human", manaCost: "{1}", power: "1", toughness: "1" }), face({ name: "Test Dusk", typeLine: "Creature — Horror", manaCost: null, power: "4", toughness: "4" })],
  script: {
    schema: "dg-card/1",
    oracleId: "test-flip-37",
    name: "Test Dawn // Test Dusk",
    faces: [{ abilities: [act("{0}", [{ transform: "self" }])] }, { abilities: [trig({ event: "transformsInto", object: "self", face: 1 }, [{ gainLife: 3 }])] }],
  } as unknown as CardDef["script"],
};

const TEST_CARDS: CardDef[] = [
  // doubleCounters kind, devoid, renown, bolster
  scripted("Test Doubler", "Instant", "{0}", [spell([{ doubleCounters: { objects: "$t", kind: "+1/+1" } }], { targets: [creatureTarget] })]),
  scripted("Test Void", "Creature — Eldrazi", "{1}{B}", [kw("devoid")], "1/1"),
  scripted("Test Hero", "Creature — Human", "{0}", [kw("renown", { amount: 2 })], "2/2"),
  scripted("Test Rallier", "Sorcery", "{0}", [spell([{ bolster: 2 }])]),
  // last known power of a dies trigger's own source (Gruff Triplets)
  scripted("Test Grower", "Creature — Ooze", "{0}", [trig({ event: "dies", object: "self" }, [{ gainLife: { amount: { power: "self", lki: true } } }])], "1/1"),
  // a spell moved off the stack is bound and linked (Knowledge Pool)
  scripted("Test Pool", "Artifact", "{0}", [trig({ event: "cast", by: "opponent" }, [{ move: { object: "$sp", to: "exile", as: "e", link: "pool" } }, { gainLife: { amount: { count: "$e" } } }], { when: { event: "cast", by: "opponent", as: { spell: "sp" } } }), act("{0}", [{ gainLife: { amount: { count: { zone: "exile", linked: "pool" } } } }])]),
  scripted("Test Linker", "Artifact", "{0}", [act("{0}", [{ link: { name: "l", objects: "$t" } }], { targets: [creatureTarget] }), act("{0}", [{ gainLife: { amount: { count: { linked: "l" } } } }])]),
  // a tap cost in a choice of additional costs (Disruption Protocol)
  scripted("Test Protocol", "Instant", "{U}", [{ kind: "cost", choice: [[{ tapUntapped: { select: { type: "artifact", controller: "you" } } }], [{ mana: "{1}" }]] }, spell([{ gainLife: 1 }])]),
  // a granted static ability that works in the layer that grants it (Rune of Sustenance)
  scripted("Test Rune", "Enchantment", "{0}", [stat([{ continuous: { layer: "6", affects: { select: { subtype: "Equipment", controller: "you" } }, do: { gainAbility: [{ kind: "static", effects: [{ continuous: { layer: "6", affects: { attachedTo: "self" }, do: { gainAbility: [{ keyword: "lifelink" }] } } }] }] } } }])]),
  scripted("Test Club", "Artifact — Equipment", "{0}", [{ kind: "keyword", keyword: "equip", cost: "{0}" }]),
  // "unless you sacrifice it" (Canoptek Wraith)
  scripted("Test Wraith", "Artifact Creature — Wraith", "{0}", [trig({ event: "beginStep", step: "upkeep", player: "you" }, [{ unless: { player: "you", pay: [{ sacrifice: { object: "self" } }], then: [{ gainLife: 5 }] } }])], "2/2"),
  // an exile cost on a mana ability (Molt Tender)
  scripted("Test Tender", "Creature — Insect", "{0}", [{ kind: "mana", cost: ["tap", { exile: { select: { kind: "card" } } }], add: { anyColor: 1 } }], "0/1"),
  // enchanted player (Curse of the Restless Dead and friends)
  scripted("Test Curse", "Enchantment — Aura Curse", "{0}", [kw("enchant", { select: { kind: "player" } }), trig({ event: "draw", player: "enchanted" }, [{ loseLife: { player: "enchanted", amount: 1 } }])]),
  // face-down selector, turnFaceUp, turnedFaceUp
  scripted("Test Unveil", "Sorcery", "{0}", [spell([{ turnFaceUp: { select: { type: "creature", controller: "you", faceDown: true } } }])]),
  scripted("Test Morpher", "Creature — Beast", "{4}{G}", [kw("morph", { cost: "{G}" }), trig({ event: "turnedFaceUp", object: "self" }, [{ gainLife: 6 }])], "4/4"),
  scripted("Test Hidden Count", "Instant", "{0}", [spell([{ gainLife: { amount: { count: { faceDown: true } } } }])]),
  // disguise
  scripted("Test Masked", "Creature — Rogue", "{3}{B}", [kw("disguise", { cost: "{B}" })], "3/3"),
  // loses the game
  scripted("Test Mourner", "Enchantment", "{0}", [trig({ event: "losesGame", player: "opponent" }, [{ gainLife: 10 }])]),
  scripted("Test Doom", "Sorcery", "{0}", [spell([{ loseLife: { player: "$p", amount: 99 } }], { targets: [{ id: "p", select: { kind: "player", player: "opponent" } }] })]),
  // fully unlock
  scripted("Test Locksmith", "Enchantment", "{0}", [trig({ event: "unlocksDoor", object: { subtype: "Room", controller: "you" }, fully: true }, [{ gainLife: 7 }])]),
  // 508.4 for cards
  scripted("Test Ambush", "Creature — Human", "{0}", [trig({ event: "attacks", object: "self" }, [{ move: { select: { name: "Hill Giant", zone: "hand", controller: "you" }, to: "battlefield", tapped: true, attacking: true } }])], "1/1"),
  // pay any amount of mana
  scripted("Test Tithe", "Sorcery", "{0}", [spell([{ payAny: { as: "n" } }, { gainLife: { amount: { times: ["$n", 2] } } }])]),
  // excess damage
  scripted("Test Slice", "Instant", "{0}", [spell([{ dealDamage: { amount: 5, to: "$t", excess: "ex" } }, { gainLife: "$ex" }], { targets: [creatureTarget] })]),
  // extra and instant-speed loyalty
  scripted("Test Oath", "Enchantment", "{0}", [stat([{ ruleEffect: { extraLoyalty: { select: { type: "planeswalker", controller: "you" } } } }])]),
  withLoyalty(scripted("Test Swift Walker", "Legendary Planeswalker — Tester", "{0}", [{ kind: "loyalty", loyalty: 1, effect: [{ gainLife: 1 }] }, stat([{ ruleEffect: { loyaltyInstant: "self" } }])]), "3"),
  // chosen name, can't activate except mana abilities
  scripted("Test Needle", "Artifact", "{0}", [{ kind: "replacement", replaces: { event: "enters", object: "self" }, with: [{ choose: { cardName: true, as: "nm" } }] }, stat([{ ruleEffect: { cantActivate: { select: { named: { chosen: true } } }, exceptMana: true } }])]),
  scripted("Test Rock", "Artifact", "{0}", [act("{0}", [{ gainLife: 1 }]), { kind: "mana", cost: "tap", add: "{C}" }]),
  // ability source
  scripted("Test Pinger", "Artifact", "{0}", [act("{0}", [{ gainLife: 1 }])]),
  scripted("Test Slime", "Instant", "{0}", [spell([{ counter: "$a" }, { destroy: { object: { sourceOf: "$a" } } }], { targets: [{ id: "a", select: { kind: "ability", source: { type: "artifact" } } }] })]),
  // equip reduction
  scripted("Test Smithy", "Enchantment", "{0}", [stat([{ costReduction: { abilities: { controller: "you" }, equip: true, amount: 2 } }])]),
  scripted("Test Champion", "Creature — Soldier", "{0}", [stat([{ costReduction: { abilities: { controller: "you" }, equip: { target: "self" }, amount: 2 } }])], "2/2"),
  scripted("Test Heavy Club", "Artifact — Equipment", "{0}", [{ kind: "keyword", keyword: "equip", cost: "{2}" }, act("{2}", [{ gainLife: 1 }])]),
  // gain suspend
  scripted("Test Delay", "Instant", "{0}", [spell([{ suspend: { object: "$sp", counters: 1 } }], { targets: [{ id: "sp", select: { kind: "spell" } }] })]),
  room,
  flipper,
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.KILL, TC.QUICK_SPELL, TC.PLANESWALKER, TC.SLOW_SPELL];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">, more?: (s: GameState) => void) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures, JSON.stringify(r.failures)).toEqual([]);
    more?.(r.state);
  });
}

describe("rule fixes", () => {
  run("608.2h: a dies trigger reads its source's last known power, counters included", {
    setup: { seats: [{ hand: ["Test Kill"], battlefield: [{ card: "Test Grower", counters: { "+1/+1": 3 } }, "Swamp"] }, {}] },
    do: [{ cast: "Test Kill" }, { targets: ["Test Grower"] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [44, 40] }],
  });
  run("a spell moved off the stack is bound with as and noted with link", {
    setup: { seats: [{ battlefield: ["Test Pool"] }, { hand: ["Quick Thought"], battlefield: ["Island"] }] },
    do: [{ passTo: { seat: 1, step: "main1" } }, { cast: "Quick Thought" }, { resolve: true }, { passTo: { seat: 0, step: "main1" } }, { activate: "Test Pool" }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Quick Thought"] }, { life: [42, 40] }],
  });
  run("607.2a: link adds to the cards already noted", {
    setup: { seats: [{ battlefield: ["Test Linker", "Grizzly Bears", "Hill Giant"] }, {}] },
    do: [{ activate: "Test Linker" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { activate: "Test Linker" }, { targets: ["Hill Giant"] }, { resolve: true }, { activate: "Test Linker", ability: 1 }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("601.2b: an unpayable tap option isn't offered in a choice of additional costs", {
    setup: { seats: [{ hand: ["Test Protocol"], battlefield: ["Island", "Island"] }, {}] },
    do: [{ cast: "Test Protocol" }, { resolve: true }],
    expect: [{ life: [41, 40] }, { tapped: "Island", count: 2 }],
  });
  run("613.8: a granted static ability applies in the layer that granted it", {
    setup: { seats: [{ battlefield: ["Test Rune", "Grizzly Bears", { card: "Test Club", attachedTo: "Grizzly Bears" }] }, {}] },
    expect: [{ keywords: "Grizzly Bears", has: ["lifelink"] }],
  });
  run("unless you sacrifice it: sacrificing the source, nothing else", {
    setup: { seats: [{ battlefield: ["Test Wraith", "Ornithopter"] }, {}] },
    do: [{ passTo: { seat: 0, step: "upkeep", turn: 2 } }, { resolve: true }, { check: [{ decision: "payOrNot", seat: 0 }] }, { pay: "auto" }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Wraith"] }, { zone: "battlefield", seat: 0, has: ["Ornithopter"] }, { life: [40, 40] }],
  });
  run("605.3a: an exile cost on a mana ability exiles the chosen card", {
    setup: { seats: [{ battlefield: ["Test Tender"], graveyard: ["Hill Giant"] }, {}] },
    do: [{ mana: "Test Tender", color: "R" }, { choose: ["Hill Giant"] }],
    expect: [{ zone: "exile", has: ["Hill Giant"] }, { pool: { R: 1 }, seat: 0 }],
  });
  run("605.3a: with nothing to exile the mana ability can't be activated", {
    setup: { seats: [{ battlefield: ["Test Tender"] }, {}] },
    do: [{ mana: "Test Tender", color: "R" }],
    expect: [{ tapped: "Test Tender", is: false }],
  });
});

describe("more blocks", () => {
  run("303.4: an Aura names the player it enchants", {
    setup: { seats: [{ hand: ["Test Curse"] }, { library: ["Forest", "Forest"] }] },
    do: [{ cast: "Test Curse" }, { targets: ["player:1"] }, { resolve: true }, { passTo: { seat: 1, step: "draw" } }, { resolve: true }],
    expect: [{ life: [40, 39] }],
  });
  run("708.8: turnFaceUp and the turnedFaceUp trigger; faceDown in a selector", {
    setup: { seats: [{ hand: ["Test Morpher", "Test Hidden Count", "Test Unveil"], battlefield: ["Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Morpher", via: "morph" }, { resolve: true }, { cast: "Test Hidden Count" }, { resolve: true }, { check: [{ life: [41, 40] }] }, { cast: "Test Unveil" }, { resolve: true }, { resolve: true }],
    expect: [{ faceDown: "Test Morpher", is: false }, { life: [47, 40] }],
  });
  run("702.168: disguise is cast face down, has ward {2}, and turns face up for its cost", {
    setup: { seats: [{ hand: ["Test Masked"], battlefield: ["Swamp", "Swamp", "Swamp", "Swamp"] }, {}] },
    do: [{ cast: "Test Masked", via: "morph" }, { resolve: true }, { check: [{ keywords: "Test Masked", has: ["ward"] }] }, { special: "turnFaceUp", card: "Test Masked" }],
    expect: [{ faceDown: "Test Masked", is: false }, { chars: "Test Masked", power: 3 }],
  });
  run("104.3: a trigger on a player losing the game", {
    setup: { seats: [{ hand: ["Test Doom"], battlefield: ["Test Mourner"] }, {}, {}] },
    do: [{ cast: "Test Doom" }, { targets: ["player:1"] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [50, -59, 40] }],
  });
  run("709.5i: fully unlocking a Room", {
    setup: { seats: [{ hand: ["Test Hall // Test Attic"], battlefield: ["Test Locksmith", "Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Hall" }, { resolve: true }, { check: [{ life: [40, 40] }] }, { special: "unlockRoom", card: "Test Hall // Test Attic", door: 1 }, { resolve: true }],
    expect: [{ life: [47, 40] }],
  });
  run("701.28: transformsInto triggers on the face it became", {
    setup: { seats: [{ battlefield: ["Test Dawn // Test Dusk"] }, {}] },
    do: [{ activate: "Test Dawn" }, { resolve: true }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("508.4: a card put onto the battlefield attacking asks which player it attacks", {
    setup: { seats: [{ hand: ["Hill Giant"], battlefield: ["Test Ambush"] }, {}, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Test Ambush": "player:1" } }, { resolve: true }, { check: [{ decision: "chooseOpponent", seat: 0 }] }, { player: 2 }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Hill Giant"] }],
  }, (s) => {
    const giant = s.combat!.attackers.find((a) => a.id !== s.combat!.attackers[0].id);
    expect(giant?.target).toEqual({ p: 2 });
  });
  run("107.1b: pay any amount of mana", {
    setup: { seats: [{ hand: ["Test Tithe"], battlefield: ["Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Tithe" }, { resolve: true }, { refused: { number: 4 } }, { number: 3 }],
    expect: [{ life: [46, 40] }, { tapped: "Forest", count: 3 }],
  });
  run("120.10: dealDamage binds the excess damage", {
    setup: { seats: [{ hand: ["Test Slice"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Slice" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("606.3: extraLoyalty lets a planeswalker activate twice; loyaltyInstant at instant speed", {
    setup: { seats: [{ battlefield: ["Test Oath", "Test Swift Walker"] }, {}] },
    do: [{ activate: "Test Swift Walker" }, { activate: "Test Swift Walker" }, { resolve: true }, { resolve: true }, { refused: { activate: "Test Swift Walker" } }],
    expect: [{ life: [42, 40] }],
  });
  run("607.2d: the chosen name; cantActivate exceptMana spares mana abilities", {
    setup: { seats: [{ hand: ["Test Needle"], battlefield: ["Test Rock"] }, {}] },
    do: [{ cast: "Test Needle" }, { resolve: true }, { cardName: "Test Rock" }, { refused: { activate: "Test Rock" } }, { mana: "Test Rock" }],
    expect: [{ pool: { C: 1 }, seat: 0 }],
  });
  run("113.7: an ability's source in a selector and sourceOf", {
    setup: { seats: [{ battlefield: ["Test Pinger"] }, { hand: ["Test Slime"] }] },
    do: [{ activate: "Test Pinger" }, { pass: true }, { cast: "Test Slime", seat: 1 }, { targets: ["Test Pinger"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Pinger"] }, { life: [40, 40] }],
  });
  run("equip: true reduces only equip abilities", {
    setup: { seats: [{ battlefield: ["Test Smithy", "Test Heavy Club", "Grizzly Bears", "Forest", "Forest"] }, {}] },
    do: [{ activate: "Test Heavy Club" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { activate: "Test Heavy Club", ability: 1 }, { resolve: true }],
    expect: [{ attached: "Test Heavy Club", to: "Grizzly Bears" }, { life: [41, 40] }, { tapped: "Forest", count: 2 }],
  });
  run("equip: { target } reduces only equip abilities that target a matching creature", {
    setup: { seats: [{ battlefield: ["Test Champion", "Test Heavy Club", "Grizzly Bears", "Forest", "Forest"] }, {}] },
    do: [{ activate: "Test Heavy Club" }, { targets: ["Test Champion"] }, { resolve: true }, { activate: "Test Heavy Club" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ attached: "Test Heavy Club", to: "Grizzly Bears" }, { tapped: "Forest", count: 2 }],
  });
  run("702.62: a countered spell gains suspend and is cast when the last counter comes off", {
    setup: { seats: [{ hand: ["Test Delay"] }, { hand: ["Slow Thought"], battlefield: ["Swamp", "Swamp"] }] },
    do: [{ passTo: { seat: 1, step: "main1" } }, { cast: "Slow Thought" }, { pass: true }, { cast: "Test Delay", seat: 0 }, { targets: ["Slow Thought"] }, { resolve: true }, { check: [{ zone: "exile", has: ["Slow Thought"] }] }, { passTo: { seat: 1, step: "upkeep" } }, { resolve: true }, { resolve: true }, { choose: ["Slow Thought"] }],
    expect: [{ zone: "stack", has: ["Slow Thought"] }],
  });
  run("doubleCounters kind doubles only that kind", {
    setup: { seats: [{ hand: ["Test Doubler"], battlefield: [{ card: "Grizzly Bears", counters: { "+1/+1": 2, charge: 3 } }] }, {}] },
    do: [{ cast: "Test Doubler" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 4 }, { counters: "Grizzly Bears", kind: "charge", is: 3 }],
  });
  run("702.114: devoid makes it colorless", {
    setup: { seats: [{ battlefield: ["Test Void"] }, {}] },
    do: [],
    expect: [{ chars: "Test Void", colors: [] }],
  });
  run("702.112: renown once; 701.39: bolster the least toughness", {
    setup: { seats: [{ hand: ["Test Rallier"], battlefield: ["Test Hero", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Rallier" }, { resolve: true }, { check: [{ counters: "Test Hero", kind: "+1/+1", is: 2 }] }, { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Test Hero": "player:1" } }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ counters: "Test Hero", kind: "+1/+1", is: 4 }, { life: [40, 36] }],
  });
});
