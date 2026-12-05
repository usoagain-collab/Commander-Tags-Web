// Engine 0.27.0 blocks: creatures that convoked a spell (702.51a, 118.3), milling as a replaceable event (701.17a,
// 614.1a), divided counters (601.2d), protection from colors outside the commander's identity (903.4, 702.16a),
// blocking more than one attacker and dividing a blocker's damage (509.1a, 510.1d), searching only the top of a
// library (701.23), conditional flash (601.3b), "you may sacrifice one or more" costs and paidCount (118.3), life
// added to the cost of spells that target something (601.2f), spells cast from a zone (601.2a), triggers granted to a
// spell on the stack, "can't be attacked" (508.1b), let { test } with equals, collected words, LKI controller
// (608.2h), fight pairs (701.14) and "except it has this ability" (707.9b).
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
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const creature = { type: "creature", controller: "you" };

const TEST_CARDS: CardDef[] = [
  // 702.51a, 118.3: $paidConvoked
  scripted("Test Convoke Count", "Sorcery", "{2}", [kw("convoke"), spell([{ gainLife: { amount: { count: "$paidConvoked" } } }])]),
  // 701.17a, 614.1a: a mill replacement
  scripted("Test Mill More", "Enchantment", "{0}", [{ kind: "replacement", replaces: { event: "mill", player: "opponent" }, with: { addCount: 2 } }]),
  scripted("Test Mill", "Sorcery", "{0}", [spell([{ mill: { amount: 1, player: "$p" } }], { targets: [{ id: "p", select: { kind: "player" } }] })]),
  // 601.2d: divided counters
  scripted("Test Spread", "Sorcery", "{0}", [spell([{ addCounters: { kind: "+1/+1", on: "$t", divided: true } }], { targets: [{ id: "t", select: { type: "creature" }, count: { min: 1, max: 3 }, divide: 3 }] })]),
  // 903.4: protection from colors outside the commander's identity
  scripted("Test Identity Ward", "Enchantment", "{0}", [stat({ continuous: { layer: "6", affects: { select: creature }, do: { gainAbility: [kw("protection", { from: "outsideCommanderColors" })] } } })]),
  scripted("Test White Kill", "Instant", "{W}", [spell([{ destroy: "$t" }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  scripted("Test Green Kill", "Instant", "{G}", [spell([{ destroy: "$t" }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // 509.1a, 510.1d: blocking an additional creature
  scripted("Test Wide Blocks", "Enchantment", "{0}", [stat({ ruleEffect: { blockAdditional: { select: creature } } })]),
  // 701.23, 614.1a: searchTop
  scripted("Test Censor", "Enchantment", "{0}", [stat({ ruleEffect: { searchTop: { players: "opponents", count: 2 } } })]),
  scripted("Test Tutor", "Sorcery", "{0}", [spell([{ search: { select: { kind: "card" }, as: "f" } }, { move: { objects: "$f", to: "hand" } }, { shuffle: "you" }])]),
  // 601.3b: flash if it targets a commander
  scripted("Test Commander Flash", "Sorcery", "{0}", [kw("flash", { ifTargets: { commander: true } }), spell([{ addCounters: { kind: "+1/+1", on: "$t" } }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // 118.3: count "any" and paidCount
  scripted("Test Offering", "Sorcery", "{0}", [{ kind: "cost", additional: [{ sacrifice: { select: { type: "creature" }, count: "any" } }] }, trig({ event: "cast", object: "self", as: { spell: "sp" } }, [{ gainLife: { amount: { paidCount: { of: "$sp", kind: "paidSacrificed" } } } }], { zone: "stack" }), spell([{ draw: 1 }])]),
  // 601.2f, 118.9: costIncrease { life, targets }
  scripted("Test Life Tax", "Creature — Dragon", "{0}", [stat({ costIncrease: { player: "opponents", targets: { is: "self" }, life: 3 } })], "4/4"),
  // 601.2a: castFrom, firstCastFrom; a trigger granted to a spell on the stack
  scripted("Test Exile Gift", "Enchantment", "{0}", [stat({ continuous: { layer: "6", affects: { select: { kind: "spell", controller: "you", firstCastFrom: "exile" } }, do: { gainAbility: [trig({ event: "cast", object: "self" }, [{ gainLife: 2 }], { zone: "stack" })] } } })]),
  scripted("Test Exiler", "Sorcery", "{0}", [spell([{ exile: { select: { zone: "hand", owner: "you", kind: "card", type: "sorcery" }, as: "ex" } }, { grantPermission: { objects: "$ex", what: "spells", duration: "endOfTurn" } }])]),
  scripted("Test Gain One", "Sorcery", "{0}", [spell([{ gainLife: 1 }])]),
  scripted("Test Gain Two", "Sorcery", "{0}", [spell([{ gainLife: 1 }])]),
  // 508.1b: cantBeAttacked
  scripted("Test Untouchable", "Legendary Planeswalker — Tester", "{0}", [stat({ ruleEffect: { cantBeAttacked: "self" } })]),
  // let { test } with equals, forEach collect of words, subtype "$var"
  scripted("Test Vote", "Sorcery", "{0}", [spell([{ forEach: { player: "each", as: "p", collect: { isUp: "upPlayers" }, do: [{ choose: { option: ["up", "down"], player: "$p", as: "w" } }, { let: { isUp: { test: { equals: ["$w", "up"] } } } }] } }, { forEach: { player: "$upPlayers", as: "q", do: [{ gainLife: { amount: 5, player: "$q" } }] } }])]),
  scripted("Test Type Pick", "Sorcery", "{0}", [spell([{ choose: { creatureType: true, as: "ty" } }, { destroy: { select: { type: "creature", subtype: "$ty" } } }])]),
  // 701.14: fight pairs
  scripted("Test Pair Fights", "Sorcery", "{0}", [spell([{ fight: { object: { select: creature }, with: { select: { type: "creature", controller: "opponent" } }, pairs: true } }])]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.FOREST, TC.SWAMP, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.COLOSSUS, TC.QUICK_SPELL, TC.SLOW_SPELL];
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

describe("creatures that convoked a spell (702.51a, 118.3)", () => {
  run("$paidConvoked holds the creatures tapped for it", {
    setup: { seats: [{ hand: ["Test Convoke Count"], battlefield: ["Grizzly Bears", "Savannah Lions"] }, {}] },
    do: [{ cast: "Test Convoke Count" }, { resolve: true }],
    expect: [{ life: [42, 40] }, { tapped: "Grizzly Bears" }, { tapped: "Savannah Lions" }],
  });
  run("paid with lands, nothing convoked it", {
    setup: { seats: [{ hand: ["Test Convoke Count"], battlefield: ["Plains", "Plains", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Convoke Count" }, { resolve: true }],
    expect: [{ life: [40, 40] }, { tapped: "Grizzly Bears", is: false }],
  });
});

describe("milling is replaceable (701.17a, 614.1a)", () => {
  run("an opponent mills one plus two", {
    setup: { seats: [{ hand: ["Test Mill"], battlefield: ["Test Mill More"] }, {}] },
    do: [{ cast: "Test Mill" }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ librarySize: 7, seat: 1 }],
  });
  run("you mill only one", {
    setup: { seats: [{ hand: ["Test Mill"], battlefield: ["Test Mill More"] }, {}] },
    do: [{ cast: "Test Mill" }, { targets: ["player:0"] }, { resolve: true }],
    expect: [{ librarySize: 9, seat: 0 }],
  });
  it("mill is a replacement event only", () => {
    expect(errs([trig({ event: "mill" }, [{ gainLife: 1 }])])).toContain("replacement event only");
  });
});

describe("divided counters (601.2d)", () => {
  run("three counters split two and one", {
    setup: { seats: [{ hand: ["Test Spread"], battlefield: ["Grizzly Bears", "Savannah Lions"] }, {}] },
    do: [{ cast: "Test Spread" }, { targets: ["Grizzly Bears", "Savannah Lions"] }, { divide: [2, 1] }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 2 }, { counters: "Savannah Lions", kind: "+1/+1", is: 1 }],
  });
  run("one target gets all three", {
    setup: { seats: [{ hand: ["Test Spread"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Spread" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 3 }],
  });
});

describe("protection from colors outside the commander's identity (903.4)", () => {
  run("with a white commander, white can target it and green can't", {
    setup: { seats: [{ battlefield: ["Test Identity Ward", { card: "Savannah Lions", commander: true }] }, { hand: ["Test White Kill", "Test Green Kill"], battlefield: ["Plains", "Forest", "Hill Giant"] }] },
    do: [{ pass: true }, { cast: "Test Green Kill", seat: 1 }, { check: [{ choices: ["Hill Giant"], notChoices: ["Savannah Lions"] }] }, { cancel: true }, { cast: "Test White Kill", seat: 1 }, { check: [{ choices: ["Savannah Lions", "Hill Giant"] }] }, { targets: ["Savannah Lions"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, lacks: ["Savannah Lions"] }],
  });
  run("with no commander, every color is outside (903.4f)", {
    setup: { seats: [{ battlefield: ["Test Identity Ward", "Grizzly Bears"] }, { hand: ["Test White Kill"], battlefield: ["Plains", "Hill Giant"] }] },
    do: [{ pass: true }, { cast: "Test White Kill", seat: 1 }],
    expect: [{ choices: ["Hill Giant"], notChoices: ["Grizzly Bears"] }],
  });
});

describe("blocking more than one attacker (509.1a, 510.1d)", () => {
  const twoAttack = [
    { passTo: { seat: 1, step: "declareAttackers", decision: "declareAttackers" } },
    { attack: { "Grizzly Bears": "player:0", "Savannah Lions": "player:0" } },
    { passTo: { seat: 1, step: "declareBlockers", decision: "declareBlockers" } },
  ];
  run("one creature blocks two and its damage is divided as its controller chooses", {
    setup: { seats: [{ battlefield: ["Test Wide Blocks", "Hill Giant"] }, { battlefield: ["Grizzly Bears", "Savannah Lions"] }], active: 1 },
    do: [...twoAttack, { block: [["Hill Giant", "Grizzly Bears"], ["Hill Giant", "Savannah Lions"]] }, { passTo: { seat: 0, decision: "assignCombatDamage" } }, { check: [{ decision: "assignCombatDamage", seat: 0 }] }, { assign: [1, 2] }, { passTo: { seat: 1, step: "main2" } }],
    expect: [{ zone: "battlefield", seat: 1, has: ["Grizzly Bears"], lacks: ["Savannah Lions"] }, { life: [40, 40] }, { zone: "graveyard", seat: 0, has: ["Hill Giant"] }],
  });
  run("without the rule a creature blocks only one", {
    setup: { seats: [{ battlefield: ["Hill Giant"] }, { battlefield: ["Grizzly Bears", "Savannah Lions"] }], active: 1 },
    do: [...twoAttack, { refused: { block: [["Hill Giant", "Grizzly Bears"], ["Hill Giant", "Savannah Lions"]] } }],
    expect: [{ decision: "declareBlockers", seat: 0 }],
  });
  run("the amounts must add up to its power", {
    setup: { seats: [{ battlefield: ["Test Wide Blocks", "Hill Giant"] }, { battlefield: ["Grizzly Bears", "Savannah Lions"] }], active: 1 },
    do: [...twoAttack, { block: [["Hill Giant", "Grizzly Bears"], ["Hill Giant", "Savannah Lions"]] }, { passTo: { seat: 0, decision: "assignCombatDamage" } }, { refused: { assign: [1, 1] } }],
    expect: [{ decision: "assignCombatDamage", seat: 0 }],
  });
});

describe("searching only the top of a library (701.23)", () => {
  run("an opponent's search sees only the top two", {
    setup: { seats: [{ battlefield: ["Test Censor"] }, { hand: ["Test Tutor"], library: ["Hill Giant", "Island", "Forest"] }], active: 1 },
    do: [{ cast: "Test Tutor", seat: 1 }, { resolve: true }, { check: [{ choices: ["Hill Giant", "Island"], notChoices: ["Forest"] }] }, { choose: ["Island"] }],
    expect: [{ zone: "hand", seat: 1, has: ["Island"] }],
  });
  run("your own search sees everything", {
    setup: { seats: [{ hand: ["Test Tutor"], battlefield: ["Test Censor"], library: ["Hill Giant", "Island", "Forest"] }, {}] },
    do: [{ cast: "Test Tutor" }, { resolve: true }, { check: [{ choices: ["Hill Giant", "Island", "Forest"] }] }, { choose: ["Hill Giant"] }],
    expect: [{ zone: "hand", seat: 0, has: ["Hill Giant"] }],
  });
});

describe("flash only if it targets a commander (601.3b)", () => {
  run("in an opponent's turn only commanders are offered", {
    setup: { seats: [{ hand: ["Test Commander Flash"], battlefield: [{ card: "Grizzly Bears", commander: true }, "Savannah Lions"] }, {}], active: 1 },
    do: [{ pass: true }, { cast: "Test Commander Flash", seat: 0 }, { check: [{ choices: ["Grizzly Bears"], notChoices: ["Savannah Lions"] }] }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 1 }],
  });
  run("in your main phase any creature", {
    setup: { seats: [{ hand: ["Test Commander Flash"], battlefield: [{ card: "Grizzly Bears", commander: true }, "Savannah Lions"] }, {}] },
    do: [{ cast: "Test Commander Flash" }, { targets: ["Savannah Lions"] }, { resolve: true }],
    expect: [{ counters: "Savannah Lions", kind: "+1/+1", is: 1 }],
  });
  run("with no commander it rolls back", {
    setup: { seats: [{ hand: ["Test Commander Flash"], battlefield: ["Savannah Lions"] }, {}], active: 1 },
    do: [{ pass: true }, { cast: "Test Commander Flash", seat: 0 }],
    expect: [{ event: "castRolledBack" }, { zone: "hand", seat: 0, has: ["Test Commander Flash"] }],
  });
});

describe("sacrificing any number as a cost, and paidCount (118.3)", () => {
  run("two sacrificed: the cast trigger reads 2", {
    setup: { seats: [{ hand: ["Test Offering"], battlefield: ["Grizzly Bears", "Savannah Lions"] }, {}] },
    do: [{ cast: "Test Offering" }, { check: [{ choices: ["Grizzly Bears", "Savannah Lions"] }] }, { choose: ["Grizzly Bears", "Savannah Lions"] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [42, 40] }, { handSize: 1 }, { zone: "graveyard", seat: 0, has: ["Grizzly Bears", "Savannah Lions"] }],
  });
  run("none chosen is fine", {
    setup: { seats: [{ hand: ["Test Offering"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Offering" }, { choose: [] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [40, 40] }, { zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }],
  });
  it("count any is for sacrifice, and paidCount names a paid list", () => {
    expect(errs([{ kind: "cost", additional: [{ discard: { select: { kind: "card" }, count: "any" } }] }])).toContain("count");
    expect(errs([spell([{ gainLife: { amount: { paidCount: { of: "self", kind: "paidStolen" } } } }])])).toContain("paidCount");
  });
});

describe("life added to spells that target it (601.2f, 118.9)", () => {
  run("an opponent's spell targeting it costs 3 life", {
    setup: { seats: [{ battlefield: ["Test Life Tax"] }, { hand: ["Test White Kill"], battlefield: ["Plains", "Hill Giant"] }] },
    do: [{ pass: true }, { cast: "Test White Kill", seat: 1 }, { targets: ["Test Life Tax"] }, { resolve: true }],
    expect: [{ life: [40, 37] }, { zone: "graveyard", seat: 0, has: ["Test Life Tax"] }],
  });
  run("targeting something else costs nothing extra", {
    setup: { seats: [{ battlefield: ["Test Life Tax", "Grizzly Bears"] }, { hand: ["Test White Kill"], battlefield: ["Plains"] }] },
    do: [{ pass: true }, { cast: "Test White Kill", seat: 1 }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ life: [40, 40] }],
  });
  it("costIncrease takes amount or life, not both", () => {
    expect(errs([stat({ costIncrease: { amount: 1, life: 2 } })])).toContain("not both");
  });
});

describe("spells cast from a zone, and triggers granted to a spell (601.2a)", () => {
  run("the first spell cast from exile this turn gets the trigger, the second doesn't", {
    setup: { seats: [{ hand: ["Test Exiler", "Test Gain One", "Test Gain Two"], battlefield: ["Test Exile Gift"] }, {}] },
    do: [{ cast: "Test Exiler" }, { resolve: true }, { cast: "Test Gain One" }, { check: [{ stack: 2 }] }, { resolve: true }, { resolve: true }, { cast: "Test Gain Two" }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [44, 40] }],
  });
});

describe("can't be attacked (508.1b)", () => {
  run("attacking it is refused, attacking its controller is fine", {
    setup: { seats: [{ battlefield: [{ card: "Test Untouchable", counters: { loyalty: 3 } }] }, { battlefield: ["Hill Giant"] }], active: 1 },
    do: [{ passTo: { seat: 1, step: "declareAttackers", decision: "declareAttackers" } }, { refused: { attack: { "Hill Giant": "Test Untouchable" } } }, { attack: { "Hill Giant": "player:0" } }],
    expect: [],
  });
});

describe("choices bound as words (let test, equals, collect)", () => {
  run("each player's word is collected; equals finds one", {
    setup: { seats: [{ hand: ["Test Vote"] }, {}] },
    do: [{ cast: "Test Vote" }, { resolve: true }, { modes: [1] }, { modes: [0] }],
    expect: [{ life: [40, 45] }],
  });
  run("a chosen creature type selects by subtype", {
    setup: { seats: [{ hand: ["Test Type Pick"], battlefield: ["Grizzly Bears", "Savannah Lions"] }, {}] },
    do: [{ cast: "Test Type Pick" }, { resolve: true }, { creatureType: "Bear" }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Grizzly Bears"] }, { zone: "battlefield", seat: 0, has: ["Savannah Lions"] }],
  });
});

describe("fight pairs (701.14)", () => {
  run("the two lists fight one to one, in order", {
    setup: { seats: [{ hand: ["Test Pair Fights"], battlefield: ["Hill Giant", "Big Colossus"] }, { battlefield: ["Grizzly Bears", "Savannah Lions"] }] },
    do: [{ cast: "Test Pair Fights" }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 1, has: ["Grizzly Bears", "Savannah Lions"] }, { damage: "Hill Giant", is: 2 }, { damage: "Big Colossus", is: 2 }],
  });
});
