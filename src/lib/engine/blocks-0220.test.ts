// Engine 0.22.0 blocks. Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const act = (cost: unknown, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "activated", cost, effect, ...extra });
const mana = (cost: unknown, add: unknown, extra: Record<string, unknown> = {}) => ({ kind: "mana", cost, add, ...extra });

const TEST_CARDS: CardDef[] = [
  // 118.9: cast from the library by paying life equal to the mana value
  scripted("Test Citadel", "Artifact", "{0}", [stat({ permission: { from: "library", what: "spells", payLife: true } })]),
  // 614.1a, 607.2a: exiled instead, and the exiled cards may be cast (linked)
  scripted("Test Warden", "Creature — Horror", "{0}", [
    { kind: "replacement", replaces: { event: "zoneChange", to: "graveyard", object: { kind: "nontoken", owner: "opponent", not: { controller: "you" } } }, with: { moveTo: { to: "exile", link: "warden" } } },
    stat({ permission: { from: "exile", linked: "warden", what: "spells" } }),
  ], "1/1"),
  scripted("Test Kill", "Instant", "{0}", [spell([{ destroy: "$t" }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // 106.6: mana with a rider (an effect, or counters the permanent enters with)
  scripted("Test Spring", "Land", null, [mana("tap", "{G}", { rider: { spells: { type: "creature" }, effect: [{ gainLife: 1 }] } })]),
  scripted("Test Font", "Land", null, [mana("tap", "{G}", { rider: { spells: { type: "creature" }, counters: { kind: "+1/+1", amount: 2 } } })]),
  // 903.8: times a commander has been cast; zone "anywhere"
  scripted("Test Census", "Sorcery", "{0}", [spell([{ gainLife: { amount: { commanderCasts: { select: { commander: true, owner: "you", zone: "anywhere" } } } } }])]),
  // 119.3, 614.1a: life loss doubled
  scripted("Test Doubler", "Enchantment", "{0}", [{ kind: "replacement", replaces: { event: "lifeChange", change: "loss", player: "opponent" }, with: { multiplyCount: 2 } }]),
  scripted("Test Drain", "Sorcery", "{0}", [spell([{ loseLife: { amount: 2, players: "opponents" } }])]),
  scripted("Test Zap", "Instant", "{0}", [spell([{ dealDamage: { amount: 3, to: "$t" } }], { targets: [{ id: "t", select: { kind: "player" } }] })]),
  // 208.4b: power above base power; 605.1a: cards with a mana ability
  scripted("Test Gauge", "Sorcery", "{0}", [spell([{ gainLife: { amount: { count: { type: "creature", powerAboveBase: true } } } }])]),
  scripted("Test Survey", "Sorcery", "{0}", [spell([{ gainLife: { amount: { count: { zone: "library", owner: "you", hasManaAbility: true } } } }])]),
  // setName (layer 3 by choice)
  scripted("Test Alias", "Sorcery", "{0}", [spell([{ continuous: { layer: "3", affects: "$t", do: { setName: "Fred" } } }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // mana ability limits and counters removed as a mana cost
  scripted("Test Battery", "Artifact", "{0}", [mana("{0}", "{C}", { limit: "oncePerTurn" })]),
  scripted("Test Cell", "Artifact", "{0}", [mana([{ removeCounters: { kind: "charge", amount: 2 } }], "{C}{C}")]),
  // 700.4: leaves the battlefield without dying
  scripted("Test Watcher", "Creature — Frog", "{0}", [trig({ event: "zoneChange", from: "battlefield", notTo: "graveyard", object: { type: "creature", other: true, controller: "you" }, as: { count: "n" } }, [{ gainLife: "$n" }])], "1/1"),
  scripted("Test Bounce", "Instant", "{0}", [spell([{ bounce: "$t" }], { targets: [{ id: "t", select: { type: "creature" }, count: { min: 1, max: 2 } }] })]),
  // 602.2: untap tapped creatures as a cost
  scripted("Test Fountain", "Artifact", "{0}", [act(["tap", { untapTapped: { select: { type: "creature" }, count: 2 } }], [{ draw: 1 }])]),
  // the next spell you cast this turn
  scripted("Test Ward Stone", "Artifact", "{0}", [act("tap", [{ nextSpell: { uncounterable: true } }])]),
  scripted("Test Archway", "Artifact", "{0}", [act("tap", [{ nextSpell: { keyword: "improvise" } }])]),
  scripted("Test Howl", "Artifact", "{0}", [act("tap", [{ nextSpell: { select: { type: "creature" }, counters: { kind: "+1/+1", amount: 1 } } }])]),
  scripted("Test Glance", "Sorcery", "{0}", [spell([{ draw: 1 }])]),
  scripted("Test Golem", "Artifact Creature — Golem", "{3}", [], "3/3"),
  scripted("Test Denial", "Instant", "{0}", [spell([{ counter: "$t" }], { targets: [{ id: "t", select: { kind: "spell" } }] })]),
  // 113.6b: a permission that works from the card's own graveyard
  scripted("Test Crawler", "Creature — Zombie", "{B}", [stat({ permission: { from: "graveyard", what: "spells", select: { is: "self" } } }, { zone: "graveyard", if: { exists: { controller: "you", type: "artifact" } } })], "2/1"),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.HILL_GIANT, TC.ORNITHOPTER];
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

it("the schema refuses misplaced 0.22.0 fields", () => {
  expect(bad([stat({ permission: { from: "library", payLife: true, free: true } })]).ok).toBe(false);
  expect(bad([mana("tap", "{G}", { rider: { spells: { type: "creature" } } })]).ok).toBe(false);
  expect(bad([mana("tap", "{G}", { rider: { spells: { type: "creature" }, effect: [{ draw: 1 }] }, spend: { spells: { type: "creature" } } })]).ok).toBe(false);
  expect(bad([mana("tap", "{G}", { limit: "twice" })]).ok).toBe(false);
  expect(bad([trig({ event: "enters", notTo: "graveyard" }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([act("tap", [{ draw: 1 }], { cost: [{ untapTapped: { count: 2 } }] })]).ok).toBe(false);
  expect(bad([spell([{ nextSpell: { select: { type: "creature" } } }])]).ok).toBe(false);
  expect(bad([spell([{ nextSpell: { keyword: "flying" } }])]).ok).toBe(false);
  expect(bad([spell([{ nextSpell: { counters: { amount: 1 } } }])]).ok).toBe(false);
});

describe("118.9: pay life rather than the mana cost", () => {
  run("the top card is cast for 4 life", {
    setup: { seats: [{ battlefield: ["Test Citadel"], library: ["Hill Giant", "Forest"] }, {}] },
    do: [{ cast: "Hill Giant", via: "lifeInstead" }, { resolve: true }],
    expect: [{ life: [36, 40] }, { zone: "battlefield", seat: 0, has: ["Hill Giant"] }],
  });
  run("without the permission the payLife way is refused", {
    setup: { seats: [{ hand: ["Hill Giant"] }, {}] },
    do: [{ refused: { cast: "Hill Giant", via: "lifeInstead" } }],
    expect: [{ life: [40, 40] }],
  });
});

describe("607.2a: exiled instead, then cast through the link", () => {
  run("an opponent's dying creature is exiled and its new owner-of-the-link may cast it", {
    setup: { seats: [{ battlefield: ["Test Warden", "Forest", "Forest"], hand: ["Test Kill"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Kill" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { check: [{ zone: "exile", has: ["Grizzly Bears"] }] }, { cast: "Grizzly Bears@1" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }, { zone: "graveyard", seat: 1, count: 0 }],
  });
});

describe("106.6: mana with a rider", () => {
  run("spent on a creature spell: its effect waits as a trigger", {
    setup: { seats: [{ battlefield: ["Test Spring", "Forest"], hand: ["Grizzly Bears"] }, {}] },
    do: [{ mana: "Test Spring" }, { mana: "Forest" }, { cast: "Grizzly Bears" }, { check: [{ stack: 2 }] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [41, 40] }, { zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }],
  });
  run("spent on a creature spell: it enters with counters", {
    setup: { seats: [{ battlefield: ["Test Font", "Forest"], hand: ["Grizzly Bears"] }, {}] },
    do: [{ mana: "Test Font" }, { mana: "Forest" }, { cast: "Grizzly Bears" }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 2 }],
  });
  run("spent on something else: no rider", {
    setup: { seats: [{ battlefield: ["Test Spring"], hand: ["Test Glance"] }, {}] },
    do: [{ mana: "Test Spring" }, { cast: "Test Glance" }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [40, 40] }],
  });
});

describe("903.8: commander casts", () => {
  run("after one cast from the command zone the number is 1", {
    setup: { seats: [{ command: ["Grizzly Bears"], battlefield: ["Forest", "Forest"], hand: ["Test Census"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }, { cast: "Test Census" }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
});

describe("119.3, 614.1a: life loss replaced", () => {
  run("loseLife is doubled", {
    setup: { seats: [{ battlefield: ["Test Doubler"], hand: ["Test Drain"] }, {}] },
    do: [{ cast: "Test Drain" }, { resolve: true }],
    expect: [{ life: [40, 36] }],
  });
  run("damage to a player is life loss too (120.3a)", {
    setup: { seats: [{ battlefield: ["Test Doubler"], hand: ["Test Zap"] }, {}] },
    do: [{ cast: "Test Zap" }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ life: [40, 34] }],
  });
  run("your own loss isn't changed", {
    setup: { seats: [{ battlefield: ["Test Doubler"], hand: ["Test Zap"] }, {}] },
    do: [{ cast: "Test Zap" }, { targets: ["player:0"] }, { resolve: true }],
    expect: [{ life: [37, 40] }],
  });
});

describe("208.4b and 605.1a: selectors", () => {
  run("powerAboveBase counts only the creature with a counter", {
    setup: { seats: [{ battlefield: [{ card: "Grizzly Bears", counters: { "+1/+1": 1 } }, "Hill Giant"], hand: ["Test Gauge"] }, {}] },
    do: [{ cast: "Test Gauge" }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
  run("hasManaAbility: a basic land and a mana artifact, not a creature", {
    setup: { seats: [{ library: ["Forest", "Test Battery", "Grizzly Bears", "Ornithopter"], hand: ["Test Survey"] }, {}] },
    do: [{ cast: "Test Survey" }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
});

describe("setName", () => {
  run("the creature's name changes", {
    setup: { seats: [{ battlefield: ["Grizzly Bears"], hand: ["Test Alias"] }, {}] },
    do: [{ cast: "Test Alias" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ chars: "Grizzly Bears", name: "Fred" }],
  });
});

describe("mana ability limits and costs", () => {
  run("once each turn", {
    setup: { seats: [{ battlefield: ["Test Battery"] }, {}] },
    do: [{ mana: "Test Battery" }, { refused: { mana: "Test Battery" } }],
    expect: [{ pool: { C: 1 } }],
  });
  run("again next turn", {
    setup: { seats: [{ battlefield: ["Test Battery"] }, {}] },
    do: [{ mana: "Test Battery" }, { passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "main1" } }, { mana: "Test Battery" }],
    expect: [{ pool: { C: 1 } }],
  });
  run("counters removed as the cost", {
    setup: { seats: [{ battlefield: [{ card: "Test Cell", counters: { charge: 3 } }] }, {}] },
    do: [{ mana: "Test Cell" }],
    expect: [{ pool: { C: 2 } }, { counters: "Test Cell", kind: "charge", is: 1 }],
  });
  run("too few counters: refused", {
    setup: { seats: [{ battlefield: [{ card: "Test Cell", counters: { charge: 1 } }] }, {}] },
    do: [{ refused: { mana: "Test Cell" } }],
    expect: [{ pool: { C: 0 } }, { counters: "Test Cell", kind: "charge", is: 1 }],
  });
});

describe("700.4: leaves the battlefield without dying", () => {
  run("two bounced at once trigger once", {
    setup: { seats: [{ battlefield: ["Test Watcher", "Grizzly Bears", "Hill Giant"], hand: ["Test Bounce"] }, {}] },
    do: [{ cast: "Test Bounce" }, { targets: ["Grizzly Bears", "Hill Giant"] }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("dying doesn't trigger it", {
    setup: { seats: [{ battlefield: ["Test Watcher", "Grizzly Bears"], hand: ["Test Kill"] }, {}] },
    do: [{ cast: "Test Kill" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ stack: 0 }, { life: [40, 40] }],
  });
});

describe("602.2: untap tapped creatures as a cost", () => {
  run("two tapped creatures untap", {
    setup: { seats: [{ battlefield: ["Test Fountain", { card: "Grizzly Bears", tapped: true }, { card: "Hill Giant", tapped: true }, "Ornithopter"] }, {}] },
    do: [{ activate: "Test Fountain" }, { check: [{ choices: ["Grizzly Bears", "Hill Giant"], notChoices: ["Ornithopter"] }] }, { choose: ["Grizzly Bears", "Hill Giant"] }, { resolve: true }],
    expect: [{ tapped: "Grizzly Bears", is: false }, { tapped: "Hill Giant", is: false }, { handSize: 1 }],
  });
  run("only one tapped: rolled back", {
    setup: { seats: [{ battlefield: ["Test Fountain", { card: "Grizzly Bears", tapped: true }, "Hill Giant"] }, {}] },
    do: [{ activate: "Test Fountain" }],
    expect: [{ event: "castRolledBack" }, { tapped: "Test Fountain", is: false }],
  });
});

describe("the next spell you cast this turn", () => {
  run("can't be countered; the one after can", {
    setup: { seats: [{ battlefield: ["Test Ward Stone"], hand: ["Test Glance", "Test Glance"] }, { hand: ["Test Denial", "Test Denial"] }] },
    do: [
      { activate: "Test Ward Stone" },
      { resolve: true },
      { cast: "Test Glance" },
      { pass: true },
      { cast: "Test Denial", seat: 1 },
      { targets: ["Test Glance"] },
      { resolve: true },
      { resolve: true },
      { check: [{ handSize: 2 }] },
      { cast: "Test Glance" },
      { pass: true },
      { cast: "Test Denial", seat: 1 },
      { targets: ["Test Glance"] },
      { resolve: true },
    ],
    expect: [{ event: "countered", times: 1 }, { handSize: 1 }],
  });
  run("improvise: artifacts pay for it", {
    setup: { seats: [{ battlefield: ["Test Archway", "Ornithopter", "Test Battery", "Test Citadel"], hand: ["Test Golem"] }, {}] },
    do: [{ activate: "Test Archway" }, { resolve: true }, { cast: "Test Golem" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Golem"] }],
  });
  run("a creature spell enters with a counter; a noncreature spell first doesn't use it up", {
    setup: { seats: [{ battlefield: ["Test Howl", "Forest", "Forest"], hand: ["Test Glance", "Grizzly Bears"] }, {}] },
    do: [{ activate: "Test Howl" }, { resolve: true }, { cast: "Test Glance" }, { resolve: true }, { cast: "Grizzly Bears" }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 1 }],
  });
  run("it ends with the turn", {
    setup: { seats: [{ battlefield: ["Test Howl", "Forest", "Forest"], hand: ["Grizzly Bears"] }, {}] },
    do: [{ activate: "Test Howl" }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "main1" } }, { cast: "Grizzly Bears" }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 0 }],
  });
});

describe("113.6b: a permission from the card's own graveyard", () => {
  run("castable while its condition holds", {
    setup: { seats: [{ graveyard: ["Test Crawler"], battlefield: ["Swamp", "Test Battery"] }, {}] },
    do: [{ cast: "Test Crawler" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Crawler"] }],
  });
  run("refused without it", {
    setup: { seats: [{ graveyard: ["Test Crawler"], battlefield: ["Swamp"] }, {}] },
    do: [{ refused: { cast: "Test Crawler" } }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Crawler"] }],
  });
});
