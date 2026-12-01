// Engine 0.34.0: the engine round after cards 3001-4000. Rule fixes (X counts on the stack, 202.3e; modular targets
// artifact creatures; shield counters, 122.1c), and new blocks: minX, "for as long as you control", keyword action
// triggers (scry, surveil, mill, proliferate, coin flips, die rolls), flipCoin, chooseRandom, block count limits,
// attacking despite defender, combat damage by toughness, crew bonuses, paradigm, melee and madness.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { chars } from "./chars";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, GameState } from "./types";

const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effects: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "static", effects, ...extra });
const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const creatureTarget = { id: "t", select: { type: "creature" } };

const TEST_CARDS: CardDef[] = [
  // 202.3e: X on the stack
  scripted("Test Blaze", "Sorcery", "{X}{R}", [spell([{ dealDamage: { amount: { x: true }, to: "$t" } }], { targets: [creatureTarget] })]),
  scripted("Test Mana Check", "Enchantment", "{0}", [trig({ event: "cast", object: { manaValue: { ">=": 4 } } }, [{ gainLife: 5 }])]),
  // 107.3: X can't be 0
  scripted("Test Nonzero", "Sorcery", "{X}", [spell([{ draw: { amount: { x: true } } }], { minX: 1 })]),
  // 122.1c
  scripted("Test Shock", "Instant", "{0}", [spell([{ dealDamage: { amount: 2, to: "$t" } }], { targets: [creatureTarget] })]),
  scripted("Test Kill", "Instant", "{0}", [spell([{ destroy: "$t" }], { targets: [creatureTarget] })]),
  // 611.2b: for as long as you control
  scripted("Test Steward", "Creature — Human", "{0}", [trig({ event: "enters", object: "self" }, [{ continuous: { affects: "$t", do: { modifyPT: [2, 2] }, duration: "whileYouControl" } }], { targets: [creatureTarget] })], "1/1"),
  scripted("Test Bounce", "Instant", "{0}", [spell([{ move: { objects: "$t", to: "hand" } }], { targets: [creatureTarget] })]),
  // keyword actions
  scripted("Test Scry", "Sorcery", "{0}", [spell([{ scry: 2 }])]),
  scripted("Test Seer", "Enchantment", "{0}", [trig({ event: "scries", player: "you" }, [{ gainLife: 1 }])]),
  scripted("Test Mill", "Sorcery", "{0}", [spell([{ mill: 3 }])]),
  scripted("Test Mill Watcher", "Enchantment", "{0}", [trig({ event: "mills", player: "you", cards: { type: "creature" }, as: { object: "it" } }, [{ gainLife: { amount: { count: "$it" } } }])]),
  scripted("Test Coin", "Sorcery", "{0}", [spell([{ flipCoin: { as: "won" } }, { if: "$won", then: [{ gainLife: 3 }], else: [{ loseLife: 3 }] }])]),
  scripted("Test Random", "Sorcery", "{0}", [spell([{ chooseRandom: { select: { type: "creature" }, as: "r" } }, { destroy: "$r" }])]),
  // 509.1b: block count limits; 702.3b: attacking despite defender; 510.1a: damage by toughness
  scripted("Test Loner", "Creature — Beast", "{0}", [stat([{ ruleEffect: { blockLimit: { objects: "self", max: 1 } } }])], "5/5"),
  scripted("Test Pathrazer", "Creature — Eldrazi", "{0}", [stat([{ ruleEffect: { blockLimit: { objects: "self", min: 3 } } }])], "13/13"),
  scripted("Test Wall", "Creature — Wall", "{0}", [kw("defender")], "0/5"),
  scripted("Test Formation", "Enchantment", "{0}", [stat([{ ruleEffect: { attackDespiteDefender: { select: { type: "creature", controller: "you" } }, damageByToughness: { select: { type: "creature", controller: "you" } } } }])]),
  // crew bonus
  scripted("Test Pilot", "Creature — Pilot", "{0}", [stat([{ ruleEffect: { crewBonus: { objects: "self", amount: 2 } } }])], "1/1"),
  scripted("Test Mech", "Artifact — Vehicle", "{0}", [kw("crew", { amount: 3 })], "5/5"),
  // 702.121a melee
  scripted("Test Knight", "Creature — Knight", "{0}", [kw("melee")], "2/2"),
  // 702.35a madness
  scripted("Test Mad", "Creature — Vampire", "{3}{B}", [kw("madness", { cost: "{B}" })], "3/3"),
  scripted("Test Loot", "Sorcery", "{0}", [spell([{ discard: { amount: 1 } }])]),
  // 702.191a paradigm
  scripted("Test Paradigm", "Sorcery", "{0}", [spell([{ gainLife: 2 }]), kw("paradigm")]),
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

describe("202.3e: X counts on the stack", () => {
  run("an X spell cast with X 3 has mana value 4", {
    setup: { seats: [{ hand: ["Test Blaze"], battlefield: ["Test Mana Check", "Mountain", "Mountain", "Mountain", "Mountain"], life: 20 }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Test Blaze" }, { x: 3 }, { targets: ["Hill Giant"] }, { resolve: true }],
    expect: [{ life: 25, seat: 0 }],
  });
});

describe("107.3: X can't be 0", () => {
  run("choosing X = 0 is refused", {
    setup: { seats: [{ hand: ["Test Nonzero"], battlefield: ["Island"], library: ["Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Nonzero" }, { refused: { x: 0 } }, { x: 1 }, { resolve: true }],
    expect: [{ handSize: 1, seat: 0 }],
  });
});

describe("122.1c: shield counters", () => {
  run("damage removes a shield counter instead", {
    setup: { seats: [{ hand: ["Test Shock"] }, { battlefield: [{ card: "Grizzly Bears", counters: { shield: 1 } }] }] },
    do: [{ cast: "Test Shock" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "battlefield", has: ["Grizzly Bears"] }, { damage: "Grizzly Bears", is: 0 }, { counters: "Grizzly Bears", kind: "shield", is: 0 }],
  });
  run("destroy removes a shield counter instead", {
    setup: { seats: [{ hand: ["Test Kill"] }, { battlefield: [{ card: "Grizzly Bears", counters: { shield: 1 } }] }] },
    do: [{ cast: "Test Kill" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "battlefield", has: ["Grizzly Bears"] }, { counters: "Grizzly Bears", kind: "shield", is: 0 }],
  });
});

describe("611.2b: for as long as you control it", () => {
  run("the bonus ends when the source leaves", {
    setup: { seats: [{ hand: ["Test Steward", "Test Bounce"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Steward" }, { resolve: true }, { targets: ["Grizzly Bears"] }, { resolve: true }, { check: [{ chars: "Grizzly Bears", power: 4 }] }, { cast: "Test Bounce" }, { targets: ["Test Steward"] }, { resolve: true }],
    expect: [{ chars: "Grizzly Bears", power: 2 }],
  });
});

describe("keyword action triggers", () => {
  run("whenever you scry", {
    setup: { seats: [{ hand: ["Test Scry"], battlefield: ["Test Seer"], library: ["Forest", "Forest", "Forest"], life: 20 }, {}] },
    do: [{ cast: "Test Scry" }, { resolve: true }, { default: true }, { resolve: true }],
    expect: [{ life: 21, seat: 0 }],
  });
  run("whenever one or more creature cards are milled: counts only creatures", {
    setup: { seats: [{ hand: ["Test Mill"], battlefield: ["Test Mill Watcher"], library: ["Grizzly Bears", "Forest", "Hill Giant"], life: 20 }, {}] },
    do: [{ cast: "Test Mill" }, { resolve: true }, { resolve: true }],
    expect: [{ life: 22, seat: 0 }],
  });
});

describe("705: flip a coin; 608.2d: choose at random", () => {
  run("a coin flip is won or lost, never both", { setup: { seats: [{ hand: ["Test Coin"], life: 20 }, {}] }, do: [{ cast: "Test Coin" }, { resolve: true }] }, (s) => {
    expect([17, 23]).toContain(s.seats[0].life);
  });
  run("chooses one creature at random", { setup: { seats: [{ hand: ["Test Random"] }, { battlefield: ["Grizzly Bears", "Hill Giant"] }] }, do: [{ cast: "Test Random" }, { resolve: true }] }, (s) => {
    expect(s.zones.battlefield.length).toBe(1);
  });
});

describe("509.1b: block count limits", () => {
  run("can't be blocked by more than one creature", {
    setup: { seats: [{ battlefield: ["Test Loner"] }, { battlefield: ["Grizzly Bears", "Hill Giant"] }] },
    do: [toAttack, { attack: { "Test Loner": "player:1" } }, toBlock, { refused: { block: [["Grizzly Bears", "Test Loner"], ["Hill Giant", "Test Loner"]] } }, { block: [["Hill Giant", "Test Loner"]] }],
    expect: [],
  });
  run("can't be blocked except by three or more", {
    setup: { seats: [{ battlefield: ["Test Pathrazer"] }, { battlefield: ["Grizzly Bears", "Hill Giant"] }] },
    do: [toAttack, { attack: { "Test Pathrazer": "player:1" } }, toBlock, { refused: { block: [["Grizzly Bears", "Test Pathrazer"], ["Hill Giant", "Test Pathrazer"]] } }],
    expect: [],
  });
});

describe("702.3b, 510.1a: attacking despite defender, damage by toughness", () => {
  run("a wall attacks and deals 5", {
    setup: { seats: [{ battlefield: ["Test Wall", "Test Formation"] }, { life: 40 }] },
    do: [toAttack, { attack: { "Test Wall": "player:1" } }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ life: 35, seat: 1 }],
  });
});

describe("702.122: crews as though its power were greater", () => {
  run("a 1/1 pilot crews 3", {
    setup: { seats: [{ battlefield: ["Test Pilot", "Test Mech"] }, {}] },
    do: [{ activate: "Test Mech" }, { choose: ["Test Pilot"] }, { resolve: true }],
    expect: [{ chars: "Test Mech", types: ["Artifact", "Creature"] }],
  });
});

describe("702.121a: melee", () => {
  run("+1/+1 for the one opponent attacked", {
    setup: { seats: [{ battlefield: ["Test Knight"] }, { life: 40 }] },
    do: [toAttack, { attack: { "Test Knight": "player:1" } }, { resolve: true }, { check: [{ chars: "Test Knight", power: 3 }] }],
    expect: [],
  });
});

describe("702.35a: madness", () => {
  run("discarded to exile, then cast for its madness cost", {
    setup: { seats: [{ hand: ["Test Loot", "Test Mad"], battlefield: ["Swamp"] }, {}] },
    do: [{ cast: "Test Loot" }, { resolve: true }, { check: [{ zone: "exile", has: ["Test Mad"] }] }, { resolve: true }, { choose: ["Test Mad"] }, { resolve: true }],
    expect: [{ zone: "battlefield", has: ["Test Mad"] }],
  });
  run("not cast: it goes to the graveyard", {
    setup: { seats: [{ hand: ["Test Loot", "Test Mad"] }, {}] },
    do: [{ cast: "Test Loot" }, { resolve: true }, { resolve: true }, { choose: [] }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Mad"] }],
  });
});

describe("702.191a: paradigm", () => {
  run("exiled as it resolves; a free copy at the next first main phase", {
    setup: { seats: [{ hand: ["Test Paradigm"], life: 20 }, { life: 20 }] },
    do: [{ cast: "Test Paradigm" }, { resolve: true }, { check: [{ zone: "exile", has: ["Test Paradigm"] }, { life: 22, seat: 0 }] }, { passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "main1" } }, { resolve: true }, { yes: true }, { resolve: true }],
    expect: [{ life: 24, seat: 0 }, { zone: "exile", has: ["Test Paradigm"] }],
  });
});

it("chars: a creature with damageByToughness still reads its own power", () => {
  const r = runScenario(pool, { name: "x", setup: { seats: [{ battlefield: ["Test Wall", "Test Formation"] }, {}] }, do: [] });
  const id = r.state.zones.battlefield.find((i) => chars(r.state, i).name === "Test Wall")!;
  expect(chars(r.state, id).power).toBe(0);
});
