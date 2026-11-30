// Engine 0.20.0 blocks. Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import { chars } from "./chars";
import { pmapGet } from "./pmap";
import { blockAllowed, restricted } from "./restrictions";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, GameState, ObjectId } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const BASIC_TYPES = ["Plains", "Island", "Swamp", "Mountain", "Forest"];

const TEST_CARDS: CardDef[] = [
  // 106.12: mana multiplied
  scripted("Test Reflection", "Enchantment", "{0}", [stat({ ruleEffect: { manaMultiplier: 2 } })]),
  // maxDraws, maxSpells
  scripted("Test Veil", "Enchantment", "{0}", [stat({ ruleEffect: { maxDraws: { players: "opponents", count: 1 } } })]),
  scripted("Test Hush", "Enchantment", "{0}", [stat({ ruleEffect: { maxSpells: { players: "each", count: 1, notTypes: ["creature"] } } })]),
  scripted("Test Sight", "Sorcery", "{0}", [spell([{ draw: 3 }])]),
  scripted("Test Glance", "Sorcery", "{0}", [spell([{ draw: 1 }])]),
  // 504.1: draws except the first in the draw step
  scripted("Test Watcher", "Enchantment", "{0}", [trig({ event: "draw", player: "opponent", exceptFirstInDrawStep: true }, [{ gainLife: 1 }])]),
  scripted("Test Insight", "Enchantment", "{0}", [{ kind: "replacement", replaces: { event: "draw", player: "you", exceptFirstInDrawStep: true }, with: { instead: [{ draw: 2 }] } }]),
  // 701.47 amass
  scripted("Test Horde", "Sorcery", "{0}", [spell([{ amass: { subtype: "Orc", amount: 2 } }])]),
  // wasCast
  scripted("Test Ringlet", "Creature — Golem", "{0}", [trig({ event: "enters", object: "self" }, [{ gainLife: 5 }], { if: { wasCast: true } })], "1/1"),
  scripted("Test Raise", "Sorcery", "{0}", [spell([{ returnToBattlefield: { objects: "$t" } }], { targets: [{ id: "t", select: { zone: "graveyard", kind: "card", type: "creature" } }] })]),
  // 702.16e: a player with protection
  scripted("Test Aegis", "Instant", "{0}", [spell([{ continuous: { player: "you", do: { gainAbility: [{ keyword: "protection", from: "everything" }] }, duration: "endOfTurn" } }])]),
  scripted("Test Bolt", "Instant", "{0}", [spell([{ dealDamage: { amount: 3, to: "$t" } }], { targets: [{ id: "t", select: { kind: "player" } }] })]),
  // 605.1b: tapped for mana, on the stack or not; mana of a type it produced
  scripted("Test Wake", "Enchantment", "{0}", [trig({ event: "tapForMana", object: { type: "land", controller: "you" } }, [{ addMana: { mana: { produced: true } } }])]),
  scripted("Test Orchard", "Land", null, [{ kind: "mana", cost: "tap", add: "{G}" }, trig({ event: "tapForMana", object: "self" }, [{ loseLife: { amount: 1, player: "$t" } }], { targets: [{ id: "t", select: { kind: "player", player: "opponent" } }] })]),
  scripted("Test Tide", "Instant", "{U}", [spell([{ delayed: { when: { event: "tapForMana", object: { subtype: "Island" }, as: { player: "p" } }, thisTurn: true, effect: [{ addMana: { mana: "{U}", player: "$p" } }] } }])]),
  // 506.4: removed from combat
  scripted("Test Recall", "Enchantment", "{0}", [{ kind: "activated", cost: "{0}", targets: [{ id: "t", select: { type: "creature", controller: "you", attacking: true } }], effect: [{ removeFromCombat: "$t" }] }]),
  // 302.6: abilities as though it had haste
  scripted("Test Elixir", "Artifact", "{0}", [stat({ ruleEffect: { hasteForAbilities: { type: "creature", controller: "you" } } })]),
  scripted("Test Monk", "Creature — Human Monk", "{0}", [{ kind: "activated", cost: "tap", effect: [{ gainLife: 1 }] }], "1/1"),
  // 509.1b: can't be blocked except by
  scripted("Test Brute", "Creature — Golem", "{0}", [{ kind: "activated", cost: "{0}", effect: [{ ruleEffect: { cantBeBlocked: "self", exceptBy: { type: "creature", with: { keyword: "haste" } }, duration: "endOfTurn" } }] }], "1/1"),
  scripted("Test Hasty", "Creature — Goblin", "{0}", [kw("haste")], "1/1"),
  // entering triggers: silenced for opponents, twice for you
  scripted("Test Orb", "Artifact", "{0}", [stat({ ruleEffect: { noEnterTriggers: "opponents" } })]),
  scripted("Test Norn", "Artifact", "{0}", [stat({ ruleEffect: { triggerAgain: { when: { event: "enters" } } } })]),
  scripted("Test Greeter", "Creature — Human", "{0}", [trig({ event: "enters", object: "self" }, [{ gainLife: 2 }])], "1/1"),
  // 607.2d: the chosen number, the chosen option as a subtype
  scripted("Test Dial", "Artifact", "{0}", [{ kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: [{ choose: { number: { min: 1, max: 5 }, as: "n" } }] }, { kind: "activated", cost: "{0}", effect: [{ gainLife: { amount: { chosenNumber: true } } }] }]),
  scripted("Test Passage", "Land", null, [{ kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: [{ choose: { option: BASIC_TYPES, as: "t" } }] }, stat({ continuous: { layer: "4", affects: "self", do: { addSubtypes: { chosenOption: true } } } })]),
  // a target player can't cast spells; live restrictions
  scripted("Test Chant", "Instant", "{0}", [spell([{ ruleEffect: { cantCastSpells: "$t", duration: "endOfTurn" } }], { targets: [{ id: "t", select: { kind: "player" } }] })]),
  scripted("Test Calm", "Instant", "{0}", [spell([{ ruleEffect: { cantAttack: { select: { type: "creature" } }, live: true, duration: "endOfTurn" } }])]),
  scripted("Test Still", "Instant", "{0}", [spell([{ ruleEffect: { cantAttack: { select: { type: "creature" } }, duration: "endOfTurn" } }])]),
  // castWith mainPhase while targets are chosen
  scripted("Test Dust", "Instant", "{0}", [spell([{ if: { castWith: "mainPhase" }, then: [{ targets: [{ id: "a", select: { type: "creature" } }, { id: "b", select: { type: "creature" }, count: { min: 0, max: 1 }, differentFrom: "$a" }] }, { destroy: "$a" }, { destroy: "$b" }], else: [{ targets: [{ id: "a", select: { type: "creature" } }] }, { destroy: "$a" }] }])]),
  // until your next end step
  scripted("Test Glimpse", "Sorcery", "{0}", [spell([{ exile: { objects: { topOf: { library: "you", count: 1 } }, as: "ex" } }, { grantPermission: { objects: "$ex", duration: "untilYourNextEndStep" } }])]),
  // equip with a restriction; eternalize
  scripted("Test Regalia", "Artifact — Equipment", "{0}", [kw("equip", { cost: "{0}", select: { supertype: "legendary" } })]),
  scripted("Test Legend", "Legendary Creature — Human", "{0}", [], "2/2"),
  scripted("Test Mummy", "Creature — Jackal", "{1}{G}", [kw("eternalize", { cost: "{0}" })], "2/2"),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.KILL, TC.COLOSSUS];
const pool = cardPool([...FILLER, ...TEST_CARDS]);
const FORESTS = Array<string>(8).fill("Forest");

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

function state(sc: Omit<Scenario, "name">): GameState {
  const r = runScenario(pool, { name: "state", ...sc });
  expect(r.failures.join("\n")).toBe("");
  return r.state;
}

const onField = (s: GameState, name: string): ObjectId => {
  const id = s.zones.battlefield.find((x) => pmapGet(s.objects, x)?.def.faces[0].name === name);
  if (id === undefined) throw new Error(`${name} isn't on the battlefield`);
  return id;
};

const BAD_ID = "00000000-0000-0000-0000-000000000000";
const bad = (abilities: unknown[]) => validateScript({ schema: "dg-card/1", oracleId: BAD_ID, name: "Bad", faces: [{ abilities }] } as never, { name: "Bad", faces: 1 });

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: BAD_ID }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema refuses misplaced 0.20.0 fields", () => {
  expect(bad([stat({ ruleEffect: { manaMultiplier: 1 } })]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { maxDraws: { players: "opponents" } } })]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { maxSpells: { players: "each", count: 1, types: "creature" } } })]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { exceptBy: { type: "creature" } } })]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { noEnterTriggers: "everyone" } })]).ok).toBe(false);
  expect(bad([spell([{ ruleEffect: { cantAttack: { select: { type: "creature" } }, live: "yes" } }])]).ok).toBe(false);
  expect(bad([trig({ event: "cast", exceptFirstInDrawStep: true }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([trig({ event: "tapForMana", object: "self" }, [{ addMana: { mana: { produced: "yes" } } }])]).ok).toBe(false);
  expect(bad([spell([{ amass: { amount: 1 } }])]).ok).toBe(false);
  expect(bad([spell([{ grantPermission: { objects: "self", duration: "untilNextWeek" } }])]).ok).toBe(false);
  expect(bad([stat({ continuous: { affects: "self", do: { addSubtypes: { chosenOption: false } } } })]).ok).toBe(false);
});

describe("106.12: mana multiplied", () => {
  run("manaMultiplier 2: a Forest tapped for mana makes {G}{G}", {
    setup: { seats: [{ battlefield: ["Test Reflection", "Forest"] }, {}] },
    do: [{ mana: "Forest" }],
    expect: [{ pool: { G: 2 } }],
  });
});

describe("draw and spell limits (101.2)", () => {
  run("maxDraws: an opponent draws one of three; the rest don't happen", {
    setup: { seats: [{ battlefield: ["Test Veil"] }, { hand: ["Test Sight"], library: FORESTS }], active: 1 },
    do: [{ cast: "Test Sight" }, { resolve: true }],
    expect: [{ handSize: 1, seat: 1 }, { librarySize: 7, seat: 1 }],
  });
  run("maxDraws: its controller isn't limited", {
    setup: { seats: [{ battlefield: ["Test Veil"], hand: ["Test Sight"], library: FORESTS }, {}] },
    do: [{ cast: "Test Sight" }, { resolve: true }],
    expect: [{ handSize: 3, seat: 0 }],
  });
  run("maxSpells: a second noncreature spell is refused, a creature spell isn't", {
    setup: { seats: [{ battlefield: ["Test Hush"], hand: ["Test Glance", "Test Sight", "Test Greeter"], library: FORESTS }, {}] },
    do: [{ cast: "Test Glance" }, { resolve: true }, { refused: { cast: "Test Sight" } }, { cast: "Test Greeter" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Greeter"] }],
  });
});

describe("504.1: draws except the first one in the draw step", () => {
  run("a draw trigger skips the draw step's first draw and sees the rest", {
    setup: { seats: [{ battlefield: ["Test Watcher"] }, { hand: ["Test Sight"], library: FORESTS }] },
    do: [{ passTo: { seat: 1, step: "main1" } }, { check: [{ stack: 0 }] }, { cast: "Test Sight", seat: 1 }, { resolve: true }, { default: true }, { check: [{ stack: 3 }] }, { resolve: true }, { resolve: true }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("a draw replacement turns each later draw into two", {
    setup: { seats: [{ battlefield: ["Test Insight"], hand: ["Test Glance"], library: FORESTS }, {}] },
    do: [{ cast: "Test Glance" }, { resolve: true }],
    expect: [{ handSize: 2, seat: 0 }],
  });
});

describe("701.47: amass", () => {
  run("amass makes a 0/0 Army with counters, then grows the same Army", {
    setup: { seats: [{ hand: ["Test Horde", "Test Horde"] }, {}] },
    do: [{ cast: "Test Horde" }, { resolve: true }, { cast: "Test Horde" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Orc Army"], count: 1 }, { counters: "Orc Army", kind: "+1/+1", is: 4 }],
  });
});

describe("wasCast", () => {
  run("an enters trigger that checks it was cast: cast, it gains life", {
    setup: { seats: [{ hand: ["Test Ringlet"] }, {}] },
    do: [{ cast: "Test Ringlet" }, { resolve: true }, { resolve: true }],
    expect: [{ life: [45, 40] }],
  });
  run("put onto the battlefield from a graveyard: no life", {
    setup: { seats: [{ hand: ["Test Raise"], graveyard: ["Test Ringlet"] }, {}] },
    do: [{ cast: "Test Raise" }, { targets: ["Test Ringlet"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Ringlet"] }, { stack: 0 }, { life: [40, 40] }],
  });
});

describe("702.16e: a player with protection", () => {
  run("damage to a player with protection from everything is prevented", {
    setup: { seats: [{ hand: ["Test Aegis"] }, { hand: ["Test Bolt"] }] },
    do: [{ cast: "Test Aegis" }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, { cast: "Test Bolt", seat: 1 }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ life: [40, 37] }],
  });
});

describe("605.1b: tapped for mana", () => {
  run("a triggered mana ability adds a type the land produced, at once", {
    setup: { seats: [{ battlefield: ["Test Wake", "Forest"] }, {}] },
    do: [{ mana: "Forest" }, { check: [{ stack: 0 }] }],
    expect: [{ pool: { G: 2 } }],
  });
  run("one that targets goes on the stack", {
    setup: { seats: [{ battlefield: ["Test Orchard"] }, {}] },
    do: [{ mana: "Test Orchard", ability: 0 }, { targets: ["player:1"] }, { check: [{ pool: { G: 1 } }, { stack: 1 }] }, { resolve: true }],
    expect: [{ life: [40, 39] }],
  });
  run("a delayed one made this turn (High Tide): each Island adds another {U}", {
    setup: { seats: [{ hand: ["Test Tide"], battlefield: ["Island", "Island"] }, {}] },
    do: [{ cast: "Test Tide" }, { resolve: true }, { mana: "Island" }],
    expect: [{ pool: { U: 2 } }],
  });
});

describe("506.4: removed from combat", () => {
  run("an attacker removed from combat deals no combat damage", {
    setup: { seats: [{ battlefield: ["Test Recall", "Grizzly Bears"] }, {}] },
    do: [
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Grizzly Bears": "player:1" } },
      { activate: "Test Recall" },
      { targets: ["Grizzly Bears"] },
      { resolve: true },
      { passTo: { seat: 0, step: "end" } },
    ],
    expect: [{ life: [40, 40] }],
  });
});

describe("302.6: abilities as though it had haste", () => {
  run("a creature that just arrived can use its {T} ability", {
    setup: { seats: [{ battlefield: ["Test Elixir", { card: "Test Monk", sick: true }] }, {}] },
    do: [{ activate: "Test Monk" }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
  run("without the rule it can't", {
    setup: { seats: [{ battlefield: [{ card: "Test Monk", sick: true }] }, {}] },
    do: [{ refused: { activate: "Test Monk" } }],
    expect: [{ life: [40, 40] }],
  });
});

describe("509.1b: can't be blocked except by", () => {
  it("only a creature with haste may block it", () => {
    const s = state({ setup: { seats: [{ battlefield: ["Test Brute"] }, { battlefield: ["Grizzly Bears", "Test Hasty"] }] }, do: [{ activate: "Test Brute" }, { resolve: true }] });
    expect(blockAllowed(s, onField(s, "Grizzly Bears"), onField(s, "Test Brute"))).toBe(false);
    expect(blockAllowed(s, onField(s, "Test Hasty"), onField(s, "Test Brute"))).toBe(true);
  });
});

describe("permanents entering and triggers", () => {
  run("noEnterTriggers: an opponent's enters trigger doesn't trigger", {
    setup: { seats: [{ battlefield: ["Test Orb"] }, { hand: ["Test Greeter"] }], active: 1 },
    do: [{ cast: "Test Greeter" }, { resolve: true }],
    expect: [{ stack: 0 }, { life: [40, 40] }],
  });
  run("noEnterTriggers: your own still triggers", {
    setup: { seats: [{ battlefield: ["Test Orb"], hand: ["Test Greeter"] }, {}] },
    do: [{ cast: "Test Greeter" }, { resolve: true }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("triggerAgain on entering: an enters trigger triggers twice", {
    setup: { seats: [{ battlefield: ["Test Norn"], hand: ["Test Greeter"] }, {}] },
    do: [{ cast: "Test Greeter" }, { resolve: true }, { default: true }, { check: [{ stack: 2 }] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [44, 40] }],
  });
});

describe("607.2d: chosen values", () => {
  run("chosenNumber: the number chosen as it entered", {
    setup: { seats: [{ hand: ["Test Dial"] }, {}] },
    do: [{ cast: "Test Dial" }, { resolve: true }, { number: 4 }, { activate: "Test Dial", ability: 0 }, { resolve: true }],
    expect: [{ life: [44, 40] }],
  });
  run("addSubtypes chosenOption: the chosen basic land type, and its mana ability (305.6)", {
    setup: { seats: [{ hand: ["Test Passage"] }, {}] },
    do: [{ play: "Test Passage" }, { modes: [1] }, { mana: "Test Passage", color: "U" }],
    expect: [{ pool: { U: 1 } }],
  });
});

describe("rule effects from resolving spells", () => {
  run("cantCastSpells for a target player", {
    setup: { seats: [{ hand: ["Test Chant"] }, { hand: ["Test Glance"], library: FORESTS }] },
    do: [{ cast: "Test Chant" }, { targets: ["player:1"] }, { resolve: true }, { pass: true }],
    expect: [{ legal: { kind: "cast", card: "Test Glance", seat: 1 }, is: false }],
  });
  it("live: a creature that arrives later can't attack either (611.2c); locked: it can", () => {
    const later = (spellName: string) =>
      state({ setup: { seats: [{ hand: [spellName, "Ornithopter"] }, {}] }, do: [{ cast: spellName }, { resolve: true }, { cast: "Ornithopter" }, { resolve: true }] });
    const live = later("Test Calm");
    expect(restricted(live, "cantAttack", onField(live, "Ornithopter"))).toBe(true);
    const locked = later("Test Still");
    expect(restricted(locked, "cantAttack", onField(locked, "Ornithopter"))).toBe(false);
  });
});

describe("castWith mainPhase while choosing targets", () => {
  run("cast in your main phase: a second target is offered", {
    setup: { seats: [{ hand: ["Test Dust"] }, { battlefield: ["Grizzly Bears", "Hill Giant"] }] },
    do: [{ cast: "Test Dust" }, { targets: ["Grizzly Bears"] }, { check: [{ decision: "chooseTargets" }] }, { targets: ["Hill Giant"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 1, has: ["Grizzly Bears", "Hill Giant"] }],
  });
  run("cast on an opponent's turn: one target only", {
    setup: { seats: [{ hand: ["Test Dust"] }, { battlefield: ["Grizzly Bears", "Hill Giant"] }], active: 1 },
    do: [{ pass: true }, { cast: "Test Dust", seat: 0 }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 1, has: ["Hill Giant"] }],
  });
});

describe("until your next end step", () => {
  it("the permission lasts through the turn and ends as the end step begins", () => {
    const setup = { seats: [{ hand: ["Test Glimpse"], library: FORESTS }, {}] };
    const cast = [{ cast: "Test Glimpse" }, { resolve: true }];
    const lasting = (s: GameState) => s.effects.filter((e) => e.until === "yourNextEndStep").length;
    expect(lasting(state({ setup, do: cast }))).toBe(1);
    expect(lasting(state({ setup, do: [...cast, { passTo: { seat: 0, step: "end" } }] }))).toBe(0);
  });
});

describe("equip with a restriction; eternalize", () => {
  run("equip { select }: only a legendary creature can be chosen", {
    setup: { seats: [{ battlefield: ["Test Regalia", "Test Legend", "Grizzly Bears"] }, {}] },
    do: [{ activate: "Test Regalia" }, { check: [{ choices: ["Test Legend"], notChoices: ["Grizzly Bears"] }] }, { targets: ["Test Legend"] }, { resolve: true }],
    expect: [{ attached: "Test Regalia", to: "Test Legend" }],
  });
  it("eternalize: a 4/4 black Zombie token copy with no mana cost; the card is exiled", () => {
    const s = state({ setup: { seats: [{ graveyard: ["Test Mummy"] }, {}] }, do: [{ activate: "Test Mummy" }, { resolve: true }] });
    const id = onField(s, "Test Mummy");
    expect(pmapGet(s.objects, id)!.isToken).toBe(true);
    const c = chars(s, id);
    expect([c.power, c.toughness, c.colors, c.manaCost, c.manaValue]).toEqual([4, 4, ["B"], null, 0]);
    expect(c.subtypes).toContain("Zombie");
    expect(s.zones.exile.some((id) => pmapGet(s.objects, id)?.def.faces[0].name === "Test Mummy")).toBe(true);
  });
});
