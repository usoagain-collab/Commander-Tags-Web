// Engine 0.14.0 blocks. Small test cards, so each test checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import { act, stacked } from "./test-helpers";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, Choice, GameState } from "./types";

const answer = (s: GameState, choice: Choice) => act(s, { kind: "answer", decision: s.pendingDecision!.id, choice });
/** A test card with its own tokens (111.1). */
const withTokens = (c: CardDef, tokens: unknown[]): CardDef => ({ ...c, script: { ...(c.script as object), tokens } as unknown as CardDef["script"] });

const stat = (effect: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ kind: "static", effects: [effect], ...extra });
const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const kw = (keyword: string, extra: Record<string, unknown> = {}) => ({ kind: "keyword", keyword, ...extra });
const endStep = { event: "beginStep", step: "end", turnOf: "you" };
const yourCreatures = { type: "creature", controller: "you" };

const TEST_CARDS: CardDef[] = [
  // turn memory: 119.3 life gained and lost, 120.3 damage taken, 700.4 creatures died, 111.1 tokens created, 508.1 attackers
  scripted("Test Zap", "Instant", "{R}", [spell([{ dealDamage: { amount: 2, to: "$t" } }], { targets: [{ id: "t", select: { kind: "player" } }] })]),
  scripted("Test Salve", "Instant", "{W}", [spell([{ gainLife: 3 }])]),
  scripted("Test Mirror", "Enchantment", "{1}", [trig(endStep, [{ forEach: { player: "opponents", as: "p", do: [{ loseLife: { amount: { lifeLost: "$p" }, player: "$p" } }] } }])]),
  scripted("Test Ledger", "Enchantment", "{1}", [trig(endStep, [{ draw: 1 }], { if: { compare: [{ lifeGained: "you" }, ">=", 3] } })]),
  scripted("Test Wound", "Enchantment", "{1}", [trig(endStep, [{ forEach: { player: "opponents", as: "p", do: [{ gainLife: { amount: { damageTaken: "$p" } } }] } }])]),
  scripted("Test Morbid", "Instant", "{B}", [spell([{ gainLife: { amount: { creaturesDied: true } } }])]),
  withTokens(scripted("Test Maker", "Sorcery", "{W}", [spell([{ createToken: { token: "soldier" } }])]), [{ id: "soldier", name: "Soldier", types: ["creature"], subtypes: ["Soldier"], colors: ["white"], pt: [1, 1], abilities: [] }]),
  scripted("Test Census", "Instant", "{W}", [spell([{ gainLife: { amount: { tokensCreated: "you" } } }])]),
  scripted("Test Raid", "Instant", "{R}", [spell([{ if: { attacked: "you" }, then: [{ draw: 1 }] }, { gainLife: { amount: { attackersThisTurn: "you" } } }])]),
  scripted("Test Veteran", "Instant", "{W}", [spell([{ addCounters: { kind: "+1/+1", amount: 1, on: { select: { ...yourCreatures, attackedThisTurn: true } } } }])]),
  scripted("Test Welcome", "Instant", "{G}", [spell([{ addCounters: { kind: "+1/+1", amount: 1, on: { select: { ...yourCreatures, enteredThisTurn: true } } } }])]),
  // 502.3 untap during each other player's untap step
  scripted("Test Muse", "Creature — Spirit", "{4}", [stat({ ruleEffect: { untapDuringOthers: { select: { controller: "you" } } } })], "2/4"),
  // 702.14 landwalk
  scripted("Test Swimmer", "Creature — Fish", "{U}", [kw("landwalk", { of: { subtype: "Island" } })], "1/1"),
  // 706 rolling a die
  scripted("Test Die", "Sorcery", "{R}", [spell([{ rollDie: { sides: 6, as: "r" } }, { gainLife: "$r" }])]),
  // 111.4 X/X tokens: power and toughness fixed as the token is created
  withTokens(scripted("Test Swarm", "Sorcery", "{G}", [spell([{ createToken: { token: "ooze" } }])]), [{ id: "ooze", name: "Ooze", types: ["creature"], subtypes: ["Ooze"], colors: ["green"], pt: [{ count: yourCreatures }, { count: yourCreatures }], abilities: [] }]),
  // 702.131 ascend and the city's blessing
  scripted("Test Ascender", "Creature — Vampire", "{B}", [kw("ascend"), stat({ continuous: { affects: "self", do: { modifyPT: [3, 3] } } }, { if: { cityBlessing: "you" } })], "1/1"),
  // greatest mana value
  scripted("Test Measure", "Instant", "{G}", [spell([{ gainLife: { amount: { greatestManaValue: { type: "creature" } } } }])]),
  // 702.29c "when you cycle this card", with the X paid
  scripted("Test Cycler", "Sorcery", "{5}", [spell([{ draw: 1 }]), kw("cycling", { cost: "{1}" }), trig({ event: "cycled", object: "self" }, [{ gainLife: 4 }], { zone: "graveyard" })]),
  // 103.6a begin the game on the battlefield
  scripted("Test Leyline", "Enchantment", "{2}{W}{W}", [kw("beginOnBattlefield")]),
  // 701.26a becomes tapped, for any reason
  scripted("Test Brass", "Land", "", [trig({ event: "becomesTapped", object: "self" }, [{ dealDamage: { amount: 1, to: { select: { kind: "player", player: "you" } } } }]), { kind: "mana", cost: "tap", add: { anyColor: 1 } }]),
  // a source sacrificed as a cost still makes its own tokens
  withTokens(scripted("Test Idol", "Artifact", "{2}", [{ kind: "activated", cost: ["{1}", { sacrifice: { object: "self" } }], effect: [{ createToken: { token: "spawn" } }] }]), [{ id: "spawn", name: "Spawn", types: ["creature"], subtypes: ["Eldrazi"], colors: [], pt: [3, 3], abilities: [] }]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.KILL];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

const toAttack = (seat: number) => ({ passTo: { seat, step: "declareAttackers", decision: "declareAttackers" } });
const toEnd = (seat: number) => ({ passTo: { seat, step: "end" } });

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema refuses unknown creaturesDied fields and a landwalk without `of`", () => {
  const bad = (abilities: unknown[]) => validateScript({ engine: "dg-card/1", oracleId: "00000000-0000-0000-0000-000000000000", name: "Bad", faces: [{ name: "Bad", abilities }] }, { name: "Bad", faces: 1 });
  expect(bad([spell([{ gainLife: { amount: { creaturesDied: { color: "red" } } } }])]).ok).toBe(false);
  expect(bad([kw("landwalk")]).ok).toBe(false);
});

describe("turn memory: life, damage, deaths, tokens and attacks this turn", () => {
  run("119.3: each opponent loses the life they lost this turn again (Wound Reflection)", {
    setup: { seats: [{ hand: ["Test Zap"], battlefield: ["Test Mirror", "Mountain"] }, {}] },
    do: [{ cast: "Test Zap" }, { targets: ["player:1"] }, { resolve: true }, toEnd(0), { resolve: true }],
    expect: [{ life: [40, 36] }],
  });
  run("119.3: life gained this turn adds up across spells", {
    setup: { seats: [{ hand: ["Test Salve"], battlefield: ["Test Ledger", "Plains"] }, {}] },
    do: [{ cast: "Test Salve" }, { resolve: true }, toEnd(0), { resolve: true }],
    expect: [{ life: [43, 40] }, { handSize: 1 }],
  });
  run("without enough life gained the end step trigger doesn't trigger", {
    setup: { seats: [{ battlefield: ["Test Ledger"] }, {}] },
    do: [toEnd(0), { check: [{ stack: 0 }] }],
    expect: [{ handSize: 0 }],
  });
  run("120.3: damage dealt to a player this turn", {
    setup: { seats: [{ hand: ["Test Zap"], battlefield: ["Test Wound", "Mountain"] }, {}] },
    do: [{ cast: "Test Zap" }, { targets: ["player:1"] }, { resolve: true }, toEnd(0), { resolve: true }],
    expect: [{ life: [42, 38] }],
  });
  run("700.4: creatures that died this turn, either player's", {
    setup: { seats: [{ hand: ["Test Kill", "Test Morbid"], battlefield: ["Swamp", "Swamp"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Test Kill" }, { targets: ["Grizzly Bears"] }, { resolve: true }, { cast: "Test Morbid" }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
  run("111.1: tokens created this turn", {
    setup: { seats: [{ hand: ["Test Maker", "Test Census"], battlefield: ["Plains", "Plains"] }, {}] },
    do: [{ cast: "Test Maker" }, { resolve: true }, { cast: "Test Census" }, { resolve: true }],
    expect: [{ life: [41, 40] }],
  });
  run("508.1: you attacked this turn, with how many creatures, and which ones (after combat too)", {
    setup: { seats: [{ hand: ["Test Raid", "Test Veteran"], battlefield: ["Grizzly Bears", "Savannah Lions", "Hill Giant", "Mountain", "Plains"] }, {}] },
    do: [toAttack(0), { attack: { "Grizzly Bears": "player:1", "Savannah Lions": "player:1" } }, { passTo: { seat: 0, step: "main2" } }, { cast: "Test Raid" }, { resolve: true }, { cast: "Test Veteran" }, { resolve: true }],
    expect: [{ life: [42, 36] }, { handSize: 1 }, { counters: "Grizzly Bears", kind: "+1/+1", is: 1 }, { counters: "Hill Giant", kind: "+1/+1", is: 0 }],
  });
  run("without an attack the raid part does nothing", {
    setup: { seats: [{ hand: ["Test Raid"], battlefield: ["Mountain"] }, {}] },
    do: [{ cast: "Test Raid" }, { resolve: true }],
    expect: [{ life: [40, 40] }, { handSize: 0 }],
  });
  run("a selector for permanents that entered this turn", {
    setup: { seats: [{ hand: ["Test Maker", "Test Welcome"], battlefield: ["Grizzly Bears", "Plains", "Forest"] }, {}] },
    do: [{ cast: "Test Maker" }, { resolve: true }, { cast: "Test Welcome" }, { resolve: true }],
    expect: [{ counters: "Soldier", kind: "+1/+1", is: 1 }, { counters: "Grizzly Bears", kind: "+1/+1", is: 0 }],
  });
});

describe("502.3: untap during each other player's untap step", () => {
  run("its controller's permanents untap in the opponent's untap step", {
    setup: { seats: [{ battlefield: ["Test Muse", { card: "Forest", tapped: true }] }, { battlefield: [{ card: "Island", tapped: true }] }] },
    do: [{ passTo: { seat: 1, step: "upkeep" } }],
    expect: [{ tapped: "Forest", is: false }, { tapped: "Island", is: false }],
  });
  run("other players' permanents don't", {
    setup: { seats: [{ battlefield: ["Test Muse"] }, {}, { battlefield: [{ card: "Island", tapped: true }] }] },
    do: [{ passTo: { seat: 1, step: "upkeep" } }],
    expect: [{ tapped: "Island", is: true }],
  });
});

describe("702.14: landwalk", () => {
  run("islandwalk can't be blocked while the defender controls an Island", {
    setup: { seats: [{ battlefield: ["Test Swimmer"] }, { battlefield: ["Grizzly Bears", "Island"] }] },
    do: [toAttack(0), { attack: { "Test Swimmer": "player:1" } }, { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } }, { refused: { block: [["Grizzly Bears@1", "Test Swimmer"]] }, seat: 1 }],
    expect: [],
  });
  run("with no Island it can be blocked", {
    setup: { seats: [{ battlefield: ["Test Swimmer"] }, { battlefield: ["Grizzly Bears", "Forest"] }] },
    do: [toAttack(0), { attack: { "Test Swimmer": "player:1" } }, { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } }, { block: [["Grizzly Bears@1", "Test Swimmer"]], seat: 1 }],
    expect: [],
  });
});

describe("706: rolling a die", () => {
  it("rolls a number from 1 to the sides, from the game's seeded random numbers, and binds it", () => {
    const r = runScenario(pool, { name: "die", setup: { seats: [{ hand: ["Test Die"], battlefield: ["Mountain"] }, {}] }, do: [{ cast: "Test Die" }, { resolve: true }], expect: [{ event: "dieRolled" }] });
    expect(r.failures.join("\n")).toBe("");
    const gained = r.state.seats[0].life - 40;
    expect(gained).toBeGreaterThanOrEqual(1);
    expect(gained).toBeLessThanOrEqual(6);
  });
});

describe("111.4: a token whose power and toughness are a number", () => {
  run("worked out as it's created and then fixed", {
    setup: { seats: [{ hand: ["Test Swarm"], battlefield: ["Grizzly Bears", "Savannah Lions", "Forest"] }, {}] },
    do: [{ cast: "Test Swarm" }, { resolve: true }],
    expect: [{ chars: "Ooze", power: 2, toughness: 2 }],
  });
});

describe("702.131: ascend", () => {
  run("ten permanents give the city's blessing", {
    setup: { seats: [{ battlefield: ["Test Ascender", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains"] }, {}] },
    do: [{ pass: true }],
    expect: [{ chars: "Test Ascender", power: 4, toughness: 4 }],
  });
  run("nine don't", {
    setup: { seats: [{ battlefield: ["Test Ascender", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains"] }, {}] },
    do: [{ pass: true }],
    expect: [{ chars: "Test Ascender", power: 1, toughness: 1 }],
  });
});

describe("greatest mana value", () => {
  run("among creatures on the battlefield", {
    setup: { seats: [{ hand: ["Test Measure"], battlefield: ["Grizzly Bears", "Forest"] }, { battlefield: ["Hill Giant"] }] },
    do: [{ cast: "Test Measure" }, { resolve: true }],
    expect: [{ life: [44, 40] }],
  });
});

describe("702.29c: when you cycle this card", () => {
  run("it triggers from the graveyard; the cycling draw happens too", {
    setup: { seats: [{ hand: ["Test Cycler"], battlefield: ["Plains"], library: ["Island"] }, {}] },
    do: [{ activate: "Test Cycler", ability: 0 }, { resolve: true }, { resolve: true }],
    expect: [{ life: [44, 40] }, { zone: "hand", seat: 0, has: ["Island"] }],
  });
});

describe("701.26a: becomes tapped", () => {
  run("tapping it for mana deals 1 damage to its controller", {
    setup: { seats: [{ battlefield: ["Test Brass"] }, {}] },
    do: [{ mana: "Test Brass", color: "R" }, { resolve: true }],
    expect: [{ life: [39, 40] }],
  });
});

describe("tokens of a source that left", () => {
  run("sacrificed as the cost, it still makes its own token", {
    setup: { seats: [{ battlefield: ["Test Idol", "Plains"] }, {}] },
    do: [{ activate: "Test Idol", ability: 0 }, { resolve: true }],
    expect: [{ chars: "Spawn", power: 3, toughness: 3 }],
  });
});

describe("103.6a: begin the game on the battlefield", () => {
  const leyline = TEST_CARDS.find((c) => c.faces[0].name === "Test Leyline")!;
  const deck = () => [leyline, ...Array.from({ length: 30 }, () => TC.PLAINS)];
  const start = (): GameState => stacked([deck(), deck()], { mulligans: true });
  const keepAll = (s0: GameState) => answer(answer(s0, { yes: false }), { yes: false });

  it("after every hand is kept, each player in turn order may put it onto the battlefield", () => {
    let s = keepAll(start());
    expect(s.pendingDecision).toMatchObject({ kind: "chooseObjects", purpose: "openingHand", seat: 0, min: 0 });
    const mine = s.pendingDecision!.candidates!;
    expect(mine).toHaveLength(1);
    s = answer(s, { objects: mine });
    expect(s.pendingDecision).toMatchObject({ kind: "chooseObjects", purpose: "openingHand", seat: 1 });
    s = answer(s, { objects: [] });
    expect(s.mulligan).toBeNull();
    expect(s.zones.battlefield).toHaveLength(1);
    expect(s.zones.hand[0]).toHaveLength(6);
    expect(s.zones.hand[1]).toHaveLength(7);
    expect(s.pendingDecision).toMatchObject({ kind: "priority" });
  });

  it("only cards that say so, from that player's hand", () => {
    const s = keepAll(start());
    const theirs = s.zones.hand[1][0];
    expect(() => answer(s, { objects: [theirs] })).toThrow();
  });
});
