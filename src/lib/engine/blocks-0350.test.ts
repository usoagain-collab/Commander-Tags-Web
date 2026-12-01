// Engine 0.35.0: the engine round after cards 4001-5000. Rule fixes (a "without paying its mana cost" permission
// allows only that, X = 0 and sacrifice-0 ask nothing, "defending player" selectors, Time Lord, cast records with
// subtypes), designations (monstrous, suspected, saddled, goaded) and new keywords: monstrosity, saddle, level up,
// embalm, exhaust, training, mentor, devour, sunburst.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { parseTypeLine } from "./cards";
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
    do: [{ cast: "Test Suspect" }, { targets: ["Hill Giant"] }, { resolve: true }, { check: [{ keywords: "Hill Giant", has: ["menace"] }] }, toAttack, { passTo: { seat: 1, step: "declareAttackers", decision: "declareAttackers" } }],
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

