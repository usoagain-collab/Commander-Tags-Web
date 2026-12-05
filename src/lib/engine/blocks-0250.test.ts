// Engine 0.25.0 blocks: the monarch (726) and energy (107.14), crimes (700.13), explore and Map tokens (701.44),
// group rules on chosen objects, $it in selector numbers, a random number, notChosen modes (700.2), tagged extra
// turns (500.7), bargain, aftermath, miracle, impending and escape given by a static rule.
// Small test cards, so each test checks the block itself.

import { describe, expect, it } from "vitest";
import { monarchOf } from "./monarch";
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

const TEST_CARDS: CardDef[] = [
  // 726: the monarch
  scripted("Test Crown", "Sorcery", "{0}", [spell([{ becomeMonarch: { player: "you" } }])]),
  scripted("Test Crown Watcher", "Enchantment", "{0}", [trig({ event: "becomesMonarch", player: "you" }, [{ gainLife: 2 }]), stat({ continuous: { layer: "7c", affects: "self", do: { modifyPT: [0, 0] } } }, { if: { monarch: "you" } })]),
  scripted("Test Regal Bear", "Creature — Bear", "{0}", [], "2/2"),
  // 107.14: energy
  scripted("Test Charger", "Sorcery", "{0}", [spell([{ addCounters: { on: { select: { kind: "player", player: "you" } }, kind: "energy", amount: 2 } }])]),
  scripted("Test Battery", "Artifact", "{0}", [act({ energy: 2 }, [{ draw: 1 }])]),
  // 700.13: crimes
  scripted("Test Crime Watcher", "Enchantment", "{0}", [trig({ event: "commitsCrime", player: "opponent" }, [{ gainLife: 1 }])]),
  scripted("Test Zap", "Instant", "{0}", [spell([{ dealDamage: { amount: 1, to: "$t" } }], { targets: [{ id: "t", select: { anyOf: [{ kind: "player" }, { type: "creature" }] } }] })]),
  // 701.44: explore (Map tokens)
  scripted("Test Cartographer", "Sorcery", "{0}", [spell([{ createToken: { token: "Map" } }])]),
  // group rules
  scripted("Test Pair Seeker", "Sorcery", "{0}", [spell([{ search: { player: "you", select: { kind: "card", type: "creature" }, max: 2, group: { distinct: "name" }, as: "f" } }, { move: { objects: "$f", to: "hand" } }])]),
  scripted("Test Small Raiser", "Sorcery", "{0}", [spell([{ choose: { select: { zone: "graveyard", owner: "you", kind: "card", type: "creature" }, count: { min: 0, max: 3 }, group: { totalManaValue: 3 }, as: "c" } }, { move: { objects: "$c", to: "battlefield" } }])]),
  // $it in a selector's number: power less than its controller's hand size
  scripted("Test Hand Judge", "Sorcery", "{0}", [spell([{ destroy: { select: { type: "creature", power: { "<": { handSize: { controllerOf: "$it" } } } } } }])]),
  // a random number
  scripted("Test Dice Free", "Sorcery", "{0}", [spell([{ randomNumber: { from: 2, to: 4, as: "n" } }, { gainLife: "$n" }])]),
  // 700.2: notChosen modes
  scripted("Test Once Ever", "Enchantment", "{0}", [
    trig({ event: "beginStep", step: "upkeep", player: "you" }, [], { modes: { count: 1, notChosen: true, options: [{ text: "one", effect: [{ gainLife: 1 }] }, { text: "two", effect: [{ gainLife: 2 }] }] } }),
  ]),
  // 500.7: tagged extra turn
  scripted("Test Borrowed Time", "Sorcery", "{0}", [spell([{ extraTurn: { player: "you", as: "t" } }, { delayed: { when: { event: "beginStep", step: "upkeep", extraTurn: "$t" }, effect: [{ gainLife: 5 }] } }])]),
  // 702.166: bargain
  scripted("Test Bargainer", "Sorcery", "{0}", [kw("bargain"), spell([{ if: { castWith: "bargained" }, then: [{ draw: 2 }], else: [{ draw: 1 }] }])]),
  // 702.94: miracle
  scripted("Test Miracle", "Sorcery", "{5}{W}", [kw("miracle", { cost: "{W}" }), spell([{ gainLife: 7 }])]),
  // 702.176: impending
  scripted("Test Impending", "Enchantment Creature — Avatar", "{4}", [kw("impending", { amount: 2, cost: "{1}" })], "5/5"),
  // 702.138: escape from a static rule
  scripted("Test Breach", "Enchantment", "{0}", [stat({ ruleEffect: { grantEscape: { select: { kind: "card", not: { type: "land" } }, exile: 2 } } })]),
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

describe("the monarch (726)", () => {
  run("becoming the monarch triggers and the end step draws a card", {
    setup: { seats: [{ hand: ["Test Crown"], battlefield: ["Test Crown Watcher"], library: ["Island", "Island"] }, {}] },
    do: [{ cast: "Test Crown" }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }, { passTo: { seat: 0, step: "end" } }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [42, 40] }, { handSize: 1 }],
  }, (s) => expect(monarchOf(s)).toBe(0));
  run("a creature dealing combat damage to the monarch takes it for its controller", {
    setup: { seats: [{ hand: ["Test Crown"] }, { battlefield: ["Test Regal Bear"] }] },
    do: [{ cast: "Test Crown" }, { resolve: true }, { passTo: { seat: 1, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Test Regal Bear": "player:0" } }, { passTo: { seat: 1, step: "combatDamage" } }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [38, 40] }],
  }, (s) => expect(monarchOf(s)).toBe(1));
  run("a monarch who concedes passes it to the active player (726.4)", {
    setup: { seats: [{}, { hand: ["Test Crown"] }, {}], active: 1 },
    do: [{ cast: "Test Crown", seat: 1 }, { resolve: true }, { concede: 1 }],
    expect: [],
  }, (s) => expect(monarchOf(s)).not.toBe(1));
});

describe("energy (107.14)", () => {
  run("an {E}{E} cost removes two energy counters", {
    setup: { seats: [{ hand: ["Test Charger"], battlefield: ["Test Battery"], library: ["Island"] }, {}] },
    do: [{ cast: "Test Charger" }, { resolve: true }, { activate: "Test Battery", ability: 0 }, { resolve: true }],
    expect: [{ handSize: 1 }],
  }, (s) => expect(s.seats[0].counters?.energy ?? 0).toBe(0));
  run("without energy the ability can't be activated", {
    setup: { seats: [{ battlefield: ["Test Battery"] }, {}] },
    expect: [{ legal: { kind: "activate", card: "Test Battery" }, is: false }],
  });
});

describe("crimes (700.13)", () => {
  run("targeting an opponent's creature is a crime", {
    setup: { seats: [{ battlefield: ["Test Crime Watcher", "Grizzly Bears"] }, { hand: ["Test Zap"] }], active: 1 },
    do: [{ cast: "Test Zap", seat: 1 }, { targets: ["Grizzly Bears"] }],
    expect: [{ stack: 2 }],
  });
  run("targeting your opponent (a player) is a crime and triggers", {
    setup: { seats: [{ battlefield: ["Test Crime Watcher"] }, { hand: ["Test Zap"] }], active: 1 },
    do: [{ cast: "Test Zap", seat: 1 }, { targets: ["player:0"] }, { check: [{ stack: 2 }] }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
  run("targeting your own creature isn't a crime", {
    setup: { seats: [{ battlefield: ["Test Crime Watcher"] }, { hand: ["Test Zap"], battlefield: ["Test Regal Bear"] }], active: 1 },
    do: [{ cast: "Test Zap", seat: 1 }, { targets: ["Test Regal Bear"] }],
    expect: [{ stack: 1 }],
  });
});

describe("explore (701.44)", () => {
  run("a Map explores: a nonland card gives a +1/+1 counter and may go to the graveyard", {
    setup: { seats: [{ hand: ["Test Cartographer"], battlefield: ["Grizzly Bears", "Plains"], library: ["Hill Giant", "Island"] }, {}] },
    do: [{ cast: "Test Cartographer" }, { resolve: true }, { activate: "Map", ability: 0 }, { targets: ["Grizzly Bears"] }, { resolve: true }, { yes: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 1 }, { zone: "graveyard", seat: 0, has: ["Hill Giant"] }, { zone: "battlefield", seat: 0, lacks: ["Map"] }],
  });
  run("a land card goes to the hand and no counter is put", {
    setup: { seats: [{ hand: ["Test Cartographer"], battlefield: ["Grizzly Bears", "Plains"], library: ["Island", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Cartographer" }, { resolve: true }, { activate: "Map", ability: 0 }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 0 }, { zone: "hand", seat: 0, has: ["Island"] }],
  });
});

describe("group rules on chosen objects", () => {
  run("distinct names: two Grizzly Bears are refused", {
    setup: { seats: [{ hand: ["Test Pair Seeker"], library: ["Grizzly Bears", "Grizzly Bears", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Pair Seeker" }, { resolve: true }, { refused: { choose: ["Grizzly Bears", "Grizzly Bears"] } }, { choose: ["Grizzly Bears", "Hill Giant"] }],
    expect: [{ zone: "hand", seat: 0, has: ["Grizzly Bears", "Hill Giant"], count: 2 }],
  });
  run("total mana value 3: Hill Giant (4) is refused, Bears and Lions (3) are fine", {
    setup: { seats: [{ hand: ["Test Small Raiser"], graveyard: ["Grizzly Bears", "Savannah Lions", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Small Raiser" }, { resolve: true }, { refused: { choose: ["Hill Giant"] } }, { choose: ["Grizzly Bears", "Savannah Lions"] }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears", "Savannah Lions"], count: 2 }],
  });
});

describe("$it, a random number, notChosen modes", () => {
  run("$it is the creature looked at: each player's creature is compared with its own controller's hand", {
    setup: { seats: [{ hand: ["Test Hand Judge", "Island", "Island", "Island"], battlefield: ["Grizzly Bears"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Test Hand Judge" }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Grizzly Bears"] }, { zone: "battlefield", seat: 1, has: ["Hill Giant"] }],
  });
  run("randomNumber stays between from and to", {
    setup: { seats: [{ hand: ["Test Dice Free"] }, {}] },
    do: [{ cast: "Test Dice Free" }, { resolve: true }],
    expect: [],
  }, (s) => expect(s.seats[0].life >= 42 && s.seats[0].life <= 44).toBe(true));
  run("a mode chosen on one turn can't be chosen again later", {
    setup: { seats: [{ battlefield: ["Test Once Ever"] }, {}], active: 1 },
    do: [{ passTo: { seat: 0, step: "upkeep", decision: "chooseModes" } }, { modes: [1] }, { resolve: true }, { passTo: { seat: 0, step: "upkeep", decision: "chooseModes" } }, { refused: { modes: [1] } }, { modes: [0] }, { resolve: true }, { passTo: { seat: 0, step: "upkeep" } }],
    expect: [{ life: [43, 40] }, { stack: 0 }],
  });
});

describe("extra turns, bargain, miracle, impending, escape", () => {
  run("a delayed trigger waits for the extra turn it names", {
    setup: { seats: [{ hand: ["Test Borrowed Time"] }, {}] },
    do: [{ cast: "Test Borrowed Time" }, { resolve: true }, { passTo: { seat: 0, step: "upkeep" } }, { check: [{ turn: { seat: 0, number: 2 } }, { stack: 1 }] }, { resolve: true }, { passTo: { seat: 1, step: "upkeep" } }],
    expect: [{ life: [45, 40] }, { stack: 0 }],
  });
  run("bargained: sacrificing a token-or-artifact draws two", {
    setup: { seats: [{ hand: ["Test Bargainer"], battlefield: ["Ornithopter"], library: ["Island", "Island", "Island"] }, {}] },
    do: [{ cast: "Test Bargainer" }, { yes: true }, { choose: ["Ornithopter"] }, { resolve: true }],
    expect: [{ handSize: 2 }, { zone: "graveyard", seat: 0, has: ["Ornithopter"] }],
  });
  run("nothing to sacrifice: bargain isn't asked", {
    setup: { seats: [{ hand: ["Test Bargainer"], battlefield: ["Grizzly Bears"], library: ["Island", "Island"] }, {}] },
    do: [{ cast: "Test Bargainer" }, { resolve: true }],
    expect: [{ handSize: 1 }],
  });
  run("miracle: the first card drawn this turn may be cast for its miracle cost", {
    setup: { seats: [{ battlefield: ["Plains"], library: ["Test Miracle", "Island"] }, {}], active: 1 },
    do: [{ passTo: { decision: "yesNo" } }, { yes: true }, { passTo: { seat: 0, step: "main1" } }],
    expect: [{ life: [47, 40] }, { tapped: "Plains" }],
  });
  run("impending: not a creature while it has time counters", {
    setup: { seats: [{ hand: ["Test Impending"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Impending", via: "impending" }, { resolve: true }, { passTo: { seat: 0, step: "end" } }, { resolve: true }, { check: [{ counters: "Test Impending", kind: "time", is: 1 }, { chars: "Test Impending", notTypes: ["Creature"] }] }, { passTo: { seat: 1, step: "upkeep" } }, { passTo: { seat: 0, step: "end" } }, { resolve: true }],
    expect: [{ counters: "Test Impending", kind: "time", is: 0 }, { chars: "Test Impending", types: ["Enchantment", "Creature"] }],
  });
  run("escape given by a static rule: mana cost plus exiling two other cards", {
    setup: { seats: [{ battlefield: ["Test Breach", "Island"], graveyard: ["Quick Thought", "Plains", "Plains", "Hill Giant"] }, {}] },
    do: [{ cast: "Quick Thought", via: "escape" }, { choose: ["Plains", "Plains"] }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Plains"], count: 2 }, { zone: "graveyard", seat: 0, has: ["Quick Thought", "Hill Giant"] }],
  });
  run("escape given by a static rule needs enough other cards", {
    setup: { seats: [{ battlefield: ["Test Breach", "Island"], graveyard: ["Quick Thought", "Plains"] }, {}] },
    expect: [{ legal: { kind: "cast", card: "Quick Thought" }, is: false }],
  });
});

it("the schema checks the new blocks and fields", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: BAD_ID }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
  expect(bad([act({ energy: 0 }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([spell([{ search: { select: { kind: "card" }, group: { share: "colour" } } }])]).ok).toBe(false);
  expect(bad([trig({ event: "draw", extraTurn: 1 }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { grantEscape: { exile: "three" } } })]).ok).toBe(false);
  expect(bad([spell([], { modes: { count: 1, notChosen: true, options: [{ text: "a", effect: [{ draw: 1 }] }, { text: "b", effect: [{ draw: 1 }] }] } })]).ok).toBe(false);
});
