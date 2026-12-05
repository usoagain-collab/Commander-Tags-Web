// Engine 0.17.0 blocks. Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const targetPlayer = { targets: [{ id: "p", select: { kind: "player" } }] };
const targetCreature = { targets: [{ id: "t", select: { type: "creature" } }] };

const TEST_CARDS: CardDef[] = [
  // last known information: a discarded card read after it left the hand
  scripted("Test Recall", "Sorcery", "{B}", [{ kind: "cost", additional: [{ discard: { select: { kind: "card" } } }] }, spell([{ if: { exists: { is: "$paidDiscarded", type: "land", lki: true } }, then: [{ gainLife: 5 }] }])]),
  // shares a card type
  scripted("Test Kinship", "Sorcery", "{G}", [spell([{ gainLife: { amount: { count: { kind: "permanent", controller: "you", sharesCardType: "$t" } } } }], { targets: [{ id: "t", select: { kind: "permanent", controller: "opponent" } }] })]),
  // cast from a zone: the trigger filter and the castFrom condition
  scripted("Test Flashback", "Sorcery", "{R}", [{ kind: "keyword", keyword: "flashback", cost: "{R}" }, spell([{ gainLife: 1 }, { if: { castFrom: "graveyard" }, then: [{ gainLife: 3 }] }])]),
  scripted("Test Watcher", "Creature — Spirit", "{1}", [trig({ event: "cast", by: "any", from: { not: "hand" } }, [{ gainLife: 10 }])], "1/1"),
  // 603.2c: one trigger per player dealt damage
  scripted("Test Raider", "Enchantment", "{1}", [trig({ event: "damage", combat: true, source: { type: "creature", controller: "you" }, to: { kind: "player" }, perPlayer: true, as: { count: "n" } }, [{ gainLife: 1 }])]),
  // 305.1 a land played (not put onto the battlefield)
  scripted("Test Surveyor", "Enchantment", "{1}", [trig({ event: "playsLand", player: "you" }, [{ gainLife: 1 }])]),
  scripted("Test Ramp", "Sorcery", "{G}", [spell([{ move: { objects: { select: { zone: "hand", owner: "you", kind: "card", type: "land" } }, to: "battlefield" } }])]),
  // numbers
  scripted("Test Census", "Sorcery", "{G}", [spell([{ gainLife: { amount: { distinct: { of: { type: "land", controller: "you" }, by: "name" } } } }])]),
  scripted("Test Most", "Sorcery", "{G}", [spell([{ gainLife: { amount: { greatest: { players: "opponents", as: "q", of: { handSize: "$q" } } } } }])]),
  scripted("Test Start", "Sorcery", "{G}", [spell([{ gainLife: { amount: { startingLife: true } } }])]),
  scripted("Test Turns", "Sorcery", "{G}", [spell([{ gainLife: { amount: { turnsTaken: "you" } } }])]),
  // 701.50 connive
  scripted("Test Scheme", "Sorcery", "{U}", [spell([{ connive: "$t" }], targetCreature)]),
  // nth spell of some types; unless paying a generic number
  scripted("Test Counter Seer", "Enchantment", "{1}", [trig({ event: "cast", by: "you", nth: 1, nthOf: { notTypes: ["creature"] } }, [{ gainLife: 1 }])]),
  scripted("Test Toll", "Sorcery", "{B}", [spell([{ unless: { player: "$p", payGeneric: 2, then: [{ loseLife: { amount: 3, player: "$p" } }] } }], targetPlayer)]),
  // 704.5j off; 119.10 life can't change
  scripted("Test Mirror", "Enchantment", "{1}", [stat({ ruleEffect: { noLegendRule: "you" } })]),
  scripted("Test Stasis", "Sorcery", "{W}", [spell([{ ruleEffect: { lifeCantChange: "you", duration: "endOfTurn" } }, { gainLife: 5 }])]),
  // abilities resolved this turn
  scripted("Test Counter", "Creature — Elf", "{G}", [trig({ event: "enters", object: { type: "creature", controller: "you", other: true } }, [{ gainLife: { amount: { resolvedThisTurn: true } } }])], "1/1"),
  // becomes the target of a spell
  scripted("Test Bait", "Creature — Fish", "{1}", [trig({ event: "becomesTarget", object: "self", targetedBy: { kind: "spell" } }, [{ gainLife: 2 }])], "1/1"),
  // damage dealt, bound with as
  scripted("Test Leech", "Sorcery", "{B}", [spell([{ dealDamage: { amount: 3, to: "$p", as: "d" } }, { gainLife: { amount: "$d" } }], targetPlayer)]),
  // doesn't untap during its controller's next untap step
  scripted("Test Freeze", "Sorcery", "{U}", [spell([{ tap: "$t" }, { ruleEffect: { doesntUntap: "$t", duration: "nextUntapStep" } }], targetCreature)]),
  // 700.9 modified
  scripted("Test Banner", "Enchantment", "{1}", [stat({ continuous: { layer: "7c", affects: { type: "creature", controller: "you", modified: true }, do: { modifyPT: [1, 1] } } })]),
  // choose a word as it enters; a card type; a creature type it becomes
  scripted("Test Siege", "Enchantment", "{1}", [
    { kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: [{ choose: { option: ["Alpha", "Beta"], prompt: "Choose", as: "mode" } }] },
    stat({ continuous: { layer: "7c", affects: { type: "creature", controller: "you" }, do: { modifyPT: [1, 0] } } }, { if: { chosenOption: "Alpha" } }),
  ]),
  scripted("Test Key", "Artifact", "{1}", [
    { kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: [{ choose: { option: ["artifact", "creature"], prompt: "Choose a card type", as: "type" } }] },
    stat({ costReduction: { select: { chosenCardType: true }, amount: 1 } }),
  ]),
  scripted("Test Chameleon", "Artifact Creature — Construct", "{1}", [stat({ continuous: { layer: "4", affects: "self", do: { addSubtypes: { chosenType: true } } } })], "1/1"),
  // two targets that share a creature type
  scripted("Test Pair", "Sorcery", "{G}", [spell([{ gainLife: 4 }], { targets: [{ id: "t", count: 2, share: "creatureType", select: { type: "creature" } }] })]),
  // a trigger's bindings while its targets are chosen
  scripted("Test Scavenger", "Enchantment", "{1}", [trig({ event: "zoneChange", from: "battlefield", to: "graveyard", object: { type: "creature", controller: "you" }, as: { object: "o" } }, [{ move: { object: "$t", to: "hand" } }], { targets: [{ id: "t", select: { zone: "graveyard", owner: "you", kind: "card", type: "creature", manaValue: { "<": { manaValue: "$o" } } } }] })]),
  // cast during a main phase
  scripted("Test Rally", "Instant", "{W}", [spell([{ gainLife: 1 }, { if: { castWith: "mainPhase" }, then: [{ gainLife: 2 }] }])]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.KILL, TC.QUICK_SPELL, TC.SLOW_SPELL, TC.COLOSSUS, TC.LEGEND];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

const BAD_ID = "00000000-0000-0000-0000-000000000000";

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: BAD_ID }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema refuses misplaced 0.17.0 fields", () => {
  const bad = (abilities: unknown[]) => validateScript({ schema: "dg-card/1", oracleId: BAD_ID, name: "Bad", faces: [{ abilities }] } as never, { name: "Bad", faces: 1 });
  // perPlayer is for damage patterns; targetedBy for becomesTarget; a cast's from must be a zone
  expect(bad([trig({ event: "enters", object: "self", perPlayer: true }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([trig({ event: "enters", object: "self", targetedBy: { kind: "spell" } }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([trig({ event: "cast", by: "you", from: "nowhere" }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([spell([{ draw: { distinct: { of: { type: "land" }, by: "color" } } }])]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { noLegendRule: "opponents" } })]).ok).toBe(false);
  expect(bad([spell([{ gainLife: 1 }], { targets: [{ id: "t", count: 2, share: "color", select: { type: "creature" } }] })]).ok).toBe(false);
  // a zoneChange pattern's from is still the zone it left
  expect(bad([trig({ event: "zoneChange", from: "battlefield", to: "graveyard", object: "self" }, [{ draw: 1 }])]).ok).toBe(true);
});

describe("last known information and shared card types", () => {
  run("lki: the discarded land is still read as a land", {
    setup: { seats: [{ hand: ["Test Recall", "Forest", "Grizzly Bears"], battlefield: ["Swamp"] }, {}] },
    do: [{ cast: "Test Recall" }, { choose: ["Forest"] }, { resolve: true }],
    expect: [{ life: [45, 40] }],
  });
  run("lki: a discarded creature card isn't a land", {
    setup: { seats: [{ hand: ["Test Recall", "Forest", "Grizzly Bears"], battlefield: ["Swamp"] }, {}] },
    do: [{ cast: "Test Recall" }, { choose: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ life: [40, 40] }],
  });
  run("sharesCardType: only your creatures share a type with the targeted creature", {
    setup: { seats: [{ hand: ["Test Kinship"], battlefield: ["Forest", "Hill Giant", "Savannah Lions", "Test Mirror"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Kinship" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
});

describe("cast from a zone", () => {
  run("castFrom graveyard: the flashback cast takes the extra branch", {
    setup: { seats: [{ battlefield: ["Mountain"], graveyard: ["Test Flashback"] }, {}] },
    do: [{ cast: "Test Flashback", via: "flashback" }, { resolve: true }],
    expect: [{ life: [44, 40] }, { zone: "exile", has: ["Test Flashback"] }],
  });
  run("cast from hand: no extra branch, and the not-from-hand trigger stays quiet", {
    setup: { seats: [{ hand: ["Test Flashback"], battlefield: ["Mountain", "Test Watcher"] }, {}] },
    do: [{ cast: "Test Flashback" }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
  run("from: { not: hand } triggers on a cast from the graveyard", {
    setup: { seats: [{ battlefield: ["Mountain", "Test Watcher"], graveyard: ["Test Flashback"] }, {}] },
    do: [{ cast: "Test Flashback", via: "flashback" }, { check: [{ stack: 2 }] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [54, 40] }],
  });
  run("castWith mainPhase: cast in a main phase", {
    setup: { seats: [{ hand: ["Test Rally"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Rally" }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("castWith mainPhase: cast during combat, only the plain effect", {
    setup: { seats: [{ hand: ["Test Rally"], battlefield: ["Plains", "Grizzly Bears"] }, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "player:1" } }, { cast: "Test Rally" }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
});

describe("603.2c: one trigger per player dealt combat damage", () => {
  run("two attackers at two players: two triggers", {
    setup: { seats: [{ battlefield: ["Test Raider", "Grizzly Bears", "Savannah Lions"] }, {}, {}] },
    do: [
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Grizzly Bears": "player:1", "Savannah Lions": "player:2" } },
      { passTo: { seat: 0, step: "combatDamage", decision: "orderTriggers" } },
    ],
    expect: [{ life: [40, 38, 38] }, { decision: "orderTriggers" }],
  });
  run("two attackers at one player: one trigger", {
    setup: { seats: [{ battlefield: ["Test Raider", "Grizzly Bears", "Savannah Lions"] }, {}, {}] },
    do: [
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Grizzly Bears": "player:1", "Savannah Lions": "player:1" } },
      { passTo: { seat: 0, step: "combatDamage" } },
      { check: [{ stack: 1 }] },
      { resolve: true },
    ],
    expect: [{ life: [41, 36, 40] }],
  });
});

describe("305.1: playing a land", () => {
  run("playsLand triggers on a land played", {
    setup: { seats: [{ hand: ["Forest"], battlefield: ["Test Surveyor"] }, {}] },
    do: [{ play: "Forest" }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
  run("a land put onto the battlefield by an effect isn't played", {
    setup: { seats: [{ hand: ["Test Ramp", "Island"], battlefield: ["Forest", "Test Surveyor"] }, {}] },
    do: [{ cast: "Test Ramp" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Island"] }, { life: [40, 40] }, { stack: 0 }],
  });
});

describe("numbers: distinct, greatest, startingLife, turnsTaken, resolvedThisTurn", () => {
  run("distinct names among your lands", {
    setup: { seats: [{ hand: ["Test Census"], battlefield: ["Forest", "Forest", "Island", "Swamp"] }, {}] },
    do: [{ cast: "Test Census" }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("greatest hand size among opponents", {
    setup: { seats: [{ hand: ["Test Most"], battlefield: ["Forest"] }, { hand: ["Forest", "Island"] }, { hand: ["Forest", "Island", "Swamp"] }] },
    do: [{ cast: "Test Most" }, { resolve: true }],
    expect: [{ life: [43, 40, 40] }],
  });
  run("starting life total", {
    setup: { seats: [{ hand: ["Test Start"], battlefield: ["Forest"] }, {}] },
    do: [{ cast: "Test Start" }, { resolve: true }],
    expect: [{ life: [80, 40] }],
  });
  run("turns taken, counting this one", {
    setup: { seats: [{ hand: ["Test Turns"], battlefield: ["Forest"] }, {}] },
    do: [{ cast: "Test Turns" }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
  run("resolvedThisTurn: the second resolution of the same ability reads 2", {
    setup: { seats: [{ hand: ["Grizzly Bears", "Savannah Lions"], battlefield: ["Test Counter", "Forest", "Forest", "Plains"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }, { resolve: true }, { cast: "Savannah Lions" }, { resolve: true }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
});

describe("701.50 connive", () => {
  run("discarding a nonland card puts a +1/+1 counter on it", {
    setup: { seats: [{ hand: ["Test Scheme", "Hill Giant"], battlefield: ["Island", "Grizzly Bears"], library: ["Forest"] }, {}] },
    do: [{ cast: "Test Scheme" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { choose: ["Hill Giant"] }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 1 }, { zone: "hand", seat: 0, has: ["Forest"] }],
  });
  run("discarding a land card: no counter", {
    setup: { seats: [{ hand: ["Test Scheme", "Hill Giant"], battlefield: ["Island", "Grizzly Bears"], library: ["Forest"] }, {}] },
    do: [{ cast: "Test Scheme" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { choose: ["Forest"] }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 0 }, { zone: "hand", seat: 0, has: ["Hill Giant"] }],
  });
});

describe("nthOf and payGeneric", () => {
  run("nthOf: the first noncreature spell triggers, after a creature spell and not again", {
    setup: { seats: [{ hand: ["Grizzly Bears", "Test Start", "Test Census"], battlefield: ["Test Counter Seer", "Forest", "Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }, { cast: "Test Start" }, { check: [{ stack: 2 }] }, { resolve: true }, { resolve: true }, { cast: "Test Census" }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [82, 40] }],
  });
  run("payGeneric: a player with no mana can't pay {2} and loses 3 life", {
    setup: { seats: [{ hand: ["Test Toll"], battlefield: ["Swamp"] }, {}] },
    do: [{ cast: "Test Toll" }, { targets: ["player:1"] }, { resolve: true }, { pay: "decline" }],
    expect: [{ life: [40, 37] }],
  });
});

describe("704.5j off and 119.10", () => {
  run("noLegendRule: two legends with the same name both stay", {
    setup: { seats: [{ hand: ["Lone Legend"], battlefield: ["Plains", "Test Mirror", "Lone Legend"] }, {}] },
    do: [{ cast: "Lone Legend" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Lone Legend"], count: 4 }],
  });
  run("without it the legend rule applies", {
    setup: { seats: [{ hand: ["Lone Legend"], battlefield: ["Plains", "Lone Legend"] }, {}] },
    do: [{ cast: "Lone Legend" }, { resolve: true }, { choose: ["Lone Legend"] }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Lone Legend"] }],
  });
  run("lifeCantChange: gaining life does nothing, and damage doesn't lower it", {
    setup: { seats: [{ hand: ["Test Stasis"], battlefield: ["Plains"] }, { hand: ["Test Leech"], battlefield: ["Swamp"] }] },
    do: [{ cast: "Test Stasis" }, { resolve: true }],
    expect: [{ life: [40, 40] }],
  });
});

describe("targets and damage", () => {
  run("targetedBy a spell triggers", {
    setup: { seats: [{ hand: ["Test Kill"], battlefield: ["Swamp", "Test Bait"] }, {}] },
    do: [{ cast: "Test Kill" }, { targets: ["Test Bait"] }, { check: [{ stack: 2 }] }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("dealDamage as: gain the damage dealt", {
    setup: { seats: [{ hand: ["Test Leech"], battlefield: ["Swamp"] }, {}] },
    do: [{ cast: "Test Leech" }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ life: [43, 37] }],
  });
  run("share creatureType: a Bear and a Cat can't be chosen together", {
    setup: { seats: [{ hand: ["Test Pair"], battlefield: ["Forest", "Grizzly Bears", "Savannah Lions"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Pair" }, { refused: { targets: ["Grizzly Bears@0", "Savannah Lions"] } }, { targets: ["Grizzly Bears@0", "Grizzly Bears@1"] }, { resolve: true }],
    expect: [{ life: [44, 40] }],
  });
  run("a trigger's bindings are read while its targets are chosen", {
    setup: { seats: [{ hand: ["Test Kill"], battlefield: ["Swamp", "Test Scavenger", "Hill Giant"], graveyard: ["Grizzly Bears", "Big Colossus"] }, {}] },
    do: [{ cast: "Test Kill" }, { targets: ["Hill Giant"] }, { resolve: true }, { check: [{ choices: ["Grizzly Bears"], notChoices: ["Big Colossus"] }] }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "hand", seat: 0, has: ["Grizzly Bears"] }],
  });
});

describe("durations, modified, chosen options", () => {
  run("nextUntapStep: stays tapped through its controller's next untap step only", {
    setup: { seats: [{ hand: ["Test Freeze"], battlefield: ["Island"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [
      { cast: "Test Freeze" },
      { targets: ["Grizzly Bears"] },
      { resolve: true },
      { passTo: { seat: 1, step: "main1" } },
      { check: [{ tapped: "Grizzly Bears", is: true }] },
      { passTo: { seat: 0, step: "main1" } },
      { passTo: { seat: 1, step: "main1" } },
    ],
    expect: [{ tapped: "Grizzly Bears", is: false }],
  });
  run("modified: a creature with a counter gets the bonus, one without doesn't", {
    setup: { seats: [{ battlefield: ["Test Banner", { card: "Grizzly Bears", counters: { "+1/+1": 1 } }, "Savannah Lions"] }, {}] },
    expect: [{ chars: "Grizzly Bears", power: 4, toughness: 4 }, { chars: "Savannah Lions", power: 2, toughness: 1 }],
  });
  run("choose option + chosenOption: Alpha turns the bonus on", {
    setup: { seats: [{ hand: ["Test Siege"], battlefield: ["Plains", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Siege" }, { resolve: true }, { modes: [0] }],
    expect: [{ chars: "Grizzly Bears", power: 3 }],
  });
  run("choose option + chosenOption: Beta leaves it off", {
    setup: { seats: [{ hand: ["Test Siege"], battlefield: ["Plains", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Siege" }, { resolve: true }, { modes: [1] }],
    expect: [{ chars: "Grizzly Bears", power: 2 }],
  });
  run("chosenCardType: creature spells cost {1} less", {
    setup: { seats: [{ hand: ["Test Key", "Hill Giant"], battlefield: ["Plains", "Mountain", "Mountain", "Mountain"] }, {}] },
    do: [{ cast: "Test Key" }, { resolve: true }, { modes: [1] }, { cast: "Hill Giant" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Hill Giant"] }],
  });
  run("addSubtypes chosenType: it becomes the chosen creature type", {
    setup: { seats: [{ battlefield: [{ card: "Test Chameleon", chosenType: "Elf" }] }, {}] },
    expect: [{ chars: "Test Chameleon", subtypes: ["Construct", "Elf"] }],
  });
});
