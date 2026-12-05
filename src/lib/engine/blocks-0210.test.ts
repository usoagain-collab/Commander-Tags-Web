// Engine 0.21.0 blocks. Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });

const TEST_CARDS: CardDef[] = [
  // 702.101 extort
  scripted("Test Extorter", "Creature — Spirit", "{0}", [kw("extort")], "1/1"),
  scripted("Test Glance", "Sorcery", "{0}", [spell([{ draw: 1 }])]),
  // 702.43 modular
  scripted("Test Module", "Artifact Creature — Construct", "{0}", [kw("modular", { amount: 2 })], "0/0"),
  scripted("Test Drone", "Artifact Creature — Drone", "{0}", [], "1/1"),
  scripted("Test Kill", "Instant", "{0}", [spell([{ destroy: "$t" }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // 702.147 decayed
  scripted("Test Rotter", "Creature — Zombie", "{0}", [kw("decayed")], "2/2"),
  // 702.181 mobilize
  scripted("Test Rallier", "Creature — Human", "{0}", [kw("mobilize", { amount: 2 })], "1/1"),
  // 702.24 cumulative upkeep
  scripted("Test Remnant", "Enchantment", "{0}", [kw("cumulativeUpkeep", { cost: "{1}" })]),
  // 702.30 echo
  scripted("Test Echoer", "Creature — Spirit", "{0}", [kw("echo", { cost: "{1}" })], "2/2"),
  // 702.136 riot, also granted
  scripted("Test Rioter", "Creature — Goblin", "{0}", [kw("riot")], "1/1"),
  scripted("Test Rhythm", "Enchantment", "{0}", [stat({ continuous: { layer: "6", affects: { type: "creature", controller: "you", kind: "nontoken" }, do: { gainAbility: [{ keyword: "riot" }] } } })]),
  // 702.109 dash, 702.152 blitz
  scripted("Test Dasher", "Creature — Monkey", "{3}", [kw("dash", { cost: "{1}" })], "2/1"),
  scripted("Test Blitzer", "Creature — Human", "{3}", [kw("blitz", { cost: "{1}" })], "2/2"),
  // 702.120 escalate; strive
  scripted("Test Escalation", "Instant", "{1}", [spell([], { effect: undefined, modes: { count: { min: 1, max: 3 }, options: [{ effect: [{ gainLife: 1 }] }, { effect: [{ gainLife: 2 }] }, { effect: [{ draw: 1 }] }] } }), kw("escalate", { cost: "{1}" })]),
  scripted("Test Striver", "Sorcery", "{1}", [kw("strive", { cost: "{2}" }), spell([{ forEach: { over: "$t", as: "e", do: [{ addCounters: { kind: "+1/+1", amount: 1, on: "$e" } }] } }], { targets: [{ id: "t", select: { type: "creature" }, count: { min: 0, max: 99 } }] })]),
  // forEach collect; draw as
  scripted("Test Dealer", "Sorcery", "{0}", [spell([{ forEach: { player: "opponents", as: "opp", collect: { got: "drew" }, do: [{ draw: { amount: 1, player: "$opp", as: "got" } }] } }, { draw: "$drew" }])]),
  scripted("Test Tempter", "Sorcery", "{0}", [
    spell([
      { forEach: { player: "opponents", as: "opp", collect: { took: "tempted" }, do: [{ may: { player: "$opp", as: "took", do: [{ search: { player: "$opp", select: { type: "land" }, as: "theirs" } }, { move: { objects: "$theirs", to: "battlefield", underControlOf: "$opp" } }] } }] } },
      { repeat: { times: "$tempted", do: [{ search: { select: { type: "land" }, as: "mine" } }, { move: { objects: "$mine", to: "battlefield" } }] } },
    ]),
  ]),
  // lifeFloor; several target players; stun counters; X in an additional cost; players by this turn's draws and lands
  scripted("Test Grace", "Instant", "{0}", [spell([{ ruleEffect: { cantLose: "you", lifeFloor: "you", duration: "endOfTurn" } }])]),
  scripted("Test Zap", "Instant", "{0}", [spell([{ dealDamage: { amount: 5, to: "$t" } }], { targets: [{ id: "t", select: { kind: "player" } }] })]),
  scripted("Test Drain", "Sorcery", "{0}", [spell([{ loseLife: { amount: 2, players: "$t" } }, { gainLife: { amount: { count: { type: "creature", controller: "$t" } } } }], { targets: [{ id: "t", select: { kind: "player" }, count: { min: 0, max: 8 } }] })]),
  scripted("Test Stunner", "Sorcery", "{0}", [spell([{ addCounters: { kind: "stun", amount: 2, on: "$t" } }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  scripted("Test Deluge", "Sorcery", "{0}", [{ kind: "cost", additional: { payLife: { x: true } } }, spell([{ gainLife: { amount: { x: true }, players: "opponents" } }])]),
  scripted("Test Census", "Enchantment", "{0}", [trig({ event: "beginStep", step: "end" }, [{ gainLife: { amount: { count: { kind: "player", player: "opponent", cardsDrawnThisTurn: { ">=": 2 } } } } }, { draw: { amount: { count: { kind: "player", player: "opponent", landsEnteredThisTurn: { ">=": 1 } } } } }])]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.HILL_GIANT, TC.ORNITHOPTER];
const pool = cardPool([...FILLER, ...TEST_CARDS]);
const FORESTS = Array<string>(8).fill("Forest");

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

it("the schema refuses misplaced 0.21.0 fields", () => {
  expect(bad([kw("modular")]).ok).toBe(false);
  expect(bad([kw("echo")]).ok).toBe(false);
  expect(bad([kw("dash", { amount: 1 })]).ok).toBe(false);
  expect(bad([spell([{ unless: { player: "you", pay: "{1}", times: "many", then: [] } }])]).ok).toBe(false);
  expect(bad([trig({ event: "beginStep", step: "upkeep" }, [{ draw: 1 }], { if: { controlSinceUpkeep: 3 } })]).ok).toBe(false);
  expect(bad([spell([{ forEach: { player: "opponents", collect: { nope: "x" }, do: [{ draw: 1 }] } }])]).ok).toBe(false);
  expect(bad([spell([{ forEach: { player: "opponents", collect: ["x"], do: [{ draw: 1 }] } }])]).ok).toBe(false);
  expect(bad([spell([{ draw: "$x" }, { forEach: { player: "opponents", collect: { got: "x" }, do: [{ draw: { amount: 1, as: "got" } }] } }])]).ok).toBe(false);
});

describe("702.101: extort", () => {
  run("casting a spell, paying {W/B}: each opponent loses 1 and you gain the total", {
    setup: { seats: [{ battlefield: ["Test Extorter", "Swamp"], hand: ["Test Glance"], library: FORESTS }, {}, {}] },
    do: [{ cast: "Test Glance" }, { resolve: true }, { pay: "auto" }, { resolve: true }],
    expect: [{ life: [42, 39, 39] }],
  });
  run("declining pays nothing", {
    setup: { seats: [{ battlefield: ["Test Extorter", "Swamp"], hand: ["Test Glance"], library: FORESTS }, {}] },
    do: [{ cast: "Test Glance" }, { resolve: true }, { pay: "decline" }, { resolve: true }],
    expect: [{ life: [40, 40] }, { tapped: "Swamp", is: false }],
  });
});

describe("702.43: modular", () => {
  run("it enters with N counters; when it dies they may go on target artifact creature", {
    setup: { seats: [{ hand: ["Test Module", "Test Kill"], battlefield: ["Test Drone"] }, {}] },
    do: [{ cast: "Test Module" }, { resolve: true }, { check: [{ counters: "Test Module", kind: "+1/+1", is: 2 }] }, { cast: "Test Kill" }, { targets: ["Test Module"] }, { resolve: true }, { targets: ["Test Drone"] }, { resolve: true }, { yes: true }],
    expect: [{ counters: "Test Drone", kind: "+1/+1", is: 2 }],
  });
});

describe("702.147: decayed", () => {
  run("it can't block", {
    setup: { seats: [{ battlefield: ["Grizzly Bears"] }, { battlefield: ["Test Rotter"] }] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "player:1" } }, { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } }, { refused: { block: [["Test Rotter", "Grizzly Bears"]] } }],
    expect: [],
  });
  run("when it attacks, it's sacrificed at end of combat", {
    setup: { seats: [{ battlefield: ["Test Rotter"] }, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Test Rotter": "player:1" } }, { resolve: true }, { passTo: { seat: 0, step: "endCombat" } }, { resolve: true }],
    expect: [{ life: [40, 38] }, { zone: "graveyard", seat: 0, has: ["Test Rotter"] }],
  });
});

describe("702.181: mobilize", () => {
  run("two tapped and attacking Warriors, sacrificed at the next end step", {
    setup: { seats: [{ battlefield: ["Test Rallier"] }, {}] },
    do: [
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Test Rallier": "player:1" } },
      { resolve: true },
      { check: [{ zone: "battlefield", seat: 0, has: ["Warrior"], count: 3 }, { tapped: "Warrior", is: true }] },
      { passTo: { seat: 0, step: "main2" } },
      { check: [{ life: [40, 37] }] },
      { passTo: { seat: 0, step: "end" } },
      { resolve: true },
    ],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Rallier"], count: 1 }],
  });
});

describe("702.24: cumulative upkeep", () => {
  run("the cost grows with the age counters; not paying sacrifices it", {
    setup: { seats: [{ battlefield: ["Test Remnant", "Forest", "Forest"] }, {}] },
    do: [
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "upkeep" } },
      { resolve: true },
      { pay: "auto" },
      { check: [{ counters: "Test Remnant", kind: "age", is: 1 }, { tapped: "Forest", is: true }] },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "upkeep" } },
      { resolve: true },
      { pay: "auto" },
      { check: [{ counters: "Test Remnant", kind: "age", is: 2 }] },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "upkeep" } },
      { resolve: true },
      { refused: { pay: "auto" } },
      { pay: "decline" },
    ],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Remnant"] }],
  });
});

describe("702.30: echo", () => {
  run("the first upkeep after it arrived asks; the next one doesn't", {
    setup: { seats: [{ hand: ["Test Echoer"], battlefield: ["Forest"] }, {}] },
    do: [
      { cast: "Test Echoer" },
      { resolve: true },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "upkeep" } },
      { resolve: true },
      { pay: "auto" },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "upkeep" } },
      { check: [{ stack: 0 }] },
    ],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Echoer"] }],
  });
  run("not paying sacrifices it", {
    setup: { seats: [{ hand: ["Test Echoer"] }, {}] },
    do: [{ cast: "Test Echoer" }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "upkeep" } }, { resolve: true }, { pay: "decline" }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Echoer"] }],
  });
  run("a permanent there since before your last upkeep doesn't trigger", {
    setup: { seats: [{ battlefield: ["Test Echoer"] }, {}] },
    do: [{ passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "upkeep" } }, { resolve: true }, { pay: "decline" }, { passTo: { seat: 1, step: "main1" } }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Echoer"] }],
  });
});

describe("702.136: riot", () => {
  run("yes: an additional +1/+1 counter, no haste", {
    setup: { seats: [{ hand: ["Test Rioter"] }, {}] },
    do: [{ cast: "Test Rioter" }, { resolve: true }, { yes: true }],
    expect: [{ counters: "Test Rioter", kind: "+1/+1", is: 1 }, { keywords: "Test Rioter", lacks: ["haste"] }],
  });
  run("no: haste", {
    setup: { seats: [{ hand: ["Test Rioter"] }, {}] },
    do: [{ cast: "Test Rioter" }, { resolve: true }, { yes: false }],
    expect: [{ counters: "Test Rioter", kind: "+1/+1", is: 0 }, { keywords: "Test Rioter", has: ["haste"] }],
  });
  run("granted riot works as a creature enters (614.12)", {
    setup: { seats: [{ hand: ["Grizzly Bears"], battlefield: ["Test Rhythm", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }, { yes: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 1 }],
  });
});

describe("702.109 dash and 702.152 blitz", () => {
  run("dashed: haste, and back to its owner's hand at the next end step", {
    setup: { seats: [{ hand: ["Test Dasher"], battlefield: ["Forest"] }, {}] },
    do: [{ cast: "Test Dasher", via: "dash" }, { resolve: true }, { check: [{ keywords: "Test Dasher", has: ["haste"] }] }, { passTo: { seat: 0, step: "end" } }, { resolve: true }],
    expect: [{ zone: "hand", seat: 0, has: ["Test Dasher"] }],
  });
  run("cast normally: no haste, it stays", {
    setup: { seats: [{ hand: ["Test Dasher"], battlefield: ["Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Dasher" }, { resolve: true }, { check: [{ keywords: "Test Dasher", lacks: ["haste"] }] }, { passTo: { seat: 0, step: "end" } }, { check: [{ stack: 0 }] }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Dasher"] }],
  });
  run("blitzed: haste, sacrificed at the next end step, and its owner draws when it dies", {
    setup: { seats: [{ hand: ["Test Blitzer"], battlefield: ["Forest"], library: FORESTS }, {}] },
    do: [{ cast: "Test Blitzer", via: "blitz" }, { resolve: true }, { check: [{ keywords: "Test Blitzer", has: ["haste"] }] }, { passTo: { seat: 0, step: "end" } }, { resolve: true }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Blitzer"] }, { handSize: 1, seat: 0 }],
  });
  run("dash and blitz cast only from the hand", {
    setup: { seats: [{ graveyard: ["Test Dasher"], battlefield: ["Forest"] }, {}] },
    do: [{ refused: { cast: "Test Dasher", via: "dash" } }],
    expect: [],
  });
});

describe("702.120 escalate and strive", () => {
  run("escalate: three modes cost {1} plus {1} twice", {
    setup: { seats: [{ hand: ["Test Escalation"], battlefield: ["Forest", "Forest", "Forest"], library: FORESTS }, {}] },
    do: [{ cast: "Test Escalation" }, { modes: [0, 1, 2] }, { resolve: true }],
    expect: [{ life: [43, 40] }, { handSize: 1, seat: 0 }, { tapped: "Forest", is: true }],
  });
  run("escalate: three modes with only two lands rolls back", {
    setup: { seats: [{ hand: ["Test Escalation"], battlefield: ["Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Escalation" }, { modes: [0, 1, 2] }],
    expect: [{ zone: "hand", seat: 0, has: ["Test Escalation"] }],
  });
  run("strive: two targets cost {1} plus {2}", {
    setup: { seats: [{ hand: ["Test Striver"], battlefield: ["Forest", "Forest", "Forest", "Grizzly Bears", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Striver" }, { targets: ["Grizzly Bears", "Hill Giant"] }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 1 }, { counters: "Hill Giant", kind: "+1/+1", is: 1 }],
  });
  run("strive: two targets with two lands rolls back", {
    setup: { seats: [{ hand: ["Test Striver"], battlefield: ["Forest", "Forest", "Grizzly Bears", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Striver" }, { targets: ["Grizzly Bears", "Hill Giant"] }],
    expect: [{ zone: "hand", seat: 0, has: ["Test Striver"] }],
  });
});

describe("608.2c: forEach collect", () => {
  run("each opponent draws; you draw one for each who drew (an empty library draws nothing; seat 0 also drew in its draw step)", {
    setup: { seats: [{ hand: ["Test Dealer"], library: FORESTS }, { library: FORESTS }, { library: [] }, { library: FORESTS }] },
    do: [{ cast: "Test Dealer" }, { resolve: true }],
    expect: [{ handSize: 3, seat: 0 }, { handSize: 1, seat: 1 }, { handSize: 0, seat: 2 }, { handSize: 1, seat: 3 }],
  });
  run("a may answered yes collects that player; you search once for each", {
    setup: { seats: [{ hand: ["Test Tempter"], library: FORESTS }, { library: FORESTS }, { library: FORESTS }] },
    do: [{ cast: "Test Tempter" }, { resolve: true }, { yes: true }, { choose: ["Forest"] }, { yes: false }, { choose: ["Forest"] }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Forest"], count: 1 }, { zone: "battlefield", seat: 1, has: ["Forest"], count: 1 }, { zone: "battlefield", seat: 2, count: 0 }],
  });
});

describe("614.1a: lifeFloor (Angel's Grace)", () => {
  run("damage that would take you below 1 takes you to 1", {
    setup: { seats: [{ hand: ["Test Grace"], life: 3 }, { hand: ["Test Zap"] }] },
    do: [{ cast: "Test Grace" }, { resolve: true }, { pass: true }, { cast: "Test Zap", seat: 1 }, { targets: ["player:0"] }, { resolve: true }],
    expect: [{ life: [1, 40] }, { lost: [] }],
  });
  run("damage that leaves you at 1 or more is dealt as usual", {
    setup: { seats: [{ hand: ["Test Grace"], life: 10 }, { hand: ["Test Zap"] }] },
    do: [{ cast: "Test Grace" }, { resolve: true }, { pass: true }, { cast: "Test Zap", seat: 1 }, { targets: ["player:0"] }, { resolve: true }],
    expect: [{ life: [5, 40] }],
  });
});

describe("601.2c: several target players", () => {
  run("players and controller read every target player", {
    setup: { seats: [{ hand: ["Test Drain"] }, { battlefield: ["Grizzly Bears"] }, { battlefield: ["Hill Giant", "Ornithopter"] }] },
    do: [{ cast: "Test Drain" }, { targets: ["player:1", "player:2"] }, { resolve: true }],
    expect: [{ life: [43, 38, 38] }],
  });
  run("no target players: nothing happens to anyone", {
    setup: { seats: [{ hand: ["Test Drain"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Drain" }, { targets: [] }, { resolve: true }],
    expect: [{ life: [40, 40] }],
  });
});

describe("122.1d: stun counters", () => {
  run("a stunned permanent loses a stun counter instead of untapping", {
    setup: { seats: [{ hand: ["Test Stunner"] }, { battlefield: [{ card: "Grizzly Bears", tapped: true }] }] },
    do: [
      { cast: "Test Stunner" },
      { targets: ["Grizzly Bears"] },
      { resolve: true },
      { passTo: { seat: 1, step: "upkeep" } },
      { check: [{ tapped: "Grizzly Bears", is: true }, { counters: "Grizzly Bears", kind: "stun", is: 1 }] },
      { passTo: { seat: 0, step: "upkeep" } },
      { passTo: { seat: 1, step: "upkeep" } },
      { check: [{ tapped: "Grizzly Bears", is: true }, { counters: "Grizzly Bears", kind: "stun", is: 0 }] },
      { passTo: { seat: 0, step: "upkeep" } },
      { passTo: { seat: 1, step: "upkeep" } },
    ],
    expect: [{ tapped: "Grizzly Bears", is: false }],
  });
});

describe("601.2b: X in an additional cost", () => {
  run("X is announced and paid as life", {
    setup: { seats: [{ hand: ["Test Deluge"] }, {}] },
    do: [{ cast: "Test Deluge" }, { x: 4 }, { resolve: true }],
    expect: [{ life: [36, 44] }],
  });
  run("X more than your life rolls the cast back", {
    setup: { seats: [{ hand: ["Test Deluge"], life: 3 }, {}] },
    do: [{ cast: "Test Deluge" }, { x: 4 }],
    expect: [{ event: "castRolledBack" }, { life: [3, 40] }],
  });
});

describe("players by what they did this turn", () => {
  run("cardsDrawnThisTurn and landsEnteredThisTurn count opponents", {
    setup: { seats: [{ battlefield: ["Test Census"], library: FORESTS }, { hand: ["Test Glance", "Forest"], library: FORESTS }] },
    do: [{ passTo: { seat: 1, step: "main1" } }, { play: "Forest", seat: 1 }, { cast: "Test Glance", seat: 1 }, { resolve: true }, { passTo: { seat: 1, step: "end" } }, { resolve: true }],
    expect: [{ life: [41, 40] }, { handSize: 1, seat: 0 }],
  });
});
