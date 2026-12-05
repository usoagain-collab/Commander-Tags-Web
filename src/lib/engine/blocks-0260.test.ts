// Engine 0.26.0 blocks: triggers on any of several events (603.2) with their own trigger conditions (603.4), state
// triggers (603.8), counters put by a player (122.6) and setCount (614.1a), compleated (702.150a), retrace
// (702.81a), mayhem (702.187b), boast (702.142a), encore (702.141a) and "attacks that player if able" (508.1d),
// mana of any type (609.4b), skipping extra turns (614.10), cards drawn this turn (121.1), choosing a card name
// (201.3), Nth from the top (401.7), spells cast this game by name, and several chosen cost parts (601.2h).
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
const withLoyalty = (d: CardDef, loyalty: string): CardDef => ({ ...d, faces: [{ ...d.faces[0], loyalty }] });

const TEST_CARDS: CardDef[] = [
  // 603.2: anyOf, with a sub-pattern's own onlyIf (603.4)
  scripted("Test Either Watcher", "Enchantment", "{0}", [trig({ event: "anyOf", of: [{ event: "lifeChange", change: "gain", player: "you" }, { event: "draw", player: "you", onlyIf: { not: { isTurnOf: "you" } } }] }, [{ addCounters: { on: { select: { kind: "player", player: "opponent" } }, kind: "poison", amount: 1 } }])]),
  scripted("Test Small Gain", "Instant", "{0}", [spell([{ gainLife: 1 }])]),
  scripted("Test Small Draw", "Instant", "{0}", [spell([{ draw: 1 }])]),
  // 603.8: a state trigger
  scripted("Test Empty Hand", "Enchantment", "{0}", [trig({ event: "state", if: { compare: [{ handSize: "you" }, "==", 0] } }, [{ gainLife: 3 }])]),
  // 122.6, 614.1a: counters put by a player; setCount
  scripted("Test Counter Doubler", "Enchantment", "{0}", [{ kind: "replacement", replaces: { event: "putCounters", by: "you" }, with: [{ multiplyCount: 2 }] }]),
  scripted("Test Counter Damper", "Enchantment", "{0}", [{ kind: "replacement", replaces: { event: "putCounters", by: "opponent" }, with: [{ setCount: { amount: 0 } }] }]),
  scripted("Test Grower", "Sorcery", "{0}", [spell([{ addCounters: { on: "$t", kind: "+1/+1", amount: 1 } }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // 702.150a: compleated
  withLoyalty(scripted("Test Compleated", "Legendary Planeswalker — Tester", "{1}{G/P}", [kw("compleated"), { kind: "loyalty", loyalty: -9, targets: [{ id: "p", select: { kind: "player" } }], effect: [{ if: { compare: [{ counters: { on: "$p", kind: "poison" } }, "<", 9] }, then: [{ addCounters: { on: "$p", kind: "poison", amount: { minus: [9, { counters: { on: "$p", kind: "poison" } }] } } }] }] }]), "4"),
  withLoyalty(scripted("Test Big Walker", "Legendary Planeswalker — Tester", "{0}", [{ kind: "loyalty", loyalty: -9, targets: [{ id: "p", select: { kind: "player" } }], effect: [{ if: { compare: [{ counters: { on: "$p", kind: "poison" } }, "<", 9] }, then: [{ addCounters: { on: "$p", kind: "poison", amount: { minus: [9, { counters: { on: "$p", kind: "poison" } }] } } }] }] }]), "9"),
  scripted("Test Poisoner", "Sorcery", "{0}", [spell([{ addCounters: { on: { select: { kind: "player", player: "opponent" } }, kind: "poison", amount: 3 } }])]),
  // 702.81a: retrace
  scripted("Test Retrace", "Sorcery", "{1}", [stat({ ruleEffect: { grantRetrace: { select: { self: true } } } }, { zone: "graveyard" }), spell([{ gainLife: 2 }])]),
  // 702.187b: mayhem
  scripted("Test Mayhem", "Sorcery", "{5}", [kw("mayhem", { cost: "{1}" }), spell([{ gainLife: 4 }])]),
  scripted("Test Loot", "Sorcery", "{0}", [spell([{ discard: { amount: 1 } }])]),
  // 609.4b: mana of any type, {C} included
  scripted("Test Colorless Eater", "Creature — Eldrazi", "{C}{C}", [], "3/3"),
  scripted("Test Any Type", "Sorcery", "{0}", [spell([{ exile: { select: { zone: "graveyard", owner: "you", kind: "card", named: "Test Colorless Eater" }, as: "ex" } }, { grantPermission: { objects: "$ex", anyType: true } }])]),
  // 614.10: skip extra turns
  scripted("Test Time Lock", "Enchantment", "{0}", [stat({ ruleEffect: { skipExtraTurns: "opponents" } })]),
  scripted("Test Extra Turn", "Sorcery", "{0}", [spell([{ extraTurn: { player: "you" } }])]),
  // 121.1: drawn this turn
  scripted("Test Drawn Counter", "Sorcery", "{0}", [spell([{ gainLife: { amount: { count: { zone: "hand", owner: "you", kind: "card", drawnThisTurn: true } } } }])]),
  // 702.142a: boast
  scripted("Test Boaster", "Creature — Warrior", "{0}", [kw("boast", { cost: "{0}", effect: [{ gainLife: 1 }] })], "2/2"),
  scripted("Test Storyteller", "Enchantment", "{0}", [stat({ ruleEffect: { boastTwice: "you" } })]),
  // 702.141a: encore, 508.1d attackPlayer
  scripted("Test Encore", "Creature — Goblin", "{1}", [kw("encore", { cost: "{0}" })], "1/1"),
  // 201.3: choose a card name; named selector
  scripted("Test Namer", "Sorcery", "{0}", [spell([{ choose: { cardName: true, as: "n" } }, { search: { player: "you", select: { kind: "card", named: "$n" }, as: "f" } }, { move: { objects: "$f", to: "hand" } }])]),
  // 401.7: Nth from the top; castThisGame
  scripted("Test Third", "Sorcery", "{0}", [spell([{ if: { compare: [{ castThisGame: "Test Third" }, ">=", 2] }, then: [{ gainLife: 10 }], else: [{ move: { object: "self", to: "library", position: 3 } }] }])]),
  // 601.2h: two chosen cost parts
  scripted("Test Two Sacrifices", "Enchantment", "{0}", [act([{ sacrifice: { select: { type: "creature", controller: "you" } } }, { sacrifice: { select: { type: "land", controller: "you" } } }], [{ gainLife: 5 }])]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.QUICK_SPELL, TC.SLOW_SPELL];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">, more?: (s: GameState) => void) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures).toEqual([]);
    more?.(r.state);
  });
}

const BAD_ID = "00000000-0000-0000-0000-000000000000";
const bad = (abilities: unknown[]) => validateScript({ schema: "dg-card/1", oracleId: BAD_ID, name: "Bad", faces: [{ abilities }] } as never, { name: "Bad", faces: 1 });
const errs = (abilities: unknown[]) => {
  const r = bad(abilities);
  return r.ok ? "" : formatErrors(r.errors);
};
const poison = (s: GameState, seat: number) => s.seats[seat].poison ?? 0;

describe("anyOf triggers and trigger conditions (603.2, 603.4)", () => {
  run("gaining life matches the first pattern", {
    setup: { seats: [{ hand: ["Test Small Gain"], battlefield: ["Test Either Watcher"] }, {}] },
    do: [{ cast: "Test Small Gain" }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [],
  }, (s) => expect(poison(s, 1)).toBe(1));
  run("a draw on your own turn fails the sub-pattern's onlyIf", {
    setup: { seats: [{ hand: ["Test Small Draw"], battlefield: ["Test Either Watcher"], library: ["Island"] }, {}] },
    do: [{ cast: "Test Small Draw" }, { resolve: true }],
    expect: [{ stack: 0 }],
  }, (s) => expect(poison(s, 1)).toBe(0));
  run("a draw on an opponent's turn triggers", {
    setup: { seats: [{ hand: ["Test Small Draw"], battlefield: ["Test Either Watcher"], library: ["Island"] }, {}], active: 1 },
    do: [{ pass: true }, { cast: "Test Small Draw" }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [],
  }, (s) => expect(poison(s, 1)).toBe(1));
  it("anyOf needs two or more patterns, and they can't nest", () => {
    expect(errs([trig({ event: "anyOf", of: [{ event: "draw" }] }, [{ gainLife: 1 }])])).toContain("anyOf");
    expect(errs([trig({ event: "anyOf", of: [{ event: "draw" }, { event: "anyOf", of: [{ event: "draw" }, { event: "cast" }] }] }, [{ gainLife: 1 }])])).toContain("anyOf");
  });
});

describe("state triggers (603.8)", () => {
  run("it triggers once while it waits, and again after it resolves if the state still holds", {
    setup: { seats: [{ hand: ["Test Small Gain"], battlefield: ["Test Empty Hand"] }, {}] },
    do: [{ cast: "Test Small Gain" }, { check: [{ stack: 2 }] }, { pass: true }, { pass: true }, { check: [{ stack: 2 }, { life: [43, 40] }] }],
    expect: [],
  });
  it("a state trigger needs an if", () => {
    expect(errs([trig({ event: "state" }, [{ gainLife: 1 }])])).toContain("if");
  });
});

describe("counters put by a player and setCount (122.6, 614.1a)", () => {
  run("your counters are doubled", {
    setup: { seats: [{ hand: ["Test Grower"], battlefield: ["Test Counter Doubler", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Grower" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 2 }],
  });
  run("an opponent's counters become none", {
    setup: { seats: [{ battlefield: ["Test Counter Damper"] }, { hand: ["Test Grower"], battlefield: ["Grizzly Bears"] }], active: 1 },
    do: [{ cast: "Test Grower", seat: 1 }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 0 }],
  });
});

describe("compleated (702.150a)", () => {
  run("paying 2 life for {G/P} makes it enter with two fewer loyalty", {
    setup: { seats: [{ hand: ["Test Compleated"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Compleated" }, { resolve: true }],
    expect: [{ counters: "Test Compleated", kind: "loyalty", is: 2 }, { life: [38, 40] }],
  });
  run("paying with mana keeps the printed loyalty", {
    setup: { seats: [{ hand: ["Test Compleated"], battlefield: ["Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Compleated" }, { resolve: true }],
    expect: [{ counters: "Test Compleated", kind: "loyalty", is: 4 }],
  });
  run("poison counters until they have nine", {
    setup: { seats: [{ hand: ["Test Poisoner"], battlefield: ["Test Big Walker"] }, {}] },
    do: [{ cast: "Test Poisoner" }, { resolve: true }, { activate: "Test Big Walker", ability: 0 }, { targets: ["player:1"] }, { resolve: true }],
    expect: [],
  }, (s) => expect(poison(s, 1)).toBe(9));
});

describe("retrace and mayhem (702.81a, 702.187b)", () => {
  run("retrace: cast from the graveyard by discarding a land", {
    setup: { seats: [{ hand: ["Island"], graveyard: ["Test Retrace"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Retrace", via: "retrace" }, { choose: ["Island"] }, { resolve: true }],
    expect: [{ life: [42, 40] }, { zone: "graveyard", seat: 0, has: ["Island", "Test Retrace"] }],
  });
  run("retrace with no land card in hand rolls back", {
    setup: { seats: [{ hand: ["Grizzly Bears"], graveyard: ["Test Retrace"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Retrace", via: "retrace" }],
    expect: [{ event: "castRolledBack" }, { zone: "graveyard", seat: 0, has: ["Test Retrace"] }],
  });
  it("printed retrace is written as a graveyard static granting retrace to itself", () => {
    expect(errs([stat({ ruleEffect: { grantRetrace: { select: { self: true } } } }, { zone: "graveyard" }), spell([{ gainLife: 2 }])])).toBe("");
    expect(errs([stat({ ruleEffect: { grantRetrace: { exile: 2 } } })])).toContain("grantRetrace");
  });
  run("mayhem: discarded this turn, cast for its mayhem cost", {
    setup: { seats: [{ hand: ["Test Loot", "Test Mayhem"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Loot" }, { resolve: true }, { cast: "Test Mayhem", via: "mayhem" }, { resolve: true }],
    expect: [{ life: [44, 40] }],
  });
  run("mayhem: a card that was only milled can't be cast", {
    setup: { seats: [{ graveyard: ["Test Mayhem"], battlefield: ["Plains"] }, {}] },
    expect: [{ legal: { kind: "cast", card: "Test Mayhem" }, is: false }],
  });
});

describe("mana of any type (609.4b)", () => {
  run("{C}{C} is paid with Plains under the permission", {
    setup: { seats: [{ hand: ["Test Any Type"], graveyard: ["Test Colorless Eater"], battlefield: ["Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Any Type" }, { resolve: true }, { cast: "Test Colorless Eater" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Colorless Eater"] }],
  });
  run("without it, Plains can't pay {C}", {
    setup: { seats: [{ hand: ["Test Colorless Eater"], battlefield: ["Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Colorless Eater" }],
    expect: [{ zone: "battlefield", seat: 0, lacks: ["Test Colorless Eater"] }],
  });
});

describe("skipping extra turns (614.10)", () => {
  run("an opponent's extra turn is skipped", {
    setup: { seats: [{ battlefield: ["Test Time Lock"] }, { hand: ["Test Extra Turn"] }], active: 1 },
    do: [{ cast: "Test Extra Turn", seat: 1 }, { resolve: true }, { passTo: { seat: 0, step: "main1" } }],
    expect: [{ event: "turnSkipped" }],
  });
  run("your own extra turn is taken", {
    setup: { seats: [{ battlefield: ["Test Time Lock"], hand: ["Test Extra Turn"] }, {}] },
    do: [{ cast: "Test Extra Turn" }, { resolve: true }, { passTo: { seat: 0, step: "upkeep" } }],
    expect: [{ event: "turnSkipped", times: 0 }],
  });
});

describe("cards drawn this turn (121.1)", () => {
  run("only the drawn card counts, not the one already in hand", {
    setup: { seats: [{ hand: ["Test Small Draw", "Test Drawn Counter", "Island"], library: ["Forest"] }, {}] },
    do: [{ cast: "Test Small Draw" }, { resolve: true }, { cast: "Test Drawn Counter" }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
});

describe("boast (702.142a)", () => {
  run("refused if it didn't attack this turn", {
    setup: { seats: [{ battlefield: ["Test Boaster"] }, {}] },
    do: [{ refused: { activate: "Test Boaster", ability: 0 } }],
    expect: [],
  });
  run("after attacking, once each turn", {
    setup: { seats: [{ battlefield: ["Test Boaster"] }, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Test Boaster": "player:1" } }, { activate: "Test Boaster", ability: 0 }, { resolve: true }, { refused: { activate: "Test Boaster", ability: 0 } }],
    expect: [{ life: [41, 40] }],
  });
  run("boastTwice: twice during your turn", {
    setup: { seats: [{ battlefield: ["Test Boaster", "Test Storyteller"] }, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Test Boaster": "player:1" } }, { activate: "Test Boaster", ability: 0 }, { resolve: true }, { activate: "Test Boaster", ability: 0 }, { resolve: true }, { refused: { activate: "Test Boaster", ability: 0 } }],
    expect: [{ life: [42, 40] }],
  });
});

describe("encore and attacking a named player (702.141a, 508.1d)", () => {
  run("each token must attack its own opponent", {
    setup: { seats: [{ graveyard: ["Test Encore"] }, {}, {}] },
    do: [
      { activate: "Test Encore", ability: 0 },
      { resolve: true },
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { refused: { attack: {} } },
    ],
    expect: [{ zone: "battlefield", seat: 0, count: 2 }, { zone: "exile", seat: 0, has: ["Test Encore"] }],
  });
  it("attackPlayer goes with mustAttack and names a $player", () => {
    expect(errs([spell([{ ruleEffect: { attackPlayer: "$p" } }])])).toContain("attackPlayer");
  });
});

describe("choosing a card name (201.3)", () => {
  run("the named card is found", {
    setup: { seats: [{ hand: ["Test Namer"], library: ["Island", "Hill Giant", "Forest"] }, {}] },
    do: [{ cast: "Test Namer" }, { resolve: true }, { cardName: "Hill Giant" }, { choose: ["Hill Giant"] }],
    expect: [{ zone: "hand", seat: 0, has: ["Hill Giant"] }, { librarySize: 2 }],
  });
  run("an empty name is refused", {
    setup: { seats: [{ hand: ["Test Namer"], library: ["Island"] }, {}] },
    do: [{ cast: "Test Namer" }, { resolve: true }, { refused: { cardName: " " } }, { cardName: "Island" }, { choose: ["Island"] }],
    expect: [{ zone: "hand", seat: 0, has: ["Island"] }],
  });
});

describe("Nth from the top and spells cast this game (401.7)", () => {
  run("first cast: third from the top", {
    setup: { seats: [{ hand: ["Test Third"], library: ["Island", "Island", "Forest", "Plains"] }, {}] },
    do: [{ cast: "Test Third" }, { resolve: true }],
    expect: [{ top: ["Island", "Island", "Test Third", "Forest"] }, { librarySize: 5 }],
  });
  run("a short library gets it on the bottom", {
    setup: { seats: [{ hand: ["Test Third"], library: ["Island"] }, {}] },
    do: [{ cast: "Test Third" }, { resolve: true }],
    expect: [{ bottom: "Test Third" }, { librarySize: 2 }],
  });
  run("the second cast this game counts both", {
    setup: { seats: [{ hand: ["Test Third", "Test Third"] }, {}] },
    do: [{ cast: "Test Third" }, { resolve: true }, { cast: "Test Third" }, { resolve: true }],
    expect: [{ life: [50, 40] }],
  });
  it("position is top, bottom or a whole number", () => {
    expect(errs([spell([{ move: { object: "self", to: "library", position: 0 } }])])).toContain("position");
  });
});

describe("several chosen cost parts (601.2h)", () => {
  run("a creature and then a land are chosen, one each", {
    setup: { seats: [{ battlefield: ["Test Two Sacrifices", "Grizzly Bears", "Plains"] }, {}] },
    do: [{ activate: "Test Two Sacrifices", ability: 0 }, { check: [{ choices: ["Grizzly Bears"], notChoices: ["Plains"] }] }, { choose: ["Grizzly Bears"] }, { check: [{ choices: ["Plains"], notChoices: ["Grizzly Bears"] }] }, { choose: ["Plains"] }, { resolve: true }],
    expect: [{ life: [45, 40] }, { zone: "graveyard", seat: 0, has: ["Grizzly Bears", "Plains"] }],
  });
  run("with no land the activation rolls back", {
    setup: { seats: [{ battlefield: ["Test Two Sacrifices", "Grizzly Bears"] }, {}] },
    do: [{ activate: "Test Two Sacrifices", ability: 0 }, { choose: ["Grizzly Bears"] }],
    expect: [{ event: "castRolledBack" }, { zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }],
  });
});
