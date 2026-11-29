// Engine 0.9.0 blocks: mana amounts from a count (106.1b), commander selectors and color identity (903.3, 903.4),
// static abilities with a condition (604, 611.3a), proliferate (701.34), searching another player's library and
// "whenever a player searches" (701.23), extra land drops (305.2a), each player sacrificing at once (701.21a),
// "choose a color" as it enters with the chosen color in effects (607.2d), triggers once each turn (603.2h) and
// tapped-for-mana triggers (106.12a, 605.4a). Each test uses small test cards, so it checks the block itself.

import { describe, expect, it } from "vitest";
import { colorIdentity } from "./lang/eval";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";

const ENTERS_CHOOSE_COLOR = { kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: [{ choose: { color: true, except: "G", as: "c" } }] };
const LANDS = { count: { type: "land", controller: "you" } };

const TEST_CARDS: CardDef[] = [
  // mana amount from a count
  scripted("Choir Druid", "Creature — Elf", "{G}", [{ kind: "mana", cost: "tap", add: { oneOf: ["G"], amount: { count: { type: "creature", controller: "you" } } } }], "1/1"),
  // commander colors and the commander selector
  scripted("Banner Rock", "Artifact", "{2}", [{ kind: "mana", cost: "tap", add: { commanderColors: true } }]),
  scripted("Captain's Mantle", "Artifact", "{2}", [{ kind: "static", effects: [{ continuous: { affects: { type: "creature", commander: true, controller: "you" }, do: { modifyPT: [2, 2] } } }] }]),
  // conditional static ability
  scripted("Lofty Giant", "Creature — Giant", "{2}{R}", [{ kind: "static", if: { compare: [LANDS, ">=", 3] }, effects: [{ continuous: { affects: "self", do: { modifyPT: [3, 3] } } }] }], "1/1"),
  // proliferate
  scripted("Spread Thin", "Sorcery", "{U}", [{ kind: "spell", effect: [{ proliferate: {} }] }]),
  // another player searches, and "whenever an opponent searches"
  scripted("Offer Land", "Instant", "{W}", [
    { kind: "spell", targets: [{ id: "t", select: { kind: "player", player: "opponent" } }], effect: [{ may: { player: "$t", do: [{ search: { player: "$t", select: { type: "land", supertype: "basic" }, as: "f" } }, { move: { objects: "$f", to: "hand" } }] } }] },
  ]),
  scripted("Peek Their Deck", "Sorcery", "{U}", [
    { kind: "spell", targets: [{ id: "t", select: { kind: "player", player: "opponent" } }], effect: [{ search: { player: "$t", searcher: "you", select: { type: "creature" }, as: "f" } }, { exile: { objects: "$f" } }] },
  ]),
  scripted("Library Watcher", "Creature — Human", "{W}", [{ kind: "triggered", when: { event: "searched", player: "opponent" }, effect: [{ draw: 1 }] }], "1/1"),
  // extra land drops
  scripted("Wide Fields", "Enchantment", "{G}", [{ kind: "static", effects: [{ ruleEffect: { additionalLands: 1 } }] }]),
  scripted("Grow Today", "Sorcery", "{G}", [{ kind: "spell", effect: [{ ruleEffect: { additionalLands: 2, duration: "endOfTurn" } }] }]),
  // each player sacrifices at once
  scripted("Grim Tithe", "Sorcery", "{B}", [
    { kind: "spell", effect: [{ sacrifice: { players: "each", select: { type: "creature" }, none: "empty" } }, { forEach: { player: "$empty", as: "p", do: [{ loseLife: { amount: 3, player: "$p" } }] } }] },
  ]),
  scripted("Grave Witness", "Creature — Spirit", "{B}", [{ kind: "triggered", when: { event: "dies", object: { type: "creature", other: true }, as: { count: "n" } }, effect: [{ gainLife: "$n" }] }], "1/1"),
  // color chosen as it enters, and the chosen color
  scripted("Prism Lantern", "Artifact", "{2}", [
    ENTERS_CHOOSE_COLOR,
    { kind: "mana", cost: "tap", add: { oneOf: ["G", "chosen"] } },
    { kind: "static", effects: [{ continuous: { affects: { type: "creature", controller: "you", chosenColor: true }, do: { modifyPT: [1, 0] } } }] },
  ]),
  scripted("Ward Prayer", "Instant", "{W}", [
    { kind: "spell", targets: [{ id: "t", select: { type: "creature", controller: "you" } }], effect: [{ choose: { color: true, as: "c" } }, { continuous: { affects: "$t", do: { gainAbility: [{ keyword: "protection", from: "$c" }] }, duration: "endOfTurn" } }] },
  ]),
  // once each turn
  scripted("Tidy Scholar", "Creature — Human", "{U}", [{ kind: "triggered", when: { event: "enters", object: { type: "creature", controller: "you", other: true } }, limit: "oncePerTurn", effect: [{ draw: 1 }] }], "1/1"),
  // tapped for mana
  scripted("Lush Growth", "Enchantment — Aura", "{G}", [
    { kind: "keyword", keyword: "enchant", select: { type: "land" } },
    { kind: "triggered", when: { event: "tapForMana", object: { is: { attachedTo: "self" } }, as: { object: "land" } }, effect: [{ addMana: { mana: "{G}", player: { controllerOf: "$land" } } }] },
  ]),
  scripted("Hollow Idol", "Artifact", "{3}", [{ kind: "triggered", when: { event: "tapForMana", object: { kind: "permanent", controller: "you" }, mana: "C" }, effect: [{ addMana: "{C}" }] }]),
  scripted("Plain Stone", "Artifact", "{2}", [{ kind: "mana", cost: "tap", add: "{C}" }]),
  // unless a player sacrifices a land
  scripted("Hungry Toad", "Creature — Frog", "{B}", [
    { kind: "triggered", when: { event: "beginStep", step: "upkeep", turnOf: "you" }, effect: [{ unless: { player: "you", pay: [{ sacrifice: { select: { type: "land" } } }], then: [{ sacrifice: { object: "self" } }] } }] },
  ], "4/4"),
  // choose from among cards with a quality
  scripted("Dig for Beasts", "Sorcery", "{G}", [
    { kind: "spell", effect: [{ look: { top: 3, as: "seen" } }, { choose: { from: "$seen", select: { type: "creature" }, min: 0, max: 1, as: "kept" } }, { move: { objects: "$kept", to: "hand" } }] },
  ]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.RAVAGER, TC.QUICK_SPELL];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

const check = (abilities: Record<string, unknown>[]) => {
  const c = scripted("Probe", "Artifact", "{1}", abilities);
  const v = validateScript({ ...(c.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: "Probe", faces: 1 });
  return v.ok ? "" : formatErrors(v.errors);
};

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema check refuses misused 0.9.0 fields", () => {
  expect(check([{ kind: "static", effects: [{ ruleEffect: { additionalLands: 0 } }] }])).toMatch(/additionalLands/);
  expect(check([{ kind: "triggered", when: { event: "cast" }, limit: "twicePerTurn", effect: [{ draw: 1 }] }])).toMatch(/oncePerTurn/);
  expect(check([{ kind: "triggered", when: { event: "cast", mana: "C" }, effect: [{ draw: 1 }] }])).toMatch(/tapForMana/);
  expect(check([{ kind: "mana", cost: "tap", add: { oneOf: ["purple"] } }])).toMatch(/oneOf/);
});

describe("903.4: color identity", () => {
  it("counts mana symbols in costs and rules text, not reminder text", () => {
    expect(colorIdentity(TC.RAVAGER)).toEqual(["G"]);
    const hybrid = scripted("Odd Mage", "Creature — Human", "{1}{W/U}", [], "1/1");
    expect(colorIdentity(hybrid)).toEqual(["W", "U"]);
  });
});

describe("106.1b: a mana ability whose amount is a count", () => {
  run("adds {G} for each creature you control", {
    setup: { seats: [{ battlefield: ["Choir Druid", "Grizzly Bears", "Savannah Lions"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ mana: "Choir Druid" }],
    expect: [{ pool: { G: 3 } }, { tapped: "Choir Druid" }],
  });
});

describe("903.3, 903.4: commander selectors and the commander's colors", () => {
  run("a rock taps for a color of your commander's identity", {
    setup: { seats: [{ battlefield: ["Banner Rock"], command: ["Ravager of the Wilds"] }, {}] },
    do: [{ mana: "Banner Rock" }],
    expect: [{ pool: { G: 1 } }],
  });
  run("903.4f: with no commander it can't add mana", {
    setup: { seats: [{ battlefield: ["Banner Rock"] }, {}] },
    do: [{ refused: { mana: "Banner Rock" } }],
    expect: [{ noEvent: "manaAdded" }],
  });
  run("only your commander gets +2/+2", {
    setup: { seats: [{ battlefield: ["Captain's Mantle", { card: "Ravager of the Wilds", commander: true }, "Grizzly Bears"] }, {}] },
    do: [],
    expect: [{ chars: "Ravager of the Wilds", power: 9, toughness: 9 }, { chars: "Grizzly Bears", power: 2, toughness: 2 }],
  });
});

describe("604, 611.3a: a static ability with a condition", () => {
  run("off with two lands", { setup: { seats: [{ battlefield: ["Lofty Giant", "Mountain", "Mountain"] }, {}] }, do: [], expect: [{ chars: "Lofty Giant", power: 1, toughness: 1 }] });
  run("on once the third land arrives", {
    setup: { seats: [{ battlefield: ["Lofty Giant", "Mountain", "Mountain"], hand: ["Mountain"] }, {}] },
    do: [{ play: "Mountain" }],
    expect: [{ chars: "Lofty Giant", power: 4, toughness: 4 }],
  });
});

describe("701.34: proliferate", () => {
  run("the chosen permanents get one more of each kind; the rest don't", {
    setup: { seats: [{ hand: ["Spread Thin"], battlefield: ["Island", { card: "Grizzly Bears", counters: { "+1/+1": 1 } }] }, { battlefield: [{ card: "Hill Giant", counters: { "+1/+1": 1 } }] }] },
    do: [{ cast: "Spread Thin" }, { resolve: true }, { check: [{ choices: ["Grizzly Bears", "Hill Giant"] }] }, { choose: ["Grizzly Bears"] }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 2 }, { counters: "Hill Giant", kind: "+1/+1", is: 1 }],
  });
});

describe("701.23: searching, by the library's owner or someone else", () => {
  run("the target opponent searches their own library and decides", {
    setup: { seats: [{ hand: ["Offer Land"], battlefield: ["Plains"] }, { library: ["Grizzly Bears", "Forest"] }] },
    do: [{ cast: "Offer Land" }, { targets: ["player:1"] }, { resolve: true }, { check: [{ decision: "yesNo", seat: 1 }] }, { yes: true }, { check: [{ decision: "chooseObjects", seat: 1 }] }, { choose: ["Forest"] }],
    expect: [{ zone: "hand", seat: 1, has: ["Forest"] }],
  });
  run("searcher: you search the opponent's library", {
    setup: { seats: [{ hand: ["Peek Their Deck"], battlefield: ["Island"] }, { library: ["Grizzly Bears", "Forest"] }] },
    do: [{ cast: "Peek Their Deck" }, { targets: ["player:1"] }, { resolve: true }, { check: [{ decision: "chooseObjects", seat: 0 }] }, { choose: ["Grizzly Bears"] }],
    expect: [{ zone: "exile", has: ["Grizzly Bears"] }, { librarySize: 1, seat: 1 }],
  });
  run('"whenever an opponent searches": the opponent searching triggers it', {
    setup: { seats: [{ hand: ["Offer Land"], battlefield: ["Plains", "Library Watcher"] }, { library: ["Forest"] }] },
    do: [{ cast: "Offer Land" }, { targets: ["player:1"] }, { resolve: true }, { yes: true }, { choose: ["Forest"] }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ handSize: 1, seat: 0 }],
  });
});

describe("305.2a: additional land drops", () => {
  run("one more land each of your turns, not a third", {
    setup: { seats: [{ hand: ["Forest", "Island", "Swamp"], battlefield: ["Wide Fields"] }, {}] },
    do: [{ play: "Forest" }, { play: "Island" }, { refused: { play: "Swamp" } }],
    expect: [{ zone: "hand", seat: 0, has: ["Swamp"] }],
  });
  run("a spell's extra drops last until end of turn", {
    setup: { seats: [{ hand: ["Grow Today", "Forest", "Island", "Swamp", "Plains"], battlefield: ["Forest"] }, { hand: ["Mountain", "Mountain"] }] },
    do: [{ cast: "Grow Today" }, { resolve: true }, { play: "Forest" }, { play: "Island" }, { play: "Swamp" }, { refused: { play: "Plains" } }, { passTo: { seat: 1, step: "main1" } }, { play: "Mountain" }, { refused: { play: "Mountain" } }],
    expect: [{ zone: "hand", seat: 0, has: ["Plains"] }],
  });
});

describe("701.21a: each player sacrifices at once", () => {
  run("each player picks; they leave together, so one dies trigger sees both", {
    setup: { seats: [{ hand: ["Grim Tithe"], battlefield: ["Swamp", "Grizzly Bears", "Savannah Lions", "Grave Witness"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Grim Tithe" }, { resolve: true }, { check: [{ decision: "chooseObjects", purpose: "sacrifice", seat: 0 }] }, { choose: ["Savannah Lions"] }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Savannah Lions"] }, { zone: "graveyard", seat: 1, has: ["Hill Giant"] }, { life: [42, 40] }],
  });
  run("none: a player with nothing to sacrifice is bound for later steps", {
    setup: { seats: [{ hand: ["Grim Tithe"], battlefield: ["Swamp", "Grizzly Bears"] }, { battlefield: ["Forest"] }] },
    do: [{ cast: "Grim Tithe" }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Grizzly Bears"] }, { life: [40, 37] }],
  });
});

describe("607.2d: a color chosen as it enters, and the chosen color", () => {
  run("except: green can't be chosen; the chosen color taps for mana and pumps your creatures of it", {
    setup: { seats: [{ hand: ["Prism Lantern"], battlefield: ["Plains", "Plains", "Savannah Lions", "Grizzly Bears"] }, { battlefield: ["Savannah Lions"] }] },
    do: [{ cast: "Prism Lantern" }, { resolve: true }, { check: [{ decision: "chooseColor" }] }, { refused: { color: "G" } }, { color: "W" }, { mana: "Prism Lantern", color: "W" }],
    expect: [{ pool: { W: 1 } }, { chars: "Savannah Lions@0", power: 3 }, { chars: "Grizzly Bears", power: 2 }, { chars: "Savannah Lions@1", power: 2 }],
  });
  run("protection from the chosen color", {
    setup: { seats: [{ hand: ["Ward Prayer"], battlefield: ["Plains", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Ward Prayer" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { color: "R" }],
    expect: [{ keywords: "Grizzly Bears", has: ["protection"] }],
  });
});

describe("603.2h: triggers only once each turn", () => {
  run("the second creature that turn draws nothing; next turn it works again", {
    setup: { seats: [{ hand: ["Savannah Lions", "Savannah Lions"], battlefield: ["Tidy Scholar", "Plains", "Plains"] }, {}] },
    do: [{ cast: "Savannah Lions" }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }, { cast: "Savannah Lions" }, { resolve: true }, { check: [{ stack: 0 }] }],
    expect: [{ handSize: 1 }],
  });
});

describe("106.12a, 605.4a: tapped-for-mana triggers", () => {
  run("the enchanted land's controller gets an extra {G}, at once", {
    setup: { seats: [{ battlefield: [{ card: "Lush Growth", attachedTo: "Island" }] }, { battlefield: ["Island"] }] },
    do: [{ pass: true }, { mana: "Island", seat: 1 }],
    expect: [{ pool: { U: 1, G: 1 }, seat: 1 }, { stack: 0 }],
  });
  run("mana: \"C\" matches only a tap that made {C}", {
    setup: { seats: [{ battlefield: ["Hollow Idol", "Plain Stone", "Island"] }, {}] },
    do: [{ mana: "Plain Stone" }, { mana: "Island" }],
    expect: [{ pool: { C: 2, U: 1 } }],
  });
});

describe("118.12: unless a player sacrifices a permanent", () => {
  run("with two lands the player picks which to sacrifice", {
    setup: { seats: [{ battlefield: ["Hungry Toad", "Forest", "Swamp"] }, {}], active: 1 },
    do: [{ passTo: { seat: 0, step: "upkeep" } }, { resolve: true }, { pay: "auto" }, { check: [{ choices: ["Forest", "Swamp"] }] }, { choose: ["Forest"] }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Hungry Toad", "Swamp"] }],
  });
  run("118.3: with no land there is nothing to ask, so the Toad goes", {
    setup: { seats: [{ battlefield: ["Hungry Toad"] }, {}], active: 1 },
    do: [{ passTo: { seat: 0, step: "upkeep" } }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Hungry Toad"] }],
  });
});

describe('608.2c: choose "from among them" with a quality', () => {
  run("only the creature cards among the looked-at cards are offered", {
    setup: { seats: [{ hand: ["Dig for Beasts"], battlefield: ["Forest"], library: ["Island", "Grizzly Bears", "Forest"] }, {}] },
    do: [{ cast: "Dig for Beasts" }, { resolve: true }, { check: [{ choices: ["Grizzly Bears"], notChoices: ["Island", "Forest"] }] }, { choose: ["Grizzly Bears"] }],
    expect: [{ zone: "hand", seat: 0, has: ["Grizzly Bears"] }],
  });
});
