// Engine 0.36.0: the engine round after cards 5001-6000. Rule fixes (discover by another player, {Q} and summoning
// sickness, 701.28f, 508.4 for tokens entering attacking, lasting mana in every addMana form, protection dropping
// Auras and Equipment, X in an unless payLife, nextUntapStep over several controllers, wasCast in a static's if,
// controller "defending" / "active" in selectors), turn memory (turnCount, thisTurn, movedThisTurn and friends,
// castLastTurn), "for the first time each turn", manifest dread, meld, venture into the dungeon and the initiative.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { validateScript } from "./lang/validate";
import { DUNGEONS } from "./dungeons";
import { face } from "./cards";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, GameState } from "./types";

const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effects: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "static", effects, ...extra });
const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const act = (cost: unknown, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "activated", cost, effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const creatureTarget = { id: "t", select: { type: "creature" } };
const opponentTarget = { id: "p", select: { kind: "player", player: "opponent" } };

const TEST_CARDS: CardDef[] = [
  // discover by another player (Zoyowa's Justice)
  scripted("Test Gift Discover", "Sorcery", "{0}", [spell([{ discover: { amount: 3, player: "$p" } }], { targets: [opponentTarget] })]),
  // {Q}
  scripted("Test Untapper", "Creature — Human", "{0}", [act(["untap"], [{ gainLife: 1 }])], "1/1"),
  // 701.28f
  {
    oracleId: "test-flipper",
    layout: "transform",
    faces: [face({ name: "Test Day Flipper", typeLine: "Creature — Human", manaCost: "{1}", power: "1", toughness: "1" }), face({ name: "Test Night Flipper", typeLine: "Creature — Werewolf", manaCost: null, power: "5", toughness: "5" })],
    script: { schema: "dg-card/1", oracleId: "test-flipper", name: "Test Day Flipper // Test Night Flipper", faces: [{ abilities: [act("{0}", [{ transform: "self" }])] }, { abilities: [act("{0}", [{ transform: "self" }])] }] } as unknown as CardDef["script"],
  },
  // 508.4
  scripted("Test Rally", "Creature — Human", "{0}", [trig({ event: "attacks", object: "self" }, [{ createToken: { token: { id: "w", name: "Test Warrior", types: ["creature"], subtypes: ["Warrior"], colors: ["W"], pt: [1, 1] }, attacking: true } }])], "2/2"),
  // lasting mana in a combination (Radha)
  scripted("Test Radha", "Instant", "{0}", [spell([{ addMana: { mana: { combination: ["R", "G"], amount: 2 }, lasts: "endOfTurn" } }])]),
  // protection drops Auras and Equipment
  scripted("Test Red Aura", "Enchantment — Aura", "{R}", [{ kind: "keyword", keyword: "enchant", select: { type: "creature" } }]),
  scripted("Test Club", "Artifact — Equipment", "{0}", [kw("equip", { cost: "{0}" })]),
  scripted("Test Pro Red", "Instant", "{0}", [spell([{ continuous: { layer: "6", affects: "$t", do: { gainAbility: [{ keyword: "protection", from: ["red"] }] }, duration: "endOfTurn" } }], { targets: [creatureTarget] })]),
  scripted("Test Pro Colorless", "Instant", "{0}", [spell([{ continuous: { layer: "6", affects: "$t", do: { gainAbility: [{ keyword: "protection", from: ["colorless"] }] }, duration: "endOfTurn" } }], { targets: [creatureTarget] })]),
  scripted("Test Blessing", "Instant", "{0}", [spell([{ continuous: { layer: "6", affects: "$t", do: { gainAbility: [{ keyword: "protection", from: ["red"], keepsAttached: "you" }] }, duration: "endOfTurn" } }], { targets: [creatureTarget] })]),
  // X in an unless payLife (Killing Wave)
  scripted("Test Wave", "Sorcery", "{X}", [spell([{ unless: { player: "$p", pay: [{ payLife: { x: true } }], then: [{ sacrifice: { select: { type: "creature" }, player: "$p" } }] } }], { targets: [opponentTarget] })]),
  // nextUntapStep over several controllers (Tangle)
  scripted("Test Tangle", "Instant", "{0}", [spell([{ tap: { select: { type: "creature" } } }, { ruleEffect: { doesntUntap: { select: { type: "creature" } }, duration: "nextUntapStep" } }])]),
  // wasCast in a static's if
  scripted("Test Proud", "Creature — Human", "{0}", [stat([{ continuous: { affects: "self", do: { modifyPT: [2, 2] } } }], { if: { wasCast: true } })], "1/1"),
  // turn memory
  scripted("Test Edict", "Sorcery", "{0}", [spell([{ sacrifice: { select: { type: "creature" }, count: 1 } }])]),
  scripted("Test Count Sacrifices", "Sorcery", "{0}", [spell([{ gainLife: { amount: { turnCount: { of: "sacrifices", player: "you" } } } }, { if: { thisTurn: { of: "sacrifices" } }, then: [{ gainLife: 5 }] }])]),
  scripted("Test Count Moved", "Sorcery", "{0}", [spell([{ gainLife: { amount: { count: { type: "creature", zone: "graveyard", movedThisTurn: { from: "battlefield" } } } } }])]),
  scripted("Test Last Turn", "Instant", "{0}", [spell([{ gainLife: { amount: { castLastTurn: true } } }])]),
  // for the first time each turn
  scripted("Test First Cast", "Enchantment", "{0}", [trig({ event: "cast", by: "you", firstTimeEachTurn: true }, [{ gainLife: 3 }])]),
  scripted("Test First Creature", "Enchantment", "{0}", [trig({ event: "cast", by: "you", object: { type: "creature" }, firstTimeEachTurn: true }, [{ gainLife: 3 }])]),
  // manifest dread
  scripted("Test Dread", "Sorcery", "{0}", [spell([{ manifestDread: { player: "you" } }])]),
  scripted("Test Dread Watcher", "Enchantment", "{0}", [trig({ event: "manifestsDread", player: "you" }, [{ gainLife: 2 }])]),
  // meld
  scripted("Test Meld Half", "Creature — Human", "{2}", [act("{0}", [{ meld: { with: { select: { name: "Test Meld Other", controller: "you" } }, into: { id: "m", name: "Test Melded", types: ["creature"], subtypes: ["Horror"], colors: ["B"], pt: [9, 9] } } }])], "2/2"),
  scripted("Test Meld Other", "Creature — Human", "{3}", [], "3/3"),
  scripted("Test Murder", "Instant", "{0}", [spell([{ destroy: "$t" }], { targets: [creatureTarget] })]),
  // venture, dungeons, the initiative
  scripted("Test Venturer", "Artifact", "{0}", [act("{0}", [{ venture: { player: "you" } }]), act("{0}", [{ if: { completedDungeon: "you" }, then: [{ gainLife: 10 }] }])]),
  scripted("Test Initiative", "Sorcery", "{0}", [spell([{ takeInitiative: { player: "you" } }])]),
  scripted("Test Leader", "Instant", "{0}", [spell([{ if: { initiative: "you" }, then: [{ gainLife: 4 }] }])]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.HILL_GIANT];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">, more?: (s: GameState) => void) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures, JSON.stringify(r.failures)).toEqual([]);
    more?.(r.state);
  });
}

const toAttack = { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } };

describe("rule fixes", () => {
  run("701.57: a player told to discover casts the card themselves", {
    setup: { seats: [{ hand: ["Test Gift Discover"] }, { library: ["Grizzly Bears", "Forest"] }] },
    do: [{ cast: "Test Gift Discover" }, { targets: ["player:1"] }, { resolve: true }, { check: [{ decision: "yesNo", seat: 1 }] }, { yes: true }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 1, has: ["Grizzly Bears"] }],
  });
  run("302.6: {Q} needs the creature to have been under your control since your turn began", {
    setup: { seats: [{ battlefield: [{ card: "Test Untapper", tapped: true, sick: true }] }, {}] },
    do: [{ refused: { activate: "Test Untapper" }, match: "302.6" }],
    expect: [{ tapped: "Test Untapper", is: true }],
  });
  run("{Q} works on a creature you've had since the turn began", {
    setup: { seats: [{ battlefield: [{ card: "Test Untapper", tapped: true }] }, {}] },
    do: [{ activate: "Test Untapper" }, { resolve: true }],
    expect: [{ tapped: "Test Untapper", is: false }, { life: [41, 40] }],
  });
  run("701.28f: two transform abilities on the stack transform it once", {
    setup: { seats: [{ battlefield: ["Test Day Flipper // Test Night Flipper"] }, {}] },
    do: [{ activate: "Test Day Flipper" }, { activate: "Test Day Flipper" }, { resolve: true }, { resolve: true }],
    expect: [{ chars: "Test Night Flipper", power: 5 }],
  });
  run("508.4: a token entering attacking asks which player it attacks", {
    setup: { seats: [{ battlefield: ["Test Rally"] }, {}, {}] },
    do: [toAttack, { attack: { "Test Rally": "player:1" } }, { resolve: true }, { check: [{ decision: "chooseOpponent", seat: 0 }] }, { player: 2 }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Warrior"] }],
  }, (s) => {
    const token = s.combat!.attackers.find((a) => s.zones.battlefield.includes(a.id) && a.id !== s.combat!.attackers[0].id);
    expect(token?.target).toEqual({ p: 2 });
  });
  run("106.4: mana in any combination that lasts until end of turn", {
    setup: { seats: [{ hand: ["Test Radha"] }, {}] },
    do: [{ cast: "Test Radha" }, { resolve: true }, { color: "R" }, { color: "G" }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ pool: { R: 1, G: 1 }, seat: 0 }],
  });
  run("704.5m: an Aura of a color the creature gains protection from falls off", {
    setup: { seats: [{ hand: ["Test Pro Red"], battlefield: ["Grizzly Bears", { card: "Test Red Aura", attachedTo: "Grizzly Bears" }] }, {}] },
    do: [{ cast: "Test Pro Red" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Red Aura"] }],
  });
  run("704.5n: Equipment it has protection from becomes unattached", {
    setup: { seats: [{ hand: ["Test Pro Colorless"], battlefield: ["Grizzly Bears", { card: "Test Club", attachedTo: "Grizzly Bears" }] }, {}] },
    do: [{ cast: "Test Pro Colorless" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ attached: "Test Club", to: null }, { zone: "battlefield", seat: 0, has: ["Test Club"] }],
  });
  run("keepsAttached you: your own Auras stay", {
    setup: { seats: [{ hand: ["Test Blessing"], battlefield: ["Grizzly Bears", { card: "Test Red Aura", attachedTo: "Grizzly Bears" }] }, {}] },
    do: [{ cast: "Test Blessing" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ attached: "Test Red Aura", to: "Grizzly Bears" }],
  });
  run("118.12: X in an unless payLife is the spell's X", {
    setup: { seats: [{ hand: ["Test Wave"], battlefield: ["Mountain", "Mountain", "Mountain"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Wave" }, { x: 3 }, { targets: ["player:1"] }, { resolve: true }, { pay: "auto" }],
    expect: [{ life: [40, 37] }, { zone: "battlefield", seat: 1, has: ["Grizzly Bears"] }],
  });
  run("502.3: 'its controller's next untap step' ends for each creature on its own controller's untap step", {
    setup: { seats: [{ hand: ["Test Tangle"], battlefield: ["Hill Giant"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [
      { cast: "Test Tangle" },
      { resolve: true },
      { passTo: { seat: 1, step: "main1" } },
      { check: [{ tapped: "Grizzly Bears", is: true }, { tapped: "Hill Giant", is: true }] },
      { passTo: { seat: 0, step: "main1" } },
      { check: [{ tapped: "Hill Giant", is: true }] },
      { passTo: { seat: 1, step: "main1" } },
    ],
    expect: [{ tapped: "Grizzly Bears", is: false }],
  }, (s) => expect(s.effects.filter((e) => e.until === "nextUntapStep")).toEqual([]));
  run("wasCast in a static's if: cast", {
    setup: { seats: [{ hand: ["Test Proud"] }, {}] },
    do: [{ cast: "Test Proud" }, { resolve: true }],
    expect: [{ chars: "Test Proud", power: 3 }],
  });
  run("wasCast in a static's if: not cast", {
    setup: { seats: [{ battlefield: ["Test Proud"] }, {}] },
    expect: [{ chars: "Test Proud", power: 1 }],
  });
  it('selectors take controller "defending" and "active"', () => {
    const script = { schema: "dg-card/1", oracleId: "00000000-0000-4000-8000-000000000001", name: "X", faces: [{ abilities: [trig({ event: "attacks", object: "self" }, [{ gainLife: { amount: { count: { type: "creature", controller: "defending" } } } }, { tap: { select: { type: "creature", controller: "active", other: true } } }])] }] };
    expect(validateScript(script).errors ?? []).toEqual([]);
  });
});

describe("turn memory", () => {
  run("turnCount, thisTurn and movedThisTurn", {
    setup: { seats: [{ hand: ["Test Edict", "Test Count Sacrifices", "Test Count Moved"], battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Edict" }, { resolve: true }, { cast: "Test Count Sacrifices" }, { resolve: true }, { cast: "Test Count Moved" }, { resolve: true }],
    expect: [{ life: [47, 40] }],
  });
  run("thisTurn is false on a turn with nothing sacrificed", {
    setup: { seats: [{ hand: ["Test Count Sacrifices"] }, {}] },
    do: [{ cast: "Test Count Sacrifices" }, { resolve: true }],
    expect: [{ life: [40, 40] }],
  });
  run("castLastTurn counts the spells of the turn before", {
    setup: { seats: [{ hand: ["Grizzly Bears"], battlefield: ["Forest", "Forest"] }, { hand: ["Test Last Turn"] }] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, { cast: "Test Last Turn" }, { resolve: true }],
    expect: [{ life: [40, 41] }],
  });
  run("603.2: for the first time each turn", {
    setup: { seats: [{ hand: ["Test Proud", "Test Proud"], battlefield: ["Test First Cast"] }, {}] },
    do: [{ cast: "Test Proud" }, { resolve: true }, { resolve: true }, { cast: "Test Proud" }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("603.2: the first time counts from the turn's start, even before the ability existed", {
    setup: { seats: [{ hand: ["Test Proud", "Test First Cast", "Test Proud"] }, {}] },
    do: [{ cast: "Test Proud" }, { resolve: true }, { cast: "Test First Cast" }, { resolve: true }, { cast: "Test Proud" }, { resolve: true }],
    expect: [{ life: [40, 40] }],
  });
});

describe("first time each turn, after the first spell resolved", () => {
  run("603.2: an earlier spell that already resolved still counts (as it last was on the stack)", {
    setup: { seats: [{ hand: ["Test Proud", "Test Proud"], battlefield: ["Test First Creature"] }, {}] },
    do: [{ cast: "Test Proud" }, { resolve: true }, { resolve: true }, { cast: "Test Proud" }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
});

describe("manifest dread and meld", () => {
  run("701.62: manifest dread manifests one of the top two, the other goes to the graveyard", {
    setup: { seats: [{ hand: ["Test Dread"], battlefield: ["Test Dread Watcher"], library: ["Hill Giant", "Grizzly Bears", "Forest"] }, {}] },
    do: [{ cast: "Test Dread" }, { resolve: true }, { choose: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ faceDown: "Grizzly Bears", is: true }, { zone: "graveyard", seat: 0, has: ["Hill Giant"] }, { life: [42, 40] }],
  });
  run("701.42: meld two cards into one permanent with both mana costs", {
    setup: { seats: [{ battlefield: ["Test Meld Half", "Test Meld Other"] }, {}] },
    do: [{ activate: "Test Meld Half" }, { resolve: true }],
    expect: [{ chars: "Test Melded", power: 9, manaValue: 5 }, { zone: "battlefield", seat: 0, count: 1 }],
  });
  run("712.4: a melded permanent leaving puts both cards there", {
    setup: { seats: [{ hand: ["Test Murder"], battlefield: ["Test Meld Half", "Test Meld Other"] }, {}] },
    do: [{ activate: "Test Meld Half" }, { resolve: true }, { cast: "Test Murder" }, { targets: ["Test Melded"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Meld Half", "Test Meld Other", "Test Murder"] }, { zone: "battlefield", count: 0 }],
  });
});

describe("dungeons and the initiative", () => {
  it("every room's script validates", () => {
    for (const d of DUNGEONS) {
      const abilities = d.rooms.map((r, i) => ({ kind: "triggered", when: { event: "entersRoom", room: i }, ...(r.targets ? { targets: r.targets } : {}), effect: r.effect }));
      const res = validateScript({ schema: "dg-card/1", oracleId: "00000000-0000-4000-8000-000000000002", name: d.name, faces: [{ abilities }] });
      expect(res.errors ?? [], d.name).toEqual([]);
    }
  });
  run("701.49, 309.7: venture through Lost Mine of Phandelver and complete it", {
    setup: { seats: [{ battlefield: ["Test Venturer"], library: ["Forest", "Forest", "Forest"] }, {}] },
    do: [
      { activate: "Test Venturer" },
      { resolve: true },
      { modes: [0] }, // Lost Mine of Phandelver: Cave Entrance
      { resolve: true },
      { default: true }, // scry 1
      { activate: "Test Venturer" },
      { resolve: true },
      { modes: [0] }, // Goblin Lair
      { resolve: true },
      { check: [{ zone: "battlefield", seat: 0, has: ["Goblin"] }, { zone: "command", has: ["Lost Mine of Phandelver"] }] },
      { activate: "Test Venturer" },
      { resolve: true },
      { modes: [1] }, // Dark Pool
      { resolve: true },
      { check: [{ life: [41, 39] }] },
      { activate: "Test Venturer", ability: 1 },
      { resolve: true },
      { activate: "Test Venturer" },
      { resolve: true }, // Temple of Dumathoin
      { resolve: true },
      { activate: "Test Venturer", ability: 1 },
      { resolve: true },
    ],
    expect: [{ life: [51, 39] }, { handSize: 1, seat: 0 }, { zone: "command", lacks: ["Lost Mine of Phandelver"] }, { event: "dungeonCompleted" }],
  });
  run("727: taking the initiative ventures into Undercity", {
    setup: { seats: [{ hand: ["Test Initiative", "Test Leader"], library: ["Hill Giant", "Forest", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Initiative" }, { resolve: true }, { resolve: true }, { resolve: true }, { choose: ["Forest"] }, { cast: "Test Leader" }, { resolve: true }],
    expect: [{ zone: "hand", seat: 0, has: ["Forest"] }, { zone: "command", has: ["Undercity"] }, { life: [44, 40] }],
  });
});
