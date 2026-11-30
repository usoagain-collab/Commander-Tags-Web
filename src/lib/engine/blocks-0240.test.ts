// Engine 0.24.0 blocks: becomes-blocked and unblocked triggers (509.3c, 509.3g), afflict, evolve and dethrone,
// attack targets a creature can't pick (508.1c), "can't be sacrificed" (701.21a), counter, counting and exile
// triggers, player and object selectors from this turn's combat, a limit on X, and a spell that moves itself.
// Small test cards, so each test checks the block itself.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, GameState } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const act = (cost: unknown, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "activated", cost, effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });

const TEST_CARDS: CardDef[] = [
  // 509.3c / 509.3g
  scripted("Test Blocked Watcher", "Enchantment", "{0}", [trig({ event: "becomesBlocked", object: { type: "creature" }, as: { defender: "d" } }, [{ loseLife: { amount: 1, player: "$d" } }])]),
  scripted("Test Unblocked Watcher", "Enchantment", "{0}", [
    trig({ event: "unblocked", object: { type: "creature" }, player: "opponent", defender: "you", perPlayer: true, as: { player: "p", count: "n" } }, [{ draw: { amount: "$n", player: "$p" } }]),
  ]),
  // 702.130, 702.100, 702.105
  scripted("Test Afflicter", "Creature — Minotaur", "{2}", [kw("afflict", { amount: 2 })], "3/3"),
  scripted("Test Evolver", "Creature — Ooze", "{1}", [kw("evolve")], "1/1"),
  scripted("Test Dethroner", "Creature — Dragon", "{2}", [kw("dethrone")], "2/2"),
  // 508.1c
  scripted("Test Loyal", "Creature — Soldier", "{1}", [stat({ ruleEffect: { cantAttack: "self", defender: "owner" } })], "2/2"),
  scripted("Test Once Raider", "Creature — Pirate", "{1}", [stat({ ruleEffect: { cantAttack: "self", defender: "attackedThisTurn" } }), act("{0}", [{ untap: "self" }, { additionalCombat: {} }])], "2/2"),
  scripted("Test Forced", "Creature — Berserker", "{1}", [stat({ ruleEffect: { mustAttack: "self" } }), stat({ ruleEffect: { cantAttack: "self", defender: "owner" } })], "3/3"),
  scripted("Test Peace Vow", "Sorcery", "{0}", [spell([{ ruleEffect: { cantAttack: { select: { type: "creature", withCounter: "vow" } }, live: true, defender: "you", planeswalkers: true } }])]),
  // 701.21a
  scripted("Test Unsacrificable", "Creature — Human", "{1}", [stat({ ruleEffect: { cantBeSacrificed: "self" } })], "1/1"),
  scripted("Test Thief", "Sorcery", "{0}", [spell([{ gainControl: { object: "$t" } }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  scripted("Test Edict", "Sorcery", "{0}", [spell([{ sacrifice: { select: { type: "creature" }, player: "$t" } }], { targets: [{ id: "t", select: { kind: "player" } }] })]),
  // 701.6a
  scripted("Test Denial", "Instant", "{0}", [spell([{ counter: "$t" }], { targets: [{ id: "t", select: { kind: "spell" } }] })]),
  scripted("Test Counter Watcher", "Enchantment", "{0}", [trig({ event: "countersSpell", player: "you" }, [{ gainLife: 3 }])]),
  // 122.6: once per counter, and a count reached
  scripted("Test Counter Fan", "Creature — Wizard", "{1}", [
    trig({ event: "putCounters", kind: "+1/+1", on: "self", each: true }, [{ gainLife: 1 }]),
    trig({ event: "putCounters", kind: "+1/+1", on: "self", reaches: 3 }, [{ gainLife: 10 }]),
    act("{0}", [{ addCounters: { kind: "+1/+1", amount: 2, on: "self" } }]),
  ], "1/1"),
  // zoneChange from a list of zones, owner
  scripted("Test Exile Watcher", "Enchantment", "{0}", [trig({ event: "zoneChange", from: ["library", "graveyard"], to: "exile", owner: "you", as: { count: "n" } }, [{ gainLife: "$n" }])]),
  scripted("Test Exile Yards", "Sorcery", "{0}", [spell([{ exile: { select: { zone: "graveyard" } } }])]),
  // selectors
  scripted("Test Goblin Hater", "Creature — Human", "{1}", [stat({ continuous: { layer: "7c", affects: "self", do: { modifyPT: [3, 0] } } }, { if: { exists: { is: "self", inCombatWith: { subtype: "Goblin" } } } })], "1/1"),
  scripted("Test Goblin", "Creature — Goblin", "{1}", [], "1/1"),
  scripted("Test Punisher", "Creature — Dragon", "{2}", [act("{0}", [{ destroy: { select: { type: "artifact", controllerCombatDamagedBy: "self" } } }])], "2/2"),
  scripted("Test Trinket", "Artifact", "{1}", []),
  scripted("Test Crowner", "Sorcery", "{0}", [spell([{ choose: { playerWith: { mostLife: true }, as: "p" } }, { draw: { amount: 1, player: "$p" } }])]),
  // numbers
  scripted("Test Repeat Attacker", "Creature — Minotaur", "{1}", [stat({ continuous: { layer: "7c", affects: "self", do: { modifyPT: [{ timesAttacked: "self" }, 0] } } }), act("{0}", [{ untap: "self" }, { additionalCombat: {} }])], "1/1"),
  scripted("Test Grief Counter", "Sorcery", "{0}", [spell([{ loseLife: { amount: 2, players: "opponents" } }, { gainLife: { amount: { lifeLost: "opponents" } } }])]),
  scripted("Test Party Line", "Sorcery", "{X}", [spell([{ gainLife: { amount: { x: true } } }], { maxX: { playersInGame: true } })]),
  scripted("Test Main Watcher", "Enchantment", "{0}", [trig({ event: "enters", object: { type: "land", controller: "you" } }, [{ gainLife: 1 }], { if: { mainPhaseOf: "you" } })]),
  // a spell that moves itself keeps resolving
  scripted("Test Self Shuffler", "Sorcery", "{0}", [spell([{ move: { object: "self", to: "library" } }, { shuffle: { player: { ownerOf: "self" } } }, { gainLife: 4 }])]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">, more?: (s: GameState) => void) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
    more?.(r.state);
  });
}

const BAD_ID = "00000000-0000-0000-0000-000000000000";
const bad = (abilities: unknown[]) => validateScript({ schema: "dg-card/1", oracleId: BAD_ID, name: "Bad", faces: [{ abilities }] } as never, { name: "Bad", faces: 1 });

const toAttack = (seat: number) => ({ passTo: { seat, step: "declareAttackers", decision: "declareAttackers" } });
const toBlock = (seat: number) => ({ passTo: { seat, step: "declareBlockers", decision: "declareBlockers" } });

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: BAD_ID }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema refuses misplaced 0.24.0 fields", () => {
  expect(bad([trig({ event: "attacks", defender: "you" }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([trig({ event: "becomesBlocked", perPlayer: true, as: { count: "n" } }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([trig({ event: "draw", each: true }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([trig({ event: "putCounters", reaches: 3 }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([trig({ event: "zoneChange", owner: "everyone" }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { cantBlock: "self", defender: "you" } })]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { cantAttack: "self", defender: "nobody" } })]).ok).toBe(false);
  expect(bad([spell([{ destroy: { select: { withCounter: 3 } } }])]).ok).toBe(false);
  expect(bad([spell([{ gainLife: { lifeLost: "everyone" } }])]).ok).toBe(false);
});

describe("509.3c, 509.3g: becomes blocked and attacks unblocked", () => {
  run("a blocked attacker triggers becomesBlocked; the defending player is bound", {
    setup: { seats: [{ battlefield: ["Test Blocked Watcher", "Grizzly Bears"] }, { battlefield: ["Hill Giant"] }] },
    do: [toAttack(0), { attack: { "Grizzly Bears": "player:1" } }, toBlock(0), { block: [["Hill Giant", "Grizzly Bears"]] }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [40, 39] }],
  });
  run("an unblocked attacker doesn't trigger becomesBlocked", {
    setup: { seats: [{ battlefield: ["Test Blocked Watcher", "Grizzly Bears"] }, {}] },
    do: [toAttack(0), { attack: { "Grizzly Bears": "player:1" } }, toBlock(0), { check: [{ stack: 0 }] }],
    expect: [],
  });
  run("two unblocked attackers from one player trigger once (perPlayer), counting both", {
    setup: { seats: [{ battlefield: ["Test Unblocked Watcher"] }, { battlefield: ["Grizzly Bears", "Hill Giant"] }], active: 1 },
    do: [toAttack(1), { attack: { "Grizzly Bears": "player:0", "Hill Giant": "player:0" } }, { passTo: { seat: 1, step: "declareBlockers" } }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ handSize: 2, seat: 1 }],
  });
  run("an attacker blocked doesn't count as unblocked", {
    setup: { seats: [{ battlefield: ["Test Unblocked Watcher", "Hill Giant"] }, { battlefield: ["Grizzly Bears"] }], active: 1 },
    do: [toAttack(1), { attack: { "Grizzly Bears": "player:0" } }, { passTo: { seat: 1, step: "declareBlockers", decision: "declareBlockers" } }, { block: [["Hill Giant", "Grizzly Bears"]] }, { check: [{ stack: 0 }] }],
    expect: [],
  });
});

describe("702.130, 702.100, 702.105: afflict, evolve, dethrone", () => {
  run("afflict 2: the defending player loses 2 when it becomes blocked", {
    setup: { seats: [{ battlefield: ["Test Afflicter"] }, { battlefield: ["Hill Giant"] }] },
    do: [toAttack(0), { attack: { "Test Afflicter": "player:1" } }, toBlock(0), { block: [["Hill Giant", "Test Afflicter"]] }, { resolve: true }],
    expect: [{ life: [40, 38] }],
  });
  run("evolve: a bigger creature entering adds a counter; the same size doesn't trigger", {
    setup: { seats: [{ hand: ["Grizzly Bears", "Ornithopter"], battlefield: ["Test Evolver", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Ornithopter" }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }, { cast: "Grizzly Bears" }, { resolve: true }, { check: [{ stack: 0 }] }],
    expect: [{ counters: "Test Evolver", kind: "+1/+1", is: 1 }],
  });
  run("dethrone: attacking a player tied for most life adds a counter; one with less life doesn't", {
    setup: { seats: [{ battlefield: ["Test Dethroner"] }, {}, { life: 10 }] },
    do: [toAttack(0), { attack: { "Test Dethroner": "player:1" } }, { resolve: true }],
    expect: [{ counters: "Test Dethroner", kind: "+1/+1", is: 1 }],
  });
  run("dethrone: no counter for attacking a player below the most life", {
    setup: { seats: [{ battlefield: ["Test Dethroner"] }, { life: 10 }] },
    do: [toAttack(0), { attack: { "Test Dethroner": "player:1" } }, { check: [{ stack: 0 }] }],
    expect: [{ counters: "Test Dethroner", kind: "+1/+1", is: 0 }],
  });
});

describe("508.1c: attack targets a creature can't pick", () => {
  run("can't attack its owner, but can attack another player", {
    setup: { seats: [{ battlefield: ["Test Loyal"] }, { hand: ["Test Thief"] }, {}], active: 1 },
    do: [{ cast: "Test Thief" }, { targets: ["Test Loyal"] }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, toAttack(1), { refused: { attack: { "Test Loyal": "player:0" } } }, { attack: { "Test Loyal": "player:2" } }],
    expect: [{ chars: "Test Loyal", controller: 1 }],
  });
  run("can't attack a player it already attacked this turn, in the next combat", {
    setup: { seats: [{ battlefield: ["Test Once Raider"] }, {}, {}] },
    do: [
      toAttack(0),
      { attack: { "Test Once Raider": "player:1" } },
      { activate: "Test Once Raider", ability: 0 },
      { resolve: true },
      { passTo: { seat: 0, step: "endCombat" } },
      toAttack(0),
      { refused: { attack: { "Test Once Raider": "player:1" } } },
      { attack: { "Test Once Raider": "player:2" } },
      { passTo: { seat: 0, step: "main2" } },
    ],
    expect: [{ life: [40, 38, 38] }],
  });
  run("must attack, yet the default declaration leaves out the owner it can't attack", {
    setup: { seats: [{ battlefield: ["Test Forced"] }, { hand: ["Test Thief"] }], active: 1 },
    do: [{ cast: "Test Thief" }, { targets: ["Test Forced"] }, { resolve: true }, { passTo: { seat: 1, step: "main2" } }],
    expect: [{ life: [40, 40] }],
  });
  run("a vow counter stops attacks on the effect's controller and their planeswalkers only while it stays", {
    setup: { seats: [{ hand: ["Test Peace Vow"] }, { battlefield: [{ card: "Grizzly Bears", counters: { vow: 1 } }] }, {}] },
    do: [{ cast: "Test Peace Vow" }, { resolve: true }, toAttack(1), { refused: { attack: { "Grizzly Bears": "player:0" } } }, { attack: { "Grizzly Bears": "player:2" } }, { passTo: { seat: 1, step: "main2" } }],
    expect: [{ life: [40, 40, 38] }],
  });
});

describe("701.21a: can't be sacrificed", () => {
  run("an edict takes another creature, or nothing", {
    setup: { seats: [{ hand: ["Test Edict"], battlefield: ["Test Unsacrificable", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Edict" }, { targets: ["player:0"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Unsacrificable"], lacks: ["Grizzly Bears"] }],
  });
});

describe("701.6a, 122.6: counters a spell, once per counter, a count reached", () => {
  run("countersSpell: your spell countering a spell triggers", {
    setup: { seats: [{ hand: ["Test Denial"], battlefield: ["Test Counter Watcher"] }, { hand: ["Grizzly Bears"], battlefield: ["Forest", "Forest"] }], active: 1 },
    do: [{ cast: "Grizzly Bears" }, { pass: true }, { cast: "Test Denial" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [43, 40] }, { zone: "graveyard", seat: 1, has: ["Grizzly Bears"] }],
  });
  run("each: two counters at once trigger twice; reaches 3 triggers on the way past 3", {
    setup: { seats: [{ battlefield: ["Test Counter Fan"] }, {}] },
    do: [
      { activate: "Test Counter Fan", ability: 0 },
      { resolve: true },
      { default: true },
      { check: [{ stack: 2 }] },
      { resolve: true },
      { resolve: true },
      { activate: "Test Counter Fan", ability: 0 },
      { resolve: true },
      { default: true },
      { check: [{ stack: 3 }] },
      { resolve: true },
      { resolve: true },
      { resolve: true },
    ],
    expect: [{ counters: "Test Counter Fan", kind: "+1/+1", is: 4 }, { life: [54, 40] }],
  });
});

describe("zoneChange from a list of zones, owner", () => {
  run("your cards exiled from a graveyard together trigger once; an opponent's don't count", {
    setup: { seats: [{ hand: ["Test Exile Yards"], battlefield: ["Test Exile Watcher"], graveyard: ["Grizzly Bears", "Hill Giant"] }, { graveyard: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Exile Yards" }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
});

describe("selectors from combat and life", () => {
  run("inCombatWith: blocked by a Goblin", {
    setup: { seats: [{ battlefield: ["Test Goblin Hater"] }, { battlefield: ["Test Goblin"] }] },
    do: [toAttack(0), { attack: { "Test Goblin Hater": "player:1" } }, toBlock(0), { block: [["Test Goblin", "Test Goblin Hater"]] }, { check: [{ chars: "Test Goblin Hater", power: 4 }] }],
    expect: [],
  });
  run("controllerCombatDamagedBy: only the player it hit loses artifacts", {
    setup: { seats: [{ battlefield: ["Test Punisher"] }, { battlefield: ["Test Trinket"] }, { battlefield: ["Test Trinket"] }] },
    do: [toAttack(0), { attack: { "Test Punisher": "player:1" } }, { passTo: { seat: 0, step: "main2" } }, { activate: "Test Punisher", ability: 0 }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 1, has: ["Test Trinket"] }, { zone: "battlefield", seat: 2, has: ["Test Trinket"] }],
  });
  run("choose playerWith mostLife: the only one is chosen without a question", {
    setup: { seats: [{ hand: ["Test Crowner"], life: 10 }, {}, { life: 20 }] },
    do: [{ cast: "Test Crowner" }, { resolve: true }],
    expect: [{ handSize: 1, seat: 1 }, { handSize: 0, seat: 2 }],
  });
  run("choose playerWith mostLife: two tied players are offered", {
    setup: { seats: [{ hand: ["Test Crowner"], life: 10 }, {}, {}] },
    do: [{ cast: "Test Crowner" }, { resolve: true }, { check: [{ decision: "chooseOpponent" }] }, { player: 2 }],
    expect: [{ handSize: 1, seat: 2 }, { handSize: 0, seat: 1 }],
  });
});

describe("numbers and conditions", () => {
  run("timesAttacked: +1/+0 for each attack this turn", {
    setup: { seats: [{ battlefield: ["Test Repeat Attacker"] }, {}] },
    do: [
      toAttack(0),
      { attack: { "Test Repeat Attacker": "player:1" } },
      { activate: "Test Repeat Attacker", ability: 0 },
      { resolve: true },
      { passTo: { seat: 0, step: "endCombat" } },
      toAttack(0),
      { attack: { "Test Repeat Attacker": "player:1" } },
      { check: [{ chars: "Test Repeat Attacker", power: 3 }] },
      { passTo: { seat: 0, step: "main2" } },
    ],
    expect: [{ life: [40, 35] }],
  });
  run("lifeLost: opponents adds up every opponent's loss this turn", {
    setup: { seats: [{ hand: ["Test Grief Counter"] }, {}, {}] },
    do: [{ cast: "Test Grief Counter" }, { resolve: true }],
    expect: [{ life: [44, 38, 38] }],
  });
  run("maxX: X can't be more than the players in the game", {
    setup: { seats: [{ hand: ["Test Party Line"], battlefield: ["Plains", "Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Party Line" }, { refused: { x: 3 } }, { x: 2 }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("mainPhaseOf: a land entering in your main phase triggers", {
    setup: { seats: [{ hand: ["Forest"], battlefield: ["Test Main Watcher"] }, {}] },
    do: [{ play: "Forest" }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
});

describe("a spell that moves itself", () => {
  run("shuffles itself into its owner's library and finishes resolving", {
    setup: { seats: [{ hand: ["Test Self Shuffler"] }, {}] },
    do: [{ cast: "Test Self Shuffler" }, { resolve: true }],
    expect: [{ life: [44, 40] }, { event: "shuffle" }, { zone: "graveyard", seat: 0, count: 0 }, { librarySize: 11 }],
  });
});
