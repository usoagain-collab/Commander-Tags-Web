// Engine 0.19.0 blocks. Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import { pmapGet } from "./pmap";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";
import { noteKnowledge } from "./views";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });

const TEST_CARDS: CardDef[] = [
  // cost parts: mill, putCounters on itself, returnToHand, discard all
  scripted("Test Millstone", "Artifact", "{0}", [{ kind: "mana", cost: ["tap", { mill: 1 }], add: "{C}" }]),
  scripted("Test Druid", "Creature — Elf", "{G}", [{ kind: "mana", cost: "tap", add: "{G}" }, { kind: "activated", cost: [{ putCounters: { kind: "-1/-1" } }], effect: [{ untap: "self" }] }], "0/2"),
  scripted("Test Bouncer", "Creature — Elf", "{G}", [{ kind: "activated", cost: [{ returnToHand: { select: { type: "land", controller: "you" }, count: 1 } }], effect: [{ gainLife: 3 }] }], "1/1"),
  scripted("Test Diamond", "Artifact", "{0}", [{ kind: "mana", cost: [{ discard: { all: true } }, { sacrifice: { object: "self" } }], add: { anyColor: 3 }, instant: true }]),
  // selectors: targets, abilityKind
  scripted("Test Rebuff", "Instant", "{U}", [spell([{ counter: "$t" }], { targets: [{ id: "t", select: { kind: "spell", targets: { kind: "permanent", controller: "you" } } }] })]),
  scripted("Test Resonator", "Artifact", "{0}", [{ kind: "activated", cost: "{0}", targets: [{ id: "t", select: { kind: "ability", abilityKind: "triggered", controller: "you" } }], effect: [{ copy: { object: "$t" } }] }]),
  scripted("Test Greeter", "Creature — Human", "{0}", [trig({ event: "enters", object: "self" }, [{ gainLife: 2 }])], "1/1"),
  // 401.3: the top card revealed
  scripted("Test Courser", "Enchantment", "{1}", [stat({ ruleEffect: { topRevealed: "you" } })]),
  // 120.4a excess damage, fight excess
  scripted("Test Ram", "Sorcery", "{G}", [spell([{ dealDamage: { source: "$a", to: "$b", amount: { power: "$a" }, excessTo: { controllerOf: "$b" } } }], { targets: [{ id: "a", select: { type: "creature", controller: "you" } }, { id: "b", select: { type: "creature", controller: "opponent" } }] })]),
  scripted("Test Brawl", "Sorcery", "{R}", [spell([{ fight: { object: "$a", with: "$b", excess: "ex" } }, { gainLife: "$ex" }], { targets: [{ id: "a", select: { type: "creature", controller: "you" } }, { id: "b", select: { type: "creature", controller: "opponent" } }] })]),
  // 303.4: returning an Aura attached
  scripted("Test Halo", "Enchantment — Aura", "{1}", [kw("enchant", { select: { type: "creature" } })]),
  scripted("Test Mantle", "Sorcery", "{W}", [spell([{ returnToBattlefield: { objects: "$aura", attachTo: "$host" } }], { targets: [{ id: "aura", select: { zone: "graveyard", owner: "you", kind: "card", subtype: "Aura" } }, { id: "host", select: { type: "creature" } }] })]),
  // 603.2: whenever an ability is activated
  scripted("Test Bell", "Enchantment", "{1}", [trig({ event: "activates", player: "you" }, [{ gainLife: 1 }])]),
  scripted("Test Spigot", "Artifact", "{0}", [{ kind: "activated", cost: "{0}", effect: [{ draw: 1 }] }]),
  // mana by devotion
  scripted("Test Shrine", "Land", null, [{ kind: "mana", cost: "tap", add: { devotionColor: true } }]),
  scripted("Test Devotee", "Enchantment", "{G}{G}", []),
  // counters: move, put the counters of, double, remove any kind
  scripted("Test Mover", "Artifact", "{0}", [{ kind: "activated", cost: "{0}", targets: [{ id: "a", select: { kind: "permanent" } }, { id: "b", select: { kind: "permanent" }, differentFrom: "$a" }], effect: [{ moveCounters: { from: "$a", to: "$b" } }] }]),
  scripted("Test Mover All", "Artifact", "{0}", [{ kind: "activated", cost: "{0}", targets: [{ id: "a", select: { kind: "permanent" } }, { id: "b", select: { kind: "permanent" }, differentFrom: "$a" }], effect: [{ moveCounters: { from: "$a", to: "$b", amount: "all" } }] }]),
  scripted("Test Urn", "Artifact", "{0}", [trig({ event: "zoneChange", from: "battlefield", object: { type: "creature", controller: "you" }, as: { object: "o" } }, [{ putCountersOf: { from: "$o", on: "self" } }])]),
  scripted("Test Doubler", "Sorcery", "{G}", [spell([{ doubleCounters: "$t" }], { targets: [{ id: "t", select: { kind: "permanent" } }] })]),
  scripted("Test Scrub", "Sorcery", "{G}", [spell([{ removeCounters: { on: "$t", kind: "any", amount: 3, upTo: true } }], { targets: [{ id: "t", select: { kind: "permanent" } }] })]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.KILL, TC.COLOSSUS];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

const BAD_ID = "00000000-0000-0000-0000-000000000000";
const bad = (abilities: unknown[]) => validateScript({ schema: "dg-card/1", oracleId: BAD_ID, name: "Bad", faces: [{ abilities }] } as never, { name: "Bad", faces: 1 });

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: BAD_ID }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema refuses misplaced 0.19.0 fields", () => {
  expect(bad([{ kind: "activated", cost: [{ mill: "two" }], effect: [{ draw: 1 }] }]).ok).toBe(false);
  expect(bad([{ kind: "activated", cost: [{ putCounters: { amount: 1 } }], effect: [{ draw: 1 }] }]).ok).toBe(false);
  expect(bad([{ kind: "activated", cost: [{ discard: { all: true, count: 2 } }], effect: [{ draw: 1 }] }]).ok).toBe(false);
  expect(bad([spell([{ counter: "$t" }], { targets: [{ id: "t", select: { kind: "ability", abilityKind: "static" } }] })]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { topRevealed: "opponents" } })]).ok).toBe(false);
  expect(bad([spell([{ moveCounters: { from: "self", to: "self", amount: "some" } }])]).ok).toBe(false);
  expect(bad([spell([{ removeCounters: { on: "self", kind: "+1/+1", amount: 2, upTo: true } }])]).ok).toBe(false);
  expect(bad([{ kind: "mana", cost: "tap", add: { devotionColor: "G" } }]).ok).toBe(false);
});

describe("cost parts: mill, counters on itself, return to hand, discard all", () => {
  run("mill as a mana cost: the top card goes to the graveyard", {
    setup: { seats: [{ battlefield: ["Test Millstone"], library: ["Hill Giant", "Forest"] }, {}] },
    do: [{ mana: "Test Millstone" }],
    expect: [{ pool: { C: 1 } }, { zone: "graveyard", seat: 0, has: ["Hill Giant"] }, { librarySize: 1 }],
  });
  run("mill can't be paid from an empty library (701.17b)", {
    setup: { seats: [{ battlefield: ["Test Millstone"], library: [] }, {}] },
    do: [{ refused: { mana: "Test Millstone" } }],
    expect: [{ pool: { C: 0 } }],
  });
  run("a -1/-1 counter on itself pays the untap", {
    setup: { seats: [{ battlefield: ["Test Druid"] }, {}] },
    do: [{ mana: "Test Druid" }, { activate: "Test Druid", ability: 0 }, { resolve: true }],
    expect: [{ counters: "Test Druid", kind: "-1/-1", is: 1 }, { tapped: "Test Druid", is: false }],
  });
  run("returning a land you control to its owner's hand pays the cost", {
    setup: { seats: [{ battlefield: ["Test Bouncer", "Forest"] }, {}] },
    do: [{ activate: "Test Bouncer" }, { choose: ["Forest"] }, { resolve: true }],
    expect: [{ zone: "hand", seat: 0, has: ["Forest"] }, { life: [43, 40] }],
  });
  run("discard all: the whole hand goes, three mana of one color", {
    setup: { seats: [{ battlefield: ["Test Diamond"], hand: ["Hill Giant", "Forest"] }, {}] },
    do: [{ mana: "Test Diamond", color: "R" }],
    expect: [{ pool: { R: 3 } }, { handSize: 0 }, { zone: "graveyard", seat: 0, has: ["Hill Giant", "Forest", "Test Diamond"] }],
  });
  run("instant: the mana ability can't be used while casting a spell (602.5d)", {
    setup: { seats: [{ battlefield: ["Test Diamond"], hand: ["Hill Giant"] }, {}] },
    do: [{ cast: "Hill Giant", hold: true }, { refused: { mana: "Test Diamond", color: "R" } }],
    expect: [{ decision: "payCost" }],
  });
});

describe("selectors: what a spell targets, ability kinds", () => {
  run("targets: counters a spell that targets your permanent", {
    setup: { seats: [{ hand: ["Test Rebuff"], battlefield: ["Grizzly Bears", "Island"] }, { hand: ["Test Kill"], battlefield: ["Swamp"] }], active: 1 },
    do: [{ cast: "Test Kill" }, { targets: ["Grizzly Bears"] }, { pass: true }, { cast: "Test Rebuff", seat: 0 }, { targets: ["Test Kill"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }, { zone: "graveyard", seat: 1, has: ["Test Kill"] }],
  });
  run("abilityKind triggered: copying an enters trigger", {
    setup: { seats: [{ battlefield: ["Test Resonator"], hand: ["Test Greeter"] }, {}] },
    do: [{ cast: "Test Greeter" }, { resolve: true }, { check: [{ stack: 1 }] }, { activate: "Test Resonator" }, { targets: ["Test Greeter"] }, { resolve: true }, { resolve: true }, { resolve: true }],
    expect: [{ life: [44, 40] }],
  });
});

describe("401.3: the top card of your library is revealed", () => {
  it("every seat knows the top card; the second stays hidden", () => {
    const r = runScenario(pool, { name: "courser", setup: { seats: [{ battlefield: ["Test Courser"], library: ["Hill Giant", "Grizzly Bears"] }, {}] }, do: [], expect: [] });
    expect(r.failures.join("\n")).toBe("");
    const s = noteKnowledge(r.state, []);
    const lib = s.zones.library[0];
    const known = (id: number) => pmapGet(s.objects, id)?.knownTo ?? [];
    expect(known(lib[lib.length - 1])).toEqual(expect.arrayContaining([0, 1]));
    expect(known(lib[lib.length - 2])).not.toContain(1);
  });
});

describe("excess damage (120.4a)", () => {
  run("excessTo: the rest goes to the creature's controller", {
    setup: { seats: [{ hand: ["Test Ram"], battlefield: ["Forest", "Big Colossus"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Ram" }, { targets: ["Big Colossus"] }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 1, has: ["Grizzly Bears"] }, { life: [40, 35] }],
  });
  run("fight binds the excess past lethal", {
    setup: { seats: [{ hand: ["Test Brawl"], battlefield: ["Mountain", "Hill Giant"] }, { battlefield: ["Ornithopter"] }] },
    do: [{ cast: "Test Brawl" }, { targets: ["Hill Giant"] }, { targets: ["Ornithopter"] }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
});

describe("returning an Aura attached (303.4)", () => {
  run("attachTo: the Aura enters attached to the creature", {
    setup: { seats: [{ hand: ["Test Mantle"], graveyard: ["Test Halo"], battlefield: ["Plains", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Mantle" }, { targets: ["Test Halo"] }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ attached: "Test Halo", to: "Grizzly Bears" }],
  });
});

describe("whenever you activate an ability (603.2)", () => {
  run("activates: an activated ability triggers it, a mana ability doesn't", {
    setup: { seats: [{ battlefield: ["Test Bell", "Test Spigot", "Test Millstone"], library: ["Forest", "Forest", "Forest"] }, {}] },
    do: [{ mana: "Test Millstone" }, { check: [{ stack: 0 }] }, { activate: "Test Spigot" }, { check: [{ stack: 2 }] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
});

describe("mana by devotion", () => {
  run("devotionColor: two green pips give two green", {
    setup: { seats: [{ battlefield: ["Test Shrine", "Test Devotee"] }, {}] },
    do: [{ mana: "Test Shrine", color: "G" }],
    expect: [{ pool: { G: 2 } }],
  });
  run("devotionColor: a color with no devotion is legal and adds nothing", {
    setup: { seats: [{ battlefield: ["Test Shrine", "Test Devotee"] }, {}] },
    do: [{ mana: "Test Shrine", color: "B" }],
    expect: [{ pool: { G: 0, B: 0 } }, { tapped: "Test Shrine", is: true }],
  });
});

describe("counters: move, put the counters of, double, remove any kind (122)", () => {
  run("moveCounters: one counter moves", {
    setup: { seats: [{ battlefield: ["Test Mover", { card: "Grizzly Bears", counters: { "+1/+1": 2 } }, "Hill Giant"] }, {}] },
    do: [{ activate: "Test Mover" }, { targets: ["Grizzly Bears"] }, { targets: ["Hill Giant"] }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 1 }, { counters: "Hill Giant", kind: "+1/+1", is: 1 }],
  });
  run("moveCounters all: every counter moves", {
    setup: { seats: [{ battlefield: ["Test Mover All", { card: "Grizzly Bears", counters: { "+1/+1": 2, charge: 1 } }, "Hill Giant"] }, {}] },
    do: [{ activate: "Test Mover All" }, { targets: ["Grizzly Bears"] }, { targets: ["Hill Giant"] }, { resolve: true }],
    expect: [{ counters: "Hill Giant", kind: "+1/+1", is: 2 }, { counters: "Hill Giant", kind: "charge", is: 1 }, { counters: "Grizzly Bears", kind: "+1/+1", is: 0 }],
  });
  run("putCountersOf: a dying creature's counters go onto the urn", {
    setup: { seats: [{ battlefield: ["Test Urn", { card: "Grizzly Bears", counters: { "+1/+1": 3 } }] }, { hand: ["Test Kill"], battlefield: ["Swamp"] }], active: 1 },
    do: [{ cast: "Test Kill" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { resolve: true }],
    expect: [{ counters: "Test Urn", kind: "+1/+1", is: 3 }],
  });
  run("doubleCounters: each kind doubles", {
    setup: { seats: [{ hand: ["Test Doubler"], battlefield: ["Forest", { card: "Hill Giant", counters: { "+1/+1": 2, charge: 1 } }] }, {}] },
    do: [{ cast: "Test Doubler" }, { targets: ["Hill Giant"] }, { resolve: true }],
    expect: [{ counters: "Hill Giant", kind: "+1/+1", is: 4 }, { counters: "Hill Giant", kind: "charge", is: 2 }],
  });
  run("removeCounters any, up to three: one kind needs no question", {
    setup: { seats: [{ hand: ["Test Scrub"], battlefield: ["Forest", { card: "Hill Giant", counters: { charge: 5 } }] }, {}] },
    do: [{ cast: "Test Scrub" }, { targets: ["Hill Giant"] }, { resolve: true }, { number: 3 }],
    expect: [{ counters: "Hill Giant", kind: "charge", is: 2 }],
  });
});
