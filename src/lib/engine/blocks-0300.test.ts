// Engine 0.30.0 blocks: splice (702.47), proliferate as a replaceable event (701.34, 614.1a), removing counters from
// among permanents as a cost (118.3, 602.2b), where a spell's mana came from (106.3, 601.2h), descended (700.11),
// discarding up to any number (701.9), Auras that enchant a player (303.4, 702.5) and attach legality (701.3b),
// soulbond (702.95), bestow (702.103), Auras on cards in a graveyard (303.4, 704.5m), "as though it had flash" with a
// cleanup sacrifice (601.3, 514.3a) and Gold tokens (111.10c). Small test cards, so each test checks the block itself.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, GameState } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const atCreature = { targets: [{ id: "t", select: { type: "creature" } }] };

const TEST_CARDS: CardDef[] = [
  // 702.47: splice onto Arcane
  scripted("Test Rite", "Instant — Arcane", "{R}", [spell([{ addMana: "{R}{R}" }]), kw("splice", { onto: "Arcane", cost: "{R}" })]),
  // 701.34, 614.1a: proliferate twice instead
  scripted("Test Spread", "Sorcery", "{0}", [spell([{ proliferate: {} }])]),
  scripted("Test Echo Lens", "Artifact", "{0}", [{ kind: "replacement", replaces: { event: "proliferate", player: "you" }, with: [{ multiplyCount: { by: 2 } }] }]),
  // 118.3: remove counters from among other creatures as a cost
  scripted("Test Siphon", "Artifact", "{0}", [{ kind: "activated", cost: [{ removeCounters: { kind: "any", amount: 2, from: { controller: "you", other: true, type: "creature" } } }], effect: [{ gainLife: 5 }] }]),
  // 106.3, 601.2h: the source of the mana spent
  scripted("Test Hoard", "Enchantment", "{0}", [trig({ event: "cast", by: "you", object: { manaFrom: { subtype: "Treasure" } } }, [{ gainLife: 3 }])]),
  // 700.11: descended
  scripted("Test Delve Watch", "Enchantment", "{0}", [trig({ event: "beginStep", step: "end", player: "you" }, [{ gainLife: 2 }], { if: { descended: "you" } })]),
  scripted("Test Bury", "Instant", "{0}", [spell([{ destroy: "$t" }], atCreature)]),
  scripted("Test Spark", "Instant", "{0}", [spell([{ gainLife: 1 }])]),
  // 701.9: discard up to any number, then draw that many plus one
  scripted("Test Sift", "Sorcery", "{0}", [spell([{ discard: { all: true, upTo: true, as: "d" } }, { draw: { amount: { add: [{ count: "$d" }, 1] } } }])]),
  // 303.4, 702.5: an Aura that enchants a player
  scripted("Test Hex", "Enchantment — Aura Curse", "{0}", [kw("enchant", { select: { kind: "player" } }), trig({ event: "playerAttacks", player: "any", defender: "enchanted" }, [{ gainLife: 4 }])]),
  // 701.3b: attaching follows the object's own rules
  scripted("Test Blade", "Artifact — Equipment", "{0}", []),
  scripted("Test Rig", "Sorcery", "{0}", [spell([{ attach: { object: "$e", to: "$t" } }], { targets: [{ id: "e", select: { subtype: "Equipment" } }, { id: "t", select: { kind: "permanent" } }] })]),
  // 702.95: soulbond
  scripted("Test Partner", "Creature — Human", "{0}", [kw("soulbond"), stat({ continuous: { layer: "7c", affects: { select: { paired: true, anyOf: [{ is: "self" }, { pairedWith: "self" }] } }, do: { modifyPT: [1, 1] } } })], "1/1"),
  // 702.103: bestow
  scripted("Test Sprite", "Enchantment Creature — Spirit", "{2}", [kw("bestow", { cost: "{0}" }), stat({ continuous: { layer: "7c", affects: { attachedTo: "self" }, do: { modifyPT: [2, 2] } } })], "1/1"),
  // 303.4, 704.5m: an Aura that enchants a card in a graveyard
  scripted("Test Grave Mark", "Enchantment — Aura", "{0}", [kw("enchant", { select: { kind: "card", type: "creature", zone: "graveyard" } })]),
  scripted("Test Unearth", "Instant", "{0}", [spell([{ exile: "$t" }], { targets: [{ id: "t", select: { kind: "card", zone: "graveyard" } }] })]),
  // 601.3, 514.3a: as though it had flash; sacrificed at the next cleanup step if cast at instant speed
  scripted("Test Wake", "Enchantment", "{0}", [kw("flash", { asThough: true, cleanupSacrifice: true })]),
  // 111.10c: Gold
  scripted("Test Mint", "Sorcery", "{0}", [spell([{ createToken: "Gold" }])]),
  scripted("Test Chest", "Sorcery", "{0}", [spell([{ createToken: "Treasure" }])]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.FOREST, TC.SWAMP, TC.MOUNTAIN, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">, more?: (s: GameState) => void) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures).toEqual([]);
    more?.(r.state);
  });
}

describe("702.47: splice", () => {
  run("spliced onto another Arcane spell for its splice cost, the card stays in the hand", {
    setup: { seats: [{ hand: ["Test Rite", "Test Rite"], battlefield: ["Mountain", "Mountain"] }, {}] },
    do: [{ cast: "Test Rite" }, { choose: ["Test Rite"] }, { resolve: true }],
    expect: [{ pool: { R: 4 } }, { zone: "hand", seat: 0, has: ["Test Rite"] }],
  });
  run("not spliced: only the spell's own text", {
    setup: { seats: [{ hand: ["Test Rite", "Test Rite"], battlefield: ["Mountain", "Mountain"] }, {}] },
    do: [{ cast: "Test Rite" }, { choose: [] }, { resolve: true }],
    expect: [{ pool: { R: 2 } }],
  });
});

describe("701.34, 614.1a: proliferate as a replaceable event", () => {
  run("proliferating twice instead asks twice", {
    setup: { seats: [{ hand: ["Test Spread"], battlefield: ["Test Echo Lens", { card: "Grizzly Bears", counters: { "+1/+1": 1 } }] }, {}] },
    do: [{ cast: "Test Spread" }, { resolve: true }, { choose: ["Grizzly Bears"] }, { choose: ["Grizzly Bears"] }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 3 }],
  });
  run("without the replacement it's once", {
    setup: { seats: [{ hand: ["Test Spread"], battlefield: [{ card: "Grizzly Bears", counters: { "+1/+1": 1 } }] }, {}] },
    do: [{ cast: "Test Spread" }, { resolve: true }, { choose: ["Grizzly Bears"] }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 2 }],
  });
});

describe("118.3: removing counters from among permanents as a cost", () => {
  run("two counters from one creature", {
    setup: { seats: [{ battlefield: ["Test Siphon", { card: "Grizzly Bears", counters: { "+1/+1": 2 } }] }, {}] },
    do: [{ activate: "Test Siphon", ability: 0 }, { resolve: true }],
    expect: [{ life: [45, 40] }, { counters: "Grizzly Bears", kind: "+1/+1", is: 0 }],
  });
  run("not enough counters: rolled back", {
    setup: { seats: [{ battlefield: ["Test Siphon", { card: "Grizzly Bears", counters: { "+1/+1": 1 } }] }, {}] },
    do: [{ activate: "Test Siphon", ability: 0 }],
    expect: [{ event: "castRolledBack" }, { counters: "Grizzly Bears", kind: "+1/+1", is: 1 }],
  });
});

describe("106.3, 601.2h: where the mana spent on a spell came from", () => {
  run("mana from a Treasure was spent", {
    setup: { seats: [{ hand: ["Test Chest", "Savannah Lions"], battlefield: ["Test Hoard"] }, {}] },
    do: [{ cast: "Test Chest" }, { resolve: true }, { mana: "Treasure", ability: 0, color: "W" }, { cast: "Savannah Lions" }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("mana from a Plains: no trigger", {
    setup: { seats: [{ hand: ["Test Chest", "Savannah Lions"], battlefield: ["Test Hoard", "Plains"] }, {}] },
    do: [{ cast: "Test Chest" }, { resolve: true }, { mana: "Plains", ability: 0 }, { cast: "Savannah Lions" }],
    expect: [{ life: [40, 40] }, { stack: 1 }],
  });
});

describe("700.11: descended", () => {
  run("a permanent card put into your graveyard this turn", {
    setup: { seats: [{ hand: ["Test Bury"], battlefield: ["Test Delve Watch", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Bury" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { passTo: { seat: 0, step: "end" } }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
  run("an instant card doesn't count", {
    setup: { seats: [{ hand: ["Test Spark"], battlefield: ["Test Delve Watch"] }, {}] },
    do: [{ cast: "Test Spark" }, { resolve: true }, { passTo: { seat: 0, step: "end" } }],
    expect: [{ life: [41, 40] }, { stack: 0 }],
  });
});

describe("701.9: discard any number", () => {
  run("discards the chosen card and draws one more than that", {
    setup: { seats: [{ hand: ["Test Sift", "Grizzly Bears", "Savannah Lions"], library: ["Plains", "Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Sift" }, { resolve: true }, { choose: ["Grizzly Bears"] }],
    expect: [{ handSize: 3 }, { librarySize: 1 }, { zone: "graveyard", seat: 0, has: ["Grizzly Bears", "Test Sift"] }],
  });
  run("discarding nothing still draws one", {
    setup: { seats: [{ hand: ["Test Sift", "Grizzly Bears"], library: ["Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Sift" }, { resolve: true }, { choose: [] }],
    expect: [{ handSize: 2 }, { librarySize: 1 }],
  });
});

describe("303.4, 702.5: an Aura enchanting a player", () => {
  run("cast on a player, it triggers when that player is attacked", {
    setup: { seats: [{ hand: ["Test Hex"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [
      { cast: "Test Hex" },
      { targets: ["player:1"] },
      { resolve: true },
      { check: [{ zone: "battlefield", seat: 0, has: ["Test Hex"] }] },
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Grizzly Bears": "player:1" } },
      { resolve: true },
    ],
    expect: [{ life: [44, 40] }],
  });
  run("the Aura goes to the graveyard when its player leaves the game (704.5m)", {
    setup: { seats: [{ hand: ["Test Hex"] }, {}, {}] },
    do: [{ cast: "Test Hex" }, { targets: ["player:2"] }, { resolve: true }, { concede: true, seat: 2 }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Hex"] }],
  });
});

describe("701.3b: attaching follows the rules of the attached object", () => {
  run("an Equipment can't be attached to a land, so it stays where it was", {
    setup: { seats: [{ hand: ["Test Rig"], battlefield: ["Grizzly Bears", { card: "Test Blade", attachedTo: "Grizzly Bears" }, "Plains"] }, {}] },
    do: [{ cast: "Test Rig" }, { targets: ["Test Blade"] }, { targets: ["Plains"] }, { resolve: true }],
    expect: [{ attached: "Test Blade", to: "Grizzly Bears" }],
  });
  run("onto a creature it moves", {
    setup: { seats: [{ hand: ["Test Rig"], battlefield: ["Grizzly Bears", "Hill Giant", { card: "Test Blade", attachedTo: "Grizzly Bears" }] }, {}] },
    do: [{ cast: "Test Rig" }, { targets: ["Test Blade"] }, { targets: ["Hill Giant"] }, { resolve: true }],
    expect: [{ attached: "Test Blade", to: "Hill Giant" }],
  });
});

describe("702.95: soulbond", () => {
  run("pairing as it enters gives both creatures the bonus", {
    setup: { seats: [{ hand: ["Test Partner"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Partner" }, { resolve: true }, { resolve: true }, { yes: true }],
    expect: [{ chars: "Test Partner", power: 2, toughness: 2 }, { chars: "Grizzly Bears", power: 3, toughness: 3 }, { event: "paired" }],
  });
  run("the pair ends when one leaves the battlefield", {
    setup: { seats: [{ hand: ["Test Partner", "Test Bury"], battlefield: ["Grizzly Bears", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Partner" }, { resolve: true }, { resolve: true }, { yes: true }, { choose: ["Grizzly Bears"] }, { cast: "Test Bury" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ chars: "Test Partner", power: 1, toughness: 1 }, { chars: "Hill Giant", power: 3, toughness: 3 }],
  });
});

describe("702.103: bestow", () => {
  run("cast bestowed, it's an Aura attached to the creature and not a creature", {
    setup: { seats: [{ hand: ["Test Sprite"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Sprite", via: "bestow" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ attached: "Test Sprite", to: "Grizzly Bears" }, { chars: "Grizzly Bears", power: 4, toughness: 4 }, { chars: "Test Sprite", notTypes: ["Creature"], subtypes: ["Aura"] }],
  });
  run("when the creature leaves, it stays as a creature (702.103f)", {
    setup: { seats: [{ hand: ["Test Sprite", "Test Bury"], battlefield: ["Grizzly Bears", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Sprite", via: "bestow" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { cast: "Test Bury" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Sprite"] }, { chars: "Test Sprite", types: ["Creature"], power: 1, toughness: 1 }, { attached: "Test Sprite", to: null }],
  });
  run("its target gone on resolution, it resolves as a creature (702.103e)", {
    setup: { seats: [{ hand: ["Test Sprite", "Test Bury"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Sprite", via: "bestow" }, { targets: ["Grizzly Bears"] }, { cast: "Test Bury" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Sprite"] }, { chars: "Test Sprite", types: ["Creature"] }],
  });
});

describe("303.4, 704.5m: an Aura enchanting a card in a graveyard", () => {
  run("it stays on the battlefield attached to the card", {
    setup: { seats: [{ hand: ["Test Grave Mark"], graveyard: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Grave Mark" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Grave Mark"] }, { attached: "Test Grave Mark", to: "Grizzly Bears" }],
  });
  run("when the card leaves the graveyard, the Aura goes to the graveyard", {
    setup: { seats: [{ hand: ["Test Grave Mark", "Test Unearth"], graveyard: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Grave Mark" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { cast: "Test Unearth" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Grave Mark"] }, { zone: "exile", has: ["Grizzly Bears"] }],
  });
});

describe("601.3, 514.3a: as though it had flash, sacrificed at cleanup", () => {
  run("cast on an opponent's turn, it's sacrificed at the next cleanup step", {
    setup: { seats: [{ hand: ["Test Wake"] }, {}], active: 1 },
    do: [{ pass: true }, { cast: "Test Wake", seat: 0 }, { resolve: true }, { check: [{ zone: "battlefield", seat: 0, has: ["Test Wake"] }] }, { passTo: { seat: 0, step: "upkeep" } }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Wake"] }],
  });
  run("cast at sorcery speed, it stays", {
    setup: { seats: [{ hand: ["Test Wake"] }, {}] },
    do: [{ cast: "Test Wake" }, { resolve: true }, { passTo: { seat: 1, step: "upkeep" } }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Wake"] }],
  });
});

describe("111.10c: Gold tokens", () => {
  run("a Gold is sacrificed for one mana of any color", {
    setup: { seats: [{ hand: ["Test Mint"] }, {}] },
    do: [{ cast: "Test Mint" }, { resolve: true }, { check: [{ chars: "Gold", types: ["Artifact"], subtypes: ["Gold"] }] }, { mana: "Gold", ability: 0, color: "G" }],
    expect: [{ pool: { G: 1 } }, { zone: "battlefield", seat: 0, count: 0 }],
  });
});
