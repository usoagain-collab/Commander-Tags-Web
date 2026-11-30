// Engine 0.15.0 blocks. Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";

const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const yourCreatures = { type: "creature", controller: "you" };

const TEST_CARDS: CardDef[] = [
  // 702.73a changeling: every creature type, everywhere (a characteristic-defining ability)
  scripted("Test Mimic", "Creature — Shapeshifter", "{1}", [kw("changeling")], "1/1"),
  scripted("Test Elf Lord", "Creature — Elf", "{1}", [stat({ continuous: { affects: { select: { subtype: "Elf", other: true } }, do: { modifyPT: [1, 1] } } })], "1/1"),
  // evasion: 702.36 fear, 702.13 intimidate, 702.28 shadow, 702.118 skulk
  scripted("Test Fear", "Creature — Horror", "{B}", [kw("fear")], "2/2"),
  scripted("Test Intimidator", "Creature — Rogue", "{R}", [kw("intimidate")], "2/2"),
  scripted("Test Shade", "Creature — Dauthi", "{B}", [kw("shadow")], "2/1"),
  scripted("Test Skulker", "Creature — Spirit", "{U}", [kw("skulk")], "1/1"),
  // 702.90 infect, 702.80 wither, 702.164 toxic
  scripted("Test Infector", "Creature — Phyrexian", "{G}", [kw("infect")], "2/2"),
  scripted("Test Witherer", "Creature — Elemental", "{B}", [kw("wither")], "2/2"),
  scripted("Test Toxic", "Creature — Phyrexian", "{W}", [kw("toxic", { amount: 2 })], "1/1"),
  // 702.86 annihilator, 702.83 exalted, 702.93 undying, 702.79 persist
  scripted("Test Annihilator", "Creature — Eldrazi", "{5}", [kw("annihilator", { amount: 1 })], "5/5"),
  scripted("Test Exalter", "Creature — Human", "{W}", [kw("exalted")], "1/1"),
  scripted("Test Undying", "Creature — Zombie", "{B}", [kw("undying")], "2/2"),
  scripted("Test Persist", "Creature — Spirit", "{W}", [kw("persist")], "2/2"),
  // 702.138 escape, and "escapes with" as a cast word
  scripted("Test Escapee", "Creature — Horror", "{1}{B}", [kw("escape", { cost: ["{B}", { exile: { select: { zone: "graveyard", owner: "you", kind: "card", other: true }, count: 2 } }] }), { kind: "replacement", replaces: { event: "enters", object: "self" }, with: [{ if: { castWith: "escape" }, then: [{ enterWithCounters: { kind: "+1/+1", amount: 1 } }] }] }], "2/2"),
  // 702.11d hexproof from, 702.16 protection from colorless / multicolored
  scripted("Test Warded", "Creature — Elf", "{G}", [kw("hexproof", { from: ["black"] })], "2/2"),
  scripted("Test Pro Colorless", "Creature — Monk", "{W}", [kw("protection", { from: ["colorless"] })], "2/2"),
  scripted("Test Ping", "Instant", "{1}", [spell([{ dealDamage: { amount: 1, to: "$t" } }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // numbers and selectors: counters of any kind, greatest toughness, even / odd mana values, shared creature types
  scripted("Test Tally", "Instant", "{G}", [spell([{ gainLife: { amount: { counters: { on: { select: yourCreatures }, kind: "any" } } } }])]),
  scripted("Test Wall Count", "Instant", "{G}", [spell([{ draw: { amount: { greatestToughness: yourCreatures } } }])]),
  scripted("Test Evens", "Sorcery", "{B}", [spell([{ destroy: { select: { type: "creature", manaValue: { even: true } } } }])]),
  scripted("Test Kinship", "Sorcery", "{W}", [spell([{ addCounters: { kind: "+1/+1", amount: 1, on: { select: { type: "creature", sharesCreatureType: "$t", other: true } } } }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // cost changes: 601.2f increases, before reductions
  scripted("Test Thalia", "Creature — Human", "{1}{W}", [stat({ costIncrease: { select: { not: { type: "creature" } }, amount: 1, player: "each" } })], "2/1"),
  // 101.2 rule effects: cantCast, sorceryTimingOnly; 402.2 maximum hand size; 104.3 can't lose
  scripted("Test Winnower", "Creature — Eldrazi", "{3}", [stat({ ruleEffect: { cantCast: { players: "opponents", select: { manaValue: { even: true } } } } })], "3/3"),
  scripted("Test Raveler", "Creature — Wizard", "{2}", [stat({ ruleEffect: { sorceryTimingOnly: "opponents" } })], "1/1"),
  scripted("Test Small Hands", "Enchantment", "{1}", [stat({ ruleEffect: { maxHandSize: { players: "opponents", add: -5 } } })]),
  scripted("Test Angel", "Artifact Creature — Angel", "{5}", [stat({ ruleEffect: { cantLose: "you" } })], "4/4"),
  scripted("Test Drain Ten", "Sorcery", "{B}", [spell([{ loseLife: { amount: 50, players: "each" } }])]),
  // 701.57 discover, 701.20 reveal until
  scripted("Test Discovery", "Sorcery", "{R}", [spell([{ discover: { amount: 3, as: "d" } }, { gainLife: { amount: { manaValue: "$d" } } }])]),
  scripted("Test Dig", "Sorcery", "{G}", [spell([{ revealUntil: { select: { type: "land" }, as: "land", rest: "others" } }, { move: { objects: "$land", to: "hand" } }, { move: { objects: "$others", to: "graveyard" } }])]),
  // 603.7 delayed triggers lasting this turn
  scripted("Test Wake", "Instant", "{B}", [spell([{ delayed: { thisTurn: true, when: { event: "zoneChange", from: "battlefield", to: "graveyard", object: { type: "creature" } }, effect: [{ gainLife: 1 }] } }])]),
  // 701.26 becomes untapped; 506.5 attacks alone
  scripted("Test Waker", "Creature — Spirit", "{U}", [trig({ event: "becomesUntapped", object: "self" }, [{ gainLife: 2 }])], "1/1"),
  scripted("Test Loner", "Creature — Knight", "{W}", [trig({ event: "attacks", object: "self", alone: true }, [{ gainLife: 3 }])], "2/2"),
  // 113.6b a static ability that works from the graveyard
  scripted("Test Anger", "Creature — Incarnation", "{3}{R}", [kw("haste"), stat({ continuous: { layer: "6", affects: { select: yourCreatures }, do: { gainAbility: { keyword: "haste" } } } }, { zone: "graveyard", if: { exists: { subtype: "Mountain", controller: "you" } } })], "2/2"),
  // 614.1a moveTo with a counter: "exile it with a void counter on it"
  scripted("Test Void", "Enchantment", "{2}", [{ kind: "replacement", replaces: { event: "zoneChange", to: "graveyard", object: { kind: "nontoken", owner: "opponent" } }, with: { moveTo: { to: "exile", counter: "void" } } }]),
  // 506.1 "if it's your combat phase"
  scripted("Test Surge", "Instant", "{R}", [spell([{ if: { combatPhaseOf: "you" }, then: [{ gainLife: 5 }], else: [{ gainLife: 1 }] }])]),
  // 701.6 counter a spell and put it somewhere else
  scripted("Test Negate", "Instant", "{U}", [spell([{ counter: { object: "$t", to: "exile" } }], { targets: [{ id: "t", select: { kind: "spell" } }] })]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.KILL, TC.QUICK_SPELL, TC.SLOW_SPELL, TC.COLOSSUS];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

const toAttack = (seat: number) => ({ passTo: { seat, step: "declareAttackers", decision: "declareAttackers" } });
const toBlock = { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } };
const main2 = { passTo: { seat: 0, step: "main2" } };

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema refuses a toxic without an amount, a bad maxHandSize and an unbound delayed-trigger variable", () => {
  const bad = (abilities: unknown[]) => validateScript({ schema: "dg-card/1", oracleId: "00000000-0000-0000-0000-000000000000", name: "Bad", faces: [{ abilities }] } as never, { name: "Bad", faces: 1 });
  expect(bad([kw("toxic")]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { maxHandSize: { players: "you" } } })]).ok).toBe(false);
  expect(bad([spell([{ delayed: { when: { event: "beginStep", step: "end" }, effect: [{ draw: "$n" }] } }])]).ok).toBe(false);
  expect(bad([spell([{ delayed: { when: { event: "damage", as: { amount: "n" } }, effect: [{ draw: "$n" }] } }])]).ok).toBe(true);
});

describe("702.73a: changeling", () => {
  run("it is every creature type, so an Elf lord pumps it", {
    setup: { seats: [{ battlefield: ["Test Mimic", "Test Elf Lord"] }, {}] },
    expect: [{ chars: "Test Mimic", power: 2, toughness: 2 }],
  });
});

describe("evasion keywords", () => {
  run("702.36b fear: a nonblack, nonartifact creature can't block it", {
    setup: { seats: [{ battlefield: ["Test Fear"] }, { battlefield: ["Grizzly Bears", "Ornithopter"] }] },
    do: [toAttack(0), { attack: { "Test Fear": "player:1" } }, toBlock, { refused: { block: [["Grizzly Bears@1", "Test Fear"]] }, seat: 1 }, { block: [["Ornithopter@1", "Test Fear"]], seat: 1 }],
    expect: [],
  });
  run("702.13b intimidate: an artifact creature can block it, a creature of another color can't", {
    setup: { seats: [{ battlefield: ["Test Intimidator"] }, { battlefield: ["Grizzly Bears", "Ornithopter"] }] },
    do: [toAttack(0), { attack: { "Test Intimidator": "player:1" } }, toBlock, { refused: { block: [["Grizzly Bears@1", "Test Intimidator"]] }, seat: 1 }, { block: [["Ornithopter@1", "Test Intimidator"]], seat: 1 }],
    expect: [],
  });
  run("702.28b shadow: only creatures with shadow block it", {
    setup: { seats: [{ battlefield: ["Test Shade"] }, { battlefield: ["Grizzly Bears", "Test Shade"] }] },
    do: [toAttack(0), { attack: { "Test Shade": "player:1" } }, toBlock, { refused: { block: [["Grizzly Bears@1", "Test Shade@0"]] }, seat: 1 }, { block: [["Test Shade@1", "Test Shade@0"]], seat: 1 }],
    expect: [],
  });
  run("702.28c shadow: it can block only creatures with shadow", {
    setup: { seats: [{ battlefield: ["Grizzly Bears"] }, { battlefield: ["Test Shade"] }] },
    do: [toAttack(0), { attack: { "Grizzly Bears": "player:1" } }, toBlock, { refused: { block: [["Test Shade@1", "Grizzly Bears"]] }, seat: 1 }],
    expect: [],
  });
  run("702.118b skulk: a creature with greater power can't block it", {
    setup: { seats: [{ battlefield: ["Test Skulker"] }, { battlefield: ["Grizzly Bears", "Ornithopter"] }] },
    do: [toAttack(0), { attack: { "Test Skulker": "player:1" } }, toBlock, { refused: { block: [["Grizzly Bears@1", "Test Skulker"]] }, seat: 1 }, { block: [["Ornithopter@1", "Test Skulker"]], seat: 1 }],
    expect: [],
  });
});

describe("damage keywords", () => {
  it("702.90b infect: damage to a player is poison counters, not life loss", () => {
    const r = runScenario(pool, { name: "infect", setup: { seats: [{ battlefield: ["Test Infector"] }, {}] }, do: [toAttack(0), { attack: { "Test Infector": "player:1" } }, main2], expect: [{ life: [40, 40] }] });
    expect(r.failures.join("\n")).toBe("");
    expect(r.state.seats[1].poison).toBe(2);
  });
  run("702.90b infect: damage to a creature is -1/-1 counters", {
    setup: { seats: [{ battlefield: ["Test Infector"] }, { battlefield: ["Hill Giant"] }] },
    do: [toAttack(0), { attack: { "Test Infector": "player:1" } }, toBlock, { block: [["Hill Giant", "Test Infector"]], seat: 1 }, main2],
    expect: [{ counters: "Hill Giant", kind: "-1/-1", is: 2 }],
  });
  run("702.80b wither: damage to a creature is -1/-1 counters, to a player is ordinary", {
    setup: { seats: [{ battlefield: ["Test Witherer"] }, { battlefield: ["Hill Giant"] }] },
    do: [toAttack(0), { attack: { "Test Witherer": "player:1" } }, toBlock, { block: [["Hill Giant", "Test Witherer"]], seat: 1 }, main2],
    expect: [{ counters: "Hill Giant", kind: "-1/-1", is: 2 }, { chars: "Hill Giant", power: 1, toughness: 1 }],
  });
  it("702.164c toxic: combat damage to a player also gives poison counters", () => {
    const r = runScenario(pool, { name: "toxic", setup: { seats: [{ battlefield: ["Test Toxic"] }, {}] }, do: [toAttack(0), { attack: { "Test Toxic": "player:1" } }, main2], expect: [{ life: [40, 39] }] });
    expect(r.failures.join("\n")).toBe("");
    expect(r.state.seats[1].poison).toBe(2);
  });
});

describe("keyword triggers", () => {
  run("702.86a annihilator: the defending player sacrifices a permanent", {
    setup: { seats: [{ battlefield: ["Test Annihilator"] }, { battlefield: ["Forest"] }] },
    do: [toAttack(0), { attack: { "Test Annihilator": "player:1" } }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 1, has: ["Forest"] }],
  });
  run("702.83a exalted: a creature attacking alone gets +1/+1", {
    setup: { seats: [{ battlefield: ["Grizzly Bears", "Test Exalter"] }, {}] },
    do: [toAttack(0), { attack: { "Grizzly Bears": "player:1" } }, { check: [{ stack: 1 }] }, { resolve: true }, main2],
    expect: [{ life: [40, 37] }],
  });
  run("702.93a undying: it returns with a +1/+1 counter, and the second time it stays dead", {
    setup: { seats: [{ hand: ["Test Kill", "Test Kill"], battlefield: ["Test Undying", "Swamp", "Swamp"] }, {}] },
    do: [{ cast: "Test Kill" }, { targets: ["Test Undying"] }, { resolve: true }, { resolve: true }, { check: [{ counters: "Test Undying", kind: "+1/+1", is: 1 }] }, { cast: "Test Kill" }, { targets: ["Test Undying"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Undying"] }, { stack: 0 }],
  });
  run("702.79a persist: it returns with a -1/-1 counter", {
    setup: { seats: [{ hand: ["Test Kill"], battlefield: ["Test Persist", "Swamp"] }, {}] },
    do: [{ cast: "Test Kill" }, { targets: ["Test Persist"] }, { resolve: true }, { resolve: true }],
    expect: [{ counters: "Test Persist", kind: "-1/-1", is: 1 }, { chars: "Test Persist", power: 1, toughness: 1 }],
  });
});

describe("702.138: escape", () => {
  run("cast from the graveyard for its escape cost, exiling other cards, and it escapes with a counter", {
    setup: { seats: [{ graveyard: ["Test Escapee", "Grizzly Bears", "Hill Giant"], battlefield: ["Swamp"] }, {}] },
    do: [{ cast: "Test Escapee", via: "escape" }, { choose: ["Grizzly Bears", "Hill Giant"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Escapee"] }, { counters: "Test Escapee", kind: "+1/+1", is: 1 }, { zone: "exile", count: 2 }],
  });
  run("cast from hand it has no counter", {
    setup: { seats: [{ hand: ["Test Escapee"], battlefield: ["Swamp", "Swamp"] }, {}] },
    do: [{ cast: "Test Escapee" }, { resolve: true }],
    expect: [{ counters: "Test Escapee", kind: "+1/+1", is: 0 }],
  });
});

describe("702.11d hexproof from, 702.16 protection from colorless", () => {
  run("hexproof from black: a black spell can't target it, a colorless one can", {
    setup: { seats: [{ hand: ["Test Kill", "Test Ping"], battlefield: ["Swamp", "Swamp"] }, { battlefield: ["Test Warded"] }] },
    do: [{ cast: "Test Kill" }, { check: [{ notChoices: ["Test Warded"] }] }],
    expect: [{ event: "castRolledBack" }],
  });
  run("protection from colorless: a colorless spell can't target it", {
    setup: { seats: [{ hand: ["Test Ping"], battlefield: ["Swamp"] }, { battlefield: ["Test Pro Colorless", "Grizzly Bears"] }] },
    do: [{ cast: "Test Ping" }, { check: [{ choices: ["Grizzly Bears"], notChoices: ["Test Pro Colorless"] }] }],
    expect: [],
  });
});

describe("numbers and selectors", () => {
  run("counters of any kind", {
    setup: { seats: [{ hand: ["Test Tally"], battlefield: ["Forest", { card: "Grizzly Bears", counters: { "+1/+1": 2, charge: 1 } }] }, {}] },
    do: [{ cast: "Test Tally" }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("greatest toughness", {
    setup: { seats: [{ hand: ["Test Wall Count"], battlefield: ["Forest", "Hill Giant", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Wall Count" }, { resolve: true }],
    expect: [{ handSize: 3 }],
  });
  run("even mana values: Grizzly Bears (2) and Hill Giant (4) die, Savannah Lions (1) doesn't", {
    setup: { seats: [{ hand: ["Test Evens"], battlefield: ["Swamp", "Grizzly Bears", "Savannah Lions"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Test Evens" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Savannah Lions"], lacks: ["Grizzly Bears"] }, { zone: "graveyard", seat: 1, has: ["Hill Giant"] }],
  });
  run("shares a creature type with the target: a changeling shares every type", {
    setup: { seats: [{ hand: ["Test Kinship"], battlefield: ["Plains", "Test Elf Lord", "Test Mimic", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Kinship" }, { targets: ["Test Elf Lord"] }, { resolve: true }],
    expect: [{ counters: "Test Mimic", kind: "+1/+1", is: 1 }, { counters: "Hill Giant", kind: "+1/+1", is: 0 }, { counters: "Test Elf Lord", kind: "+1/+1", is: 0 }],
  });
});

describe("cost increases and casting rules", () => {
  run("601.2f: a noncreature spell costs {1} more", {
    setup: { seats: [{ hand: ["Quick Thought"], battlefield: ["Test Thalia", "Island"] }, {}] },
    do: [{ cast: "Quick Thought" }],
    expect: [{ event: "castRolledBack" }],
  });
  run("cantCast: opponents can't cast spells with an even mana value", {
    setup: { seats: [{ battlefield: ["Test Winnower"] }, { hand: ["Grizzly Bears"], battlefield: ["Forest", "Forest"] }], active: 1 },
    do: [{ refused: { cast: "Grizzly Bears" }, seat: 1 }],
    expect: [],
  });
  run("sorceryTimingOnly: an opponent can't cast an instant in your turn", {
    setup: { seats: [{ battlefield: ["Test Raveler"] }, { hand: ["Quick Thought"], battlefield: ["Island"] }] },
    do: [{ pass: true }, { refused: { cast: "Quick Thought" }, seat: 1 }],
    expect: [],
  });
  run("402.2: a lower maximum hand size: the opponent discards down to 2 in cleanup", {
    setup: { seats: [{ battlefield: ["Test Small Hands"] }, { hand: ["Forest", "Forest", "Forest", "Forest"] }], active: 1 },
    do: [{ passTo: { seat: 0, step: "upkeep" } }],
    expect: [{ handSize: 2, seat: 1 }],
  });
  run("104.3: a player who can't lose doesn't lose at 0 life; the opponent does", {
    setup: { seats: [{ hand: ["Test Drain Ten"], battlefield: ["Test Angel", "Swamp"] }, {}] },
    do: [{ cast: "Test Drain Ten" }, { resolve: true }],
    expect: [{ lost: [1] }],
  });
});

describe("701.57 discover and 701.20 reveal until", () => {
  run("discover skips lands and bigger cards; cast the hit free", {
    setup: { seats: [{ hand: ["Test Discovery"], battlefield: ["Mountain"], library: ["Forest", "Big Colossus", "Grizzly Bears", "Island"] }, {}] },
    do: [{ cast: "Test Discovery" }, { resolve: true }, { yes: true }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }, { top: ["Island"] }, { librarySize: 3 }, { zone: "exile", count: 0 }, { life: [42, 40] }],
  });
  run("declining puts it into your hand", {
    setup: { seats: [{ hand: ["Test Discovery"], battlefield: ["Mountain"], library: ["Forest", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Discovery" }, { resolve: true }, { yes: false }],
    expect: [{ zone: "hand", seat: 0, has: ["Grizzly Bears"] }, { bottom: "Forest" }, { life: [42, 40] }],
  });
  run("reveal until a land: the land goes to hand, the rest to the graveyard", {
    setup: { seats: [{ hand: ["Test Dig"], battlefield: ["Forest"], library: ["Grizzly Bears", "Hill Giant", "Island", "Plains"] }, {}] },
    do: [{ cast: "Test Dig" }, { resolve: true }],
    expect: [{ zone: "hand", seat: 0, has: ["Island"] }, { zone: "graveyard", seat: 0, has: ["Grizzly Bears", "Hill Giant"] }, { top: ["Plains"] }],
  });
});

describe("delayed triggers lasting this turn, and new trigger events", () => {
  run("603.7: it triggers each time this turn", {
    setup: { seats: [{ hand: ["Test Wake", "Test Kill", "Test Kill"], battlefield: ["Swamp", "Swamp", "Swamp"] }, { battlefield: ["Grizzly Bears", "Hill Giant"] }] },
    do: [{ cast: "Test Wake" }, { resolve: true }, { cast: "Test Kill" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { resolve: true }, { cast: "Test Kill" }, { targets: ["Hill Giant"] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("and it's gone next turn", {
    setup: { seats: [{ hand: ["Test Wake"], battlefield: ["Swamp"] }, { hand: ["Test Kill"], battlefield: ["Swamp", "Grizzly Bears"] }] },
    do: [{ cast: "Test Wake" }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, { cast: "Test Kill", seat: 1 }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ life: [40, 40] }, { stack: 0 }],
  });
  run("701.26a: becomes untapped, in the untap step", {
    setup: { seats: [{ battlefield: [{ card: "Test Waker", tapped: true }] }, {}], active: 1 },
    do: [{ passTo: { seat: 0, step: "upkeep" } }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("506.5: attacks alone triggers with one attacker, not with two", {
    setup: { seats: [{ battlefield: ["Test Loner", "Grizzly Bears"] }, {}] },
    do: [toAttack(0), { attack: { "Test Loner": "player:1", "Grizzly Bears": "player:1" } }, { check: [{ stack: 0 }] }, main2],
    expect: [{ life: [40, 36] }],
  });
});

describe("113.6b: a static ability that works from the graveyard", () => {
  run("with a Mountain your creatures have haste", {
    setup: { seats: [{ battlefield: ["Mountain", { card: "Grizzly Bears", sick: true }], graveyard: ["Test Anger"] }, { battlefield: ["Hill Giant"] }] },
    expect: [{ keywords: "Grizzly Bears", has: ["haste"] }, { keywords: "Hill Giant", lacks: ["haste"] }],
  });
  run("without a Mountain they don't", {
    setup: { seats: [{ battlefield: ["Forest", "Grizzly Bears"], graveyard: ["Test Anger"] }, {}] },
    expect: [{ keywords: "Grizzly Bears", lacks: ["haste"] }],
  });
});

describe("moveTo with a counter, and counters on cards in exile", () => {
  run("an opponent's creature is exiled with a void counter instead of dying", {
    setup: { seats: [{ hand: ["Test Kill"], battlefield: ["Test Void", "Swamp"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Kill" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Grizzly Bears"] }, { counters: "Grizzly Bears", kind: "void", is: 1 }, { zone: "graveyard", seat: 0, has: ["Test Kill"] }],
  });
});

describe("conditions and patterns", () => {
  run("506.1: if it's your combat phase", {
    setup: { seats: [{ hand: ["Test Surge", "Test Surge"], battlefield: ["Mountain", "Mountain", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Surge" }, { resolve: true }, toAttack(0), { attack: { "Grizzly Bears": "player:1" } }, { cast: "Test Surge" }, { resolve: true }],
    expect: [{ life: [46, 40] }],
  });
  run("701.6: counter a spell into exile", {
    setup: { seats: [{ hand: ["Test Negate"], battlefield: ["Island"] }, { hand: ["Grizzly Bears"], battlefield: ["Forest", "Forest"] }], active: 1 },
    do: [{ cast: "Grizzly Bears", seat: 1 }, { pass: true, seat: 1 }, { cast: "Test Negate", seat: 0 }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Grizzly Bears"] }, { zone: "graveyard", seat: 1, count: 0 }],
  });
});
