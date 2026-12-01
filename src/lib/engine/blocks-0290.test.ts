// Engine 0.29.0 blocks: a replacement for copying spells with targets for the extra copies (707.10c), gaining control
// of a spell (110.2), copies of spells that already left the stack, casting a copy of a card (707.12, 704.5e), cost
// reductions per exiled card and per tapped creature's power (601.2f), harmonize (702.180), fuse (702.102), optional
// costs offered by a static ability (601.2b), plot (702.170) and airbend (701.65a), cast permissions with an
// alternative cost, an additional cost, any owner's graveyard and exile after (118.8, 118.9, 601.3), tokens created
// attached (303.7) and the Role rule (704.5s), "as this transforms" (614.1c) and damage dealt this turn (120.1).
// Small test cards, so each test checks the block itself.

import { describe, expect, it } from "vitest";
import { face } from "./cards";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, GameState } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const atPlayer = { targets: [{ id: "t", select: { kind: "player" } }] };
const atCreature = { targets: [{ id: "t", select: { type: "creature" } }] };

const fused: CardDef = {
  oracleId: "test-fused",
  layout: "split",
  faces: [face({ name: "Test Heal", typeLine: "Instant", manaCost: "{W}" }), face({ name: "Test Harm", typeLine: "Instant", manaCost: "{R}" })],
  script: {
    schema: "dg-card/1",
    oracleId: "test-fused",
    name: "Test Heal // Test Harm",
    faces: [
      { abilities: [spell([{ gainLife: 3 }]), kw("fuse")] },
      { abilities: [spell([{ dealDamage: { amount: 2, to: "$t" } }], atCreature), kw("fuse")] },
    ],
  } as unknown as CardDef["script"],
};

const shifter: CardDef = {
  oracleId: "test-shifter",
  layout: "transform",
  faces: [
    face({ name: "Test Shifter", typeLine: "Creature — Human", manaCost: "{0}", power: "1", toughness: "1" }),
    face({ name: "Test Shifted", typeLine: "Creature — Horror", power: "3", toughness: "3" }),
  ],
  script: {
    schema: "dg-card/1",
    oracleId: "test-shifter",
    name: "Test Shifter // Test Shifted",
    faces: [
      { abilities: [{ kind: "activated", cost: "{0}", effect: [{ transform: "self" }] }] },
      { abilities: [{ kind: "replacement", replaces: { event: "transforms", object: "self" }, with: [{ gainLife: 4 }] }] },
    ],
  } as unknown as CardDef["script"],
};

const role = { id: "testRole", name: "Test Role", types: ["enchantment"], subtypes: ["Aura", "Role"], abilities: [kw("enchant", { select: { type: "creature" } }), stat({ continuous: { affects: { attachedTo: "self" }, do: { modifyPT: [1, 1] } } })] };

const TEST_CARDS: CardDef[] = [
  fused,
  shifter,
  scripted("Test Ping", "Instant", "{0}", [spell([{ dealDamage: { amount: 1, to: "$t" } }], atPlayer)]),
  scripted("Test Bolt", "Instant", "{R}", [spell([{ dealDamage: { amount: 3, to: "$t" } }], atPlayer)]),
  // 707.10c: "if you would copy a spell, copy it an additional time"
  scripted("Test Doubler", "Artifact", "{0}", [{ kind: "replacement", replaces: { event: "copySpell", controller: "you" }, with: [{ addCount: 1 }] }]),
  scripted("Test Echo", "Instant", "{0}", [spell([{ copy: { object: "$t", as: "c" } }, { chooseNewTargets: { object: "$c" } }], { targets: [{ id: "t", select: { kind: "spell" } }] })]),
  // 110.2: gain control of a spell
  scripted("Test Steal", "Instant", "{0}", [spell([{ gainControl: { object: "$t" } }, { chooseNewTargets: { object: "$t" } }], { targets: [{ id: "t", select: { kind: "spell" } }] })]),
  // 707.12, 704.5e: cast a copy of a card
  scripted("Test Mimic", "Sorcery", "{0}", [spell([{ castSpell: { objects: "$t", copy: true, free: true, optional: false } }], { targets: [{ id: "t", select: { zone: "graveyard", owner: "you", kind: "card", type: "instant" } }] })]),
  // 601.2f: {2} less for each card exiled
  scripted("Test March", "Sorcery", "{4}", [{ kind: "cost", additional: [{ exile: { select: { zone: "hand", owner: "you", kind: "card", color: "red" }, count: "any", reduceEach: 2 } }] }, spell([{ draw: 1 }])]),
  // 702.180: harmonize
  scripted("Test Chorus", "Sorcery", "{3}", [spell([{ gainLife: 5 }]), kw("harmonize", { cost: "{4}" })]),
  // 601.2b: optional cost from a static ability
  scripted("Test Thorn", "Creature — Elf", "{0}", [stat({ optionalCost: { select: { kind: "spell", type: "creature" }, cost: [{ payLife: 2 }], colored: "{G}", prompt: "Pay 2 life?" } })], "1/1"),
  // 702.170: plot
  scripted("Test Plotter", "Instant", "{0}", [spell([{ plot: "$t" }], { targets: [{ id: "t", select: { kind: "spell" } }] })]),
  // 701.65a: airbend
  scripted("Test Gust", "Instant", "{0}", [spell([{ airbend: "$t" }], atCreature)]),
  // 118.8, 118.9, 601.3: cast permissions with costs and from any graveyard
  scripted("Test Archive", "Enchantment", "{0}", [stat({ permission: { from: "graveyard", what: "spells", select: { type: "instant" }, anyOwner: true, exileAfter: true, additional: [{ payLife: 1 }] } })]),
  // 303.7, 704.5s: a token created attached, and Roles
  scripted("Test Crown", "Sorcery", "{0}", [spell([{ createToken: { token: role, attachTo: "$t" } }], atCreature)]),
  // 120.1: damage dealt this turn
  scripted("Test Tally", "Instant", "{0}", [spell([{ gainLife: { amount: { damageDealtThisTurn: { by: "you", combat: false } } } }])]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.FOREST, TC.SWAMP, TC.MOUNTAIN, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.QUICK_SPELL];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">, more?: (s: GameState) => void) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures).toEqual([]);
    more?.(r.state);
  });
}

const BAD_ID = "00000000-0000-0000-0000-000000000000";
const errs = (abilities: unknown[]) => {
  const r = validateScript({ schema: "dg-card/1", oracleId: BAD_ID, name: "Bad", faces: [{ abilities }] } as never, { name: "Bad", faces: 1 });
  return r.ok ? "" : formatErrors(r.errors);
};

describe("707.10c: copying a spell an additional time", () => {
  run("the extra copy gets its own new targets", {
    setup: { seats: [{ hand: ["Test Ping", "Test Echo"], battlefield: ["Test Doubler"] }, {}] },
    do: [{ cast: "Test Ping" }, { targets: ["player:1"] }, { cast: "Test Echo" }, { targets: ["Test Ping"] }, { resolve: true }, { targets: ["player:1"] }, { targets: ["player:0"] }, { check: [{ stack: 3 }] }, { resolve: true }, { resolve: true }, { resolve: true }],
    expect: [{ life: [39, 38] }, { stack: 0 }],
  });
  run("without the replacement it's one copy", {
    setup: { seats: [{ hand: ["Test Ping", "Test Echo"] }, {}] },
    do: [{ cast: "Test Ping" }, { targets: ["player:1"] }, { cast: "Test Echo" }, { targets: ["Test Ping"] }, { resolve: true }, { targets: ["player:1"] }, { check: [{ stack: 2 }] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [40, 38] }],
  });
});

describe("110.2: gaining control of a spell", () => {
  run("the spell changes controller and its new controller picks new targets", {
    setup: { seats: [{ hand: ["Test Steal"] }, { hand: ["Test Ping"] }], active: 1 },
    do: [{ cast: "Test Ping", seat: 1 }, { targets: ["player:0"] }, { pass: true }, { cast: "Test Steal", seat: 0 }, { targets: ["Test Ping"] }, { resolve: true }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ life: [40, 39] }, { event: "controlChanged" }],
  });
});

describe("707.12, 704.5e: casting a copy of a card", () => {
  run("the copy is cast, the card stays where it was, and the copy ceases to exist after resolving", {
    setup: { seats: [{ hand: ["Test Mimic"], graveyard: ["Test Ping"] }, {}] },
    do: [{ cast: "Test Mimic" }, { targets: ["Test Ping"] }, { resolve: true }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ life: [40, 39] }, { zone: "graveyard", seat: 0, has: ["Test Ping", "Test Mimic"] }, { stack: 0 }],
  }, (s) => expect(s.zones.graveyard[0]).toHaveLength(2));
});

describe("601.2f: cost reduced for each card exiled", () => {
  run("exiling two red cards takes {4} off", {
    setup: { seats: [{ hand: ["Test March", "Test Bolt", "Test Bolt"], library: ["Plains"] }, {}] },
    do: [{ cast: "Test March" }, { choose: ["Test Bolt", "Test Bolt"] }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Test Bolt", "Test Bolt"] }, { handSize: 1 }],
  });
});

describe("702.180: harmonize", () => {
  run("cast from the graveyard; tapping a creature takes its power off; then it's exiled", {
    setup: { seats: [{ graveyard: ["Test Chorus"], battlefield: ["Hill Giant", "Plains"] }, {}] },
    do: [{ cast: "Test Chorus", via: "harmonize" }, { choose: ["Hill Giant"] }, { resolve: true }],
    expect: [{ life: [45, 40] }, { tapped: "Hill Giant" }, { tapped: "Plains" }, { zone: "exile", has: ["Test Chorus"] }],
  });
  run("not from the hand", {
    setup: { seats: [{ hand: ["Test Chorus"], battlefield: ["Plains", "Plains", "Plains", "Plains"] }, {}] },
    do: [{ refused: { cast: "Test Chorus", via: "harmonize" } }],
    expect: [],
  });
});

describe("702.102: fuse", () => {
  run("both halves from the hand, for both costs, resolving in order", {
    setup: { seats: [{ hand: ["Test Heal // Test Harm"], battlefield: ["Plains", "Mountain"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Heal // Test Harm", via: "fuse" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ life: [43, 40] }, { zone: "graveyard", seat: 1, has: ["Grizzly Bears"] }, { tapped: "Plains" }, { tapped: "Mountain" }],
  });
});

describe("601.2b: an optional cost offered by a static ability", () => {
  run("paying 2 life takes {G} off", {
    setup: { seats: [{ hand: ["Grizzly Bears"], battlefield: ["Test Thorn", "Island"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { yes: true }, { resolve: true }],
    expect: [{ life: [38, 40] }, { zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }],
  });
  run("declining it costs the full price", {
    setup: { seats: [{ hand: ["Grizzly Bears"], battlefield: ["Test Thorn", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { yes: false }, { resolve: true }],
    expect: [{ life: [40, 40] }, { tapped: "Forest" }],
  });
});

describe("702.170, 701.65a: plot and airbend", () => {
  run("a plotted spell goes to exile and its owner can cast it free on a later turn as a sorcery", {
    setup: { seats: [{ hand: ["Test Plotter"] }, { hand: ["Hill Giant"], battlefield: ["Mountain", "Mountain", "Mountain", "Mountain"] }], active: 1 },
    do: [{ cast: "Hill Giant", seat: 1 }, { pass: true }, { cast: "Test Plotter", seat: 0 }, { targets: ["Hill Giant"] }, { resolve: true }, { check: [{ zone: "exile", has: ["Hill Giant"] }] }, { refused: { cast: "Hill Giant", seat: 1 } }, { passTo: { seat: 0, step: "main1" } }, { passTo: { seat: 1, step: "main1" } }, { cast: "Hill Giant", seat: 1, via: "free" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 1, has: ["Hill Giant"] }],
  });
  run("an airbent creature is exiled and its owner may cast it for {2}", {
    setup: { seats: [{ hand: ["Test Gust"] }, { battlefield: ["Hill Giant", "Island", "Island"] }] },
    do: [{ cast: "Test Gust" }, { targets: ["Hill Giant"] }, { resolve: true }, { check: [{ zone: "exile", has: ["Hill Giant"] }] }, { passTo: { seat: 1, step: "main1" } }, { cast: "Hill Giant", seat: 1 }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 1, has: ["Hill Giant"] }, { tapped: "Island" }],
  });
});

describe("118.8, 601.3: a permission with an additional cost, from any graveyard, exiled after", () => {
  run("an opponent's instant is cast for 1 life plus its cost, then exiled", {
    setup: { seats: [{ battlefield: ["Test Archive"] }, { graveyard: ["Test Ping"] }] },
    do: [{ cast: "Test Ping@1" }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ life: [39, 39] }, { zone: "exile", has: ["Test Ping"] }],
  });
});

describe("303.7, 704.5s: tokens created attached, and Roles", () => {
  run("a Role is created attached; a second Role from the same player replaces the first", {
    setup: { seats: [{ hand: ["Test Crown", "Test Crown"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Crown" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { check: [{ chars: "Grizzly Bears", power: 3 }] }, { cast: "Test Crown" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ chars: "Grizzly Bears", power: 3, toughness: 3 }],
  }, (s) => expect(s.zones.battlefield).toHaveLength(2));
});

describe("614.1c: as this transforms", () => {
  run("the back face's replacement runs as it transforms", {
    setup: { seats: [{ battlefield: ["Test Shifter"] }, {}] },
    do: [{ activate: "Test Shifter", ability: 0 }, { resolve: true }],
    expect: [{ life: [44, 40] }, { chars: "Test Shifted", power: 3 }],
  });
});

describe("120.1: damage dealt this turn", () => {
  run("noncombat damage you dealt this turn", {
    setup: { seats: [{ hand: ["Test Ping", "Test Ping", "Test Tally"] }, {}] },
    do: [{ cast: "Test Ping" }, { targets: ["player:1"] }, { resolve: true }, { cast: "Test Ping" }, { targets: ["player:1"] }, { resolve: true }, { cast: "Test Tally" }, { resolve: true }],
    expect: [{ life: [42, 38] }],
  });
});

describe("schema", () => {
  it("accepts the new fields", () => {
    expect(errs([kw("harmonize", { cost: "{2}" })])).toBe("");
    expect(errs([spell([{ plot: "$t" }], { targets: [{ id: "t", select: { kind: "spell" } }] })])).toBe("");
    expect(errs([{ kind: "replacement", replaces: { event: "copySpell", controller: "you" }, with: [{ addCount: 1 }] }])).toBe("");
  });
  it("refuses replacement-only events as triggers", () => {
    expect(errs([trig({ event: "copySpell" }, [{ draw: 1 }])])).not.toBe("");
    expect(errs([trig({ event: "transforms" }, [{ draw: 1 }])])).not.toBe("");
  });
});
