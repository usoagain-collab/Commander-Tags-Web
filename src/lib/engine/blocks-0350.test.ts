// Engine 0.35.0: the engine round after cards 4001-5000. Rule fixes (a "without paying its mana cost" permission
// allows only that, X = 0 and sacrifice-0 ask nothing, "defending player" selectors, Time Lord, cast records with
// subtypes), designations (monstrous, suspected, saddled, goaded) and new keywords: monstrosity, saddle, level up,
// embalm, exhaust, training, mentor, devour, sunburst, squad, disturb, freerunning, sneak, enters prepared; vote, rad
// counters, finality counters, incubate, waterbend, mana of different colors, domain, duringStep.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { face, parseTypeLine } from "./cards";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, GameState } from "./types";

const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effects: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "static", effects, ...extra });
const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const act = (cost: unknown, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "activated", cost, effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const creatureTarget = { id: "t", select: { type: "creature" } };

const TEST_CARDS: CardDef[] = [
  // 118.9: a free permission
  scripted("Test Free Cast", "Sorcery", "{0}", [spell([{ exile: { select: { type: "creature", zone: "graveyard", controller: "you" }, as: "e" } }, { grantPermission: { objects: "$e", free: true, duration: "endOfTurn" } }])]),
  // X = 0 targets
  scripted("Test X Bolts", "Sorcery", "{X}", [spell([{ dealDamage: { amount: 1, to: "$t" } }], { targets: [{ id: "t", select: { type: "creature" }, count: { x: true } }] })]),
  scripted("Test Edict Zero", "Sorcery", "{0}", [spell([{ sacrifice: { select: { type: "creature" }, count: 0 } }, { gainLife: 1 }])]),
  // defending player
  scripted("Test Raider", "Creature — Human", "{0}", [trig({ event: "attacks", object: "self" }, [{ tap: { select: { type: "creature", controller: "defending" } } }])], "2/2"),
  // cast records with subtypes
  scripted("Test Otter Lover", "Enchantment", "{0}", [trig({ event: "cast", by: "you", nth: 1, nthOf: { subtypes: ["Otter"] } }, [{ gainLife: 3 }])]),
  scripted("Test Otter", "Creature — Otter", "{0}", [], "1/1"),
  // designations
  scripted("Test Monster", "Creature — Beast", "{0}", [kw("monstrosity", { amount: 3, cost: "{0}" }), trig({ event: "designated", mark: "monstrous", object: "self" }, [{ gainLife: 5 }])], "2/2"),
  scripted("Test Suspect", "Sorcery", "{0}", [spell([{ suspect: "$t" }], { targets: [creatureTarget] })]),
  scripted("Test Mount", "Creature — Horse", "{0}", [kw("saddle", { amount: 2 }), trig({ event: "attacks", object: "self" }, [{ if: { exists: { is: "self", marked: "saddled" } }, then: [{ draw: 1 }] }])], "3/3"),
  scripted("Test Goad", "Sorcery", "{0}", [spell([{ goad: "$t" }], { targets: [creatureTarget] })]),
  scripted("Test Goad Count", "Sorcery", "{0}", [spell([{ gainLife: { amount: { count: { type: "creature", goaded: true } } } }])]),
  // level up, embalm, exhaust
  scripted("Test Leveler", "Creature — Human", "{0}", [kw("levelUp", { cost: "{0}" }), stat([{ continuous: { affects: "self", do: { setBasePT: [4, 4] } } }], { if: { compare: [{ counters: { on: "self", kind: "level" } }, ">=", 2] } })], "1/1"),
  scripted("Test Mummy", "Creature — Human", "{0}", [kw("embalm", { cost: "{0}" })], "2/2"),
  scripted("Test Exhaust", "Artifact", "{0}", [act("{0}", [{ gainLife: 2 }], { limit: "exhaust" })]),
  // training, mentor
  scripted("Test Trainee", "Creature — Human", "{0}", [kw("training")], "1/1"),
  scripted("Test Mentor", "Creature — Human", "{0}", [kw("mentor")], "3/3"),
  // devour, sunburst
  scripted("Test Devourer", "Creature — Dragon", "{0}", [kw("devour", { amount: 2 })], "1/1"),
  scripted("Test Prism", "Artifact", "{W}{U}", [kw("sunburst")]),
  // squad, freerunning, sneak
  scripted("Test Squad", "Creature — Soldier", "{0}", [kw("squad", { cost: "{1}" })], "1/1"),
  scripted("Test Assassin", "Creature — Human Assassin", "{0}", [], "1/1"),
  scripted("Test Freerun", "Sorcery", "{5}", [kw("freerunning", { cost: "{0}" }), spell([{ gainLife: 3 }])]),
  scripted("Test Sneaker", "Creature — Rat Ninja", "{5}", [kw("sneak", { cost: "{0}" })], "3/3"),
  // vote, rad, finality, incubate, waterbend
  scripted("Test Council", "Sorcery", "{0}", [spell([{ vote: { options: ["grace", "doom"], as: "v" } }, { gainLife: { amount: { times: ["$v_grace", 2] } } }])]),
  scripted("Test Fallout", "Sorcery", "{0}", [spell([{ addCounters: { kind: "rad", amount: 2, on: { select: { kind: "player", player: "you" } } } }])]),
  scripted("Test Final Blow", "Sorcery", "{0}", [spell([{ addCounters: { kind: "finality", amount: 1, on: "$t" } }, { destroy: "$t" }], { targets: [creatureTarget] })]),
  scripted("Test Incubate", "Sorcery", "{0}", [spell([{ incubate: 2 }])]),
  scripted("Test Bender", "Artifact", "{0}", [act([{ waterbend: 2 }], [{ gainLife: 2 }])]),
  // mana of different colors, domain, duringStep
  scripted("Test Prism Rock", "Artifact", "{0}", [{ kind: "mana", cost: ["tap"], add: { differentColors: 2 } }]),
  scripted("Test Domain", "Sorcery", "{0}", [spell([{ gainLife: { amount: { domain: true } } }])]),
  scripted("Test Main Only", "Instant", "{0}", [spell([{ if: { duringStep: { step: "main" } }, then: [{ gainLife: 1 }], else: [{ gainLife: 5 }] }])]),
  // disturb (702.146), enters prepared (723.3a)
  {
    oracleId: "test-disturb",
    layout: "transform",
    faces: [face({ name: "Test Lost Soul", typeLine: "Creature — Human", manaCost: "{3}", power: "2", toughness: "2" }), face({ name: "Test Kind Ghost", typeLine: "Enchantment Creature — Spirit", manaCost: null, power: "1", toughness: "1" })],
    script: { schema: "dg-card/1", oracleId: "test-disturb", name: "Test Lost Soul // Test Kind Ghost", faces: [{ abilities: [kw("disturb", { cost: "{1}" })] }, { abilities: [kw("flying")] }] } as unknown as CardDef["script"],
  },
  {
    oracleId: "test-prepared",
    layout: "prepare",
    faces: [face({ name: "Test Eager Pupil", typeLine: "Creature — Human Wizard", manaCost: "{0}", power: "1", toughness: "1" }), face({ name: "Test Homework", typeLine: "Sorcery", manaCost: "{0}" })],
    script: { schema: "dg-card/1", oracleId: "test-prepared", name: "Test Eager Pupil // Test Homework", faces: [{ abilities: [kw("entersPrepared")] }, { abilities: [spell([{ gainLife: 3 }])] }] } as unknown as CardDef["script"],
  },
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.HILL_GIANT];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">, more?: (s: GameState) => void) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures, JSON.stringify(r.failures)).toEqual([]);
    more?.(r.state);
  });
}

const toAttack = { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } };
const toBlock = { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } };

describe("rule fixes", () => {
  run("118.9: a card you may cast without paying its mana cost can't be cast by paying it", {
    setup: { seats: [{ hand: ["Test Free Cast"], graveyard: ["Hill Giant"], battlefield: ["Mountain", "Mountain", "Mountain", "Mountain"] }, {}] },
    do: [{ cast: "Test Free Cast" }, { resolve: true }, { refused: { cast: "Hill Giant" } }, { cast: "Hill Giant", via: "free" }, { resolve: true }],
    expect: [{ zone: "battlefield", has: ["Hill Giant"] }],
  });
  run("X targets with X = 0 asks for no targets", {
    setup: { seats: [{ hand: ["Test X Bolts"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test X Bolts" }, { x: 0 }, { resolve: true }],
    expect: [{ zone: "battlefield", has: ["Grizzly Bears"] }],
  });
  run("sacrificing 0 asks nothing", {
    setup: { seats: [{ hand: ["Test Edict Zero"], battlefield: ["Grizzly Bears", "Hill Giant"], life: 20 }, {}] },
    do: [{ cast: "Test Edict Zero" }, { resolve: true }],
    expect: [{ life: 21, seat: 0 }, { zone: "battlefield", has: ["Grizzly Bears", "Hill Giant"] }],
  });
  run("creatures defending player controls", {
    setup: { seats: [{ battlefield: ["Test Raider", "Hill Giant"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [toAttack, { attack: { "Test Raider": "player:1" } }, { resolve: true }],
    expect: [{ tapped: "Grizzly Bears", is: true }, { tapped: "Hill Giant", is: false }],
  });
  run("nthOf subtypes: the first Otter spell each turn", {
    setup: { seats: [{ hand: ["Grizzly Bears", "Test Otter", "Test Otter"], battlefield: ["Test Otter Lover", "Forest", "Forest"], life: 20 }, {}] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }, { cast: "Test Otter" }, { resolve: true }, { resolve: true }, { cast: "Test Otter" }, { resolve: true }],
    expect: [{ life: 23, seat: 0 }],
  });
  it("205.3m: Time Lord is one creature type", () => {
    expect(parseTypeLine("Legendary Creature — Time Lord Rogue").subtypes).toEqual(["Time Lord", "Rogue"]);
  });
});

describe("designations", () => {
  run("701.37: monstrosity puts counters once and triggers 'becomes monstrous'", {
    setup: { seats: [{ battlefield: ["Test Monster"], life: 20 }, {}] },
    do: [{ activate: "Test Monster" }, { resolve: true }, { resolve: true }, { check: [{ counters: "Test Monster", kind: "+1/+1", is: 3 }, { life: 25, seat: 0 }] }, { activate: "Test Monster" }, { resolve: true }],
    expect: [{ counters: "Test Monster", kind: "+1/+1", is: 3 }, { life: 25, seat: 0 }],
  });
  run("701.60: a suspected creature has menace and can't block", {
    setup: { seats: [{ hand: ["Test Suspect"], battlefield: ["Hill Giant"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Suspect" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { check: [{ keywords: "Grizzly Bears", has: ["menace"] }] }, toAttack, { attack: { "Hill Giant": "player:1" } }, toBlock, { refused: { block: [["Grizzly Bears", "Hill Giant"]] } }],
    expect: [],
  });
  run("702.171: saddled until end of turn", {
    setup: { seats: [{ battlefield: ["Test Mount", "Grizzly Bears"], library: ["Forest", "Forest"] }, {}] },
    do: [{ activate: "Test Mount" }, { choose: ["Grizzly Bears"] }, { resolve: true }, toAttack, { attack: { "Test Mount": "player:1" } }, { resolve: true }],
    expect: [{ handSize: 1, seat: 0 }],
  });
  run("701.15: goaded selector", {
    setup: { seats: [{ hand: ["Test Goad", "Test Goad Count"], life: 20 }, { battlefield: ["Grizzly Bears", "Hill Giant"] }] },
    do: [{ cast: "Test Goad" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { cast: "Test Goad Count" }, { resolve: true }],
    expect: [{ life: 21, seat: 0 }],
  });
});

describe("keywords", () => {
  run("702.87: level up", {
    setup: { seats: [{ battlefield: ["Test Leveler"] }, {}] },
    do: [{ activate: "Test Leveler" }, { resolve: true }, { activate: "Test Leveler" }, { resolve: true }],
    expect: [{ chars: "Test Leveler", power: 4 }],
  });
  run("702.128: embalm makes a white Zombie token copy", {
    setup: { seats: [{ graveyard: ["Test Mummy"] }, {}] },
    do: [{ activate: "Test Mummy" }, { resolve: true }],
    expect: [{ chars: "Test Mummy", subtypes: ["Human", "Zombie"], colors: ["W"] }, { zone: "exile", has: ["Test Mummy"] }],
  });
  run("702.177: an exhaust ability works once", {
    setup: { seats: [{ battlefield: ["Test Exhaust"], life: 20 }, {}] },
    do: [{ activate: "Test Exhaust" }, { resolve: true }, { refused: { activate: "Test Exhaust" } }],
    expect: [{ life: 22, seat: 0 }],
  });
  run("702.149: training", {
    setup: { seats: [{ battlefield: ["Test Trainee", "Hill Giant"] }, {}] },
    do: [toAttack, { attack: { "Test Trainee": "player:1", "Hill Giant": "player:1" } }, { resolve: true }],
    expect: [{ counters: "Test Trainee", kind: "+1/+1", is: 1 }],
  });
  run("702.134: mentor", {
    setup: { seats: [{ battlefield: ["Test Mentor", "Grizzly Bears"] }, {}] },
    do: [toAttack, { attack: { "Test Mentor": "player:1", "Grizzly Bears": "player:1" } }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 1 }],
  });
  run("702.82: devour 2", {
    setup: { seats: [{ hand: ["Test Devourer"], battlefield: ["Grizzly Bears", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Devourer" }, { resolve: true }, { choose: ["Grizzly Bears", "Hill Giant"] }],
    expect: [{ counters: "Test Devourer", kind: "+1/+1", is: 4 }, { zone: "graveyard", seat: 0, has: ["Grizzly Bears", "Hill Giant"] }],
  });
  run("702.44: sunburst on a noncreature counts colors with charge counters", {
    setup: { seats: [{ hand: ["Test Prism"], battlefield: ["Plains", "Island"] }, {}] },
    do: [{ cast: "Test Prism" }, { resolve: true }],
    expect: [{ counters: "Test Prism", kind: "charge", is: 2 }],
  });
});


describe("more keywords", () => {
  run("702.157: squad paid twice makes two token copies", {
    setup: { seats: [{ hand: ["Test Squad"], battlefield: ["Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Squad" }, { x: 2 }, { resolve: true }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Squad", "Test Squad", "Test Squad"] }],
  });
  run("702.146: disturb casts the card transformed from the graveyard", {
    setup: { seats: [{ graveyard: ["Test Lost Soul // Test Kind Ghost"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Lost Soul // Test Kind Ghost", via: "disturb" }, { resolve: true }],
    expect: [{ chars: "Test Kind Ghost", power: 1 }, { keywords: "Test Kind Ghost", has: ["flying"] }, { tapped: "Plains" }],
  });
  run("702.146: no disturb from the hand", {
    setup: { seats: [{ hand: ["Test Lost Soul // Test Kind Ghost"], battlefield: ["Plains"] }, {}] },
    do: [{ refused: { cast: "Test Lost Soul // Test Kind Ghost", via: "disturb" } }],
    expect: [],
  });
  run("702.173: freerunning needs combat damage from an Assassin first", {
    setup: { seats: [{ hand: ["Test Freerun"], battlefield: ["Test Assassin"] }, {}] },
    do: [{ refused: { cast: "Test Freerun", via: "freerunning" } }, toAttack, { attack: { "Test Assassin": "player:1" } }, { passTo: { seat: 0, step: "main2" } }, { cast: "Test Freerun", via: "freerunning" }, { resolve: true }],
    expect: [{ life: [43, 39] }],
  });
  run("702.190: sneak returns an unblocked attacker and enters tapped and attacking", {
    setup: { seats: [{ hand: ["Test Sneaker"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [toAttack, { attack: { "Grizzly Bears": "player:1" } }, { passTo: { seat: 0, step: "declareBlockers" } }, { cast: "Test Sneaker", via: "sneak" }, { choose: ["Grizzly Bears"] }, { resolve: true }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ zone: "hand", seat: 0, has: ["Grizzly Bears"] }, { tapped: "Test Sneaker" }, { life: [40, 37] }],
  });
  run("702.190: no sneak outside your declare blockers step", {
    setup: { seats: [{ hand: ["Test Sneaker"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ refused: { cast: "Test Sneaker", via: "sneak" } }],
    expect: [],
  });
  run("723.3a: a creature that enters prepared has its prepare spell in exile", {
    setup: { seats: [{ hand: ["Test Eager Pupil // Test Homework"] }, {}] },
    do: [{ cast: "Test Eager Pupil // Test Homework" }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Test Homework"] }],
  });
});

describe("more blocks", () => {
  run("701.38: vote, each player in turn order", {
    setup: { seats: [{ hand: ["Test Council"] }, {}] },
    do: [{ cast: "Test Council" }, { resolve: true }, { modes: [0] }, { modes: [0] }],
    expect: [{ life: [44, 40] }],
  });
  run("729: rad counters mill and cost life at the beginning of the precombat main phase", {
    setup: { seats: [{ hand: ["Test Fallout"], library: ["Hill Giant", "Hill Giant", "Hill Giant", "Hill Giant"] }, { library: ["Forest", "Forest", "Forest"] }] },
    do: [{ cast: "Test Fallout" }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "main1" } }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Fallout", "Hill Giant", "Hill Giant"] }, { life: [38, 40] }],
  });
  run("122.1h: a finality counter exiles instead", {
    setup: { seats: [{ hand: ["Test Final Blow"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Final Blow" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Grizzly Bears"] }],
  });
  run("701.53: incubate, then transform the Incubator", {
    setup: { seats: [{ hand: ["Test Incubate"], battlefield: ["Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Incubate" }, { resolve: true }, { activate: "Incubator" }, { resolve: true }],
    expect: [{ chars: "Incubator", power: 2, toughness: 2, types: ["Artifact", "Creature"] }],
  });
  run("701.67: waterbend taps creatures for generic mana", {
    setup: { seats: [{ battlefield: ["Test Bender", "Grizzly Bears", "Hill Giant"] }, {}] },
    do: [{ activate: "Test Bender" }, { choose: ["Grizzly Bears", "Hill Giant"] }, { resolve: true }],
    expect: [{ life: [42, 40] }, { tapped: "Grizzly Bears" }, { tapped: "Hill Giant" }],
  });
  run("207.2c: domain", {
    setup: { seats: [{ hand: ["Test Domain"], battlefield: ["Plains", "Island", "Island"] }, {}] },
    do: [{ cast: "Test Domain" }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("duringStep: main phase or not", {
    setup: { seats: [{ hand: ["Test Main Only", "Test Main Only"] }, {}] },
    do: [{ cast: "Test Main Only" }, { resolve: true }, { passTo: { seat: 0, step: "end" } }, { cast: "Test Main Only" }, { resolve: true }],
    expect: [{ life: [46, 40] }],
  });
});
