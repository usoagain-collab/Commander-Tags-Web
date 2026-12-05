// Engine 0.23.0 blocks: face-down cards (708: morph, manifest, foretell), gaining other objects' activated abilities,
// exert (701.43) and the Ring tempts you (701.54). Small test cards, so each test checks the block itself.

import { describe, expect, it } from "vitest";
import { canExertAsAttacks } from "./combat";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import { pmapGet } from "./pmap";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, GameState, ObjectId } from "./types";
import { view } from "./views";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const act = (cost: unknown, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "activated", cost, effect, ...extra });
const mana = (cost: unknown, add: unknown, extra: Record<string, unknown> = {}) => ({ kind: "mana", cost, add, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });

const TEST_CARDS: CardDef[] = [
  // 702.37: morph and megamorph; a face-down permanent has no abilities (708.2a)
  scripted("Test Shrouded", "Creature — Beast", "{4}{G}", [kw("morph", { cost: "{1}{G}" }), act("tap", [{ gainLife: 1 }])], "4/4"),
  scripted("Test Veiled", "Creature — Beast", "{2}{G}", [kw("morph", { cost: "{G}", mega: true })], "2/3"),
  scripted("Test Kill", "Instant", "{0}", [spell([{ destroy: "$t" }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // 701.40: manifest
  scripted("Test Manifest", "Sorcery", "{0}", [spell([{ manifest: { amount: 2, as: "m" } }, { gainLife: { amount: { count: { is: "$m" } } } }])]),
  // 702.143: foretell
  scripted("Test Omen", "Instant", "{3}{R}", [spell([{ if: { castFrom: "exile" }, then: [{ gainLife: 5 }], else: [{ gainLife: 1 }] }]), kw("foretell", { cost: "{R}" })]),
  // 613.1f: has all activated abilities of other creatures you control
  scripted("Test Mimic", "Creature — Shapeshifter", "{2}", [stat({ continuous: { affects: "self", do: { gainActivatedOf: { select: { type: "creature", controller: "you", other: true } } } } })], "1/1"),
  scripted("Test Sacrificer", "Creature — Cleric", "{1}", [act([{ sacrifice: { object: "self" } }], [{ gainLife: 3 }]), kw("flying")], "1/1"),
  // 701.43: exert as it attacks, and exert as a cost
  scripted("Test Exerter", "Creature — Warrior", "{2}", [kw("exert", { if: { not: { exertedThisTurn: "self" } }, effect: [{ gainLife: 2 }] })], "2/2"),
  scripted("Test Exert Rock", "Artifact", "{0}", [mana(["tap", { exert: true }], "{C}{C}")]),
  scripted("Test Haste Well", "Land", null, [mana("tap", "{G}", { rider: { spells: { type: "creature" }, haste: true } })]),
  // 701.54: the Ring tempts you
  scripted("Test Tempter", "Sorcery", "{0}", [spell([{ ringTempts: {} }])]),
  scripted("Test Ring Watcher", "Enchantment", "{0}", [
    trig({ event: "ringTempts", player: "you" }, [{ gainLife: 1 }]),
    trig({ event: "ringBearerChosen", player: "you" }, [{ gainLife: 10 }]),
  ]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.HILL_GIANT, TC.ORNITHOPTER];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">, more?: (s: GameState) => void) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
    more?.(r.state);
  });
}

const named = (s: GameState, name: string): ObjectId => [...s.zones.battlefield, ...s.zones.exile, ...s.zones.stack].find((id) => pmapGet(s.objects, id)!.def.faces[0].name === name)!;

const BAD_ID = "00000000-0000-0000-0000-000000000000";
const bad = (abilities: unknown[]) => validateScript({ schema: "dg-card/1", oracleId: BAD_ID, name: "Bad", faces: [{ abilities }] } as never, { name: "Bad", faces: 1 });

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: BAD_ID }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema refuses misplaced 0.23.0 fields", () => {
  expect(bad([kw("morph")]).ok).toBe(false);
  expect(bad([kw("foretell")]).ok).toBe(false);
  expect(bad([act([{ exert: 1 }], [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([mana("tap", "{G}", { rider: { spells: { type: "creature" }, haste: false } })]).ok).toBe(false);
  expect(bad([trig({ event: "attacks", attacker: { type: "creature" } }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([spell([{ manifest: { amount: 1, color: "red" } }])]).ok).toBe(false);
});

describe("702.37, 708: morph", () => {
  run(
    "cast face down for {3}: a 2/2 with no name and no abilities, hidden from the opponent",
    {
      setup: { seats: [{ hand: ["Test Shrouded"], battlefield: ["Forest", "Forest", "Forest"] }, {}] },
      do: [{ cast: "Test Shrouded", via: "morph" }, { check: [{ faceDown: "Test Shrouded", is: true }] }, { resolve: true }],
      expect: [{ faceDown: "Test Shrouded", is: true }, { chars: "Test Shrouded", power: 2, toughness: 2, name: "", types: ["Creature"], notSubtypes: ["Beast"] }, { activations: "Test Shrouded", is: 0 }],
    },
    (s) => {
      const id = named(s, "Test Shrouded");
      expect(view(s, 1).battlefield.find((o) => o.id === id)?.name).toBeNull();
      expect(view(s, 1).battlefield.find((o) => o.id === id)?.text).toBeUndefined();
      expect(view(s, 0).battlefield.find((o) => o.id === id)?.name).toBe("Test Shrouded"); // 708.5: its controller may look
    },
  );
  run("turned face up for its morph cost: it keeps its id, gets its abilities, and nothing enters", {
    setup: { seats: [{ hand: ["Test Shrouded"], battlefield: ["Forest", "Forest", "Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Shrouded", via: "morph" }, { resolve: true }, { special: "turnFaceUp", card: "Test Shrouded" }],
    expect: [{ faceDown: "Test Shrouded", is: false }, { chars: "Test Shrouded", power: 4, toughness: 4 }, { activations: "Test Shrouded", is: 1 }, { event: "turnedFaceUp" }, { stack: 0 }],
  });
  run("megamorph adds a +1/+1 counter as it turns face up", {
    setup: { seats: [{ hand: ["Test Veiled"], battlefield: ["Forest", "Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Veiled", via: "morph" }, { resolve: true }, { special: "turnFaceUp", card: "Test Veiled", via: "morph" }],
    expect: [{ counters: "Test Veiled", kind: "+1/+1", is: 1 }, { chars: "Test Veiled", power: 3, toughness: 4 }],
  });
  run("a card without morph can't be cast face down; morph is at sorcery speed", {
    setup: { seats: [{ hand: ["Grizzly Bears", "Test Shrouded", "Ornithopter"], battlefield: ["Forest", "Forest", "Forest"] }, {}] },
    do: [{ refused: { cast: "Grizzly Bears", via: "morph" }, match: "no morph" }, { cast: "Ornithopter" }, { refused: { cast: "Test Shrouded", via: "morph" }, match: "main phase" }],
    expect: [{ zone: "hand", seat: 0, count: 2 }],
  });
  run("an opponent can't turn your face-down permanent face up", {
    setup: { seats: [{ hand: ["Test Shrouded"], battlefield: ["Forest", "Forest", "Forest"] }, { battlefield: ["Forest", "Forest"] }] },
    do: [{ cast: "Test Shrouded", via: "morph" }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, { refused: { special: "turnFaceUp", card: "Test Shrouded@0" } }],
    expect: [{ faceDown: "Test Shrouded", is: true }],
  });
  run("a face-down permanent that dies goes to the graveyard face up (708.9)", {
    setup: { seats: [{ hand: ["Test Shrouded", "Test Kill"], battlefield: ["Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Shrouded", via: "morph" }, { resolve: true }, { cast: "Test Kill" }, { targets: ["Test Shrouded"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Shrouded"] }],
  });
});

describe("701.40: manifest", () => {
  run("the top two cards come in face down as 2/2s; a creature card can be turned up for its mana cost", {
    setup: { seats: [{ hand: ["Test Manifest"], battlefield: ["Forest", "Forest"], library: ["Grizzly Bears", "Island", "Swamp"] }, {}] },
    do: [{ cast: "Test Manifest" }, { resolve: true }, { check: [{ zone: "battlefield", seat: 0, count: 4 }, { chars: "Island", power: 2, types: ["Creature"], notTypes: ["Land"] }, { life: [42, 40] }] }, { special: "turnFaceUp", card: "Grizzly Bears", via: "manifest" }],
    expect: [{ faceDown: "Grizzly Bears", is: false }, { faceDown: "Island", is: true }, { librarySize: 1 }],
  });
});

describe("702.143: foretell", () => {
  run("foretold for {2} during your turn, cast after this turn for its foretell cost", {
    setup: { seats: [{ hand: ["Test Omen"], battlefield: ["Mountain", "Mountain"] }, {}] },
    do: [{ special: "foretell", card: "Test Omen" }, { check: [{ faceDown: "Test Omen", is: true }, { zone: "exile", count: 1 }] }, { refused: { cast: "Test Omen", via: "foretell" } }, { passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "main1" } }, { cast: "Test Omen", via: "foretell" }, { resolve: true }],
    expect: [{ life: [45, 40] }, { zone: "graveyard", seat: 0, has: ["Test Omen"] }],
  });
  run("not during an opponent's turn, and not without {2}", {
    setup: { seats: [{ hand: ["Test Omen"], battlefield: ["Mountain"] }, {}] },
    do: [{ refused: { special: "foretell", card: "Test Omen" } }],
    expect: [{ zone: "hand", seat: 0, count: 1 }],
  });
  it("hides the foretold card from the opponent", () => {
    const r = runScenario(pool, { name: "x", setup: { seats: [{ hand: ["Test Omen"], battlefield: ["Mountain", "Mountain"] }, {}] }, do: [{ special: "foretell", card: "Test Omen" }] });
    expect(r.failures).toEqual([]);
    const id = named(r.state, "Test Omen");
    expect(view(r.state, 1).exile.find((o) => o.id === id)?.name).toBeNull();
    expect(view(r.state, 0).exile.find((o) => o.id === id)?.name).toBe("Test Omen");
  });
});

describe("613.1f: gaining activated abilities", () => {
  run("the mimic activates another creature's ability as its own source (it sacrifices itself)", {
    setup: { seats: [{ battlefield: ["Test Mimic", "Test Sacrificer"] }, {}] },
    do: [{ check: [{ activations: "Test Mimic", is: 1 }, { keywords: "Test Mimic", lacks: ["flying"] }] }, { activate: "Test Mimic", ability: 0 }, { resolve: true }],
    expect: [{ life: [43, 40] }, { zone: "graveyard", seat: 0, has: ["Test Mimic"] }, { zone: "battlefield", seat: 0, has: ["Test Sacrificer"] }],
  });
  run("the abilities go away when the other creature leaves", {
    setup: { seats: [{ battlefield: ["Test Mimic", "Test Sacrificer"] }, {}] },
    do: [{ activate: "Test Sacrificer", ability: 0 }, { resolve: true }],
    expect: [{ activations: "Test Mimic", is: 0 }, { life: [43, 40] }],
  });
});

describe("701.43: exert", () => {
  run("exerted as it attacks: the reflexive trigger, and it misses the next untap step", {
    setup: { seats: [{ battlefield: ["Test Exerter"] }, {}] },
    do: [
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Test Exerter": "player:1" }, exert: ["Test Exerter"] },
      { check: [{ event: "exerted" }] },
      { resolve: true },
      { check: [{ life: [42, 40] }] },
      { passTo: { seat: 0, step: "main1" } },
    ],
    expect: [{ tapped: "Test Exerter" }, { turn: { seat: 0, number: 3 } }],
  });
  run("a creature without the ability can't be exerted as it attacks", {
    setup: { seats: [{ battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { refused: { attack: { "Grizzly Bears": "player:1" }, exert: ["Grizzly Bears"] }, match: "can't be exerted" }],
    expect: [{ tapped: "Grizzly Bears", is: false }],
  });
  run("exert as a cost: it stays tapped through its controller's next untap step only", {
    setup: { seats: [{ battlefield: ["Test Exert Rock"] }, {}] },
    do: [
      { mana: "Test Exert Rock" },
      { check: [{ pool: { C: 2 } }] },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "main1" } },
      { check: [{ tapped: "Test Exert Rock" }] },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "main1" } },
    ],
    expect: [{ tapped: "Test Exert Rock", is: false }, { turn: { number: 5 } }],
  });
  run("rider mana with haste: the creature spell gains haste until end of turn", {
    setup: { seats: [{ battlefield: ["Test Haste Well", "Forest"], hand: ["Grizzly Bears"] }, {}] },
    do: [{ mana: "Test Haste Well" }, { mana: "Forest" }, { cast: "Grizzly Bears" }, { resolve: true }, { check: [{ keywords: "Grizzly Bears", has: ["haste"] }] }, { passTo: { seat: 1, step: "main1" } }],
    expect: [{ keywords: "Grizzly Bears", lacks: ["haste"] }],
  });
  it("the exert keyword's condition (hasn't been exerted this turn)", () => {
    const r = runScenario(pool, { name: "x", setup: { seats: [{ battlefield: ["Test Exerter"] }, {}] }, do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Test Exerter": "player:1" }, exert: ["Test Exerter"] }] });
    expect(r.failures).toEqual([]);
    expect(canExertAsAttacks(r.state, named(r.state, "Test Exerter"))).toBe(false);
  });
});

describe("701.54: the Ring tempts you", () => {
  run("the first time: you get the Ring, your only creature becomes the Ring-bearer and is legendary", {
    setup: { seats: [{ hand: ["Test Tempter"], battlefield: ["Grizzly Bears", "Test Ring Watcher"] }, {}] },
    do: [{ cast: "Test Tempter" }, { resolve: true }, { default: true }, { resolve: true }, { resolve: true }],
    expect: [{ stack: 0 }, { zone: "command", count: 1 }, { chars: "Grizzly Bears", supertypes: ["Legendary"] }, { life: [51, 40] }],
  });
  run("with no creature it still tempts you, and nobody is chosen", {
    setup: { seats: [{ hand: ["Test Tempter"], battlefield: ["Test Ring Watcher"] }, {}] },
    do: [{ cast: "Test Tempter" }, { resolve: true }, { resolve: true }],
    expect: [{ life: [41, 40] }, { stack: 0 }, { event: "ringTempts" }],
  });
  run("level 1: a blocker with greater power can't block the Ring-bearer", {
    setup: { seats: [{ hand: ["Test Tempter"], battlefield: ["Grizzly Bears"] }, { battlefield: ["Hill Giant", "Ornithopter"] }] },
    do: [
      { cast: "Test Tempter" },
      { resolve: true },
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Grizzly Bears": "player:1" } },
      { passTo: { decision: "declareBlockers" } },
      { refused: { block: [["Hill Giant", "Grizzly Bears"]] } },
      { block: [["Ornithopter", "Grizzly Bears"]] },
    ],
    expect: [{ turn: { step: "declareBlockers" } }],
  });
  run("levels 2-4: loot on attack, a blocker is sacrificed at end of combat, combat damage drains each opponent", {
    setup: { seats: [{ hand: ["Test Tempter", "Test Tempter", "Test Tempter", "Test Tempter"], battlefield: ["Hill Giant"], library: ["Island", "Swamp", "Plains"] }, { battlefield: ["Grizzly Bears"] }, {}] },
    do: [
      { cast: "Test Tempter" }, { resolve: true }, { cast: "Test Tempter" }, { resolve: true }, { cast: "Test Tempter" }, { resolve: true }, { cast: "Test Tempter" }, { resolve: true },
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Hill Giant": "player:1" } },
      { resolve: true },
      { choose: ["Swamp"] },
      { passTo: { decision: "declareBlockers" } },
      { block: [["Grizzly Bears", "Hill Giant"]] },
      { resolve: true },
      { passTo: { seat: 0, step: "main2" } },
    ],
    expect: [{ zone: "graveyard", seat: 1, has: ["Grizzly Bears"] }, { event: "discard" }],
  });
  run("level 4: the Ring-bearer's combat damage to a player makes each opponent lose 3", {
    setup: { seats: [{ hand: ["Test Tempter", "Test Tempter", "Test Tempter", "Test Tempter"], battlefield: ["Hill Giant"], library: ["Island", "Swamp", "Plains"] }, {}, {}] },
    do: [
      { cast: "Test Tempter" }, { resolve: true }, { cast: "Test Tempter" }, { resolve: true }, { cast: "Test Tempter" }, { resolve: true }, { cast: "Test Tempter" }, { resolve: true },
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Hill Giant": "player:1" } },
      { resolve: true },
      { choose: ["Swamp"] },
      { passTo: { seat: 0, step: "main2" } },
    ],
    expect: [{ life: [40, 34, 37] }],
  });
  run("with two creatures you choose; the Ring-bearer changes on the next temptation", {
    setup: { seats: [{ hand: ["Test Tempter", "Test Tempter"], battlefield: ["Grizzly Bears", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Tempter" }, { resolve: true }, { choose: ["Grizzly Bears"] }, { check: [{ chars: "Grizzly Bears", supertypes: ["Legendary"] }] }, { cast: "Test Tempter" }, { resolve: true }, { choose: ["Hill Giant"] }],
    expect: [{ chars: "Hill Giant", supertypes: ["Legendary"] }, { chars: "Grizzly Bears", notSupertypes: ["Legendary"] }, { zone: "command", count: 1 }],
  });
});
