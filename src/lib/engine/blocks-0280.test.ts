// Engine 0.28.0 blocks: harness and infinity abilities (701.64, 702.186), Cases (720.3a, 702.169), speed and start
// your engines! (702.179, 704.5aa, 702.178), a conditional mana add, colored cost reductions (601.2f), paying life for
// {B} (118.9, 107.4f), "spend only mana of the chosen color" on an activated ability (106.6), triggered mana
// abilities that watch the chosen color or ask for a color (605.1b, 605.4a), one target per player (115.1), ordering
// cards put on the bottom (401.4), an owner given as a player, linking moved objects in the same step (607.2a), granted
// replacement abilities (613.1f), "no more than one creature can attack [this]" (508.1c), player variables in trigger
// patterns, "if you didn't cast it from your hand" (601.2a), equip at instant speed and the free first equip, and
// opening-hand cards that skip the starting player, enter with counters and cost a card (103.6a).
// Small test cards, so each test checks the block itself.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import { answer, stacked } from "./test-helpers";
import type { CardDef, GameState } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const self7c = (p: number) => stat({ continuous: { layer: "7c", affects: "self", do: { modifyPT: [p, p] } } });
const chooseColor = { kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: [{ choose: { color: true, as: "c" } }] };

const TEST_CARDS: CardDef[] = [
  // 701.64, 702.186b: harness and an infinity ability
  scripted("Test Stone", "Creature — Golem", "{0}", [{ kind: "activated", cost: "{0}", effect: [{ harness: "self" }] }, { ...self7c(2), infinity: true }], "2/2"),
  // 720.3a, 702.169: a Case
  scripted("Test Case", "Enchantment — Case", "{0}", [kw("toSolve", { if: { compare: [{ count: { type: "creature", controller: "you" } }, ">=", 2] } }), { ...stat({ continuous: { layer: "7c", affects: { select: { type: "creature", controller: "you" } }, do: { modifyPT: [1, 1] } } }), solved: true }]),
  // 702.179, 702.178: speed
  scripted("Test Engine", "Creature — Car", "{0}", [kw("startYourEngines"), { ...self7c(3), if: { compare: [{ speed: "you" }, ">=", 4] } }], "1/1"),
  scripted("Test Ping", "Instant", "{0}", [spell([{ dealDamage: { amount: 1, to: "$t" } }], { targets: [{ id: "t", select: { kind: "player" } }] })]),
  scripted("Test Floor It", "Sorcery", "{0}", [spell([{ increaseSpeed: { amount: 9 } }])]),
  // a conditional mana add
  scripted("Test Lucky Land", "Land", null, [{ kind: "mana", cost: "{T}", add: { if: { exists: { is: "self", with: { counter: "luck" } } }, then: "{G}", else: "{C}" } }]),
  // 601.2f: colored cost reduction
  scripted("Test Prism Lord", "Creature — Shapeshifter", "{0}", [stat({ costReduction: { select: { type: "creature" }, colored: "{G}{W}" } })], "1/1"),
  scripted("Test Hybrid", "Creature — Elf", "{1}{G/W}{G}", [], "2/2"),
  // 118.9, 107.4f: life for {B}
  scripted("Test Blood Pact", "Creature — Horror", "{0}", [stat({ ruleEffect: { lifeForMana: "B" } })], "1/1"),
  scripted("Test Dark Deal", "Sorcery", "{B}{B}", [spell([{ draw: 1 }])]),
  // 106.6: spendOnly and a restricted mana ability
  scripted("Test Throne", "Artifact", "{0}", [chooseColor, { kind: "activated", cost: ["{2}", "tap"], spendOnly: "chosen", effect: [{ gainLife: 3 }] }]),
  // 605.1b: mana: "chosen" on a tapForMana pattern; 605.4a: a color question from a triggered mana ability
  scripted("Test Sun", "Artifact", "{0}", [chooseColor, trig({ event: "tapForMana", object: { type: "land", controller: "you" }, mana: "chosen" }, [{ addMana: { mana: { oneOf: ["chosen"] } } }])]),
  scripted("Test Fertile", "Enchantment", "{0}", [trig({ event: "tapForMana", object: { type: "land", controller: "you" } }, [{ addMana: { mana: { anyColor: 1 } } }])]),
  // 115.1 with group distinct controller
  scripted("Test Grasp", "Sorcery", "{0}", [spell([{ exile: "$t" }], { targets: [{ id: "t", select: { type: "creature", controller: "opponent" }, count: { min: 0, max: { minus: [{ playersInGame: true }, 1] } }, group: { distinct: "controller" } }] })]),
  // 401.4: putOnBottom order
  scripted("Test Sift", "Sorcery", "{0}", [spell([{ look: { top: 3, as: "seen" } }, { putOnBottom: { objects: "$seen", order: true } }])]),
  // an owner given as a player expression
  scripted("Test Welder", "Sorcery", "{0}", [spell([{ returnToBattlefield: { object: "$b" } }], { targets: [{ id: "a", select: { type: "creature" } }, { id: "b", select: { kind: "card", zone: "graveyard", type: "creature", owner: { controllerOf: "$a" } } }] })]),
  // 607.2a: move with link
  scripted("Test Kodama", "Creature — Spirit", "{0}", [trig({ event: "enters", object: { type: "creature", controller: "you", other: true }, as: { object: "e" } }, [{ move: { objects: { select: { zone: "hand", owner: "you", kind: "card", type: "creature" } }, to: "battlefield", link: "mine" } }], { if: { not: { exists: { is: "$e", linked: "mine" } } } })], "1/1"),
  // 613.1f: a granted replacement ability
  scripted("Test Aegis", "Enchantment", "{0}", [stat({ continuous: { layer: "6", affects: { select: { type: "creature", controller: "you" } }, do: { gainAbility: { kind: "replacement", replaces: { event: "damage", to: "self" }, with: { prevent: "all" } } } } })]),
  scripted("Test Bolt", "Instant", "{0}", [spell([{ dealDamage: { amount: 3, to: "$t" } }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // 508.1c: maxAttackers self
  scripted("Test Walker", "Legendary Planeswalker — Tester", "{0}", [stat({ ruleEffect: { maxAttackers: { count: 1, self: true } } })]),
  // a player variable in a delayed trigger's pattern
  scripted("Test Later", "Sorcery", "{0}", [spell([{ forEach: { player: "opponent", as: "o", do: [{ delayed: { when: { event: "beginStep", step: "upkeep", player: "$o" }, effect: [{ gainLife: 5 }] } }] } }])]),
  // 601.2a: wasCastFrom
  scripted("Test Rally", "Enchantment", "{0}", [trig({ event: "enters", object: { type: "creature", controller: "you" }, as: { object: "c" } }, [{ gainLife: 1 }], { if: { not: { exists: { is: "$c", wasCastFrom: "hand" } } } })]),
  scripted("Test Reanimate", "Sorcery", "{0}", [spell([{ returnToBattlefield: { object: "$t" } }], { targets: [{ id: "t", select: { kind: "card", zone: "graveyard", type: "creature" } }] })]),
  // 602.5d, 118.9: equip any time on your turn; the first equip each turn for {0}
  scripted("Test Forge", "Enchantment", "{0}", [stat({ ruleEffect: { equipInstant: true } }), stat({ ruleEffect: { freeFirstEquip: true } })]),
  scripted("Test Hammer", "Artifact — Equipment", "{1}", [kw("equip", { cost: "{3}" })]),
  // 103.6a: notStarting, counters, exileFromHand
  scripted("Test Caverns", "Land", null, [kw("beginOnBattlefield", { notStarting: true, counters: { luck: 1 }, exileFromHand: 1 })]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.FOREST, TC.SWAMP, TC.MOUNTAIN, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.COLOSSUS, TC.QUICK_SPELL];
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

describe("701.64, 702.186: harness and infinity", () => {
  run("an infinity ability works only once its permanent is harnessed", {
    setup: { seats: [{ battlefield: ["Test Stone"] }, {}] },
    do: [{ check: [{ chars: "Test Stone", power: 2, toughness: 2 }] }, { activate: "Test Stone", ability: 0 }, { resolve: true }],
    expect: [{ chars: "Test Stone", power: 4, toughness: 4 }, { event: "harnessed" }],
  });
});

describe("720.3a, 702.169: Cases", () => {
  run("to solve: checked at your end step; once solved, its solved ability works", {
    setup: { seats: [{ battlefield: ["Test Case", "Grizzly Bears", "Savannah Lions"] }, {}] },
    do: [{ check: [{ chars: "Grizzly Bears", power: 2 }] }, { passTo: { seat: 0, step: "end" } }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ chars: "Grizzly Bears", power: 3, toughness: 3 }, { event: "solved" }],
  });
  run("not solved while the condition is false", {
    setup: { seats: [{ battlefield: ["Test Case", "Grizzly Bears"] }, {}] },
    do: [{ passTo: { seat: 0, step: "end" } }],
    expect: [{ stack: 0 }, { chars: "Grizzly Bears", power: 2 }],
  });
});

describe("702.179, 704.5aa, 702.178: speed", () => {
  run("start your engines! gives speed 1; an opponent losing life on your turn raises it once a turn", {
    setup: { seats: [{ hand: ["Test Ping", "Test Ping"], battlefield: ["Test Engine"] }, {}] },
    do: [{ cast: "Test Ping" }, { targets: ["player:1"] }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }, { cast: "Test Ping" }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ stack: 0 }, { life: [40, 38] }],
  }, (s) => expect(s.seats[0].speed).toBe(2));
  run("an opponent losing life on their own turn doesn't count", {
    setup: { seats: [{ battlefield: ["Test Engine"] }, { hand: ["Test Ping"] }], active: 1 },
    do: [{ cast: "Test Ping", seat: 1 }, { targets: ["player:0"] }, { resolve: true }],
    expect: [{ stack: 0 }],
  }, (s) => expect(s.seats[0].speed).toBe(1));
  run("speed never goes past 4, and max speed works at 4", {
    setup: { seats: [{ hand: ["Test Floor It"], battlefield: ["Test Engine"] }, {}] },
    do: [{ cast: "Test Floor It" }, { resolve: true }],
    expect: [{ chars: "Test Engine", power: 4, toughness: 4 }],
  }, (s) => expect(s.seats[0].speed).toBe(4));
  run("a player with no speed has none: no speed designation without start your engines!", {
    setup: { seats: [{ battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ pass: true }],
    expect: [{ stack: 0 }],
  }, (s) => expect(s.seats[0].speed).toBeUndefined());
});

describe("a conditional mana add", () => {
  run("without a luck counter it adds {C}", {
    setup: { seats: [{ battlefield: ["Test Lucky Land"] }, {}] },
    do: [{ mana: "Test Lucky Land" }],
    expect: [{ pool: { C: 1, G: 0 } }],
  });
  run("with one it adds {G}", {
    setup: { seats: [{ battlefield: [{ card: "Test Lucky Land", counters: { luck: 1 } }] }, {}] },
    do: [{ mana: "Test Lucky Land" }],
    expect: [{ pool: { G: 1, C: 0 } }],
  });
});

describe("601.2f: colored cost reduction", () => {
  run("{G} comes off a plain {G}, {W} off a hybrid {G/W}; the generic part stays", {
    setup: { seats: [{ hand: ["Test Hybrid"], battlefield: ["Test Prism Lord", "Mountain"] }, {}] },
    do: [{ cast: "Test Hybrid" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Hybrid"] }, { tapped: "Mountain" }],
  });
  run("the generic {1} is never reduced by it", {
    setup: { seats: [{ hand: ["Test Hybrid"], battlefield: ["Test Prism Lord"] }, {}] },
    do: [{ cast: "Test Hybrid" }],
    expect: [{ event: "castRolledBack" }],
  });
});

describe("118.9, 107.4f: 2 life rather than {B}", () => {
  run("each {B} may be paid with 2 life", {
    setup: { seats: [{ hand: ["Test Dark Deal"], battlefield: ["Test Blood Pact", "Swamp"] }, {}] },
    do: [{ cast: "Test Dark Deal", hold: true }, { pay: "auto", life: 1 }, { resolve: true }],
    expect: [{ life: [38, 40] }, { tapped: "Swamp" }, { handSize: 1 }],
  });
  run("only for the rule's controller", {
    setup: { seats: [{ battlefield: ["Swamp"] }, { hand: ["Test Dark Deal"], battlefield: ["Test Blood Pact", "Swamp"] }], active: 1 },
    do: [{ cast: "Test Dark Deal", seat: 1, hold: true }, { pay: "auto", life: 2 }, { resolve: true }],
    expect: [{ life: [40, 36] }],
  });
});

describe("106.6: spend only mana of the chosen color", () => {
  run("{2} is paid with two mana of that color", {
    setup: { seats: [{ hand: ["Test Throne"], battlefield: ["Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Throne" }, { resolve: true }, { color: "G" }, { activate: "Test Throne", ability: 0 }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("mana of another color can't pay it", {
    setup: { seats: [{ hand: ["Test Throne"], battlefield: ["Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Throne" }, { resolve: true }, { color: "W" }, { activate: "Test Throne", ability: 0 }],
    expect: [{ event: "castRolledBack" }, { life: [40, 40] }],
  });
});

describe("605.1b, 605.4a: triggered mana abilities", () => {
  run("mana: chosen: a land making the chosen color makes one more", {
    setup: { seats: [{ hand: ["Test Sun"], battlefield: ["Forest", "Island"] }, {}] },
    do: [{ cast: "Test Sun" }, { resolve: true }, { color: "G" }, { mana: "Forest" }, { mana: "Island" }],
    expect: [{ pool: { G: 2, U: 1 } }],
  });
  run("one mana of any color: the player tapping picks the color", {
    setup: { seats: [{ battlefield: ["Test Fertile", "Forest"] }, {}] },
    do: [{ mana: "Forest" }, { check: [{ decision: "chooseColor" }] }, { color: "R" }],
    expect: [{ pool: { G: 1, R: 1 } }, { tapped: "Forest" }],
  });
});

describe("115.1: one target for each opponent (group distinct controller)", () => {
  run("one creature of each opponent", {
    setup: { seats: [{ hand: ["Test Grasp"] }, { battlefield: ["Hill Giant"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Grasp" }, { targets: ["Hill Giant", "Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Hill Giant", "Grizzly Bears"] }],
  });
  run("two of the same opponent's is refused", {
    setup: { seats: [{ hand: ["Test Grasp"] }, { battlefield: ["Hill Giant", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Grasp" }, { refused: { targets: ["Hill Giant", "Grizzly Bears"] } }],
    expect: [],
  });
});

describe("401.4: cards put on the bottom in any order", () => {
  run("the owner lists them; the first listed ends up above the others", {
    setup: { seats: [{ hand: ["Test Sift"], library: ["Plains", "Island", "Swamp", "Forest"] }, {}] },
    do: [{ cast: "Test Sift" }, { resolve: true }, { choose: ["Swamp", "Plains", "Island"] }],
    expect: [{ top: ["Forest", "Swamp", "Plains", "Island"] }],
  });
});

describe("an owner given as a player", () => {
  run("a card in the graveyard of the first target's controller", {
    setup: { seats: [{ hand: ["Test Welder"], graveyard: ["Savannah Lions"] }, { battlefield: ["Hill Giant"], graveyard: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Welder" }, { targets: ["Hill Giant"] }, { check: [{ choices: ["Grizzly Bears"], notChoices: ["Savannah Lions"] }] }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 1, has: ["Grizzly Bears"] }],
  });
});

describe("607.2a: move with link", () => {
  run("a creature put in by the ability is linked before its own enters trigger is checked", {
    setup: { seats: [{ hand: ["Grizzly Bears", "Savannah Lions"], battlefield: ["Test Kodama", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Savannah Lions"] }, { stack: 0 }],
  });
});

describe("613.1f: a granted replacement ability", () => {
  run("the creature has \"prevent all damage that would be dealt to this creature\"", {
    setup: { seats: [{ hand: ["Test Bolt"], battlefield: ["Test Aegis", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Bolt" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ damage: "Grizzly Bears", is: 0 }, { zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }],
  });
});

describe("508.1c: no more than one creature can attack this permanent", () => {
  run("two at it is refused; one at it and one at its controller is fine", {
    setup: { seats: [{ battlefield: [{ card: "Test Walker", counters: { loyalty: 5 } }] }, { battlefield: ["Grizzly Bears", "Hill Giant"] }], active: 1 },
    do: [
      { passTo: { seat: 1, step: "declareAttackers", decision: "declareAttackers" } },
      { refused: { attack: { "Grizzly Bears": "Test Walker", "Hill Giant": "Test Walker" } } },
      { attack: { "Grizzly Bears": "Test Walker", "Hill Giant": "player:0" } },
      { passTo: { seat: 1, step: "main2" } },
    ],
    expect: [{ counters: "Test Walker", kind: "loyalty", is: 3 }, { life: [37, 40] }],
  });
});

describe("a player variable in a trigger pattern", () => {
  run("\"at the beginning of that player's upkeep\"", {
    setup: { seats: [{ hand: ["Test Later"] }, {}] },
    do: [{ cast: "Test Later" }, { resolve: true }, { passTo: { seat: 1, step: "upkeep" } }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [45, 40] }],
  });
});

describe("601.2a: wasCastFrom", () => {
  run("a creature returned from the graveyard wasn't cast from the hand", {
    setup: { seats: [{ hand: ["Test Reanimate"], battlefield: ["Test Rally"], graveyard: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Reanimate" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
  run("a creature cast from the hand was", {
    setup: { seats: [{ hand: ["Grizzly Bears"], battlefield: ["Test Rally", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }],
    expect: [{ stack: 0 }, { life: [40, 40] }],
  });
});

describe("602.5d, 118.9: equip any time on your turn, the first one each turn for {0}", () => {
  run("equip in the beginning of combat step, for free", {
    setup: { seats: [{ battlefield: ["Test Forge", "Test Hammer", "Grizzly Bears"] }, {}] },
    do: [{ passTo: { seat: 0, step: "beginCombat" } }, { activate: "Test Hammer", ability: 0 }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ attached: "Test Hammer", to: "Grizzly Bears" }],
  });
  run("the second equip that turn costs its equip cost", {
    setup: { seats: [{ battlefield: ["Test Forge", "Test Hammer", "Grizzly Bears", "Savannah Lions"] }, {}] },
    do: [{ activate: "Test Hammer", ability: 0 }, { targets: ["Grizzly Bears"] }, { resolve: true }, { activate: "Test Hammer", ability: 0 }, { targets: ["Savannah Lions"] }],
    expect: [{ event: "castRolledBack" }, { attached: "Test Hammer", to: "Grizzly Bears" }],
  });
  run("not on an opponent's turn", {
    setup: { seats: [{ battlefield: ["Test Forge", "Test Hammer", "Grizzly Bears"] }, {}], active: 1 },
    do: [{ pass: true }, { refused: { activate: "Test Hammer", ability: 0 }, seat: 0 }],
    expect: [{ attached: "Test Hammer", to: null }],
  });
});

describe("103.6a: opening-hand cards with notStarting, counters and exileFromHand", () => {
  const caverns = TEST_CARDS.find((c) => c.faces[0].name === "Test Caverns")!;
  const deck = () => [caverns, ...Array.from({ length: 30 }, () => TC.PLAINS)];
  const keepAll = (s0: GameState) => answer(answer(s0, { yes: false }), { yes: false });

  it("the starting player isn't offered it; the other player puts it in with a luck counter and exiles a card", () => {
    let s = keepAll(stacked([deck(), deck()], { mulligans: true }));
    expect(s.pendingDecision).toMatchObject({ kind: "chooseObjects", purpose: "openingHand", seat: 1 });
    s = answer(s, { objects: s.pendingDecision!.candidates! });
    expect(s.pendingDecision).toMatchObject({ kind: "chooseObjects", purpose: "openingHandExile", seat: 1, min: 1, max: 1 });
    s = answer(s, { objects: [s.zones.hand[1][0]] });
    expect(s.zones.battlefield).toHaveLength(1);
    expect(s.objects && s.zones.exile).toHaveLength(1);
    expect(s.zones.hand[1]).toHaveLength(5);
    expect(s.zones.hand[0]).toHaveLength(7);
    expect(s.pendingDecision).toMatchObject({ kind: "priority" });
  });
});

describe("schema", () => {
  it("accepts the new fields", () => {
    expect(errs([{ kind: "activated", cost: "{1}", spendOnly: "chosen", effect: [{ harness: "self" }] }])).toBe("");
    expect(errs([stat({ ruleEffect: { lifeForMana: "B" } })])).toBe("");
    expect(errs([stat({ costReduction: { select: { type: "creature" }, colored: "{W}{U}" } })])).toBe("");
  });
  it("refuses bad values", () => {
    expect(errs([stat({ ruleEffect: { lifeForMana: "X" } })])).toContain("lifeForMana");
    expect(errs([{ kind: "activated", cost: "{1}", spendOnly: "purple", effect: [] }])).toContain("spendOnly");
    expect(errs([stat({ costReduction: { select: { type: "creature" }, colored: "{2}" } })])).toContain("colored");
    expect(errs([stat({ ruleEffect: { maxAttackers: { count: 1, self: "yes" } } })])).toContain("maxAttackers");
  });
});
