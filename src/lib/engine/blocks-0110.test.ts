// Engine 0.11.0 blocks: the sacrificed event (701.21a), mana with a spending restriction (106.6) and "can't be
// countered" mana, X in activated costs and loyalty -X (107.3, 606.4), token copies and enter-as-a-copy with
// exceptions (707.9), mana spent on a spell and converge (601.2h, 207.2c), conditions over each player, halfUp /
// halfDown, "your second card / spell each turn" (121.2), cards drawn and spells cast this turn, "attacks each
// combat if able" (508.1d) and goad (701.15), "tap an untapped creature you control" as a cost (701.26a), exiling a
// card from your hand as a cost (118.3), tokens that enter tapped and attacking (508.4) and myriad (702.116).
// Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";

const stat = (effect: Record<string, unknown>) => ({ kind: "static", effects: [effect] });
const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });

/** A test card with its own tokens (a script's `tokens` list). */
function withTokens(c: CardDef, tokens: Record<string, unknown>[]): CardDef {
  return { ...c, script: { ...(c.script as object), tokens } as unknown as CardDef["script"] };
}

const SOLDIER = { id: "soldier", name: "Soldier", types: ["creature"], subtypes: ["Soldier"], colors: ["white"], pt: [1, 1], abilities: [] };
const walker = scripted("Minus Walker", "Legendary Planeswalker — Tester", "{2}{W}", [{ kind: "loyalty", loyalty: "-X", effect: [{ gainLife: { amount: { x: true } } }] }]);
const MINUS_WALKER: CardDef = { ...walker, faces: [{ ...walker.faces[0], loyalty: "3" }] };

const TEST_CARDS: CardDef[] = [
  // the sacrificed event
  scripted("Bone Altar", "Artifact", "{1}", [{ kind: "mana", cost: [{ sacrifice: { select: { type: "creature" } } }], add: "{C}{C}" }]),
  scripted("Altar Watcher", "Enchantment", "{1}", [trig({ event: "sacrificed", player: "you", object: { type: "creature" } }, [{ gainLife: 1 }])]),
  // restricted mana
  scripted("Creature Well", "Land", null, [{ kind: "mana", cost: "tap", add: "{C}", spend: { spells: { type: "creature" } } }]),
  scripted("Sure Spring", "Land", null, [{ kind: "mana", cost: "tap", add: "{G}", spend: { spells: { type: "creature" }, uncounterable: true } }]),
  scripted("Tool Well", "Land", null, [{ kind: "mana", cost: "tap", add: "{C}", spend: { abilities: { type: "artifact" } } }]),
  scripted("Plain Totem", "Artifact", "{3}", [{ kind: "activated", cost: "{1}", effect: [{ gainLife: 1 }] }]),
  scripted("No Way", "Instant", "{U}", [spell([{ counter: "$t" }], { targets: [{ id: "t", select: { kind: "spell" } }] })]),
  // X in activated costs, loyalty -X
  scripted("X Totem", "Artifact", "{1}", [{ kind: "activated", cost: "{X}", effect: [{ gainLife: { amount: { x: true } } }] }]),
  MINUS_WALKER,
  // copies with exceptions
  scripted("Spirit Copy", "Sorcery", "{1}", [
    spell([{ copy: { object: "$t", except: { power: 1, toughness: 1, addSubtypes: ["Spirit"], abilities: [{ keyword: "haste" }] }, as: "c" } }], { targets: [{ id: "t", select: { type: "creature" } }] }),
  ]),
  scripted("Named Clone", "Creature — Shapeshifter", "{3}", [
    {
      kind: "replacement",
      self: true,
      replaces: { event: "enters", object: "self" },
      with: [
        { choose: { select: { type: "creature", zone: "battlefield" }, as: "orig" } },
        { continuous: { affects: "self", do: { copyOf: { of: "$orig", except: { name: "Named Clone" } } } } },
      ],
    },
  ], "0/0"),
  // mana spent, converge, halves
  scripted("Spectrum Gift", "Sorcery", "{2}", [spell([{ gainLife: { amount: { manaSpent: { of: "self", colors: true } } } }])]),
  scripted("Half Gift", "Sorcery", "{0}", [spell([{ gainLife: { amount: { halfUp: 3 } } }, { gainLife: { amount: { halfDown: 3 } } }])]),
  // conditions over players
  scripted("Land Envy", "Enchantment", "{0}", [
    trig({ event: "enters", object: "self" }, [{ draw: 1 }], { if: { anyPlayer: { players: "opponents", as: "p", if: { compare: [{ count: { type: "land", controller: "$p" } }, ">", { count: { type: "land", controller: "you" } }] } } } }),
  ]),
  scripted("Even Ground", "Enchantment", "{0}", [
    trig({ event: "enters", object: "self" }, [{ gainLife: 5 }], { if: { eachPlayer: { players: "each", as: "p", if: { compare: [{ life: "$p" }, "==", 40] } } } }),
  ]),
  // nth draw and cast, counts this turn
  scripted("Double Draw", "Sorcery", "{0}", [spell([{ draw: 2 }])]),
  scripted("Second Sight", "Enchantment", "{0}", [trig({ event: "draw", player: "you", nth: 2 }, [{ gainLife: 1 }])]),
  scripted("Second Wind", "Enchantment", "{0}", [trig({ event: "cast", by: "you", nth: 2 }, [{ gainLife: 1 }])]),
  scripted("Tally Rite", "Sorcery", "{0}", [
    spell([{ gainLife: { amount: { cardsDrawn: "you" } } }, { gainLife: { amount: { times: [10, { castThisTurn: { types: ["instant"] } }] } } }, { gainLife: { amount: { times: [100, { castThisTurn: { by: "anyone", sum: "manaValue" } }] } } }]),
  ]),
  // attack requirements
  scripted("Berserker", "Creature — Human Berserker", "{R}", [stat({ ruleEffect: { mustAttack: "self" } })], "2/2"),
  scripted("Taunt", "Sorcery", "{R}", [spell([{ goad: "$t" }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // tap untapped creatures as a cost, exile from hand as a cost
  scripted("Drum Circle", "Artifact", "{1}", [{ kind: "activated", cost: [{ tapUntapped: { select: { type: "creature" }, count: 2 } }], effect: [{ gainLife: 2 }] }]),
  scripted("Beat Drum", "Artifact", "{1}", [{ kind: "mana", cost: ["tap", { tapUntapped: { select: { type: "creature" } } }], add: { anyColor: 1 } }]),
  scripted("Blue Bargain", "Instant", "{3}{U}{U}", [
    { kind: "cost", name: "exileBlue", alternative: [{ exile: { select: { zone: "hand", owner: "you", kind: "card", color: "blue", other: true } } }] },
    spell([{ gainLife: 3 }]),
  ]),
  // attacking tokens, myriad
  withTokens(scripted("Banner Hero", "Creature — Human Knight", "{W}", [trig({ event: "attacks", object: "self" }, [{ createToken: { token: "soldier", count: 2, tapped: true, attacking: true } }])], "1/1"), [SOLDIER]),
  scripted("Myriad Imp", "Creature — Imp", "{B}", [{ kind: "keyword", keyword: "myriad" }], "2/2"),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.WASTES_GOLEM, TC.QUICK_SPELL, TC.KILL];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

const toAttack = { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } };

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema check refuses misused new fields", () => {
  const bad = scripted("Bad Card", "Enchantment", "{1}", [
    trig({ event: "enters", object: "self", nth: 2 }, [{ gainLife: { amount: { castThisTurn: { by: "you", kinds: ["instant"] } } } }]),
    { kind: "activated", cost: [{ tapUntapped: { count: 2 } }], effect: [{ createToken: { token: "Treasure", attacking: 5 } }] },
    { kind: "mana", cost: "tap", add: "{C}", spend: { spells: { type: "creature" }, sometimes: true } },
    trig({ event: "draw", player: "you" }, [{ draw: 1 }], { if: { samePlayer: ["you"] } }),
    spell([{ copy: { object: "self", except: { flavor: "new" } } }]),
  ]);
  const v = validateScript({ ...(bad.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: "Bad Card", faces: 1 });
  expect(v.ok).toBe(false);
  const text = v.ok ? "" : formatErrors(v.errors);
  expect(text).toMatch(/nth is a whole number/);
  expect(text).toMatch(/unknown field "kinds" in castThisTurn/);
  expect(text).toMatch(/tapUntapped is \{ select, count\? \}/);
  expect(text).toMatch(/attacking is true/);
  expect(text).toMatch(/sometimes/);
  expect(text).toMatch(/samePlayer is \[player, player\]/);
  expect(text).toMatch(/flavor/);
});

describe("701.21a: the sacrificed event", () => {
  run("sacrificing a creature for mana triggers it", {
    setup: { seats: [{ battlefield: ["Bone Altar", "Altar Watcher", "Grizzly Bears"] }, {}] },
    do: [{ mana: "Bone Altar" }, { choose: ["Grizzly Bears"] }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [41, 40] }, { zone: "graveyard", seat: 0, has: ["Grizzly Bears"] }],
  });
  run("a creature destroyed isn't sacrificed", {
    setup: { seats: [{ hand: ["Test Kill"], battlefield: ["Altar Watcher", "Grizzly Bears", "Swamp"] }, {}] },
    do: [{ cast: "Test Kill" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ life: [40, 40] }, { zone: "graveyard", seat: 0, has: ["Grizzly Bears"] }, { stack: 0 }],
  });
});

describe("106.6: mana with a spending restriction", () => {
  run("it pays for a creature spell", {
    setup: { seats: [{ hand: ["Eldrazi Drone"], battlefield: ["Creature Well"] }, {}] },
    do: [{ mana: "Creature Well" }, { check: [{ pool: { C: 1 } }] }, { cast: "Eldrazi Drone" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Eldrazi Drone"] }, { pool: { C: 0 } }],
  });
  run("it can't pay for a noncreature spell, so the cast rolls back", {
    setup: { seats: [{ hand: ["Plain Totem"], battlefield: ["Creature Well", "Plains", "Plains"] }, {}] },
    do: [{ mana: "Creature Well" }, { mana: "Plains" }, { mana: "Plains" }, { cast: "Plain Totem" }],
    expect: [{ event: "castRolledBack" }, { zone: "hand", seat: 0, has: ["Plain Totem"] }, { pool: { C: 1, W: 2 } }],
  });
  run("106.4: it empties as the step ends", {
    setup: { seats: [{ battlefield: ["Creature Well"] }, {}] },
    do: [{ mana: "Creature Well" }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ pool: { C: 0 } }],
  });
  run("ability mana pays an artifact's ability", {
    setup: { seats: [{ battlefield: ["Tool Well", "Plain Totem"] }, {}] },
    do: [{ mana: "Tool Well" }, { activate: "Plain Totem", ability: 0 }, { resolve: true }],
    expect: [{ life: [41, 40] }, { pool: { C: 0 } }],
  });
  run("a spell paid with Cavern-style mana can't be countered", {
    setup: { seats: [{ hand: ["Grizzly Bears"], battlefield: ["Sure Spring", "Forest"] }, { hand: ["No Way"], battlefield: ["Island"] }] },
    do: [{ mana: "Sure Spring" }, { mana: "Forest" }, { cast: "Grizzly Bears" }, { pass: true }, { cast: "No Way", seat: 1 }, { targets: ["Grizzly Bears"] }, { resolve: true }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }, { zone: "graveyard", seat: 1, has: ["No Way"] }],
  });
});

describe("107.3, 606.4: X in activated costs", () => {
  run("{X} in an activated ability", {
    setup: { seats: [{ battlefield: ["X Totem", "Plains", "Plains"] }, {}] },
    do: [{ activate: "X Totem", ability: 0 }, { x: 2 }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("loyalty -X removes X counters", {
    setup: { seats: [{ battlefield: [{ card: "Minus Walker", counters: { loyalty: 3 } }] }, {}] },
    do: [{ activate: "Minus Walker", ability: 0 }, { x: 2 }, { resolve: true }],
    expect: [{ life: [42, 40] }, { counters: "Minus Walker", kind: "loyalty", is: 1 }],
  });
  run("X can't be more than the loyalty", {
    setup: { seats: [{ battlefield: [{ card: "Minus Walker", counters: { loyalty: 3 } }] }, {}] },
    do: [{ activate: "Minus Walker", ability: 0 }, { refused: { x: 4 } }],
    expect: [{ counters: "Minus Walker", kind: "loyalty", is: 3 }],
  });
});

describe("707.9: copies with exceptions", () => {
  run("a token copy of an opponent's creature that's 1/1, a Spirit and has haste", {
    setup: { seats: [{ hand: ["Spirit Copy"], battlefield: ["Mountain"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Spirit Copy" }, { targets: ["Hill Giant"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Hill Giant"], count: 2 }, { keywords: "Hill Giant@0", has: ["haste"] }, { chars: "Hill Giant@0", power: 1, toughness: 1, subtypes: ["Giant", "Spirit"] }, { chars: "Hill Giant@1", power: 3, toughness: 3 }],
  });
  run("a permanent that enters as a copy keeps its own name", {
    setup: { seats: [{ hand: ["Named Clone"], battlefield: ["Hill Giant", "Plains", "Plains", "Plains"] }, {}] },
    do: [{ cast: "Named Clone" }, { resolve: true }],
    expect: [{ chars: "Named Clone", power: 3, toughness: 3 }],
  });
});

describe("601.2h: mana spent, and numbers", () => {
  run("converge: the colors of mana spent", {
    setup: { seats: [{ hand: ["Spectrum Gift"], battlefield: ["Forest", "Plains"] }, {}] },
    do: [{ cast: "Spectrum Gift" }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("halfUp and halfDown", {
    setup: { seats: [{ hand: ["Half Gift"] }, {}] },
    do: [{ cast: "Half Gift" }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
});

describe("conditions over each player", () => {
  run("anyPlayer: an opponent with more lands", {
    setup: { seats: [{ hand: ["Land Envy"] }, { battlefield: ["Plains"] }] },
    do: [{ cast: "Land Envy" }, { resolve: true }, { resolve: true }],
    expect: [{ handSize: 1 }],
  });
  run("anyPlayer: nobody has more", {
    setup: { seats: [{ hand: ["Land Envy"], battlefield: ["Plains"] }, { battlefield: ["Plains"] }] },
    do: [{ cast: "Land Envy" }, { resolve: true }],
    expect: [{ handSize: 0 }, { stack: 0 }],
  });
  run("eachPlayer: every player at 40", {
    setup: { seats: [{ hand: ["Even Ground"] }, {}] },
    do: [{ cast: "Even Ground" }, { resolve: true }, { resolve: true }],
    expect: [{ life: [45, 40] }],
  });
});

describe("121.2: draws and spells this turn", () => {
  run("the second card drawn this turn triggers, the first doesn't", {
    setup: { seats: [{ hand: ["Double Draw"], battlefield: ["Second Sight"] }, {}] },
    do: [{ cast: "Double Draw" }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [41, 40] }, { handSize: 2 }],
  });
  run("the second spell cast this turn triggers", {
    setup: { seats: [{ hand: ["Double Draw", "Half Gift"], battlefield: ["Second Wind"] }, {}] },
    do: [{ cast: "Double Draw" }, { check: [{ stack: 1 }] }, { resolve: true }, { cast: "Half Gift" }, { check: [{ stack: 2 }] }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
  run("cardsDrawn and castThisTurn count this turn", {
    setup: { seats: [{ hand: ["Double Draw", "Quick Thought", "Tally Rite"], battlefield: ["Island"] }, {}] },
    do: [{ cast: "Double Draw" }, { resolve: true }, { cast: "Quick Thought" }, { resolve: true }, { cast: "Tally Rite" }, { resolve: true }],
    // 2 drawn, 1 instant, mana values 0 + 1 + 0 = 1
    expect: [{ life: [152, 40] }],
  });
});

describe("508.1d, 701.15: attack requirements", () => {
  run("a creature that attacks each combat if able can't stay home", {
    setup: { seats: [{ battlefield: ["Berserker", "Grizzly Bears"] }, {}] },
    do: [toAttack, { refused: { attack: { "Grizzly Bears": "player:1" } } }, { attack: { Berserker: "player:1" } }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ life: [40, 38] }],
  });
  run("the default answer attacks with it", {
    setup: { seats: [{ battlefield: ["Berserker"] }, {}] },
    do: [toAttack, { default: true }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ life: [40, 38] }],
  });
  run("a goaded creature attacks, and not the player who goaded it", {
    setup: { seats: [{ hand: ["Taunt"], battlefield: ["Mountain"] }, { battlefield: ["Grizzly Bears"] }, {}] },
    do: [
      { cast: "Taunt" },
      { targets: ["Grizzly Bears"] },
      { resolve: true },
      { passTo: { seat: 1, step: "declareAttackers", decision: "declareAttackers" } },
      { refused: { attack: {} } },
      { refused: { attack: { "Grizzly Bears": "player:0" } } },
      { attack: { "Grizzly Bears": "player:2" } },
      { passTo: { seat: 1, step: "main2" } },
    ],
    expect: [{ life: [40, 40, 38] }],
  });
});

describe("701.26a, 118.3: tapping and exiling as costs", () => {
  run("tap two untapped creatures you control", {
    setup: { seats: [{ battlefield: ["Drum Circle", "Grizzly Bears", "Savannah Lions", "Hill Giant"] }, {}] },
    do: [{ activate: "Drum Circle", ability: 0 }, { choose: ["Grizzly Bears", "Hill Giant"] }, { resolve: true }],
    expect: [{ life: [42, 40] }, { tapped: "Grizzly Bears" }, { tapped: "Hill Giant" }, { tapped: "Savannah Lions", is: false }],
  });
  run("too few untapped creatures: rolled back", {
    setup: { seats: [{ battlefield: ["Drum Circle", "Grizzly Bears"] }, {}] },
    do: [{ activate: "Drum Circle", ability: 0 }],
    expect: [{ event: "castRolledBack" }, { tapped: "Grizzly Bears", is: false }, { stack: 0 }],
  });
  run("a mana ability that taps another creature", {
    setup: { seats: [{ battlefield: ["Beat Drum", "Grizzly Bears"] }, {}] },
    do: [{ mana: "Beat Drum", color: "R" }, { choose: ["Grizzly Bears"] }],
    expect: [{ pool: { R: 1 } }, { tapped: "Grizzly Bears" }, { tapped: "Beat Drum" }],
  });
  run("exile a blue card from your hand instead of the mana cost", {
    setup: { seats: [{ hand: ["Blue Bargain", "Quick Thought", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Blue Bargain", via: "exileBlue" }, { choose: ["Quick Thought"] }, { resolve: true }],
    expect: [{ life: [43, 40] }, { zone: "exile", has: ["Quick Thought"] }, { zone: "hand", seat: 0, has: ["Grizzly Bears"] }],
  });
});

describe("508.4, 702.116: creatures that enter attacking", () => {
  run("two tokens enter tapped and attacking (no attack triggers of their own)", {
    setup: { seats: [{ battlefield: ["Banner Hero"] }, {}] },
    do: [toAttack, { attack: { "Banner Hero": "player:1" } }, { resolve: true }, { check: [{ tapped: "Soldier" }] }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ life: [40, 37] }],
  });
  run("myriad: a copy attacks each other opponent and is exiled at end of combat", {
    setup: { seats: [{ battlefield: ["Myriad Imp"] }, {}, {}] },
    do: [toAttack, { attack: { "Myriad Imp": "player:1" } }, { resolve: true }, { yes: true }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ life: [40, 38, 38] }, { zone: "battlefield", seat: 0, has: ["Myriad Imp"], count: 1 }],
  });
  run("myriad is optional", {
    setup: { seats: [{ battlefield: ["Myriad Imp"] }, {}, {}] },
    do: [toAttack, { attack: { "Myriad Imp": "player:1" } }, { resolve: true }, { yes: false }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ life: [40, 38, 40] }],
  });
});
