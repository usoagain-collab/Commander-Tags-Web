// Engine 0.18.0 blocks. Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const anyTarget = { anyOf: [{ type: ["creature", "planeswalker", "battle"] }, { kind: "player" }] };

const TEST_CARDS: CardDef[] = [
  // 700.2d: the same mode more than once; 700.2i: pawprints
  scripted("Test Thrice", "Sorcery", "{R}", [spell([], { modes: { count: { min: 1, max: 3 }, repeat: true, options: [{ effect: [{ gainLife: 1 }] }, { effect: [{ draw: 1 }] }] } })]),
  scripted("Test Once Each", "Sorcery", "{R}", [spell([], { modes: { count: { min: 1, max: 2 }, options: [{ effect: [{ gainLife: 1 }] }, { effect: [{ draw: 1 }] }] } })]),
  scripted("Test Paws", "Sorcery", "{G}", [spell([], { modes: { pawprints: 3, repeat: true, options: [{ pawprints: 1, effect: [{ gainLife: 1 }] }, { pawprints: 2, effect: [{ gainLife: 5 }] }] } })]),
  // 106.4 (lasts), keepMana
  scripted("Test Lasting Ritual", "Instant", "{B}", [spell([{ addMana: { mana: { oneOf: ["B"], amount: 3 }, lasts: "endOfTurn" } }])]),
  scripted("Test Upwelling", "Enchantment", "{1}", [stat({ ruleEffect: { keepMana: { players: "you", mana: ["G"] } } })]),
  // 702.189 firebending
  scripted("Test Firebender", "Creature — Human", "{1}", [kw("firebending", { amount: 2 })], "1/1"),
  // 508.1c, 509.1b: attack and block limits
  scripted("Test Crawlway", "Enchantment", "{1}", [stat({ ruleEffect: { maxAttackers: { count: 1, you: true } } })]),
  scripted("Test Arbiter", "Enchantment", "{1}", [stat({ ruleEffect: { maxAttackers: { count: 1 } } }), stat({ ruleEffect: { maxBlockers: { count: 1 } } })]),
  // 605.1a mana ability from the hand
  scripted("Test Spirit Guide", "Creature — Spirit", "{2}{R}", [{ kind: "mana", zone: "hand", cost: [{ exile: { object: "self" } }], add: "{R}" }], "2/2"),
  // 613.1f layer 6: can't have
  scripted("Test Grounding", "Enchantment", "{1}", [stat({ continuous: { layer: "6", affects: { type: "creature" }, do: { cantHave: [{ keyword: "flying" }] } } })]),
  scripted("Test Wings", "Instant", "{U}", [spell([{ continuous: { layer: "6", affects: "$t", do: { gainAbility: [{ keyword: "flying" }] }, duration: "endOfTurn" } }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // 702.52 dredge; 614 optional replacement
  scripted("Test Dredger", "Creature — Zombie", "{1}", [kw("dredge", { amount: 2 })], "1/1"),
  // 702.89 umbra armor, 120.6 removeDamage
  scripted("Test Umbra", "Enchantment — Aura", "{1}", [kw("enchant", { select: { type: "creature" } }), kw("umbraArmor")]),
  scripted("Test Ping", "Instant", "{R}", [spell([{ dealDamage: { amount: 2, to: "$t" } }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  scripted("Test Mend", "Instant", "{W}", [spell([{ removeDamage: "$t" }], { targets: [{ id: "t", select: { type: "creature" } }] })]),
  // 610.3 exile until this leaves the battlefield
  scripted("Test Disenchant", "Instant", "{B}", [spell([{ destroy: "$t" }], { targets: [{ id: "t", select: { type: "enchantment" } }] })]),
  scripted("Test Warden", "Enchantment", "{1}", [trig({ event: "enters", object: "self" }, [{ exile: { object: "$t", untilLeaves: true } }], { targets: [{ id: "t", select: { type: "creature", controller: "opponent" } }] })]),
  // 702.75 hideaway
  scripted("Test Hideout", "Land", null, [kw("hideaway", { amount: 3 }), { kind: "activated", cost: ["tap"], effect: [{ castSpell: { objects: { select: { linked: "hideaway", zone: "exile" } }, free: true, optional: false } }] }]),
  // 702.151 reconfigure
  scripted("Test Rig", "Artifact Creature — Equipment Lizard", "{1}", [stat({ continuous: { layer: "7c", affects: { attachedTo: "self" }, do: { modifyPT: [2, 0] } } }), kw("reconfigure", { cost: "{1}" })], "1/1"),
  // 702.33c multikicker
  scripted("Test Volley", "Sorcery", "{R}", [kw("multikicker", { cost: "{1}" }), spell([{ dealDamage: { amount: 1, to: "$t" } }], { targets: [{ id: "t", count: { min: { add: [1, { timesKicked: true }] }, max: { add: [1, { timesKicked: true }] } }, select: anyTarget }] })]),
  scripted("Test Battery", "Artifact", "{0}", [kw("multikicker", { cost: "{1}" }), { kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: { enterWithCounters: { kind: "charge", amount: { timesKicked: true } } } }]),
  // 508.3d whenever a player attacks
  scripted("Test Watchtower", "Enchantment", "{1}", [trig({ event: "playerAttacks", player: "opponent" }, [{ gainLife: 1 }]), trig({ event: "playerAttacks", player: "any", defender: "you" }, [{ gainLife: 10 }])]),
  // 122.1 player counters
  scripted("Test Mentor", "Enchantment", "{1}", [trig({ event: "dies", object: { type: "creature", controller: "you" } }, [{ addCounters: { on: { select: { kind: "player", player: "you" } }, kind: "experience" } }]), { kind: "activated", cost: "{0}", effect: [{ gainLife: { amount: { counters: { on: { select: { kind: "player", player: "you" } }, kind: "experience" } } } }] }]),
  scripted("Test Proliferate", "Sorcery", "{U}", [spell([{ proliferate: {} }])]),
  // 702.34a granted flashback
  scripted("Test Recollect", "Sorcery", "{U}", [spell([{ grantFlashback: { objects: "$t" } }], { targets: [{ id: "t", select: { zone: "graveyard", owner: "you", kind: "card", type: ["instant", "sorcery"] } }] })]),
  // 702.88 rebound
  scripted("Test Rebound", "Instant", "{W}", [kw("rebound"), spell([{ gainLife: 2 }])]),
  // 702.62 suspend
  scripted("Test Sleeper", "Creature — Beast", "{5}{G}", [kw("suspend", { count: 2, cost: "{G}" })], "4/4"),
  // 609.4b: spend mana as though it were mana of any color
  scripted("Test Prism", "Artifact", "{1}", [stat({ ruleEffect: { spendAnyColor: {} } })]),
  scripted("Test Lattice", "Artifact", "{1}", [stat({ ruleEffect: { spendAnyColor: { players: "each" } } })]),
  scripted("Test Tuning Fork", "Artifact", "{1}", [stat({ ruleEffect: { spendAnyColor: { abilities: true } } })]),
  scripted("Test Druid", "Creature — Elf", "{G}", [{ kind: "activated", cost: "{G}", effect: [{ gainLife: 3 }] }], "1/1"),
  scripted("Test Void", "Sorcery", "{C}", [spell([{ gainLife: 2 }])]),
  scripted("Test Raider", "Sorcery", "{R}", [spell([{ look: { top: 1, player: "$p", as: "seen" } }, { exile: { objects: "$seen", as: "ex" } }, { grantPermission: { objects: "$ex", what: "spells", anyColor: true } }], { targets: [{ id: "p", select: { kind: "player", player: "opponent" } }] })]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.KILL, TC.QUICK_SPELL, TC.SLOW_SPELL, TC.COLOSSUS, TC.DRAKE];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

const BAD_ID = "00000000-0000-0000-0000-000000000000";
const bad = (abilities: unknown[]) => validateScript({ schema: "dg-card/1", oracleId: BAD_ID, name: "Bad", faces: [{ abilities }] } as never, { name: "Bad", faces: 1 });

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: BAD_ID }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema refuses misplaced 0.18.0 fields", () => {
  expect(bad([trig({ event: "attacks", object: "self", defender: "you" }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([trig({ event: "putCounters", on: "self", last: true }, [{ draw: 1 }])]).ok).toBe(false);
  expect(bad([spell([{ draw: { timesKicked: false } }])]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { maxAttackers: { count: 1, who: "you" } } })]).ok).toBe(false);
  expect(bad([stat({ ruleEffect: { maxBlockers: { count: 1, you: true } } })]).ok).toBe(false);
  expect(bad([spell([{ addMana: { mana: { oneOf: ["R"] }, lasts: "forever" } }])]).ok).toBe(false);
  expect(bad([{ kind: "replacement", replaces: { event: "draw", player: "you" }, with: { instead: [] }, optional: "yes" }]).ok).toBe(false);
  expect(bad([kw("dredge")]).ok).toBe(false);
  expect(bad([kw("suspend", { count: 2 })]).ok).toBe(false);
  // a countersRemoved pattern with last is fine
  expect(bad([trig({ event: "countersRemoved", object: "self", kind: "time", last: true }, [{ draw: 1 }])]).ok).toBe(true);
});

describe("modes: the same mode more than once, pawprints (700.2d, 700.2i)", () => {
  run("repeat: one mode chosen three times happens three times", {
    setup: { seats: [{ hand: ["Test Thrice"], battlefield: ["Mountain"] }, {}] },
    do: [{ cast: "Test Thrice" }, { modes: [0, 0, 0] }, { resolve: true }],
    expect: [{ life: [43, 40] }],
  });
  run("without repeat a mode can't be chosen twice", {
    setup: { seats: [{ hand: ["Test Once Each"], battlefield: ["Mountain"] }, {}] },
    do: [{ cast: "Test Once Each" }, { refused: { modes: [0, 0] } }, { modes: [0, 1] }, { resolve: true }],
    expect: [{ life: [41, 40] }, { handSize: 1 }],
  });
  run("pawprints: modes whose pawprints add up to the limit", {
    setup: { seats: [{ hand: ["Test Paws"], battlefield: ["Forest"] }, {}] },
    do: [{ cast: "Test Paws" }, { refused: { modes: [1, 1] } }, { modes: [0, 1] }, { resolve: true }],
    expect: [{ life: [46, 40] }],
  });
});

describe("mana that stays (106.4)", () => {
  run("lasts endOfTurn: the mana is still there in the next step", {
    setup: { seats: [{ hand: ["Test Lasting Ritual"], battlefield: ["Swamp"] }, {}] },
    do: [{ cast: "Test Lasting Ritual" }, { resolve: true }, { passTo: { seat: 0, step: "beginCombat" } }],
    expect: [{ pool: { B: 3 } }],
  });
  run("lasts endOfTurn: gone at the end of the turn", {
    setup: { seats: [{ hand: ["Test Lasting Ritual"], battlefield: ["Swamp"] }, {}] },
    do: [{ cast: "Test Lasting Ritual" }, { resolve: true }, { passTo: { seat: 1, step: "upkeep" } }],
    expect: [{ pool: { B: 0 }, seat: 0 }],
  });
  run("keepMana: green mana stays as steps end, other mana empties", {
    setup: { seats: [{ battlefield: ["Test Upwelling", "Forest", "Swamp"] }, {}] },
    do: [{ mana: "Forest" }, { mana: "Swamp" }, { passTo: { seat: 0, step: "beginCombat" } }],
    expect: [{ pool: { G: 1, B: 0 } }],
  });
  run("firebending 2: attacking adds {R}{R} that lasts through combat", {
    setup: { seats: [{ battlefield: ["Test Firebender"] }, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Test Firebender": "player:1" } }, { resolve: true }, { passTo: { seat: 0, step: "combatDamage" } }, { check: [{ pool: { R: 2 } }] }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ pool: { R: 0 } }],
  });
});

describe("attack and block limits (508.1c, 509.1b)", () => {
  run("maxAttackers you: only one creature can attack the rule's controller", {
    setup: { seats: [{ battlefield: ["Test Crawlway"] }, { battlefield: ["Grizzly Bears", "Hill Giant"] }], active: 1 },
    do: [{ passTo: { seat: 1, step: "declareAttackers", decision: "declareAttackers" } }, { refused: { attack: { "Grizzly Bears": "player:0", "Hill Giant": "player:0" } } }, { attack: { "Hill Giant": "player:0" } }, { passTo: { seat: 1, step: "main2" } }],
    expect: [{ life: [37, 40] }],
  });
  run("maxAttackers and maxBlockers for everyone", {
    setup: { seats: [{ battlefield: ["Test Arbiter", "Grizzly Bears", "Savannah Lions"] }, { battlefield: ["Hill Giant", "Big Colossus"] }] },
    do: [
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { refused: { attack: { "Grizzly Bears": "player:1", "Savannah Lions": "player:1" } } },
      { attack: { "Grizzly Bears": "player:1" } },
      { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } },
      { refused: { block: [["Hill Giant", "Grizzly Bears"], ["Big Colossus", "Grizzly Bears"]] } },
      { block: [["Hill Giant", "Grizzly Bears"]] },
    ],
    expect: [{ decision: "priority" }],
  });
});

describe("mana abilities from the hand (605.1a)", () => {
  run("exiling the card pays for a spell", {
    setup: { seats: [{ hand: ["Test Spirit Guide", "Hill Giant"], battlefield: ["Mountain", "Mountain", "Mountain"] }, {}] },
    do: [{ cast: "Hill Giant" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Hill Giant"] }, { zone: "exile", has: ["Test Spirit Guide"] }],
  });
});

describe("can't have an ability (layer 6)", () => {
  run("cantHave flying wins over a later grant", {
    setup: { seats: [{ hand: ["Test Wings"], battlefield: ["Test Grounding", "Island", "Grizzly Bears"] }, { battlefield: ["Sky Drake"] }] },
    do: [{ check: [{ keywords: "Sky Drake", lacks: ["flying"] }] }, { cast: "Test Wings" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ keywords: "Grizzly Bears", lacks: ["flying"] }],
  });
});

describe("dredge, umbra armor, removeDamage (702.52, 702.89, 120.6)", () => {
  run("dredge: yes mills two and returns it instead of the draw", {
    setup: { seats: [{ graveyard: ["Test Dredger"], library: ["Forest", "Plains", "Swamp"] }, {}] },
    do: [{ passTo: { seat: 1, step: "main1" } }, { passTo: { decision: "yesNo" } }, { yes: true }],
    expect: [{ zone: "hand", seat: 0, has: ["Test Dredger"], count: 1 }, { librarySize: 1 }],
  });
  run("dredge: no draws normally", {
    setup: { seats: [{ graveyard: ["Test Dredger"], library: ["Forest", "Plains", "Swamp"] }, {}] },
    do: [{ passTo: { seat: 1, step: "main1" } }, { passTo: { decision: "yesNo" } }, { yes: false }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Dredger"] }, { handSize: 1 }, { librarySize: 2 }],
  });
  run("umbra armor: destroying the creature destroys the Aura instead", {
    setup: { seats: [{ hand: ["Test Kill"], battlefield: ["Swamp", "Grizzly Bears", { card: "Test Umbra", attachedTo: "Grizzly Bears" }] }, {}] },
    do: [{ cast: "Test Kill" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }, { zone: "graveyard", seat: 0, has: ["Test Umbra", "Test Kill"] }],
  });
  run("removeDamage: the damage on the creature is gone", {
    setup: { seats: [{ hand: ["Test Ping", "Test Mend"], battlefield: ["Plains", "Mountain", "Hill Giant"] }, {}] },
    do: [{ cast: "Test Ping" }, { targets: ["Hill Giant"] }, { resolve: true }, { check: [{ damage: "Hill Giant", is: 2 }] }, { cast: "Test Mend" }, { targets: ["Hill Giant"] }, { resolve: true }],
    expect: [{ damage: "Hill Giant", is: 0 }],
  });
});

describe("exile until this leaves the battlefield (610.3)", () => {
  run("the exiled creature returns when the source is destroyed", {
    setup: { seats: [{ hand: ["Test Warden", "Test Disenchant"], battlefield: ["Swamp", "Swamp"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Test Warden" }, { resolve: true }, { targets: ["Hill Giant"] }, { resolve: true }, { check: [{ zone: "exile", has: ["Hill Giant"] }] }, { cast: "Test Disenchant" }, { targets: ["Test Warden"] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 1, has: ["Hill Giant"] }, { zone: "exile", count: 0 }],
  });
  run("610.3c: the source already left, so nothing is exiled", {
    setup: { seats: [{ hand: ["Test Warden", "Test Disenchant"], battlefield: ["Swamp", "Swamp"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Test Warden" }, { resolve: true }, { targets: ["Hill Giant"] }, { cast: "Test Disenchant" }, { targets: ["Test Warden"] }, { resolve: true }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 1, has: ["Hill Giant"] }, { zone: "exile", count: 0 }],
  });
});

describe("hideaway and a forced castSpell (702.75)", () => {
  run("hideaway exiles one of the top three face down; the rest go to the bottom", {
    setup: { seats: [{ hand: ["Test Hideout"], library: ["Hill Giant", "Forest", "Island", "Swamp", "Plains"] }, {}] },
    do: [{ play: "Test Hideout" }, { resolve: true }, { check: [{ choices: ["Hill Giant", "Forest", "Island"], notChoices: ["Swamp", "Plains"] }] }, { choose: ["Hill Giant"] }],
    expect: [{ zone: "exile", has: ["Hill Giant"] }, { librarySize: 4 }, { top: ["Swamp", "Plains"] }],
  });
  run("castSpell optional: false with one card casts it without a question", {
    setup: { seats: [{ hand: ["Test Hideout"], library: ["Hill Giant", "Forest", "Island"] }, {}] },
    do: [{ play: "Test Hideout" }, { resolve: true }, { choose: ["Hill Giant"] }, { activate: "Test Hideout", ability: 0 }, { resolve: true }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Hill Giant"] }],
  });
});

describe("reconfigure (702.151)", () => {
  run("attached, it isn't a creature; unattached, it is again", {
    setup: { seats: [{ battlefield: ["Test Rig", "Grizzly Bears", "Forest", "Forest"] }, {}] },
    do: [
      { activate: "Test Rig", ability: 0 },
      { targets: ["Grizzly Bears"] },
      { resolve: true },
      { check: [{ attached: "Test Rig", to: "Grizzly Bears" }, { chars: "Test Rig", notTypes: ["Creature"] }, { chars: "Grizzly Bears", power: 4, toughness: 2 }] },
      { activate: "Test Rig", ability: 1 },
      { resolve: true },
    ],
    expect: [{ chars: "Test Rig", types: ["Artifact", "Creature"] }, { chars: "Grizzly Bears", power: 2, toughness: 2 }],
  });
  run("unattach can't be activated while unattached", {
    setup: { seats: [{ battlefield: ["Test Rig", "Forest"] }, {}] },
    do: [{ refused: { activate: "Test Rig", ability: 1 } }],
    expect: [{ chars: "Test Rig", types: ["Artifact", "Creature"] }],
  });
});

describe("multikicker (702.33c)", () => {
  run("kicked twice: three targets", {
    setup: { seats: [{ hand: ["Test Volley"], battlefield: ["Mountain", "Mountain", "Mountain"] }, { battlefield: ["Grizzly Bears"] }, {}] },
    do: [{ cast: "Test Volley" }, { check: [{ decision: "chooseX" }] }, { number: 2 }, { targets: ["player:1", "player:2", "Grizzly Bears"] }, { resolve: true }],
    expect: [{ life: [40, 39, 39] }, { damage: "Grizzly Bears", is: 1 }],
  });
  run("enters with a counter for each kick", {
    setup: { seats: [{ hand: ["Test Battery"], battlefield: ["Mountain", "Mountain", "Mountain"] }, {}] },
    do: [{ cast: "Test Battery" }, { number: 3 }, { resolve: true }],
    expect: [{ counters: "Test Battery", kind: "charge", is: 3 }],
  });
});

describe("whenever a player attacks (508.3d)", () => {
  run("an opponent's attack triggers once, and once more for attacking you", {
    setup: { seats: [{ battlefield: ["Test Watchtower"] }, { battlefield: ["Grizzly Bears", "Savannah Lions"] }, {}], active: 1 },
    do: [{ passTo: { seat: 1, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "player:0", "Savannah Lions": "player:2" } }, { check: [{ decision: "orderTriggers" }] }, { default: true }, { check: [{ stack: 2 }] }, { resolve: true }, { resolve: true }],
    expect: [{ life: [51, 40, 40] }],
  });
  run("attacking another player doesn't trigger the defender: you pattern", {
    setup: { seats: [{ battlefield: ["Test Watchtower"] }, { battlefield: ["Grizzly Bears"] }, {}], active: 1 },
    do: [{ passTo: { seat: 1, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "player:2" } }, { check: [{ stack: 1 }] }, { resolve: true }],
    expect: [{ life: [41, 40, 40] }],
  });
});

describe("player counters (122.1)", () => {
  run("experience counters are counted, and proliferate adds one", {
    setup: { seats: [{ hand: ["Test Kill", "Test Proliferate"], battlefield: ["Test Mentor", "Grizzly Bears", "Swamp", "Island"] }, {}] },
    do: [{ cast: "Test Kill" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { resolve: true }, { cast: "Test Proliferate" }, { resolve: true }, { activate: "Test Mentor", ability: 0 }, { resolve: true }],
    expect: [{ life: [42, 40] }],
  });
});

describe("granted flashback, rebound (702.34a, 702.88)", () => {
  run("the card gains flashback for its mana cost, and is exiled after", {
    setup: { seats: [{ hand: ["Test Recollect"], graveyard: ["Slow Thought"], battlefield: ["Island", "Swamp", "Swamp"] }, {}] },
    do: [{ cast: "Test Recollect" }, { targets: ["Slow Thought"] }, { resolve: true }, { cast: "Slow Thought", via: "flashback" }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Slow Thought"] }, { tapped: "Swamp", is: true }],
  });
  run("rebound: cast from hand, exiled, cast again at the next upkeep", {
    setup: { seats: [{ hand: ["Test Rebound"], battlefield: ["Plains"] }, {}] },
    do: [{ cast: "Test Rebound" }, { resolve: true }, { check: [{ zone: "exile", has: ["Test Rebound"] }] }, { passTo: { seat: 0, step: "upkeep" } }, { resolve: true }, { yes: true }, { resolve: true }],
    expect: [{ life: [44, 40] }, { zone: "graveyard", seat: 0, has: ["Test Rebound"] }],
  });
  run("rebound: cast from the graveyard it isn't exiled", {
    setup: { seats: [{ hand: ["Test Recollect"], graveyard: ["Test Rebound"], battlefield: ["Island", "Plains"] }, {}] },
    do: [{ cast: "Test Recollect" }, { targets: ["Test Rebound"] }, { resolve: true }, { cast: "Test Rebound", via: "flashback" }, { resolve: true }],
    expect: [{ life: [42, 40] }, { zone: "exile", has: ["Test Rebound"] }, { stack: 0 }],
  });
});

describe("suspend (702.62, 116.2f)", () => {
  run("the special action exiles it with time counters; it is cast free with haste when the last comes off", {
    setup: { seats: [{ hand: ["Test Sleeper"], battlefield: ["Forest"] }, {}] },
    do: [
      { special: "suspend", card: "Test Sleeper" },
      { check: [{ zone: "exile", has: ["Test Sleeper"] }, { counters: "Test Sleeper", kind: "time", is: 2 }, { tapped: "Forest" }] },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "main1" } },
      { check: [{ counters: "Test Sleeper", kind: "time", is: 1 }] },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { decision: "chooseObjects" } },
      { choose: ["Test Sleeper"] },
      { resolve: true },
    ],
    expect: [{ zone: "battlefield", seat: 0, has: ["Test Sleeper"] }, { keywords: "Test Sleeper", has: ["haste"] }],
  });
  run("suspend needs its cost paid", {
    setup: { seats: [{ hand: ["Test Sleeper"], battlefield: ["Island"] }, {}] },
    do: [{ refused: { special: "suspend", card: "Test Sleeper" } }],
    expect: [{ zone: "hand", seat: 0, has: ["Test Sleeper"] }],
  });
});

describe("spend mana as though it were mana of any color (609.4b)", () => {
  run("Test Prism: your red mana pays the {G} of Grizzly Bears", {
    setup: { seats: [{ hand: ["Grizzly Bears"], battlefield: ["Test Prism", "Mountain", "Mountain"] }, {}] },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Grizzly Bears"] }],
  });
  run("Test Prism covers only its controller: the opponent's Mountains can't pay {G}", {
    setup: { seats: [{ battlefield: ["Test Prism"] }, { hand: ["Grizzly Bears"], battlefield: ["Mountain", "Mountain"] }], active: 1 },
    do: [{ cast: "Grizzly Bears" }],
    expect: [{ event: "castRolledBack" }, { zone: "hand", seat: 1, has: ["Grizzly Bears"] }],
  });
  run("players: each covers the opponent too", {
    setup: { seats: [{ battlefield: ["Test Lattice"] }, { hand: ["Grizzly Bears"], battlefield: ["Mountain", "Mountain"] }], active: 1 },
    do: [{ cast: "Grizzly Bears" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 1, has: ["Grizzly Bears"] }],
  });
  run("{C} still needs colorless mana (107.4c)", {
    setup: { seats: [{ hand: ["Test Void"], battlefield: ["Test Prism", "Forest"] }, {}] },
    do: [{ cast: "Test Void" }],
    expect: [{ event: "castRolledBack" }, { zone: "hand", seat: 0, has: ["Test Void"] }],
  });
  run("abilities: true covers activated abilities, not spells", {
    setup: { seats: [{ hand: ["Grizzly Bears"], battlefield: ["Test Tuning Fork", "Test Druid", "Mountain", "Mountain"] }, {}] },
    do: [{ activate: "Test Druid", ability: 0 }, { resolve: true }, { cast: "Grizzly Bears" }],
    expect: [{ life: [43, 40] }, { event: "castRolledBack" }, { zone: "hand", seat: 0, has: ["Grizzly Bears"] }],
  });
  run("grantPermission anyColor: a blue card exiled from the opponent's library is cast with Mountains", {
    setup: { seats: [{ hand: ["Test Raider"], battlefield: ["Mountain", "Mountain", "Mountain", "Mountain", "Mountain", "Mountain"] }, { library: ["Sky Drake"] }] },
    do: [{ cast: "Test Raider" }, { targets: ["player:1"] }, { resolve: true }, { cast: "Sky Drake@1" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Sky Drake"] }],
  });
});
