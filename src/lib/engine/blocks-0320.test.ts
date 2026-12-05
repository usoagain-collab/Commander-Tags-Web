// Engine 0.32.0: battles and Sieges (310): defense counters (310.4b), the protector chosen as a battle enters (310.9a,
// 310.12a), who may attack and block (310.9b-c, 506.2, 802.4a), damage removing defense counters (120.3h, 310.6), the
// battle state-based actions (704.5v-y), and the Siege's "exile it, then you may cast it transformed" (310.12b,
// 712.8a). Also a search of the library and/or graveyard and "assign its combat damage as though it weren't blocked".

import { describe, expect, it } from "vitest";
import { face } from "./cards";
import { attackTargets } from "./combat";
import { chars } from "./chars";
import { step } from "./engine";
import { checkInvariants } from "./invariants";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { decider } from "./player-control";
import { pmapGet } from "./pmap";
import * as TC from "./test-cards";
import { scripted, SIEGE } from "./test-cards";
import { view } from "./views";
import type { Action, CardDef, Choice, GameEvent, GameState, ObjectId, Seat } from "./types";

const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effects: Record<string, unknown>[]) => ({ kind: "static", effects });
const nonHuman = { type: "creature", not: { subtype: "Human" } };

const BATTLE: CardDef = { oracleId: "test-battle", layout: "normal", faces: [face({ name: "Test Battle", typeLine: "Battle", manaCost: "{2}", defense: "2" })], script: null };

const TEST_CARDS: CardDef[] = [
  SIEGE,
  BATTLE,
  scripted("Test Shock", "Instant", "{0}", [spell([{ dealDamage: { amount: 2, to: "$t" } }], { targets: [{ id: "t", select: { kind: "permanent", type: "battle" } }] })]),
  scripted("Test Steal", "Sorcery", "{0}", [spell([{ gainControl: { object: "$t" } }], { targets: [{ id: "t", select: { kind: "permanent" } }] })]),
  scripted("Test Stifle", "Instant", "{0}", [spell([{ counter: "$t" }], { targets: [{ id: "t", select: { kind: "ability" } }] })]),
  scripted("Test Ape Lord", "Creature — Ape", "{0}", [stat([{ ruleEffect: { assignAsUnblocked: { select: { ...nonHuman, controller: "you" } } } }])], "1/1"),
  TC.creature("Test Trampler", "{0}", "4/4", ["trample"]),
  TC.creature("Test Squire", "{0}", "2/2", [], "Creature — Human Soldier"),
  scripted("Test Exhume", "Sorcery", "{0}", [spell([{ search: { alsoGraveyard: true, select: { kind: "card", ...nonHuman }, as: "f" } }, { move: { objects: "$f", to: "battlefield" } }])]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.FOREST, TC.SWAMP, TC.MOUNTAIN, TC.BEARS, TC.HILL_GIANT];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">, more?: (s: GameState) => void) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures).toEqual([]);
    more?.(r.state);
  });
}

function setup(sc: Omit<Scenario, "name">): GameState {
  const r = runScenario(pool, { name: "setup", ...sc });
  expect(r.failures).toEqual([]);
  return r.state;
}

function send(s: GameState, seat: Seat, action: Action): { s: GameState; events: GameEvent[] } {
  const r = step(s, seat, action);
  if (r.error) throw new Error(`refused: ${r.error}`);
  expect(checkInvariants(r.state)).toEqual([]);
  return { s: r.state, events: r.events };
}

const answer = (s: GameState, choice: Choice) => send(s, decider(s.pendingDecision!), { kind: "answer", decision: s.pendingDecision!.id, choice });

/** Passes (as whoever decides; other questions take their default) until the predicate holds. */
function until(s0: GameState, done: (s: GameState) => boolean, limit = 300): { s: GameState; events: GameEvent[] } {
  let s = s0;
  const events: GameEvent[] = [];
  for (let i = 0; i < limit && !done(s); i++) {
    const d = s.pendingDecision!;
    const r = send(s, decider(d), d.kind === "priority" ? { kind: "pass" } : { kind: "answer", decision: d.id, choice: d.default! });
    s = r.s;
    events.push(...r.events);
  }
  if (!done(s)) throw new Error("until gave up");
  return { s, events };
}

const named = (s: GameState, name: string, zone = "battlefield"): ObjectId => {
  const ids = zone === "battlefield" || zone === "exile" || zone === "stack" ? (s.zones as unknown as Record<string, ObjectId[]>)[zone] : s.seatOrder.flatMap((p) => (s.zones as unknown as Record<string, Record<number, ObjectId[]>>)[zone][p] ?? []);
  const id = ids.find((x) => pmapGet(s.objects, x)!.def.faces.some((f) => f.name === name));
  if (id === undefined) throw new Error(`${name} isn't in ${zone}`);
  return id;
};
const o = (s: GameState, id: ObjectId) => pmapGet(s.objects, id)!;
const attackersStep = (seat: Seat) => (s: GameState) => s.turn.activeSeat === seat && s.pendingDecision?.kind === "declareAttackers";

describe("310.4b, 310.9a, 310.12a: a battle enters with defense counters and a protector", () => {
  run(
    "a Siege cast in a two-player game: 3 defense counters, protected by the only opponent (no question)",
    { setup: { seats: [{ hand: ["Test Siege"], battlefield: ["Forest", "Forest"] }, {}] }, do: [{ cast: "Test Siege" }, { resolve: true }], expect: [{ counters: "Test Siege", kind: "defense", is: 3 }, { event: "protector", times: 1 }] },
    (s) => expect(o(s, named(s, "Test Siege")).protector).toBe(1),
  );

  it("in a four-player game its controller chooses which opponent protects it, never themself", () => {
    let s = setup({ setup: { seats: [{ hand: ["Test Siege"], battlefield: ["Forest", "Forest"] }, {}, {}, {}] }, do: [{ cast: "Test Siege" }] });
    s = until(s, (x) => x.pendingDecision?.kind === "chooseOpponent").s;
    const d = s.pendingDecision!;
    expect([d.seat, d.purpose, d.refs]).toEqual([0, "protector", [{ p: 1 }, { p: 2 }, { p: 3 }]]);
    expect(step(s, 0, { kind: "answer", decision: d.id, choice: { player: 0 } }).error).toMatch(/310\.12a/);
    s = answer(s, { player: 2 }).s;
    expect(s.zones.stack).toEqual([]);
    const id = named(s, "Test Siege");
    expect([o(s, id).protector, o(s, id).counters.defense]).toEqual([2, 3]);
  });

  run(
    "a battle with no battle type is protected by its controller (310.9a)",
    { setup: { seats: [{ hand: ["Test Battle"], battlefield: ["Forest", "Forest"] }, {}, {}] }, do: [{ cast: "Test Battle" }, { resolve: true }], expect: [{ counters: "Test Battle", kind: "defense", is: 2 }] },
    (s) => expect(o(s, named(s, "Test Battle")).protector).toBe(0),
  );

  run(
    "views show its protector and defense counters to everyone (310.4c, 310.9e)",
    { setup: { seats: [{ battlefield: ["Test Siege"] }, {}, {}] } },
    (s) => {
      for (const viewer of [0, 1, 2, null] as const) {
        const b = view(s, viewer).battlefield.find((x) => x.name === "Test Siege")!;
        expect([b.protector, b.counters.defense]).toEqual([1, 3]);
      }
    },
  );
});

describe("310.9b-c, 506.2, 802.4a: attacking and blocking battles", () => {
  const table = (active: Seat) => setup({ setup: { active, seats: [{ battlefield: [{ card: "Test Siege", protector: 1 }, "Hill Giant"] }, { battlefield: ["Grizzly Bears"] }, { battlefield: ["Grizzly Bears"] }] } });

  it("its controller and the protector's other opponents may attack it; the protector never may", () => {
    for (const [active, can] of [[0, true], [1, false], [2, true]] as const) {
      const s = until(table(active), attackersStep(active)).s;
      const siege = named(s, "Test Siege");
      expect(attackTargets(s).some((r) => "o" in r && r.o === siege)).toBe(can);
      expect((s.pendingDecision!.refs ?? []).some((r) => "o" in r && r.o === siege)).toBe(can);
    }
  });

  it("only the protector may block creatures attacking it, and the battle's controller isn't asked", () => {
    let s = until(table(0), attackersStep(0)).s;
    const siege = named(s, "Test Siege");
    const giant = named(s, "Hill Giant");
    s = answer(s, { attacks: [{ attacker: giant, target: { o: siege } }] }).s;
    s = until(s, (x) => x.pendingDecision?.kind === "declareBlockers").s;
    expect(s.pendingDecision!.seat).toBe(1);
    const bears = s.pendingDecision!.candidates!;
    expect(bears.map((id) => chars(s, id).controller)).toEqual([1]);
    s = answer(s, { blocks: [{ blocker: bears[0], attacker: giant }] }).s;
    // seat 2 is never asked; the blocked Giant deals its damage to the Bears, the battle keeps its counters
    const r = until(s, (x) => x.turn.step === "main2");
    expect(r.events.some((e) => e.type === "stepBegin" && e.step === "combatDamage")).toBe(true);
    expect(o(r.s, siege).counters.defense).toBe(3);
    expect(r.s.zones.graveyard[1].length).toBe(1);
  });

  it("an opponent attacks a battle with no battle type, and its controller (the protector) blocks", () => {
    let s = setup({ setup: { active: 1, seats: [{ battlefield: ["Test Battle", "Grizzly Bears"] }, { battlefield: ["Hill Giant"] }] } });
    s = until(s, attackersStep(1)).s;
    const battle = named(s, "Test Battle");
    s = answer(s, { attacks: [{ attacker: named(s, "Hill Giant"), target: { o: battle } }] }).s;
    s = until(s, (x) => x.pendingDecision?.kind === "declareBlockers").s;
    expect(s.pendingDecision!.seat).toBe(0);
    s = answer(s, { blocks: [] }).s;
    s = until(s, (x) => x.turn.step === "main2").s;
    // 3 damage to a battle with 2 defense: it is put into its owner's graveyard (704.5w)
    expect(s.zones.graveyard[0].map((id) => o(s, id).def.faces[0].name)).toEqual(["Test Battle"]);
  });

  run(
    "\"defending player\" for a creature attacking a battle is its protector (310.9d, 508.5)",
    {
      setup: { seats: [{ battlefield: [{ card: "Test Siege", protector: 1 }, "Hill Giant"] }, {}, {}] },
      do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Hill Giant": "Test Siege" } }],
    },
    (s) => {
      const giant = named(s, "Hill Giant");
      expect(s.combat!.attackers.map((a) => a.id)).toEqual([giant]);
      // no attacksDeclared for a player: attacking a battle isn't attacking its protector (508.3e)
    },
  );
});

describe("120.3h, 310.6: damage removes defense counters", () => {
  run("2 damage from a spell leaves a Siege at 1 defense", {
    setup: { seats: [{ hand: ["Test Shock"], battlefield: ["Test Siege"] }, {}] },
    do: [{ cast: "Test Shock" }, { targets: ["Test Siege"] }, { resolve: true }],
    expect: [{ counters: "Test Siege", kind: "defense", is: 1 }, { zone: "battlefield", has: ["Test Siege"] }, { stack: 0 }],
  });

  run("combat damage short of its defense leaves it in play with fewer counters", {
    setup: { seats: [{ battlefield: ["Test Siege", "Grizzly Bears"] }, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "Test Siege" } }, { passTo: { seat: 0, step: "main2" } }],
    expect: [{ counters: "Test Siege", kind: "defense", is: 1 }, { life: [40, 40] }],
  });

  run("trample: damage past its defense can't go anywhere else; a blocked trampler assigns the rest to the battle", {
    setup: { seats: [{ battlefield: ["Test Siege", "Test Trampler"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Test Trampler": "Test Siege" } },
      { passTo: { decision: "declareBlockers" } },
      { block: [["Grizzly Bears", "Test Trampler"]] },
      { passTo: { decision: "assignCombatDamage" } },
      { assign: [2, 2] },
      { passTo: { seat: 0, step: "main2" } },
    ],
    expect: [{ counters: "Test Siege", kind: "defense", is: 1 }, { zone: "graveyard", seat: 1, has: ["Grizzly Bears"] }],
  });
});

describe("310.12b, 704.5v, 704.5w: defeating a battle", () => {
  run(
    "defeated: exiled, then cast transformed without paying its mana cost; its back face enters transformed",
    {
      setup: { seats: [{ hand: ["Test Shock"], battlefield: [{ card: "Test Siege", counters: { defense: 2 } }] }, {}] },
      do: [{ cast: "Test Shock" }, { targets: ["Test Siege"] }, { resolve: true }, { check: [{ counters: "Test Siege", kind: "defense", is: 0 }, { stack: 1 }] }, { resolve: true }, { choose: ["Test Siege"] }],
      expect: [{ face: "Test Victor", is: 1 }, { chars: "Test Victor", power: 3, toughness: 3, manaValue: 2, types: ["Creature"] }, { stack: 1 }],
    },
    (s) => {
      // 712.6b: on the stack it has only its back face's characteristics; 712.8e: its mana value is its front face's
      const id = s.zones.stack[0];
      expect([o(s, id).status.upFace, o(s, id).castInfo?.face, chars(s, id).name]).toEqual([1, 1, "Test Victor"]);
      const after = until(s, (x) => x.zones.stack.length === 0).s;
      const victor = named(after, "Test Victor");
      expect([o(after, victor).status.upFace, o(after, victor).status.transformed, o(after, victor).protector]).toEqual([1, true, undefined]);
    },
  );

  run("declining the cast leaves the card in exile", {
    setup: { seats: [{ hand: ["Test Shock"], battlefield: [{ card: "Test Siege", counters: { defense: 2 } }] }, {}] },
    do: [{ cast: "Test Shock" }, { targets: ["Test Siege"] }, { resolve: true }, { resolve: true }, { choose: [] }],
    expect: [{ zone: "exile", has: ["Test Siege"] }, { zone: "battlefield", lacks: ["Test Siege", "Test Victor"] }, { stack: 0 }],
  });

  run("704.5v: the Siege stays at 0 defense while its trigger waits; when the trigger is countered it goes to its owner's graveyard", {
    setup: { seats: [{ hand: ["Test Shock", "Test Stifle"], battlefield: [{ card: "Test Siege", counters: { defense: 2 } }] }, {}] },
    do: [
      { cast: "Test Shock" },
      { targets: ["Test Siege"] },
      { resolve: true },
      { check: [{ zone: "battlefield", has: ["Test Siege"] }, { counters: "Test Siege", kind: "defense", is: 0 }] },
      { cast: "Test Stifle" },
      { targets: ["Test Siege"] },
      { resolve: true },
    ],
    expect: [{ zone: "graveyard", seat: 0, has: ["Test Siege"] }, { stack: 0 }],
  });

  run("704.5w: a battle with no battle type and 0 defense is put into its owner's graveyard, with no trigger", {
    setup: { seats: [{ hand: ["Test Shock"] }, { battlefield: ["Test Battle"] }] },
    do: [{ cast: "Test Shock" }, { targets: ["Test Battle"] }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 1, has: ["Test Battle"] }, { stack: 0 }],
  });

  it("multiplayer: another opponent of the protector defeats it; the battle's controller casts the back face", () => {
    let s = setup({ setup: { active: 2, seats: [{ battlefield: [{ card: "Test Siege", protector: 1 }] }, { battlefield: ["Grizzly Bears"] }, { battlefield: ["Hill Giant"] }] } });
    s = until(s, attackersStep(2)).s;
    s = answer(s, { attacks: [{ attacker: named(s, "Hill Giant"), target: { o: named(s, "Test Siege") } }] }).s;
    s = until(s, (x) => x.pendingDecision?.kind === "declareBlockers").s;
    expect(s.pendingDecision!.seat).toBe(1);
    s = answer(s, { blocks: [] }).s;
    s = until(s, (x) => x.pendingDecision?.kind === "chooseObjects" && x.pendingDecision.purpose === "cast").s;
    expect(s.pendingDecision!.seat).toBe(0); // the trigger is its controller's (seat 0), not the attacker's
    s = answer(s, { objects: s.pendingDecision!.candidates! }).s;
    s = until(s, (x) => x.zones.stack.length === 0).s;
    expect(chars(s, named(s, "Test Victor")).controller).toBe(0);
  });
});

describe("704.5x, 704.5y: a battle's protector stops being able to protect it", () => {
  it("704.5x: the protector leaves the game; its controller chooses another opponent", () => {
    let s = setup({ setup: { seats: [{ battlefield: [{ card: "Test Siege", protector: 2 }] }, {}, {}, {}] } });
    const r = step(s, 2, { kind: "concede" });
    expect(r.error).toBeUndefined();
    s = r.state;
    // 704.3: the check comes the next time a player would receive priority (seat 0 still holds it)
    s = send(s, 0, { kind: "pass" }).s;
    const d = s.pendingDecision!;
    expect([d.kind, d.seat, d.purpose, d.refs]).toEqual(["chooseOpponent", 0, "protector", [{ p: 1 }, { p: 3 }]]);
    s = answer(s, { player: 3 }).s;
    expect([s.seats[2].lost, o(s, named(s, "Test Siege")).protector]).toEqual([true, 3]);
  });

  it("704.5x: while a creature attacks it, it waits with no protector; after combat its controller chooses", () => {
    let s = setup({ setup: { active: 1, seats: [{ battlefield: [{ card: "Test Siege", protector: 2 }] }, { battlefield: ["Grizzly Bears"] }, {}, {}] } });
    s = until(s, attackersStep(1)).s;
    s = answer(s, { attacks: [{ attacker: named(s, "Grizzly Bears"), target: { o: named(s, "Test Siege") } }] }).s;
    s = until(s, (x) => x.turn.step === "declareAttackers" && x.pendingDecision?.kind === "priority").s;
    s = send(s, 2, { kind: "concede" }).s;
    const siege = named(s, "Test Siege");
    expect([s.seats[2].lost, o(s, siege).protector, s.pendingDecision?.kind]).toEqual([true, 2, "priority"]);
    s = until(s, (x) => x.pendingDecision?.kind === "chooseOpponent").s;
    // the question is asked on the answer tape, from the state before the pass that ends combat
    expect([s.pendingDecision!.seat, s.pendingDecision!.purpose]).toEqual([0, "protector"]);
    expect(o(s, siege).counters.defense).toBe(1); // the Bears' damage was still dealt
    s = answer(s, { player: 1 }).s;
    expect([s.turn.step, s.combat, o(s, siege).protector]).toEqual(["main2", null, 1]);
  });

  run(
    "704.5y: a Siege's new controller is its protector, so an opponent of the new controller protects it",
    { setup: { seats: [{ battlefield: [{ card: "Test Siege", protector: 1 }] }, { hand: ["Test Steal"] }], active: 1 }, do: [{ cast: "Test Steal" }, { targets: ["Test Siege"] }, { resolve: true }] },
    (s) => {
      const siege = named(s, "Test Siege");
      expect([chars(s, siege).controller, o(s, siege).protector]).toEqual([1, 0]);
    },
  );
});

describe("assigning combat damage as though it weren't blocked (Zilortha)", () => {
  const blocked = (attacker: string) => {
    let s = setup({ setup: { seats: [{ battlefield: ["Test Ape Lord", attacker] }, { battlefield: ["Grizzly Bears"] }] } });
    s = until(s, attackersStep(0)).s;
    const a = named(s, attacker);
    s = answer(s, { attacks: [{ attacker: a, target: { p: 1 } }] }).s;
    s = until(s, (x) => x.pendingDecision?.kind === "declareBlockers").s;
    s = answer(s, { blocks: [{ blocker: named(s, "Grizzly Bears"), attacker: a }] }).s;
    return until(s, (x) => x.pendingDecision?.kind === "assignCombatDamage" || x.turn.step === "main2").s;
  };

  it("a non-Human creature may send all its damage to the player; a split between blocker and player is refused", () => {
    const s = blocked("Hill Giant");
    const d = s.pendingDecision!;
    expect([d.kind, d.asThoughUnblocked, d.refs]).toEqual(["assignCombatDamage", true, [{ o: named(s, "Grizzly Bears") }, { p: 1 }]]);
    expect(step(s, 0, { kind: "answer", decision: d.id, choice: { amounts: [2, 1] } }).error).toMatch(/as though it weren't blocked/);
    const after = until(answer(s, { amounts: [0, 3] }).s, (x) => x.turn.step === "main2").s;
    expect([after.seats[1].life, after.zones.graveyard[1].length]).toEqual([37, 0]);
  });

  it("or it may assign its damage to the blocker as usual", () => {
    const s = blocked("Hill Giant");
    const after = until(answer(s, { amounts: [3, 0] }).s, (x) => x.turn.step === "main2").s;
    expect([after.seats[1].life, after.zones.graveyard[1].length]).toEqual([40, 1]);
  });

  it("with trample, all to the player is allowed too, and otherwise trample's lethal-first rule still holds", () => {
    const s = blocked("Test Trampler");
    const d = s.pendingDecision!;
    expect([d.trample, d.asThoughUnblocked]).toEqual([true, true]);
    expect(step(s, 0, { kind: "answer", decision: d.id, choice: { amounts: [1, 3] } }).error).toMatch(/trample/);
    const after = until(answer(s, { amounts: [0, 4] }).s, (x) => x.turn.step === "main2").s;
    expect(after.seats[1].life).toBe(36);
  });

  it("a Human attacker isn't covered: no choice, its damage goes to its blocker", () => {
    const s = blocked("Test Squire");
    expect(s.turn.step).toBe("main2");
    expect(s.seats[1].life).toBe(40);
  });
});

describe("701.23: searching a library and/or graveyard", () => {
  run("a card taken from the graveyard: the library isn't searched or shuffled", {
    setup: { seats: [{ hand: ["Test Exhume"], graveyard: ["Hill Giant"], library: ["Grizzly Bears", "Island"] }, {}] },
    do: [{ cast: "Test Exhume" }, { resolve: true }, { check: [{ choices: ["Hill Giant", "Grizzly Bears"] }] }, { choose: ["Hill Giant"] }],
    expect: [{ zone: "battlefield", has: ["Hill Giant"] }, { noEvent: "shuffle" }, { noEvent: "searched" }, { top: ["Grizzly Bears"] }],
  });

  run("a card taken from the library: the library is shuffled", {
    setup: { seats: [{ hand: ["Test Exhume"], graveyard: ["Hill Giant"], library: ["Grizzly Bears", "Island"] }, {}] },
    do: [{ cast: "Test Exhume" }, { resolve: true }, { choose: ["Grizzly Bears"] }],
    expect: [{ zone: "battlefield", has: ["Grizzly Bears"] }, { zone: "graveyard", seat: 0, has: ["Hill Giant"] }, { event: "shuffle", times: 1 }, { event: "searched", times: 1 }, { librarySize: 1 }],
  });
});
