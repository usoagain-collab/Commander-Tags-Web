// Engine 0.16.0 blocks. Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });

const TEST_CARDS: CardDef[] = [
  // 608.2c repeat: a number of times, while, until
  scripted("Test Hailstorm", "Sorcery", "{X}{W}", [spell([{ repeat: { times: { x: true }, do: [{ gainLife: 1 }] } }])]),
  scripted("Test Again", "Sorcery", "{U}", [spell([{ repeat: { do: [{ draw: 1 }, { may: { prompt: "Again?", do: [], as: "again" } }], while: "$again" } }])]),
  scripted("Test Dig Land", "Sorcery", "{G}", [spell([{ repeat: { do: [{ exile: { objects: { topOf: { library: "you" } }, as: "e" } }], until: { or: [{ not: "$e" }, { exists: { is: "$e", type: "land" } }] } } }])]),
  // 702.174 gift a card
  scripted("Test Gift", "Sorcery", "{W}", [kw("gift", { gift: "card" }), spell([{ gainLife: 1 }, { if: { castWith: "gift" }, then: [{ gainLife: 4 }] }])]),
  // 702.175 offspring
  scripted("Test Parent", "Creature — Mouse", "{1}", [kw("offspring", { cost: "{1}" })], "3/3"),
  // 601.2b a choice of additional costs; an option it can't pay isn't offered
  scripted("Test Either", "Sorcery", "{B}", [{ kind: "cost", choice: [{ payLife: 3 }, { discard: { select: { kind: "card" } } }] }, spell([{ draw: 2 }])]),
  scripted("Test Life Or Mana", "Sorcery", "{R}", [{ kind: "cost", choice: [{ payLife: 5 }, "{2}"] }, spell([{ gainLife: 1 }])]),
  // 702.66 delve
  scripted("Test Delver", "Sorcery", "{4}{U}", [kw("delve"), spell([{ draw: 1 }])]),
  // 118.12 unless with a choice of costs
  scripted("Test Toll", "Sorcery", "{B}", [spell([{ unless: { player: "$p", payOptions: [{ sacrifice: { select: { kind: "permanent", not: { type: "land" } } } }, { discard: { select: { kind: "card" } } }], then: [{ loseLife: { amount: 3, player: "$p" } }] } }], { targets: [{ id: "p", select: { kind: "player" } }] })]),
  // 111.10 built-in tokens
  scripted("Test Picnic", "Sorcery", "{G}", [spell([{ createToken: { token: "Food" } }, { createToken: { token: "Clue" } }])]),
  // 614.1a token replacements: add tokens of another kind, swap the kind
  scripted("Test Snack Maker", "Enchantment", "{1}", [{ kind: "replacement", replaces: { event: "createTokens", player: "you", token: { subtype: "Clue" } }, with: [{ addTokens: { token: "Food" } }] }]),
  scripted("Test Swapper", "Enchantment", "{1}", [{ kind: "replacement", replaces: { event: "createTokens", player: "you", token: { subtype: "Food" } }, with: [{ swapToken: { token: "Treasure" } }] }]),
  // 106.7 mana of a color an opponent's land could produce; colors among your permanents
  scripted("Test Stone", "Artifact", "{2}", [{ kind: "mana", cost: "tap", add: { landsCouldMake: "opponents" } }]),
  scripted("Test Prism", "Artifact", "{2}", [{ kind: "mana", cost: "tap", add: { colorsAmong: { select: { kind: "permanent", controller: "you" } } } }]),
  // 700.2: "choose one that hasn't been chosen this turn"
  scripted("Test Greeter", "Creature — Elf", "{G}", [trig({ event: "enters", object: { type: "creature", controller: "you", other: true } }, [], { modes: { count: 1, notThisTurn: true, options: [{ text: "two life", effect: [{ gainLife: 2 }] }, { text: "one life", effect: [{ gainLife: 1 }] }] } })], "1/1"),
  // once each turn
  scripted("Test Once", "Creature — Elf", "{G}", [trig({ event: "enters", object: { type: "creature", controller: "you", other: true } }, [{ may: { prompt: "Gain 3?", onceEachTurn: true, do: [{ gainLife: 3 }] } }])], "1/1"),
  // discard triggers that filter the discarded card
  scripted("Test Collector", "Creature — Rat", "{B}", [trig({ event: "discard", player: "opponent", object: { type: "creature" } }, [{ gainLife: 5 }])], "1/1"),
  scripted("Test Windfall", "Sorcery", "{U}", [spell([{ discard: { player: "$p", all: true } }], { targets: [{ id: "p", select: { kind: "player" } }] })]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.KILL, TC.QUICK_SPELL, TC.SLOW_SPELL, TC.COLOSSUS];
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

it("the schema refuses a repeat with no limit, an unknown token filter field and notThisTurn on a spell", () => {
  const bad = (abilities: unknown[]) => validateScript({ schema: "dg-card/1", oracleId: BAD_ID, name: "Bad", faces: [{ abilities }] } as never, { name: "Bad", faces: 1 });
  expect(bad([spell([{ repeat: { do: [{ draw: 1 }] } }])]).ok).toBe(false);
  expect(bad([{ kind: "replacement", replaces: { event: "createTokens", player: "you", token: { color: "red" } }, with: [{ addTokens: { token: "Food" } }] }]).ok).toBe(false);
  expect(bad([spell([], { modes: { count: 1, notThisTurn: true, options: [{ text: "a", effect: [{ draw: 1 }] }, { text: "b", effect: [{ draw: 1 }] }] } })]).ok).toBe(false);
  expect(bad([spell([{ repeat: { times: 2, do: [{ draw: 1 }] } }])]).ok).toBe(true);
});

describe("608.2c: repeat", () => {
  run("a number of times: X = 3 gains 3 life", {
    setup: { seats: [{ hand: ["Test Hailstorm"], battlefield: ["Plains", "Plains", "Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Hailstorm" }, { x: 3 }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("while: draws until the may is declined", {
    setup: { seats: [{ hand: ["Test Again"], battlefield: ["Island"] }, {}] },
    do: [{ cast: "Test Again" }, { resolve: true }, { yes: true }, { yes: true }, { yes: false }],
    expect: [{ handSize: 3 }],
  });
  run("until: exiles from the top until a land", {
    setup: { seats: [{ hand: ["Test Dig Land"], battlefield: ["Forest"], library: ["Grizzly Bears", "Hill Giant", "Forest", "Savannah Lions"] }, {}] },
    do: [{ cast: "Test Dig Land" }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Grizzly Bears", "Hill Giant", "Forest"], count: 3 }, { librarySize: 1 }],
  });
});

describe("702.174 gift and 702.175 offspring", () => {
  run("gift promised: the opponent draws and the gift branch runs", {
    setup: { seats: [{ hand: ["Test Gift"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Gift" }, { yes: true }, { resolve: true }],
    expect: [{ life: [45, 40] }, { handSize: 1, seat: 1 }],
  });
  run("no gift: only the plain effect", {
    setup: { seats: [{ hand: ["Test Gift"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Gift" }, { yes: false }, { resolve: true }],
    expect: [{ life: [41, 40] }, { handSize: 0, seat: 1 }],
  });
  run("offspring paid: a 1/1 token copy enters", {
    setup: { seats: [{ hand: ["Test Parent"], battlefield: ["Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Parent" }, { yes: true }, { resolve: true }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Parent"], count: 4 }, { event: "tokenCreated", times: 1 }],
  });
});

describe("601.2b: a choice of additional costs", () => {
  run("paying 3 life", {
    setup: { seats: [{ hand: ["Test Either", "Grizzly Bears"], battlefield: ["Swamp"] }, {}] },
    do: [{ cast: "Test Either" }, { modes: [0] }, { resolve: true }],
    expect: [{ life: [37, 40] }, { handSize: 3 }],
  });
  run("discarding a card instead", {
    setup: { seats: [{ hand: ["Test Either", "Grizzly Bears"], battlefield: ["Swamp"] }, {}] },
    do: [{ cast: "Test Either" }, { modes: [1] }, { choose: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ life: [40, 40] }, { handSize: 2 }, { zone: "graveyard", seat: 0, has: ["Grizzly Bears", "Test Either"] }],
  });
  run("an option whose mana can't be paid isn't offered: only the life payment is left", {
    setup: { seats: [{ hand: ["Test Life Or Mana"], battlefield: ["Mountain"] }, {}] },
    do: [{ cast: "Test Life Or Mana" }, { resolve: true }],
    expect: [{ life: [36, 40] }],
  });
});

describe("702.66 delve", () => {
  run("graveyard cards pay the generic part", {
    setup: { seats: [{ hand: ["Test Delver"], battlefield: ["Island"], graveyard: ["Grizzly Bears", "Hill Giant", "Forest", "Mountain"] }, {}] },
    do: [{ cast: "Test Delver" }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Grizzly Bears", "Hill Giant", "Forest", "Mountain"] }, { handSize: 1 }],
  });
});

describe("118.12: unless with a choice of costs", () => {
  run("a player with nothing to give loses 3 life", {
    setup: { seats: [{ hand: ["Test Toll"], battlefield: ["Swamp"] }, { battlefield: ["Forest"] }] },
    do: [{ cast: "Test Toll" }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ life: [40, 37] }],
  });
  run("the player may discard instead", {
    setup: { seats: [{ hand: ["Test Toll"], battlefield: ["Swamp"] }, { hand: ["Hill Giant"], battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Toll" }, { targets: ["player:1"] }, { resolve: true }, { modes: [1], seat: 1 }],
    expect: [{ life: [40, 40] }, { zone: "graveyard", seat: 1, has: ["Hill Giant"] }],
  });
});

describe("tokens: built-in kinds and token replacements", () => {
  run("Food and Clue tokens", {
    setup: { seats: [{ hand: ["Test Picnic"], battlefield: ["Forest"] }, {}] },
    do: [{ cast: "Test Picnic" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Food", "Clue"] }],
  });
  run("addTokens: a Clue brings a Food with it", {
    setup: { seats: [{ hand: ["Test Picnic"], battlefield: ["Forest", "Test Snack Maker"] }, {}] },
    do: [{ cast: "Test Picnic" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Food", "Clue"], count: 5 }],
  });
  run("swapToken: a Food becomes a Treasure; the Clue is left alone", {
    setup: { seats: [{ hand: ["Test Picnic"], battlefield: ["Forest", "Test Swapper"] }, {}] },
    do: [{ cast: "Test Picnic" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Treasure", "Clue"], lacks: ["Food"] }],
  });
});

describe("mana of colors lands could make or among permanents", () => {
  run("106.7: a color an opponent's land could produce", {
    setup: { seats: [{ battlefield: ["Test Stone"] }, { battlefield: ["Mountain"] }] },
    do: [{ mana: "Test Stone", ability: 0, color: "R" }],
    expect: [{ pool: { R: 1 } }],
  });
  run("a color no opponent's land makes is refused", {
    setup: { seats: [{ battlefield: ["Test Stone", "Island"] }, { battlefield: ["Mountain"] }] },
    do: [{ refused: { mana: "Test Stone", ability: 0, color: "U" } }],
    expect: [],
  });
  run("colorsAmong: a color among your permanents", {
    setup: { seats: [{ battlefield: ["Test Prism", "Grizzly Bears"] }, {}] },
    do: [{ refused: { mana: "Test Prism", ability: 0, color: "W" } }, { mana: "Test Prism", ability: 0, color: "G" }],
    expect: [{ pool: { G: 1 } }],
  });
});

describe("turn limits on choices", () => {
  run("700.2: a mode chosen this turn can't be chosen again", {
    setup: { seats: [{ hand: ["Grizzly Bears", "Savannah Lions"], battlefield: ["Test Greeter", "Forest", "Forest", "Plains"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }, { modes: [0] }, { resolve: true }, { cast: "Savannah Lions" }, { resolve: true }, { refused: { modes: [0] } }, { modes: [1] }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("once each turn: the second trigger skips the may", {
    setup: { seats: [{ hand: ["Grizzly Bears", "Savannah Lions"], battlefield: ["Test Once", "Forest", "Forest", "Plains"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }, { resolve: true }, { yes: true }, { cast: "Savannah Lions" }, { resolve: true }, { resolve: true }],
    expect: [{ life: [43, 40] }, { stack: 0 }],
  });
});

describe("discard triggers that filter the card", () => {
  run("only the discarded creature card triggers it", {
    setup: { seats: [{ hand: ["Test Windfall"], battlefield: ["Island", "Test Collector"] }, { hand: ["Grizzly Bears", "Forest"] }] },
    do: [{ cast: "Test Windfall" }, { targets: ["player:1"] }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [45, 40] }, { stack: 0 }],
  });
});

