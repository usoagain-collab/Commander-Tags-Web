// Engine 0.33.0: the engine round after cards 2001-3000. Rule fixes found by the batches (damage triggers once per
// recipient, changeling in every zone, returning Auras choose a host (303.4f), tokens that left can't come back
// (111.8), a forced divide, zone-change owner on replacements, resolvesWithoutTargets, "sacrifice up to N", "until
// end of combat", a bare addMana, discard costs on mana abilities, {2/B}, X while choosing an enters trigger's
// targets, keyword parameters in selectors, "when you next ... this turn", simultaneous "would die" replacements,
// activated abilities in the command zone) and the shared pieces (lang/pieces.ts).

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { expandPieces, matchPiece, PIECES } from "./lang/pieces";
import { validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, GameState } from "./types";
import type { Json, JsonObject } from "./lang/script-types";

const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effects: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "static", effects, ...extra });
const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const creatureTarget = { id: "t", select: { type: "creature" } };

const TEST_CARDS: CardDef[] = [
  // 120.2, 510.2: "Whenever this creature is dealt damage, you gain 1 life."
  scripted("Test Sponge", "Creature — Ooze", "{0}", [trig({ event: "damage", to: "self" }, [{ gainLife: 1 }])], "5/5"),
  // "Whenever a source deals damage to this creature, you gain 1 life." (per source)
  scripted("Test Mirror Sponge", "Creature — Ooze", "{0}", [trig({ event: "damage", to: "self", source: { type: "creature" } }, [{ gainLife: 1 }])], "5/5"),
  // 303.4f
  scripted("Test Halo", "Enchantment — Aura", "{1}", [kw("enchant", { select: { type: "creature" } }), stat([{ continuous: { affects: { attachedTo: "self" }, do: { modifyPT: [1, 1] } } }])]),
  scripted("Test Revival", "Sorcery", "{0}", [spell([{ returnToBattlefield: { objects: { select: { kind: "card", zone: "graveyard", owner: "you", type: "enchantment" } } } }])]),
  scripted("Test Search Aura", "Sorcery", "{0}", [spell([{ move: { objects: { select: { kind: "card", zone: "graveyard", owner: "you", subtype: "Aura" } }, to: "battlefield" } }])]),
  // 604.3, 702.73a
  TC.creature("Test Mimic", "{3}", "2/2", ["changeling"], "Creature — Shapeshifter"),
  scripted("Test Anthem", "Enchantment", "{0}", [stat([{ continuous: { affects: { type: "creature", controller: "you" }, do: { modifyPT: [1, 1] } } }])]),
  scripted("Test Elf Count", "Sorcery", "{0}", [spell([{ draw: { amount: { count: { kind: "card", zone: "graveyard", owner: "you", subtype: "Elf" } } } }])]),
  // 111.8
  scripted("Test Flicker", "Instant", "{0}", [spell([{ exile: { objects: "$t", as: "ex" } }, { returnToBattlefield: { objects: "$ex" } }], { targets: [creatureTarget] })]),
  // 601.2d
  scripted("Test Split Bolt", "Instant", "{0}", [spell([{ dealDamage: { amount: 2, to: "$t", divided: true } }], { targets: [{ id: "t", select: { type: "creature" }, count: { min: 1, max: 2 }, divide: 2 }] })]),
  // count with attachedTo beside selector fields
  scripted("Test Aura Count", "Sorcery", "{0}", [spell([{ draw: { amount: { count: { attachedTo: "$t", subtype: "Aura" } } } }], { targets: [creatureTarget] })]),
  // zoneChange owner on a replacement
  scripted("Test Leyline", "Enchantment", "{0}", [{ kind: "replacement", replaces: { event: "zoneChange", to: "graveyard", owner: "opponent" }, with: [{ moveTo: "exile" }] }]),
  scripted("Test Wrath", "Sorcery", "{0}", [spell([{ destroy: { select: { type: "creature" } } }])]),
  // resolvesWithoutTargets
  scripted("Test Stubborn", "Instant", "{0}", [spell([{ destroy: "$t" }, { gainLife: 3 }], { targets: [creatureTarget], resolvesWithoutTargets: true })]),
  scripted("Test Kill", "Instant", "{0}", [spell([{ destroy: "$t" }], { targets: [creatureTarget] })]),
  // sacrifice up to N
  scripted("Test Offering", "Sorcery", "{0}", [spell([{ sacrifice: { select: { type: "creature" }, count: { min: 0, max: 2 }, as: "gone" } }, { gainLife: { amount: { count: "$gone" } } }])]),
  // until end of combat
  scripted("Test War Cry", "Instant", "{0}", [spell([{ continuous: { affects: "$t", do: { modifyPT: [3, 0] }, duration: "endOfCombat" } }], { targets: [creatureTarget] })]),
  // bare addMana
  scripted("Test Prism", "Instant", "{0}", [spell([{ addMana: { oneOf: ["R", "G"] } }])]),
  // discard as a mana ability's cost
  scripted("Test Familiar", "Creature — Imp", "{0}", [{ kind: "mana", cost: [{ discard: { select: { kind: "card" } } }], add: "{B}" }], "1/1"),
  // {2/B}
  scripted("Test Hybrid", "Sorcery", "{2/B}{2/B}", [spell([{ draw: 1 }])]),
  // X while choosing an enters trigger's targets
  scripted("Test X Hydra", "Creature — Hydra", "{X}", [trig({ event: "enters", object: "self" }, [{ dealDamage: { amount: 1, to: "$t" } }], { targets: [{ id: "t", select: { type: "creature", manaValue: { "<=": { x: true } }, other: true } }] })], "1/1"),
  // keyword parameters in selectors
  TC.creature("Test Islandwalker", "{0}", "1/1", [{ keyword: "landwalk", of: { subtype: "Island" } }]),
  TC.creature("Test Swampwalker", "{0}", "1/1", [{ keyword: "landwalk", of: { subtype: "Swamp" } }]),
  scripted("Test Walk Hunt", "Sorcery", "{0}", [spell([{ destroy: { select: { type: "creature", with: { keyword: "landwalk", of: { subtype: "Island" } } } } }])]),
  // "when you next cast an instant or sorcery spell this turn, draw a card"
  scripted("Test Prepare", "Instant", "{0}", [spell([{ delayed: { when: { event: "cast", by: "you", object: { type: ["instant", "sorcery"] } }, effect: [{ draw: 1 }], thisTurn: true, once: true } }])]),
  // a would-die replacement whose source dies at the same time
  scripted("Test Liesa", "Creature — Angel", "{0}", [{ kind: "replacement", replaces: { event: "dies", object: { type: "creature", other: true } }, with: [{ moveTo: "exile" }] }], "1/1"),
  // activated ability in the command zone
  scripted("Test Derevi", "Legendary Creature — Bird", "{0}", [{ kind: "activated", zone: "command", cost: "{2}", effect: [{ move: { objects: "self", to: "battlefield" } }] }], "2/3"),
  // engine 0.33.0 new blocks
  scripted("Test Erebos", "Enchantment", "{0}", [stat([{ ruleEffect: { cantGainLife: "opponents" } }])]),
  scripted("Test Everybody Lives", "Instant", "{0}", [spell([{ ruleEffect: { cantLoseLife: "each", duration: "endOfTurn" } }])]),
  scripted("Test Heal", "Instant", "{0}", [spell([{ gainLife: { amount: 3, players: "each" } }])]),
  scripted("Test Drain", "Instant", "{0}", [spell([{ loseLife: { amount: 3, players: "each" } }])]),
  scripted("Test Lynx", "Creature — Cat", "{0}", [stat([{ ruleEffect: { damageCantBePrevented: true } }])], "5/4"),
  scripted("Test Fog", "Instant", "{0}", [spell([{ addReplacement: { replaces: { event: "damage" }, with: { prevent: "all" }, duration: "endOfTurn" } }])]),
  scripted("Test Shock", "Instant", "{0}", [spell([{ dealDamage: { amount: 2, to: "$t" } }], { targets: [creatureTarget] })]),
  scripted("Test Ninja", "Creature — Human Ninja", "{3}{U}", [kw("ninjutsu", { cost: "{U}" })], "3/2"),
  scripted("Test Commander Ninja", "Legendary Creature — Human Ninja", "{3}{U}", [kw("ninjutsu", { cost: "{U}", commander: true })], "3/3"),
  scripted("Test Outlaw", "Creature — Human", "{3}{R}", [kw("plot", { cost: "{R}" })], "3/3"),
  scripted("Test Constant", "Instant", "{1}", [spell([{ gainLife: 1 }]), kw("buyback", { cost: "{2}" })]),
  scripted("Test Beating", "Instant", "{0}", [spell([], { modes: { count: 1, options: [{ effect: [{ draw: 1 }] }, { effect: [{ gainLife: 2 }] }] } }), kw("entwine", { cost: "{1}" })]),
  scripted("Test Sidisi", "Creature — Zombie", "{0}", [kw("exploit"), trig({ event: "exploits", object: "self" }, [{ draw: 1 }])], "4/6"),
  scripted("Test Toph", "Sorcery", "{0}", [spell([{ earthbend: { object: "$t", amount: 2 } }], { targets: [{ id: "t", select: { type: "land", controller: "you" } }] })]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.HILL_GIANT, scripted("Elvish Scout", "Creature — Elf Scout", "{G}", [], "1/1"), scripted("Test Token Bear", "Creature — Bear", "{0}", [], "2/2")];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">, more?: (s: GameState) => void) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures).toEqual([]);
    more?.(r.state);
  });
}

describe("120.2, 510.2: damage dealt at once triggers 'is dealt damage' once", () => {
  run("blocked by two creatures: one trigger", {
    setup: { seats: [{ battlefield: ["Test Sponge"], life: 20 }, { battlefield: ["Grizzly Bears", "Hill Giant"] }] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Test Sponge": "player:1" } }, { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } }, { block: [["Grizzly Bears", "Test Sponge"], ["Hill Giant", "Test Sponge"]] }, { passTo: { seat: 0, step: "combatDamage" } }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: 21, seat: 0 }],
  });
  run("'whenever a source deals damage' still triggers per source", {
    setup: { seats: [{ battlefield: ["Test Mirror Sponge"], life: 20 }, { battlefield: ["Grizzly Bears", "Hill Giant"] }] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Test Mirror Sponge": "player:1" } }, { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } }, { block: [["Grizzly Bears", "Test Mirror Sponge"], ["Hill Giant", "Test Mirror Sponge"]] }, { passTo: { seat: 0, step: "combatDamage", decision: "orderTriggers" } }, { default: true }, { check: [{ stack: 2 }] }, { resolve: true }, { resolve: true }],
    expect: [{ life: 22, seat: 0 }],
  });
});

describe("303.4f: an Aura put onto the battlefield chooses what it enchants", () => {
  run("one creature: attached to it without a question", {
    setup: { seats: [{ hand: ["Test Revival"], graveyard: ["Test Halo"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Revival" }, { resolve: true }],
    expect: [{ attached: "Test Halo", to: "Grizzly Bears" }, { chars: "Grizzly Bears", power: 3 }],
  });
  run("two creatures: its controller chooses", {
    setup: { seats: [{ hand: ["Test Revival"], graveyard: ["Test Halo"], battlefield: ["Grizzly Bears"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Test Revival" }, { resolve: true }, { check: [{ decision: "chooseObjects" }, { choices: ["Grizzly Bears", "Hill Giant"] }] }, { choose: ["Hill Giant@1"] }],
    expect: [{ attached: "Test Halo", to: "Hill Giant" }, { chars: "Hill Giant", power: 4 }],
  });
  run("nothing to enchant: it stays in the graveyard", {
    setup: { seats: [{ hand: ["Test Search Aura"], graveyard: ["Test Halo"] }, {}] },
    do: [{ cast: "Test Search Aura" }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Halo"] }, { zone: "battlefield", lacks: ["Test Halo"] }],
  });
});

describe("604.3, 702.73a: changeling works in every zone", () => {
  run("a changeling card in the graveyard is an Elf (with layers running)", {
    setup: { seats: [{ hand: ["Test Elf Count"], graveyard: ["Test Mimic", "Elvish Scout", "Grizzly Bears"], battlefield: ["Test Anthem"] }, {}] },
    do: [{ cast: "Test Elf Count" }, { resolve: true }],
    expect: [{ handSize: 2, seat: 0 }],
  });
});

describe("111.8: a token that left the battlefield can't come back", () => {
  run("flickering a token exiles it for good", {
    setup: { seats: [{ hand: ["Test Flicker"], battlefield: [{ card: "Test Token Bear", token: true }] }, {}] },
    do: [{ cast: "Test Flicker" }, { targets: ["Test Token Bear"] }, { resolve: true }],
    expect: [{ zone: "battlefield", lacks: ["Test Token Bear"] }],
  });
  run("a card still comes back", {
    setup: { seats: [{ hand: ["Test Flicker"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Flicker" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "battlefield", has: ["Grizzly Bears"] }],
  });
});

describe("601.2d: dividing N among N targets asks nothing", () => {
  run("2 damage between two creatures: 1 each", {
    setup: { seats: [{ hand: ["Test Split Bolt"] }, { battlefield: ["Grizzly Bears", "Hill Giant"] }] },
    do: [{ cast: "Test Split Bolt" }, { targets: ["Grizzly Bears@1", "Hill Giant@1"] }, { check: [{ decision: "priority" }] }, { resolve: true }],
    expect: [{ damage: "Hill Giant", is: 1 }, { damage: "Grizzly Bears", is: 1 }],
  });
});

describe("a count with attachedTo beside selector fields", () => {
  run("draws one card per Aura on the creature", {
    setup: { seats: [{ hand: ["Test Aura Count"], battlefield: ["Grizzly Bears", { card: "Test Halo", attachedTo: "Grizzly Bears" }] }, {}] },
    do: [{ cast: "Test Aura Count" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ handSize: 1, seat: 0 }],
  });
});

describe("zone-change replacements read owner", () => {
  run("only the opponent's cards are exiled", {
    setup: { seats: [{ hand: ["Test Wrath"], battlefield: ["Test Leyline", "Grizzly Bears"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Test Wrath" }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Grizzly Bears"] }, { zone: "exile", has: ["Hill Giant"] }],
  });
});

describe("resolvesWithoutTargets", () => {
  run("the life is gained even though the target is gone", {
    setup: { seats: [{ hand: ["Test Stubborn", "Test Kill"], life: 20 }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Stubborn" }, { targets: ["Grizzly Bears@1"] }, { cast: "Test Kill" }, { targets: ["Grizzly Bears@1"] }, { resolve: true }, { resolve: true }],
    expect: [{ life: 23, seat: 0 }],
  });
});

describe("sacrifice up to N asks even with N or fewer creatures", () => {
  run("chooses to sacrifice none", {
    setup: { seats: [{ hand: ["Test Offering"], battlefield: ["Grizzly Bears"], life: 20 }, {}] },
    do: [{ cast: "Test Offering" }, { resolve: true }, { check: [{ decision: "chooseObjects", purpose: "sacrifice" }] }, { choose: [] }],
    expect: [{ zone: "battlefield", has: ["Grizzly Bears"] }, { life: 20, seat: 0 }],
  });
  run("chooses one", {
    setup: { seats: [{ hand: ["Test Offering"], battlefield: ["Grizzly Bears"], life: 20 }, {}] },
    do: [{ cast: "Test Offering" }, { resolve: true }, { choose: ["Grizzly Bears"] }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Grizzly Bears"] }, { life: 21, seat: 0 }],
  });
});

describe("511.3: until end of combat", () => {
  run("the bonus is gone after combat", {
    setup: { seats: [{ hand: ["Test War Cry"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "player:1" } }, { cast: "Test War Cry" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { check: [{ chars: "Grizzly Bears", power: 5 }] }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ chars: "Grizzly Bears", power: 2 }, { life: 35, seat: 1 }],
  });
});

describe("small fixes", () => {
  run("a bare addMana { oneOf } asks for the color", {
    setup: { seats: [{ hand: ["Test Prism"] }, {}] },
    do: [{ cast: "Test Prism" }, { resolve: true }, { color: "G" }],
    expect: [{ pool: { G: 1 } }],
  });
  run("a mana ability's discard cost asks which card", {
    setup: { seats: [{ hand: ["Grizzly Bears", "Hill Giant"], battlefield: ["Test Familiar"] }, {}] },
    do: [{ mana: "Test Familiar" }, { check: [{ decision: "chooseObjects" }] }, { choose: ["Hill Giant"] }],
    expect: [{ pool: { B: 1 } }, { zone: "graveyard", seat: 0, has: ["Hill Giant"] }],
  });
  run("{2/B}{2/B} paid with four generic mana", {
    setup: { seats: [{ hand: ["Test Hybrid"], battlefield: ["Plains", "Plains", "Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Hybrid" }, { resolve: true }],
    expect: [{ handSize: 1, seat: 0 }],
  });
  run("{2/B}{2/B} paid with {B}{B}", {
    setup: { seats: [{ hand: ["Test Hybrid"], battlefield: ["Swamp", "Swamp"] }, {}] },
    do: [{ cast: "Test Hybrid" }, { resolve: true }],
    expect: [{ handSize: 1, seat: 0 }],
  });
  run("an enters trigger's targets read X", {
    setup: { seats: [{ hand: ["Test X Hydra"], battlefield: ["Plains", "Plains", "Plains"] }, { battlefield: ["Grizzly Bears", "Hill Giant"] }] },
    do: [{ cast: "Test X Hydra" }, { x: 2 }, { resolve: true }, { check: [{ choices: ["Grizzly Bears"], notChoices: ["Hill Giant"] }] }, { targets: ["Grizzly Bears@1"] }, { resolve: true }],
    expect: [{ damage: "Grizzly Bears", is: 1 }],
  });
  run("a selector names a keyword's parameter (islandwalk, not swampwalk)", {
    setup: { seats: [{ hand: ["Test Walk Hunt"] }, { battlefield: ["Test Islandwalker", "Test Swampwalker"] }] },
    do: [{ cast: "Test Walk Hunt" }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 1, has: ["Test Islandwalker"] }, { zone: "battlefield", has: ["Test Swampwalker"] }],
  });
  run("'when you next cast ... this turn' triggers once", {
    setup: { seats: [{ hand: ["Test Prepare", "Test Prism", "Test Prism"] }, {}] },
    do: [{ cast: "Test Prepare" }, { resolve: true }, { cast: "Test Prism" }, { resolve: true }, { resolve: true }, { color: "R" }, { cast: "Test Prism" }, { resolve: true }, { color: "R" }],
    expect: [{ handSize: 1, seat: 0 }],
  });
  run("a would-die replacement applies to creatures dying with its source", {
    setup: { seats: [{ hand: ["Test Wrath"], battlefield: ["Test Liesa", "Grizzly Bears"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Test Wrath" }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Grizzly Bears", "Hill Giant"] }, { zone: "graveyard", seat: 0, has: ["Test Liesa"] }],
  });
  run("an ability that works in the command zone can be activated there", {
    setup: { seats: [{ command: [{ card: "Test Derevi", commander: true }], battlefield: ["Plains", "Plains"] }, {}] },
    do: [{ activate: "Test Derevi" }, { resolve: true }],
    expect: [{ zone: "battlefield", has: ["Test Derevi"] }],
  });
});

describe("shared pieces", () => {
  it("every piece expands to a valid ability", () => {
    for (const [name, def] of Object.entries(PIECES)) {
      const args: JsonObject = {};
      for (const p of Object.keys(def.params)) args[p] = p === "effect" ? [{ draw: 1 }] : p === "select" ? { type: "creature" } : p === "colors" ? ["B", "G"] : p === "if" ? { compare: [1, "<", 2] } : p === "as" ? "x" : p === "counter" ? "+1/+1" : p === "cost" ? "{2}" : p === "keyword" ? "double strike" : 1;
      const script = { schema: "dg-card/1", oracleId: "00000000-0000-0000-0000-000000000000", name: "X", faces: [{ abilities: [{ kind: "piece", piece: name, ...args }] }] };
      const v = validateScript(script);
      expect(v.errors, name).toEqual([]);
    }
  });
  it("matching a written-out ability gives back the piece, and expanding it gives back the ability", () => {
    const a = { kind: "mana", cost: "tap", add: { oneOf: ["W", "U"] } } as JsonObject;
    const ref = matchPiece(a)!;
    expect(ref).toEqual({ kind: "piece", piece: "manaOneOf", colors: ["W", "U"] });
    const errors: { path: string; message: string }[] = [];
    expect(expandPieces(ref as Json, errors)).toEqual(a);
  });
  it("an unknown piece or field is an error", () => {
    const bad = (x: JsonObject) => validateScript({ schema: "dg-card/1", oracleId: "00000000-0000-0000-0000-000000000000", name: "X", faces: [{ abilities: [x] }] });
    expect(bad({ kind: "piece", piece: "nope" }).ok).toBe(false);
    expect(bad({ kind: "piece", piece: "entersTapped", extra: 1 }).ok).toBe(false);
    expect(bad({ kind: "piece", piece: "manaOneOf" }).ok).toBe(false);
  });
});

describe("119.7, 119.8, 615.12: life and prevention rules", () => {
  run("players can't gain life: opponents only", {
    setup: { seats: [{ hand: ["Test Heal"], battlefield: ["Test Erebos"] }, {}] },
    do: [{ cast: "Test Heal" }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("players can't lose life this turn", {
    setup: { seats: [{ hand: ["Test Everybody Lives", "Test Drain"] }, {}] },
    do: [{ cast: "Test Everybody Lives" }, { resolve: true }, { cast: "Test Drain" }, { resolve: true }],
    expect: [{ life: [40, 40] }],
  });
  run("damage can't be prevented: a Fog does nothing", {
    setup: { seats: [{ hand: ["Test Fog", "Test Shock"], battlefield: ["Test Lynx"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Fog" }, { resolve: true }, { cast: "Test Shock" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 1, has: ["Grizzly Bears"] }],
  });
  run("without it, the Fog prevents the damage", {
    setup: { seats: [{ hand: ["Test Fog", "Test Shock"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Fog" }, { resolve: true }, { cast: "Test Shock" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "battlefield", has: ["Grizzly Bears"] }],
  });
});

describe("702.49: ninjutsu", () => {
  run("an unblocked attacker goes back to hand and the ninja comes in tapped and attacking", {
    setup: { seats: [{ hand: ["Test Ninja"], battlefield: ["Grizzly Bears", "Island"] }, { battlefield: ["Hill Giant"] }] },
    do: [
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Grizzly Bears": "player:1" } },
      { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } },
      { block: [] },
      { activate: "Test Ninja" },
      { choose: ["Grizzly Bears"] },
      { resolve: true },
      { check: [{ zone: "hand", seat: 0, has: ["Grizzly Bears"] }, { tapped: "Test Ninja" }] },
      { passTo: { seat: 0, step: "combatDamage" } },
    ],
    expect: [{ life: [40, 37] }],
  });
  run("commander ninjutsu works from the command zone", {
    setup: { seats: [{ command: [{ card: "Test Commander Ninja", commander: true }], battlefield: ["Grizzly Bears", "Island"] }, {}] },
    do: [
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Grizzly Bears": "player:1" } },
      { passTo: { seat: 0, step: "declareBlockers" } },
      { activate: "Test Commander Ninja", ability: 1 },
      { choose: ["Grizzly Bears"] },
      { resolve: true },
      { passTo: { seat: 0, step: "combatDamage" } },
    ],
    expect: [{ life: [40, 37] }, { zone: "battlefield", has: ["Test Commander Ninja"] }],
  });
  run("no unblocked attacker: it can't be activated", {
    setup: { seats: [{ hand: ["Test Ninja"], battlefield: ["Grizzly Bears", "Island"] }, {}] },
    do: [{ refused: { activate: "Test Ninja" } }],
    expect: [{ zone: "hand", seat: 0, has: ["Test Ninja"] }],
  });
});

describe("702.170a: plot from hand", () => {
  run("plotted as a sorcery, cast free on a later turn", {
    setup: { seats: [{ hand: ["Test Outlaw"], battlefield: ["Mountain"] }, {}] },
    do: [
      { special: "plot", card: "Test Outlaw" },
      { check: [{ zone: "exile", has: ["Test Outlaw"] }] },
      { refused: { cast: "Test Outlaw" } },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "main1" } },
      { cast: "Test Outlaw", via: "free" },
      { resolve: true },
    ],
    expect: [{ zone: "battlefield", has: ["Test Outlaw"] }],
  });
});

describe("702.27a, 702.42a: buyback and entwine", () => {
  run("buyback paid: back to hand", {
    setup: { seats: [{ hand: ["Test Constant"], battlefield: ["Plains", "Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Constant" }, { yes: true }, { resolve: true }],
    expect: [{ zone: "hand", seat: 0, has: ["Test Constant"] }, { life: [41, 40] }],
  });
  run("buyback not paid: graveyard", {
    setup: { seats: [{ hand: ["Test Constant"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Constant" }, { yes: false }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Constant"] }],
  });
  run("entwined: both modes, paying the entwine cost", {
    setup: { seats: [{ hand: ["Test Beating"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Beating" }, { modes: [0, 1] }, { resolve: true }],
    expect: [{ life: [42, 40] }, { tapped: "Plains" }],
  });
});

describe("702.110, 701.66: exploit and earthbend", () => {
  run("exploit sacrifices a creature and its exploits trigger fires", {
    setup: { seats: [{ hand: ["Test Sidisi"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Sidisi" }, { resolve: true }, { resolve: true }, { choose: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Grizzly Bears"] }, { handSize: 1, seat: 0 }],
  });
  run("earthbend: a 2/2 hasty land creature that comes back when it dies", {
    setup: { seats: [{ hand: ["Test Toph", "Test Shock"], battlefield: ["Forest"] }, {}] },
    do: [{ cast: "Test Toph" }, { targets: ["Forest"] }, { resolve: true }, { check: [{ chars: "Forest", power: 2, toughness: 2 }] }, { cast: "Test Shock" }, { targets: ["Forest"] }, { resolve: true }, { resolve: true }],
    expect: [{ zone: "battlefield", has: ["Forest"] }, { tapped: "Forest" }],
  });
});

describe("engine 0.33.0 blocks pass the schema check", () => {
  const ok = (abilities: unknown[]) => validateScript({ schema: "dg-card/1", oracleId: "00000000-0000-0000-0000-000000000000", name: "X", faces: [{ abilities }] }).errors;
  it("new keywords, rules and blocks", () => {
    expect(ok([kw("ninjutsu", { cost: "{1}{B}", commander: true })])).toEqual([]);
    expect(ok([kw("plot", { cost: "{2}{R}" })])).toEqual([]);
    expect(ok([kw("buyback", { cost: "{3}" })])).toEqual([]);
    expect(ok([kw("entwine", { cost: "{2}" })])).toEqual([]);
    expect(ok([kw("exploit"), trig({ event: "exploits", object: "self", as: { object: "x" } }, [{ draw: 1 }])])).toEqual([]);
    expect(ok([spell([{ earthbend: { object: "$t", amount: 3 } }], { targets: [{ id: "t", select: { type: "land", controller: "you" } }] })])).toEqual([]);
    expect(ok([stat([{ ruleEffect: { cantGainLife: "opponents" } }]), stat([{ ruleEffect: { damageCantBePrevented: { sources: { select: { type: "creature", controller: "you" } }, combat: true } } }])])).toEqual([]);
    expect(ok([spell([{ ruleEffect: { cantLoseLife: "each", duration: "endOfTurn" } }])])).toEqual([]);
    expect(ok([spell([{ move: { object: "$t", to: "battlefield", tapped: true, attacking: true } }], { targets: [{ id: "t", select: { kind: "card", zone: "hand", owner: "you", type: "creature" } }] })])).toEqual([]);
    expect(ok([stat([{ ruleEffect: { damageCantBePrevented: { bogus: 1 } } }])]).length).toBeGreaterThan(0);
  });
});

describe("702.110b: exploiting itself", () => {
  run("the exploits trigger still fires when it sacrificed itself", {
    setup: { seats: [{ hand: ["Test Sidisi"] }, {}] },
    do: [{ cast: "Test Sidisi" }, { resolve: true }, { resolve: true }, { choose: ["Test Sidisi"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Sidisi"] }, { handSize: 1, seat: 0 }],
  });
});
