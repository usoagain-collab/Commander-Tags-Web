// Engine 0.12.0 blocks. Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";

const stat = (effect: Record<string, unknown>) => ({ kind: "static", effects: [effect] });
const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });

const TEST_CARDS: CardDef[] = [
  // phasing
  scripted("Blink Out", "Instant", "{U}", [spell([{ phaseOut: "$t" }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  scripted("Test Aura", "Enchantment — Aura", "{W}", [{ kind: "keyword", keyword: "enchant", select: { type: "creature" } }, stat({ continuous: { affects: { attachedTo: "self" }, do: { modifyPT: [2, 2] } } })]),
  // sagas, classes, station, cost-paid objects
  scripted("Test Saga", "Enchantment — Saga", "{1}", [
    trig({ event: "chapter", chapter: 1 }, [{ gainLife: 1 }]),
    trig({ event: "chapter", chapter: [2] }, [{ gainLife: 2 }]),
    trig({ event: "chapter", chapter: 3 }, [{ gainLife: 3 }]),
  ]),
  scripted("Test Class", "Enchantment — Class", "{G}", [
    { kind: "keyword", keyword: "classLevel", to: 2, cost: "{G}" },
    { ...trig({ event: "levelUp", level: 2 }, [{ gainLife: 3 }]), level: 2 },
    { ...stat({ continuous: { affects: { type: "creature", controller: "you" }, do: { modifyPT: [1, 1] } } }), level: 2 },
    { kind: "keyword", keyword: "classLevel", to: 3, cost: "{G}" },
  ]),
  scripted("Test Craft", "Artifact — Spacecraft", "{1}", [
    { kind: "keyword", keyword: "station" },
    { ...stat({ continuous: { affects: "self", do: { addTypes: ["artifact", "creature"] } } }), station: 5 },
    { kind: "keyword", keyword: "flying", station: 5 },
  ], "3/3"),
  scripted("Test Altar", "Artifact", "{1}", [{ kind: "activated", cost: [{ sacrifice: { select: { type: "creature" } } }], effect: [{ gainLife: { amount: { power: "$paidSacrificed" } } }] }]),
  // improvise
  scripted("Test Improv", "Sorcery", "{2}{U}", [{ kind: "keyword", keyword: "improvise" }, spell([{ draw: 1 }])]),
  scripted("Test Bauble", "Artifact", "{1}", []),
  // spree
  scripted("Test Spree", "Sorcery", "{G}", [spell([], { effect: undefined, modes: { count: { min: 1, max: 2 }, options: [{ cost: "{1}", effect: [{ gainLife: 2 }] }, { cost: "{2}", effect: [{ draw: 1 }] }] } })]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.WASTES_GOLEM, TC.QUICK_SPELL, TC.KILL];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

const toAttack = { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } };
void toAttack;

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

describe("702.26: phasing", () => {
  run("a phased-out creature is gone from the battlefield list and can't be targeted", {
    setup: { seats: [{ hand: ["Blink Out", "Test Kill"], battlefield: ["Island", "Swamp", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Blink Out" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { cast: "Test Kill" }],
    expect: [{ event: "castRolledBack" }, { zone: "hand", seat: 0, has: ["Test Kill"] }, { phasedOut: "Grizzly Bears" }, { zone: "battlefield", seat: 0, lacks: ["Grizzly Bears"] }, { event: "phasedOut" }],
  });
  run("it phases in during its controller's next untap step, with its counters, and an attached Aura comes with it", {
    setup: { seats: [{ hand: ["Blink Out"], battlefield: ["Island", { card: "Grizzly Bears", counters: { "+1/+1": 1 } }, { card: "Test Aura", attachedTo: "Grizzly Bears" }] }, {}] },
    do: [
      { cast: "Blink Out" },
      { targets: ["Grizzly Bears"] },
      { resolve: true },
      { check: [{ phasedOut: "Test Aura" }, { zone: "battlefield", seat: 0, lacks: ["Test Aura", "Grizzly Bears"] }] },
      { passTo: { seat: 1, step: "main1" } },
      { check: [{ phasedOut: "Grizzly Bears" }] },
      { passTo: { seat: 0, step: "main1" } },
    ],
    expect: [{ phasedOut: "Grizzly Bears", is: false }, { attached: "Test Aura", to: "Grizzly Bears" }, { chars: "Grizzly Bears", power: 5, toughness: 5 }, { event: "phasedIn" }],
  });
  run("an opponent's phased-out attacker-to-be can't block", {
    setup: { seats: [{ hand: ["Blink Out"], battlefield: ["Island", "Savannah Lions"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Blink Out" }, { targets: ["Hill Giant"] }, { resolve: true }, { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Savannah Lions": "player:1" } }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ life: [40, 38] }],
  });
});

describe("715: Saga chapters", () => {
  run("enters with a lore counter (chapter I), gets one each precombat main phase, and is sacrificed after the last chapter", {
    setup: { seats: [{ hand: ["Test Saga"], battlefield: ["Island"] }, {}] },
    do: [
      { cast: "Test Saga" },
      { resolve: true },
      { resolve: true },
      { check: [{ counters: "Test Saga", kind: "lore", is: 1 }, { life: [41, 40] }] },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "main1" } },
      { resolve: true },
      { check: [{ counters: "Test Saga", kind: "lore", is: 2 }, { life: [43, 40] }, { zone: "battlefield", seat: 0, has: ["Test Saga"] }] },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "main1" } },
      { check: [{ zone: "battlefield", seat: 0, has: ["Test Saga"] }] },
      { resolve: true },
    ],
    expect: [{ life: [46, 40] }, { zone: "graveyard", seat: 0, has: ["Test Saga"] }],
  });
  run("a Saga set up with lore counters goes on from there", {
    setup: { seats: [{ battlefield: [{ card: "Test Saga", counters: { lore: 2 } }] }, {}] },
    do: [{ passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "main1" } }, { resolve: true }],
    expect: [{ life: [43, 40] }, { zone: "graveyard", seat: 0, has: ["Test Saga"] }],
  });
});

describe("717: Class levels", () => {
  run("a level bar works only at the level before it, as a sorcery, and adds the level's abilities", {
    setup: { seats: [{ battlefield: ["Forest", "Forest", "Test Class", "Grizzly Bears"] }, {}] },
    do: [
      { check: [{ chars: "Grizzly Bears", power: 2 }] },
      { refused: { activate: "Test Class", ability: 1 } },
      { activate: "Test Class", ability: 0 },
      { resolve: true },
      { check: [{ chars: "Grizzly Bears", power: 3 }, { event: "levelUp" }] },
      { resolve: true },
      { refused: { activate: "Test Class", ability: 0 } },
    ],
    expect: [{ life: [43, 40] }],
  });
});

describe("702.184, 722: station", () => {
  run("tapping another creature puts charge counters equal to its power; the 5+ abilities come on at 5", {
    setup: { seats: [{ battlefield: ["Test Craft", "Hill Giant", "Grizzly Bears"] }, {}] },
    do: [
      { activate: "Test Craft", ability: 0 },
      { choose: ["Hill Giant"] },
      { resolve: true },
      { check: [{ counters: "Test Craft", kind: "charge", is: 3 }, { tapped: "Hill Giant" }, { keywords: "Test Craft", lacks: ["flying"] }] },
      { activate: "Test Craft", ability: 0 },
      { choose: ["Grizzly Bears"] },
      { resolve: true },
    ],
    expect: [{ counters: "Test Craft", kind: "charge", is: 5 }, { keywords: "Test Craft", has: ["flying"] }, { chars: "Test Craft", power: 3, types: ["Artifact", "Creature"] }],
  });
});

describe("118.3: what a cost used", () => {
  run("the sacrificed creature's power, as it last was", {
    setup: { seats: [{ battlefield: ["Test Altar", { card: "Hill Giant", counters: { "+1/+1": 2 } }] }, {}] },
    do: [{ activate: "Test Altar" }, { choose: ["Hill Giant"] }, { resolve: true }],
    expect: [{ life: [45, 40] }, { zone: "graveyard", seat: 0, has: ["Hill Giant"] }],
  });
});

describe("702.172: spree", () => {
  run("each chosen mode adds its cost", {
    setup: { seats: [{ hand: ["Test Spree"], battlefield: ["Forest", "Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Spree" }, { modes: [0, 1] }, { resolve: true }],
    expect: [{ life: [42, 40] }, { zone: "hand", seat: 0, has: ["Island"] }],
  });
  run("one mode costs only its own", {
    setup: { seats: [{ hand: ["Test Spree"], battlefield: ["Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Spree" }, { modes: [0, 1] }, { cast: "Test Spree" }, { modes: [0] }, { resolve: true }],
    expect: [{ event: "castRolledBack" }, { life: [42, 40] }, { zone: "hand", seat: 0, lacks: ["Island"] }],
  });
});

describe("702.126: improvise", () => {
  run("each untapped artifact pays for {1}, not for colored mana", {
    setup: { seats: [{ hand: ["Test Improv"], battlefield: ["Island", "Test Bauble", "Ornithopter"] }, {}] },
    do: [{ cast: "Test Improv" }, { resolve: true }],
    expect: [{ noEvent: "castRolledBack" }, { tapped: "Test Bauble" }, { tapped: "Ornithopter" }, { zone: "hand", seat: 0, has: ["Island"] }],
  });
  run("artifacts can't pay the {U}", {
    setup: { seats: [{ hand: ["Test Improv"], battlefield: ["Test Bauble", "Ornithopter", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Improv" }],
    expect: [{ event: "castRolledBack" }],
  });
});
