// Engine 0.13.0 blocks. Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import { pmapGet } from "./pmap";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";
import { noteKnowledge } from "./views";

const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });

const TEST_CARDS: CardDef[] = [
  // 401.5 look at the top card
  scripted("Test Lens", "Artifact", "{1}", [stat({ ruleEffect: { lookAtTop: "you" } })]),
  // 508.1g attack taxes
  scripted("Test Prison", "Enchantment", "{2}", [stat({ ruleEffect: { attackTax: { cost: "{2}" } } })]),
  scripted("Test Annex", "Enchantment", "{2}", [stat({ ruleEffect: { attackTax: { cost: "{W/P}", planeswalkers: true } } })]),
  // 602.5 can't activate, 702.61 split second
  scripted("Test Abolisher", "Creature — Human", "{W}", [stat({ ruleEffect: { cantActivate: { select: { type: "artifact", controller: "opponent" } } } }, { if: { isTurnOf: "you" } })], "1/1"),
  scripted("Test Spigot", "Artifact", "{1}", [{ kind: "activated", cost: "tap", effect: [{ gainLife: 1 }] }, { kind: "mana", cost: "tap", add: "{C}" }]),
  scripted("Test Grip", "Instant", "{G}", [kw("split second"), spell([{ draw: 1 }])]),
  scripted("Test Negate", "Instant", "{U}", [spell([{ counter: "$t" }], { targets: [{ id: "t", select: { kind: "spell" } }] })]),
  // modes on an activated ability
  scripted("Test Dial", "Artifact", "{1}", [{ kind: "activated", cost: "{1}", modes: { count: 1, options: [{ effect: [{ gainLife: 2 }] }, { effect: [{ draw: 1 }] }] } }]),
  // 702.74 evoke and X in an enters trigger
  scripted("Test Drifter", "Creature — Elemental", "{3}{U}", [trig({ event: "enters", object: "self" }, [{ draw: 1 }]), kw("evoke", { cost: "{U}" })], "2/2"),
  scripted("Test Sprout", "Creature — Plant", "{X}{G}", [trig({ event: "enters", object: "self" }, [{ addCounters: { kind: "+1/+1", amount: { x: true }, on: "self" } }])], "1/1"),
  // 702.185 warp
  scripted("Test Warper", "Creature — Alien", "{3}{W}", [kw("warp", { cost: "{W}" })], "2/2"),
  // 101.2 can't be countered, by rule
  scripted("Test Shepherd", "Creature — Elf", "{G}", [stat({ ruleEffect: { cantBeCountered: { kind: "spell", color: "green", controller: "you" } } })], "1/1"),
  // 205.2a card types among cards
  scripted("Test Rager", "Creature — Human", "{R}", [stat({ continuous: { affects: "self", do: { modifyPT: [2, 2] } } }, { if: { compare: [{ cardTypes: { zone: "graveyard", owner: "you" } }, ">=", 2] } })], "1/1"),
  // 707.10 casting or copying
  scripted("Test Scholar", "Creature — Human", "{U}", [trig({ event: "cast", orCopy: true, by: "you", object: { type: ["instant", "sorcery"] } }, [{ gainLife: 1 }])], "1/1"),
  // 614.1c returns as an enchantment
  scripted("Test Enduring", "Enchantment Creature — Spirit", "{2}", [trig({ event: "dies", object: { self: true, type: "creature" } }, [{ returnToBattlefield: { object: "self", underControlOf: { ownerOf: "self" }, becomes: { setTypes: ["enchantment"] } } }])], "2/2"),
  // 613.10, 702.11d: a player's hexproof
  scripted("Test Barrier", "Artifact", "{1}", [stat({ continuous: { player: "you", do: { gainAbility: [{ keyword: "hexproof" }] } } })]),
  scripted("Test Zap", "Instant", "{R}", [spell([{ dealDamage: { amount: 2, to: "$t" } }], { targets: [{ id: "t", select: { kind: "player" } }] })]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.QUICK_SPELL, TC.KILL, TC.PLANESWALKER, TC.ECHO];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

const toAttack = (seat: number) => ({ passTo: { seat, step: "declareAttackers", decision: "declareAttackers" } });

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema refuses lookAtTop for anyone but you", () => {
  const bad = (abilities: unknown[]) => validateScript({ engine: "dg-card/1", oracleId: "00000000-0000-0000-0000-000000000000", name: "Bad", faces: [{ name: "Bad", abilities }] }, { name: "Bad", faces: 1 });
  expect(bad([stat({ ruleEffect: { lookAtTop: "opponents" } })]).ok).toBe(false);
});

describe("401.5: look at the top card of your library any time", () => {
  it("the controller knows the top card; the opponent doesn't; the second card stays hidden", () => {
    const r = runScenario(pool, { name: "lens", setup: { seats: [{ battlefield: ["Test Lens"], library: ["Hill Giant", "Grizzly Bears"] }, {}] }, do: [], expect: [] });
    expect(r.failures.join("\n")).toBe("");
    const s = noteKnowledge(r.state, []);
    const lib = s.zones.library[0];
    const [top, second] = [lib[lib.length - 1], lib[lib.length - 2]];
    const known = (id: number) => pmapGet(s.objects, id)?.knownTo ?? [];
    expect(known(top)).toContain(0);
    expect(known(top)).not.toContain(1);
    expect(known(second)).not.toContain(0);
  });
});

describe("508.1g: attack taxes", () => {
  run("each attacker costs {2}; with mana for one, only one can attack", {
    setup: { seats: [{ battlefield: ["Test Prison"] }, { battlefield: ["Grizzly Bears", "Savannah Lions", "Forest", "Forest", "Forest"] }], active: 1 },
    do: [toAttack(1), { refused: { attack: { "Grizzly Bears": "player:0", "Savannah Lions": "player:0" } } }, { attack: { "Grizzly Bears": "player:0" } }, { passTo: { seat: 1, step: "end" } }],
    expect: [{ life: [38, 40] }],
  });
  run("the tax covers only attacks on its controller", {
    setup: { seats: [{ battlefield: ["Grizzly Bears"] }, { battlefield: ["Test Prison"] }, {}] },
    do: [toAttack(0), { refused: { attack: { "Grizzly Bears": "player:1" } } }, { attack: { "Grizzly Bears": "player:2" } }, { passTo: { seat: 0, step: "end" } }],
    expect: [{ life: [40, 40, 38] }],
  });
  run("a Phyrexian tax is paid with 2 life when there's no mana, and covers planeswalkers", {
    setup: { seats: [{ battlefield: ["Grizzly Bears"] }, { battlefield: ["Test Annex", "Test Walker"] }] },
    do: [toAttack(0), { attack: { "Grizzly Bears": "Test Walker" } }, { passTo: { seat: 0, step: "end" } }],
    expect: [{ life: [38, 40] }],
  });
  run("with no mana and 1 life the Phyrexian tax can't be paid", {
    setup: { seats: [{ battlefield: ["Grizzly Bears"], life: 1 }, { battlefield: ["Test Annex"] }] },
    do: [toAttack(0), { refused: { attack: { "Grizzly Bears": "player:1" } } }, { attack: {} }],
    expect: [{ life: [1, 40] }],
  });
});

describe("602.5, 702.61: can't activate and split second", () => {
  run("an opponent's artifact abilities stop during your turn, its mana ability too", {
    setup: { seats: [{ battlefield: ["Test Abolisher"] }, { battlefield: ["Test Spigot"] }] },
    do: [{ pass: true }, { refused: { activate: "Test Spigot", ability: 0 }, seat: 1 }, { refused: { mana: "Test Spigot" }, seat: 1 }],
    expect: [{ tapped: "Test Spigot", is: false }],
  });
  run("on their own turn they work", {
    setup: { seats: [{ battlefield: ["Test Abolisher"] }, { battlefield: ["Test Spigot"] }], active: 1 },
    do: [{ activate: "Test Spigot", ability: 0, seat: 1 }, { resolve: true }],
    expect: [{ life: [40, 41] }],
  });
  run("while a split second spell is on the stack: no spells, no non-mana abilities, mana abilities still work", {
    setup: { seats: [{ hand: ["Test Grip"], battlefield: ["Forest"] }, { hand: ["Test Negate"], battlefield: ["Island", "Test Spigot"] }] },
    do: [{ cast: "Test Grip" }, { pass: true }, { refused: { cast: "Test Negate" }, seat: 1 }, { refused: { activate: "Test Spigot", ability: 0 }, seat: 1 }, { mana: "Island", seat: 1 }, { resolve: true }],
    expect: [{ zone: "hand", seat: 1, has: ["Test Negate"] }, { pool: { U: 1 }, seat: 1 }, { handSize: 1 }],
  });
});

describe("700.2: modes on an activated ability", () => {
  run("the chosen mode is the one that resolves", {
    setup: { seats: [{ battlefield: ["Test Dial", "Island", "Island"] }, {}] },
    do: [{ activate: "Test Dial" }, { modes: [0] }, { resolve: true }, { activate: "Test Dial" }, { modes: [1] }, { resolve: true }],
    expect: [{ life: [42, 40] }, { handSize: 1 }],
  });
});

describe("702.74: evoke, and what a permanent was cast with", () => {
  run("cast normally it stays", {
    setup: { seats: [{ hand: ["Test Drifter"], battlefield: ["Island", "Island", "Island", "Island"] }, {}] },
    do: [{ cast: "Test Drifter" }, { resolve: true }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Drifter"] }, { handSize: 1 }],
  });
  run("evoked it is sacrificed when it enters, after drawing", {
    setup: { seats: [{ hand: ["Test Drifter"], battlefield: ["Island"] }, {}] },
    do: [{ cast: "Test Drifter", via: "evoke" }, { resolve: true }, { default: true }, { resolve: true }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Drifter"] }, { handSize: 1 }, { stack: 0 }],
  });
  run("an enters trigger reads the X the permanent was cast with", {
    setup: { seats: [{ hand: ["Test Sprout"], battlefield: ["Forest", "Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Sprout" }, { x: 3 }, { resolve: true }, { resolve: true }],
    expect: [{ counters: "Test Sprout", kind: "+1/+1", is: 3 }],
  });
});

describe("702.185: warp", () => {
  run("cast for warp, it's exiled at the next end step and can't be cast from exile that turn", {
    setup: { seats: [{ hand: ["Test Warper"], battlefield: ["Plains", "Plains", "Plains", "Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Warper", via: "warp" }, { resolve: true }, { passTo: { seat: 0, step: "end" } }, { resolve: true }, { check: [{ zone: "exile", has: ["Test Warper"] }] }, { refused: { cast: "Test Warper" } }],
    expect: [{ zone: "battlefield", seat: 0, lacks: ["Test Warper"] }],
  });
  run("on a later turn its owner may cast it from exile", {
    setup: { seats: [{ hand: ["Test Warper"], battlefield: ["Plains", "Plains", "Plains", "Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Warper", via: "warp" }, { resolve: true }, { passTo: { seat: 0, step: "end" } }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "main1" } }, { cast: "Test Warper" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Warper"] }],
  });
  run("warp works only from the hand", {
    setup: { seats: [{ graveyard: ["Test Warper"], battlefield: ["Plains"] }, {}] },
    do: [{ refused: { cast: "Test Warper", via: "warp" } }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Warper"] }],
  });
});

describe("101.2: can't be countered, by a rule", () => {
  run("your green spells can't be countered", {
    setup: { seats: [{ hand: ["Grizzly Bears"], battlefield: ["Test Shepherd", "Forest", "Forest"] }, { hand: ["Test Negate"], battlefield: ["Island"] }] },
    do: [{ cast: "Grizzly Bears" }, { pass: true }, { cast: "Test Negate", seat: 1 }, { targets: ["Grizzly Bears"] }, { resolve: true }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }],
  });
  run("other spells still can be", {
    setup: { seats: [{ hand: ["Quick Thought"], battlefield: ["Test Shepherd", "Island"] }, { hand: ["Test Negate"], battlefield: ["Island"] }] },
    do: [{ cast: "Quick Thought" }, { pass: true }, { cast: "Test Negate", seat: 1 }, { targets: ["Quick Thought"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Quick Thought"] }, { stack: 0 }],
  });
});

describe("205.2a: card types among cards", () => {
  run("a creature card and a land card in the graveyard are two types", {
    setup: { seats: [{ battlefield: ["Test Rager"], graveyard: ["Grizzly Bears", "Forest"] }, {}] },
    expect: [{ chars: "Test Rager", power: 3, toughness: 3 }],
  });
  run("two creature cards are one type", {
    setup: { seats: [{ battlefield: ["Test Rager"], graveyard: ["Grizzly Bears", "Hill Giant"] }, {}] },
    expect: [{ chars: "Test Rager", power: 1, toughness: 1 }],
  });
});

describe("707.10: cast or copy", () => {
  run("copying your own instant triggers it as well as casting one", {
    setup: { seats: [{ hand: ["Quick Thought", "Test Echo"], battlefield: ["Test Scholar", "Island", "Island", "Island"] }, {}] },
    do: [{ cast: "Quick Thought" }, { cast: "Test Echo" }, { targets: ["Quick Thought"] }, { passTo: { seat: 0, step: "end" } }],
    expect: [{ life: [43, 40] }],
  });
});

describe("614.1c: returns with different characteristics", () => {
  run("a dying enchantment creature comes back as an enchantment only", {
    setup: { seats: [{ hand: ["Test Kill"], battlefield: ["Swamp", "Test Enduring"] }, {}] },
    do: [{ cast: "Test Kill" }, { targets: ["Test Enduring"] }, { resolve: true }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Enduring"] }, { chars: "Test Enduring", types: ["Enchantment"] }],
  });
});

describe("613.10, 702.11d: players with hexproof", () => {
  run("an opponent's spell can't target a player with hexproof", {
    setup: { seats: [{ battlefield: ["Test Barrier"] }, { hand: ["Test Zap"], battlefield: ["Mountain"] }], active: 1 },
    do: [{ cast: "Test Zap", seat: 1 }],
    expect: [{ choices: ["player:1"], notChoices: ["player:0"] }],
  });
  run("its controller can still target themselves", {
    setup: { seats: [{ hand: ["Test Zap"], battlefield: ["Test Barrier", "Mountain"] }, {}] },
    do: [{ cast: "Test Zap" }, { targets: ["player:0"] }, { resolve: true }],
    expect: [{ life: [38, 40] }],
  });
});
