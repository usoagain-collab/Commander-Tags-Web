// Engine 0.10.0 blocks: casting and playing from other zones by permission (601.3, 305.1), "as though it had
// flash" (702.8a, 601.3e), casting without paying the mana cost while resolving (608.2g, 118.9), the attacking /
// blocking selectors (508.1, 509.1), mixed mana bundles (106.1), mana abilities that cost life or a sacrifice
// (605.1a, 118.3), X in enters-with counters (107.3m), "triggers an additional time" (603.2d), additional combat
// phases (500.8), a modal trigger with no mode (603.3c), new targets and changed targets (115.7, 707.10c),
// reflexive triggers (603.12) and "a spell with a single target" (115.9a). Small test cards, so each test checks
// the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";

const stat = (effect: Record<string, unknown>) => ({ kind: "static", effects: [effect] });
const ANY_TARGET = { anyOf: [{ type: ["creature", "planeswalker", "battle"] }, { kind: "player" }] };

const TEST_CARDS: CardDef[] = [
  // permissions
  scripted("Grave Gardener", "Artifact", "{1}", [stat({ permission: { from: "graveyard", what: "lands" } })]),
  scripted("Open Mind", "Enchantment", "{1}", [stat({ permission: { from: "hand", what: "spells", free: true } })]),
  scripted("Yard Keeper", "Artifact", "{1}", [stat({ permission: { from: "graveyard", what: "cards", select: { kind: "permanent" }, turn: "yours", limit: "eachPermanentType" } })]),
  scripted("Peek Ahead", "Sorcery", "{R}", [
    { kind: "spell", effect: [{ look: { top: 1, as: "seen" } }, { exile: { objects: "$seen", as: "ex" } }, { grantPermission: { objects: "$ex" } }] },
  ]),
  // flash
  scripted("Quick Banner", "Artifact", "{1}", [stat({ ruleEffect: { flash: { type: "creature" } } })]),
  scripted("Fast Wind", "Instant", "{U}", [{ kind: "spell", effect: [{ ruleEffect: { flash: true, duration: "endOfTurn" } }] }]),
  // casting without paying the mana cost
  scripted("Free Gift", "Sorcery", "{1}", [{ kind: "spell", effect: [{ castSpell: { from: "hand", select: { manaValue: { "<=": 2 } }, free: true, as: "cast" } }] }]),
  // attacking and blocking selectors
  scripted("Charge Banner", "Enchantment", "{1}", [stat({ continuous: { layer: "7c", affects: { type: "creature", controller: "you", attacking: true }, do: { modifyPT: [1, 0] } } })]),
  scripted("Iron Gate", "Artifact", "{1}", [{ kind: "replacement", replaces: { event: "damage", combat: true, to: { type: "creature", controller: "you", attacking: true } }, with: { prevent: "all" } }]),
  // mixed bundles, life and sacrifice costs
  scripted("Split Spring", "Land", null, [{ kind: "mana", cost: ["{R/G}", "tap"], add: { combination: ["R", "G"], amount: 2 } }]),
  scripted("Pain Gem", "Artifact", "{1}", [{ kind: "mana", cost: ["tap", { payLife: 1 }], add: { oneOf: ["R", "G"] } }]),
  scripted("Bone Altar", "Artifact", "{1}", [{ kind: "mana", cost: [{ sacrifice: { select: { type: "creature" } } }], add: "{C}{C}" }]),
  // X in enters-with counters
  scripted("Growth Hydra", "Creature — Hydra", "{X}{G}", [
    { kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: { enterWithCounters: { kind: "+1/+1", amount: { x: true } } } },
  ], "0/0"),
  // triggers an additional time
  scripted("Friendly Greeter", "Creature — Human", "{W}", [{ kind: "triggered", when: { event: "enters", object: "self" }, effect: [{ gainLife: 1 }] }], "1/1"),
  scripted("Echo Hall", "Artifact", "{1}", [stat({ ruleEffect: { triggerAgain: { when: { event: "enters", object: { type: "creature" } } } } })]),
  // additional combat
  scripted("War Drums", "Sorcery", "{R}", [{ kind: "spell", effect: [{ additionalCombat: { main: true } }] }]),
  // a modal trigger
  scripted("Choice Golem", "Artifact Creature — Golem", "{1}", [
    { kind: "triggered", when: { event: "enters", object: "self" }, modes: { count: { min: 0, max: 1 }, options: [{ effect: [{ gainLife: 2 }] }, { effect: [{ draw: 1 }] }] } },
  ], "1/1"),
  // targets
  scripted("Zap", "Instant", "{R}", [{ kind: "spell", targets: [{ id: "t", select: ANY_TARGET }], effect: [{ dealDamage: { amount: 1, to: "$t" } }] }]),
  scripted("Twist", "Instant", "{U}", [
    { kind: "spell", targets: [{ id: "t", select: { kind: "spell", targetCount: 1 } }], effect: [{ chooseNewTargets: { object: "$t", change: true, single: true } }] },
  ]),
  scripted("Echo Spell", "Instant", "{R}", [
    { kind: "spell", targets: [{ id: "t", select: { kind: "spell", type: ["instant", "sorcery"] } }], effect: [{ copy: { object: "$t", as: "c" } }, { chooseNewTargets: { object: "$c" } }] },
  ]),
  scripted("Lightning Rod", "Artifact Creature — Golem", "{2}", [
    { kind: "activated", cost: "{1}", targets: [{ id: "t", select: { kind: "spell" } }], effect: [{ chooseNewTargets: { object: "$t", to: "self" } }] },
  ], "0/4"),
  // reflexive trigger
  scripted("Bargain Shrine", "Enchantment", "{1}", [
    {
      kind: "activated",
      cost: "{0}",
      effect: [
        { let: { gone: 0 } },
        { may: { prompt: "Sacrifice a creature?", do: [{ sacrifice: { select: { type: "creature" }, count: 1, as: "gone" } }] } },
        { reflexive: { if: "$gone", targets: [{ id: "p", select: { kind: "player", player: "opponent" } }], effect: [{ loseLife: { amount: 3, player: "$p" } }] } },
      ],
    },
  ]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.COLOSSUS, TC.QUICK_SPELL, TC.SLOW_SPELL, TC.TWIN];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema check refuses misused new fields", () => {
  const bad = scripted("Bad Card", "Enchantment", "{1}", [
    stat({ permission: { from: "graveyard", limit: "twice" } }),
    stat({ ruleEffect: { triggerAgain: { by: "you" } } }),
    { kind: "spell", effect: [{ grantPermission: { objects: "self", duration: "forAWhile" } }] },
  ]);
  const v = validateScript({ ...(bad.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: "Bad Card", faces: 1 });
  expect(v.ok).toBe(false);
  const text = v.ok ? "" : formatErrors(v.errors);
  expect(text).toMatch(/limit/);
  expect(text).toMatch(/triggerAgain takes when, source/);
  expect(text).toMatch(/forAWhile/);
});

describe("601.3, 305.1: permissions to play from other zones", () => {
  run("a land in the graveyard can be played, once a turn", {
    setup: { seats: [{ hand: ["Island"], battlefield: ["Grave Gardener"], graveyard: ["Forest"] }, {}] },
    do: [{ check: [{ legal: { kind: "playLand", card: "Forest" } }] }, { play: "Island" }],
    expect: [{ legal: { kind: "playLand", card: "Forest" }, is: false }],
  });
  run("an opponent's permission doesn't help you", {
    setup: { seats: [{ graveyard: ["Forest"] }, { battlefield: ["Grave Gardener"] }] },
    do: [],
    expect: [{ legal: { kind: "playLand", card: "Forest" }, is: false }],
  });
  run("118.9: a free permission casts from hand with no mana; paying normally still works", {
    setup: { seats: [{ hand: ["Big Colossus", "Grizzly Bears"], battlefield: ["Open Mind", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Big Colossus", via: "free" }, { resolve: true }, { cast: "Grizzly Bears" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Big Colossus", "Grizzly Bears"] }, { tapped: "Forest" }],
  });
  run("one permanent of each type from the graveyard each turn", {
    setup: { seats: [{ battlefield: ["Yard Keeper", "Forest", "Forest", "Plains"], graveyard: ["Grizzly Bears", "Savannah Lions", "Ornithopter"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }, { refused: { cast: "Savannah Lions" } }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }, { zone: "graveyard", seat: 0, has: ["Savannah Lions"] }],
  });
  run("611.2c: grantPermission covers the exiled card this turn only", {
    setup: { seats: [{ hand: ["Peek Ahead"], battlefield: ["Mountain", "Forest", "Forest"], library: ["Grizzly Bears", "Hill Giant", "Island", "Island"] }, {}] },
    do: [{ cast: "Peek Ahead" }, { resolve: true }, { check: [{ zone: "exile", has: ["Grizzly Bears"] }] }, { cast: "Grizzly Bears" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }],
  });
  run("the permission ends with the turn", {
    setup: { seats: [{ hand: ["Peek Ahead"], battlefield: ["Mountain", "Forest", "Forest"], library: ["Grizzly Bears", "Island", "Island", "Island"] }, {}] },
    do: [{ cast: "Peek Ahead" }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "main1" } }, { refused: { cast: "Grizzly Bears" } }],
    expect: [{ zone: "exile", has: ["Grizzly Bears"] }],
  });
});

describe("702.8a, 601.3e: as though it had flash", () => {
  run("a creature on the opponent's turn, but not a sorcery", {
    setup: { seats: [{ hand: ["Grizzly Bears", "Slow Thought"], battlefield: ["Quick Banner", "Forest", "Forest", "Swamp", "Swamp"] }, {}], active: 1 },
    do: [{ pass: true }, { cast: "Grizzly Bears", seat: 0 }, { resolve: true }, { refused: { cast: "Slow Thought" }, seat: 0 }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }, { zone: "hand", seat: 0, has: ["Slow Thought"] }],
  });
  run("a resolved effect lasts until end of turn", {
    setup: { seats: [{ hand: ["Fast Wind", "Grizzly Bears"], battlefield: ["Island", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Fast Wind" }, { resolve: true }, { passTo: { seat: 0, step: "beginCombat" } }, { cast: "Grizzly Bears" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }],
  });
});

describe("608.2g: cast a spell while another resolves", () => {
  run("only spells the selector allows, without paying", {
    setup: { seats: [{ hand: ["Free Gift", "Grizzly Bears", "Hill Giant"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Free Gift" }, { resolve: true }, { check: [{ choices: ["Grizzly Bears"], notChoices: ["Hill Giant"] }] }, { choose: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }, { zone: "hand", seat: 0, has: ["Hill Giant"] }, { event: "cast", times: 2 }],
  });
  run("casting is optional", {
    setup: { seats: [{ hand: ["Free Gift", "Grizzly Bears"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Free Gift" }, { resolve: true }, { choose: [] }],
    expect: [{ zone: "hand", seat: 0, has: ["Grizzly Bears"] }, { stack: 0 }],
  });
});

describe("508.1, 509.1: attacking selectors", () => {
  run("only attacking creatures get the bonus", {
    setup: { seats: [{ battlefield: ["Charge Banner", "Grizzly Bears", "Savannah Lions"] }, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "player:1" } }],
    expect: [{ chars: "Grizzly Bears", power: 3 }, { chars: "Savannah Lions", power: 2 }],
  });
  run("combat damage to your attacking creature is prevented, not to your blocker", {
    setup: { seats: [{ battlefield: ["Iron Gate", "Grizzly Bears"] }, { battlefield: ["Hill Giant"] }] },
    do: [
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Grizzly Bears": "player:1" } },
      { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } },
      { block: [["Hill Giant", "Grizzly Bears"]] },
      { passTo: { seat: 0, step: "main2" } },
    ],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }, { damage: "Hill Giant", is: 2 }],
  });
});

describe("106.1, 605.1a: mixed bundles and other costs of mana abilities", () => {
  run("a filter land adds the mixed bundle", {
    setup: { seats: [{ battlefield: ["Split Spring", "Mountain"] }, {}] },
    do: [{ mana: "Mountain" }, { mana: "Split Spring", bundle: "{R}{G}" }],
    expect: [{ pool: { R: 1, G: 1 } }, { tapped: "Split Spring" }],
  });
  run("a mana ability can cost life", {
    setup: { seats: [{ battlefield: ["Pain Gem"] }, {}] },
    do: [{ mana: "Pain Gem", color: "G" }],
    expect: [{ pool: { G: 1 } }, { life: [39, 40] }],
  });
  run("a mana ability can cost a sacrifice of another permanent", {
    setup: { seats: [{ battlefield: ["Bone Altar", "Grizzly Bears", "Savannah Lions"] }, {}] },
    do: [{ mana: "Bone Altar" }, { check: [{ decision: "chooseObjects", purpose: "sacrifice" }] }, { choose: ["Savannah Lions"] }],
    expect: [{ pool: { C: 2 } }, { zone: "graveyard", seat: 0, has: ["Savannah Lions"] }, { zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }],
  });
  run("no sacrifice, no mana", {
    setup: { seats: [{ battlefield: ["Bone Altar"] }, {}] },
    do: [{ refused: { mana: "Bone Altar" } }],
    expect: [{ pool: { C: 0 } }],
  });
});

describe("107.3m: X in enters-with counters", () => {
  run("the creature enters with X counters", {
    setup: { seats: [{ hand: ["Growth Hydra"], battlefield: ["Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Growth Hydra" }, { x: 2 }, { resolve: true }],
    expect: [{ chars: "Growth Hydra", power: 2, toughness: 2 }],
  });
});

describe("603.2d: triggers an additional time", () => {
  run("an entering creature's trigger triggers twice", {
    setup: { seats: [{ hand: ["Friendly Greeter"], battlefield: ["Echo Hall", "Plains"] }, {}] },
    do: [{ cast: "Friendly Greeter" }, { resolve: true }, { check: [{ decision: "orderTriggers" }] }, { default: true }, { resolve: true }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("an opponent's trigger doesn't", {
    setup: { seats: [{ battlefield: ["Echo Hall"] }, { hand: ["Friendly Greeter"], battlefield: ["Plains"] }], active: 1 },
    do: [{ cast: "Friendly Greeter" }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [40, 41] }],
  });
});

describe("500.8: additional combat phases", () => {
  run("an extra combat and main phase after this main phase", {
    setup: { seats: [{ hand: ["War Drums"], battlefield: ["Mountain", "Grizzly Bears", "Savannah Lions"] }, {}] },
    do: [
      { cast: "War Drums" },
      { resolve: true },
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Grizzly Bears": "player:1" } },
      { passTo: { seat: 0, step: "main2" } },
      { check: [{ life: [40, 38] }] },
      { passTo: { decision: "declareAttackers" } },
      { check: [{ turn: { seat: 0, number: 1, step: "declareAttackers" } }, { choices: ["Savannah Lions"], notChoices: ["Grizzly Bears"] }] },
      { attack: { "Savannah Lions": "player:1" } },
      { passTo: { seat: 1, step: "upkeep" } },
    ],
    expect: [{ life: [40, 36] }],
  });
  run("508.8: with nobody able to attack, the extra combat's steps after declare attackers are skipped", {
    setup: { seats: [{ hand: ["War Drums"], battlefield: ["Mountain"] }, {}] },
    do: [{ cast: "War Drums" }, { resolve: true }, { passTo: { seat: 1, step: "upkeep" } }],
    expect: [{ event: "phaseAdded" }, { turn: { seat: 1 } }],
  });
});

describe("603.3c: a modal trigger with no mode chosen", () => {
  run("is removed from the stack", {
    setup: { seats: [{ hand: ["Choice Golem"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Choice Golem" }, { resolve: true }, { modes: [] }],
    expect: [{ stack: 0 }, { life: [40, 40] }, { handSize: 0 }],
  });
});

describe("115.7, 707.10c: new targets", () => {
  run("a copy may take new targets", {
    setup: { seats: [{ hand: ["Zap", "Echo Spell"], battlefield: ["Mountain", "Mountain", "Grizzly Bears"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Zap" }, { targets: ["player:1"] }, { cast: "Echo Spell" }, { targets: ["Zap"] }, { resolve: true }, { targets: ["Hill Giant"] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [40, 39] }, { damage: "Hill Giant", is: 1 }, { event: "copied" }],
  });
  run("115.9a: only a spell with a single target, and the target must change", {
    setup: { seats: [{ hand: ["Twist"], battlefield: ["Island", "Grizzly Bears"] }, { hand: ["Zap"], battlefield: ["Mountain"] }], active: 1 },
    do: [{ cast: "Zap" }, { targets: ["Grizzly Bears"] }, { pass: true }, { cast: "Twist" }, { targets: ["Zap"] }, { resolve: true }, { check: [{ notChoices: ["Grizzly Bears"] }] }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ life: [40, 39] }, { damage: "Grizzly Bears", is: 0 }],
  });
  run("a spell with no targets can't be chosen", {
    setup: { seats: [{ hand: ["Twist"], battlefield: ["Island"] }, { hand: ["Slow Thought"], battlefield: ["Swamp", "Swamp"] }], active: 1 },
    do: [{ cast: "Slow Thought" }, { pass: true }, { cast: "Twist" }],
    expect: [{ event: "castRolledBack" }, { zone: "hand", seat: 0, has: ["Twist"] }],
  });
  run("115.7c: change the target to this creature", {
    setup: { seats: [{ battlefield: ["Lightning Rod", "Grizzly Bears", "Island"] }, { hand: ["Zap"], battlefield: ["Mountain"] }], active: 1 },
    do: [{ cast: "Zap" }, { targets: ["Grizzly Bears"] }, { pass: true }, { activate: "Lightning Rod", ability: 0 }, { targets: ["Zap"] }, { resolve: true }, { resolve: true }],
    expect: [{ damage: "Lightning Rod", is: 1 }, { damage: "Grizzly Bears", is: 0 }],
  });
});

describe("603.12: reflexive triggers", () => {
  run("when you do, it triggers and takes its target then", {
    setup: { seats: [{ battlefield: ["Bargain Shrine", "Grizzly Bears"] }, {}] },
    do: [{ activate: "Bargain Shrine", ability: 0 }, { resolve: true }, { yes: true }, { check: [{ decision: "chooseTargets" }] }, { targets: ["player:1"] }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [40, 37] }, { zone: "graveyard", seat: 0, has: ["Grizzly Bears"] }],
  });
  run("if you don't, nothing triggers", {
    setup: { seats: [{ battlefield: ["Bargain Shrine", "Grizzly Bears"] }, {}] },
    do: [{ activate: "Bargain Shrine", ability: 0 }, { resolve: true }, { yes: false }],
    expect: [{ stack: 0 }, { life: [40, 40] }],
  });
});
