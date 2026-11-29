// PR 4a gate: triggered abilities (603). Each test is a worked example from rule 603 (or a rule it points
// to), played through `step` on a small table. The last group is the fix moved from PR 3: a commander that
// dies fires its "dies" abilities before its owner is offered the command zone (903.9a).
import { describe, expect, it } from "vitest";
import { autoAnswer } from "./autoyield";
import { step } from "./engine";
import { validateScript } from "./lang/validate";
import { act, answer, atStep, byId, handCard, objName, onField, passUntil, refusal, table } from "./test-helpers";
import {
  BEARS,
  FOREST,
  HILL_GIANT,
  ISLAND,
  KILL,
  BANISH,
  BOUNCE,
  MOUNTAIN,
  PLAINS,
  SWAMP,
  SOUL_JAR,
  MOURNER,
  DRAINER,
  SMASHER,
  TWIN_OMEN,
  TRIGGER_CARDS,
  scripted,
} from "./test-cards";
import type { CardDef, GameEvent, GameState, ObjectId, Ref } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], targets?: Record<string, unknown>[]) => ({ kind: "spell", effect, ...(targets ? { targets } : {}) });

// ---------------------------------------------------------------- test cards

/** 603.2c's example: "Whenever a land is put into a graveyard from the battlefield, ..." */
const LAND_GRAVE = scripted("Land Grave", "Artifact", "{1}", [trig({ event: "zoneChange", from: "battlefield", to: "graveyard", object: { type: "land" } }, [{ gainLife: 1 }])]);
const ARMAGEDDON = scripted("Test Armageddon", "Sorcery", "{W}", [spell([{ destroy: { select: { type: "land" } } }])]);
const WRATH = scripted("Test Wrath", "Sorcery", "{W}", [spell([{ destroy: { select: { type: ["artifact", "creature", "enchantment"] } } }])]);
/** 603.4's example, Felidar Sovereign: "At the beginning of your upkeep, if you have 40 or more life, you win the game." */
const SOVEREIGN = scripted("Test Sovereign", "Creature — Cat", "{4}{W}{W}", [trig({ event: "beginStep", step: "upkeep", player: "you" }, [{ winGame: "you" }], { if: { compare: [{ life: "you" }, ">=", 40] } })], "4/6");
const PING = scripted("Test Ping", "Instant", "{R}", [spell([{ loseLife: { player: "$t", amount: 1 } }], [{ id: "t", select: { kind: "player" } }])]);
const SCRIBE = scripted("Grave Scribe", "Artifact", "{1}", [trig({ event: "dies" }, [{ draw: 1 }])]);
const SPRITE = scripted("Choice Sprite", "Creature — Faerie", "{1}", [{ kind: "triggered", when: { event: "enters", object: "self" }, modes: { count: 1, options: [{ effect: [{ gainLife: 2 }] }, { effect: [{ draw: 1 }] }] } }], "1/1");
const SEER = scripted("Hopeful Seer", "Creature — Human", "{1}", [trig({ event: "enters", object: "self" }, [{ draw: 1 }], { optional: true })], "1/1");
/** Soul Warden's shape: "Whenever a creature enters, you gain 1 life." */
const WARDEN = scripted("Test Warden", "Creature — Cleric", "{W}", [trig({ event: "enters", object: { type: "creature" } }, [{ gainLife: 1 }])], "1/1");
const LATER_EXILE = scripted("Slow Banishment", "Instant", "{W}", [spell([{ delayed: { when: { event: "beginStep", step: "end" }, effect: [{ exile: "$t" }] } }], [{ id: "t", select: { type: "creature" } }])]);
/** Banisher Priest's shape: two linked abilities (607.2a). */
const WARDEN_OF_EXILE = scripted("Exile Keeper", "Creature — Cleric", "{1}", [
  trig({ event: "enters", object: "self" }, [{ exile: { object: "$t", as: "gone" } }, { link: { name: "kept", objects: "$gone" } }], { targets: [{ id: "t", select: { type: "creature", controller: "opponent" } }] }),
  trig({ event: "zoneChange", from: "battlefield", object: "self" }, [{ returnToBattlefield: { object: { linked: "kept" } } }]),
], "2/2");
const DISCARD_WATCH = scripted("Discard Watcher", "Artifact", "{1}", [trig({ event: "discard", player: "you" }, [{ gainLife: 1 }])]);
const WARDED = scripted("Warded Bear", "Creature — Bear", "{1}{G}", [{ kind: "keyword", keyword: "ward", cost: "{2}" }], "2/2");
/** A commander with a "dies" ability and a leaves-the-battlefield ability (903.9a's question comes after both trigger). */
const PHOENIX_LORD = scripted("Test Commander", "Legendary Creature — Elf", "{1}{G}", [
  trig({ event: "dies", object: "self" }, [{ draw: 1 }]),
  trig({ event: "zoneChange", from: "battlefield", object: "self" }, [{ gainLife: 2 }]),
], "2/2");

const ALL_TEST_CARDS: CardDef[] = [LAND_GRAVE, ARMAGEDDON, WRATH, SOVEREIGN, PING, SCRIBE, SPRITE, SEER, WARDEN, LATER_EXILE, WARDEN_OF_EXILE, DISCARD_WATCH, WARDED, PHOENIX_LORD, ...TRIGGER_CARDS];

// ---------------------------------------------------------------- helpers

const P = (p: number): Ref => ({ p });
const O = (o: ObjectId): Ref => ({ o });

/** Casts a card from hand (or the command zone) with auto-pay, choosing targets if given. */
function cast(s0: GameState, seat: number, id: ObjectId, targets?: Ref[]): GameState {
  let s = act(s0, { kind: "cast", object: id }, seat);
  if (targets) s = answer(s, { targets });
  if (s.pendingDecision?.kind === "payCost") s = answer(s, { pay: "auto" });
  return s;
}

/** Everyone passes until the stack is empty; your own triggers are ordered as they triggered. */
function resolveAll(s0: GameState): GameState {
  let s = s0;
  for (let i = 0; i < 100 && (s.zones.stack.length || s.pendingDecision?.kind === "orderTriggers"); i++) {
    const d = s.pendingDecision!;
    if (d.kind === "orderTriggers") s = answer(s, d.default!);
    else if (d.kind === "priority") s = act(s, { kind: "pass" });
    else throw new Error(`resolveAll stopped at ${d.kind}`);
  }
  return s;
}

/** Passes until the top object of the stack has resolved. */
function resolveTop(s0: GameState): GameState {
  const top = s0.zones.stack[s0.zones.stack.length - 1];
  let s = s0;
  for (let i = 0; i < 20 && s.zones.stack.includes(top) && s.pendingDecision?.kind === "priority"; i++) s = act(s, { kind: "pass" });
  return s;
}

/** Runs a step and keeps its events. */
function run(s: GameState, seat: number, action: Parameters<typeof step>[2], log: GameEvent[]): GameState {
  const r = step(s, seat, action);
  if (r.error) throw new Error(r.error);
  log.push(...r.events);
  return r.state;
}

const stackControllers = (s: GameState) => s.zones.stack.map((id) => byId(s, id).controller);
const stackSources = (s: GameState) => s.zones.stack.map((id) => objName(s, id));
const life = (s: GameState, seat: number) => s.seats[seat].life;

// ---------------------------------------------------------------- the tests

describe("the PR 4a test cards", () => {
  // Test cards have made-up oracle ids, so only that check is skipped.
  it("are valid dg-card/1 scripts", () => {
    for (const c of ALL_TEST_CARDS) expect(validateScript(c.script).errors.filter((e) => e.path !== "oracleId").map((e) => `${c.faces[0].name}: ${e.path} ${e.message}`)).toEqual([]);
  });
});

describe("rule 603 worked examples", () => {
  it("603.2c example: destroying all lands triggers once for each land", () => {
    let s = table([{ battlefield: [LAND_GRAVE, PLAINS, FOREST, FOREST], hand: [ARMAGEDDON] }, { battlefield: [FOREST, FOREST] }]);
    s = cast(s, 0, handCard(s, 0, "Test Armageddon"));
    s = passUntil(s, (x) => x.pendingDecision?.kind === "orderTriggers");
    expect(s.pendingDecision!.triggers).toHaveLength(5);
    expect(s.zones.battlefield.map((id) => objName(s, id))).toEqual(["Land Grave"]);
    s = resolveAll(s);
    expect(life(s, 0)).toBe(45);
  });

  it("603.10a example: an artifact destroyed with two creatures still sees both die (it looks back in time)", () => {
    let s = table([{ battlefield: [SOUL_JAR, BEARS, PLAINS], hand: [WRATH] }, { battlefield: [HILL_GIANT] }]);
    s = cast(s, 0, handCard(s, 0, "Test Wrath"));
    s = passUntil(s, (x) => x.pendingDecision?.kind === "orderTriggers");
    expect(s.pendingDecision!.triggers!.map((t) => t.name)).toEqual(["Soul Jar", "Soul Jar"]);
    expect(s.zones.battlefield.map((id) => objName(s, id))).toEqual(["Plains"]);
    s = resolveAll(s);
    expect(life(s, 0)).toBe(42);
  });

  describe("603.4 example (Felidar Sovereign): the intervening if is checked when it triggers and again as it resolves", () => {
    const upkeep = (startLife: number) =>
      passUntil(table([{ battlefield: [SOVEREIGN], life: startLife }, { battlefield: [MOUNTAIN], hand: [PING] }]), atStep(0, "upkeep"));

    it("39 life as the upkeep begins: it doesn't trigger at all", () => {
      const s = upkeep(39);
      expect(s.zones.stack).toEqual([]);
      expect(s.pendingTriggers).toEqual([]);
    });

    it("40 life then and on resolution: that player wins", () => {
      let s = upkeep(40);
      expect(stackSources(s)).toEqual(["Test Sovereign"]);
      s = resolveTop(s);
      expect(s.over).toBe(true);
      expect(s.winner).toBe(0);
    });

    it("40 life then, 39 on resolution: it's removed and does nothing", () => {
      let s = upkeep(40);
      s = act(s, { kind: "pass" }); // seat 1 gets priority with the trigger on the stack
      s = cast(s, 1, handCard(s, 1, "Test Ping"), [P(0)]);
      const log: GameEvent[] = [];
      for (let i = 0; i < 10 && s.zones.stack.length; i++) s = run(s, s.pendingDecision!.seat, { kind: "pass" }, log);
      expect(life(s, 0)).toBe(39);
      expect(log.filter((e) => e.type === "triggerRemoved")).toHaveLength(1);
      expect(s.over).toBe(false);
    });
  });

  it("603.3a: a triggered ability is controlled by whoever controlled its source", () => {
    let s = table([{ battlefield: [BEARS, SWAMP], hand: [KILL] }, { battlefield: [SOUL_JAR] }]);
    s = cast(s, 0, handCard(s, 0, "Test Kill"), [O(onField(s, "Grizzly Bears", 0))]);
    s = resolveTop(s);
    expect(stackControllers(s)).toEqual([1]);
    s = resolveAll(s);
    expect([life(s, 0), life(s, 1)]).toEqual([40, 41]);
  });

  it("603.3b: in APNAP order, so the active player's ability goes on first and resolves last", () => {
    let s = table([{ battlefield: [BEARS, SWAMP, SOUL_JAR], hand: [KILL] }, { battlefield: [SOUL_JAR] }, { battlefield: [SOUL_JAR] }]);
    s = cast(s, 0, handCard(s, 0, "Test Kill"), [O(onField(s, "Grizzly Bears", 0))]);
    s = resolveTop(s);
    expect(stackControllers(s)).toEqual([0, 1, 2]);
    s = resolveTop(s);
    expect([life(s, 0), life(s, 1), life(s, 2)]).toEqual([40, 40, 41]);
  });

  it("603.3b: a player with two or more puts them in the order they choose", () => {
    let s = table([{ battlefield: [SOUL_JAR, SCRIBE, BEARS, SWAMP], hand: [KILL] }, {}]);
    s = cast(s, 0, handCard(s, 0, "Test Kill"), [O(onField(s, "Grizzly Bears", 0))]);
    s = resolveTop(s);
    const d = s.pendingDecision!;
    expect(d.kind).toBe("orderTriggers");
    expect(d.seat).toBe(0);
    const [jar, scribe] = d.triggers!.map((t) => t.id);
    expect(d.triggers!.map((t) => t.name)).toEqual(["Soul Jar", "Grave Scribe"]);
    expect(refusal(s, { order: [jar, jar] })).toMatch(/exactly once/);
    expect(refusal(s, { order: [jar] })).toMatch(/exactly once/);
    s = answer(s, { order: [scribe, jar] });
    expect(stackSources(s)).toEqual(["Grave Scribe", "Soul Jar"]); // the first one chosen is at the bottom
    const hand = s.zones.hand[0].length;
    s = resolveTop(s);
    expect([life(s, 0), s.zones.hand[0].length]).toEqual([41, hand]);
    s = resolveTop(s);
    expect(s.zones.hand[0].length).toBe(hand + 1);
  });

  it("603.3c: a modal triggered ability's mode is chosen as it goes on the stack, and can't be cancelled", () => {
    let s = table([{ battlefield: [FOREST], hand: [SPRITE] }, {}]);
    s = resolveTop(cast(s, 0, handCard(s, 0, "Choice Sprite")));
    expect(s.pendingDecision!.kind).toBe("chooseModes");
    expect(s.pendingDecision!.options.some((o) => o.kind === "answer" && "cancel" in o.choice)).toBe(false);
    expect(refusal(s, { cancel: true })).toMatch(/can't be cancelled/);
    const hand = s.zones.hand[0].length;
    s = answer(s, { modes: [1] });
    expect(s.zones.stack).toHaveLength(1);
    s = resolveTop(s);
    expect(s.zones.hand[0].length).toBe(hand + 1);
    expect(life(s, 0)).toBe(40);
  });

  it("603.3d: an ability with no legal target is removed; with one, the target is chosen as it goes on the stack", () => {
    const log: GameEvent[] = [];
    let s = table([{ battlefield: [FOREST, FOREST], hand: [SMASHER] }, {}]);
    s = cast(s, 0, handCard(s, 0, "Relic Smasher"));
    for (let i = 0; i < 4 && s.zones.stack.length; i++) s = run(s, s.pendingDecision!.seat, { kind: "pass" }, log);
    expect(log.some((e) => e.type === "triggerRemoved")).toBe(true);
    expect(s.zones.stack).toEqual([]);
    expect(s.pendingDecision!.kind).toBe("priority");

    s = table([{ battlefield: [FOREST, FOREST], hand: [SMASHER] }, { battlefield: [SOUL_JAR] }]);
    s = resolveTop(cast(s, 0, handCard(s, 0, "Relic Smasher")));
    expect(s.pendingDecision!.kind).toBe("chooseTargets");
    s = answer(s, { targets: [O(onField(s, "Soul Jar", 1))] });
    s = resolveTop(s);
    expect(s.zones.graveyard[1].map((id) => objName(s, id))).toEqual(["Soul Jar"]);
  });

  it("603.5: an optional ability goes on the stack anyway; the choice is made as it resolves", () => {
    for (const yes of [false, true]) {
      let s = table([{ battlefield: [FOREST], hand: [SEER] }, {}]);
      s = resolveTop(cast(s, 0, handCard(s, 0, "Hopeful Seer")));
      expect(s.zones.stack).toHaveLength(1);
      const hand = s.zones.hand[0].length;
      s = resolveTop(s);
      expect(s.pendingDecision!.kind).toBe("yesNo");
      s = answer(s, { yes });
      expect(s.zones.hand[0].length).toBe(hand + (yes ? 1 : 0));
    }
  });

  it("603.6a: every permanent on the battlefield, the newcomer included, is checked for enters abilities", () => {
    let s = table([{ battlefield: [PLAINS, FOREST, FOREST], hand: [WARDEN, BEARS] }, {}]);
    s = resolveAll(cast(s, 0, handCard(s, 0, "Test Warden")));
    expect(life(s, 0)).toBe(41); // its own entering
    s = resolveAll(cast(s, 0, handCard(s, 0, "Grizzly Bears")));
    expect(life(s, 0)).toBe(42);
  });

  it("603.6c, 400.7e: a creature's own dies ability works after it's gone, and sees the card in the graveyard", () => {
    let s = table([{ battlefield: [MOURNER, SWAMP], hand: [KILL] }, {}]);
    s = cast(s, 0, handCard(s, 0, "Test Kill"), [O(onField(s, "Grave Mourner", 0))]);
    s = resolveTop(s);
    const t = byId(s, s.zones.stack[0]);
    expect(byId(s, t.ability!.source).zone).toBe("graveyard");
    const hand = s.zones.hand[0].length;
    s = resolveAll(s);
    expect(s.zones.hand[0].length).toBe(hand + 1);
  });

  it("603.2b: abilities that trigger at the beginning of a step trigger as it begins", () => {
    let s = table([{ battlefield: [DRAINER] }, {}]);
    s = passUntil(s, atStep(1, "upkeep"));
    expect(s.zones.stack).toEqual([]); // "your upkeep": not the opponent's
    s = passUntil(s, atStep(0, "upkeep"));
    expect(stackSources(s)).toEqual(["Slow Drainer"]);
    s = resolveAll(s);
    expect(life(s, 1)).toBe(39);
  });

  describe("603.7: delayed triggered abilities", () => {
    it("603.7b, d: it triggers once, the next time; its controller is the spell's", () => {
      const log: GameEvent[] = [];
      let s = table([{ battlefield: [PLAINS, BEARS] , hand: [LATER_EXILE] }, {}]);
      s = cast(s, 0, handCard(s, 0, "Slow Banishment"), [O(onField(s, "Grizzly Bears", 0))]);
      s = run(s, 0, { kind: "pass" }, log);
      s = run(s, 1, { kind: "pass" }, log);
      expect(log.some((e) => e.type === "delayedCreated")).toBe(true);
      expect(s.delayedTriggers).toHaveLength(1);
      expect(s.delayedTriggers[0].controller).toBe(0);
      s = passUntil(s, (x) => x.turn.step === "end");
      expect(stackSources(s)).toEqual(["Slow Banishment"]);
      expect(s.delayedTriggers).toEqual([]);
      s = resolveAll(s);
      expect(s.zones.exile.map((id) => objName(s, id))).toEqual(["Grizzly Bears"]);
      s = passUntil(s, (x) => x.turn.activeSeat === 1 && x.turn.step === "end");
      expect(s.zones.stack).toEqual([]); // once only
    });

    it("603.7c example: it won't do anything if the creature left the battlefield first", () => {
      let s = table([{ battlefield: [PLAINS, ISLAND, BEARS], hand: [LATER_EXILE, BOUNCE] }, {}]);
      s = resolveAll(cast(s, 0, handCard(s, 0, "Slow Banishment"), [O(onField(s, "Grizzly Bears", 0))]));
      s = resolveAll(cast(s, 0, handCard(s, 0, "Test Bounce"), [O(onField(s, "Grizzly Bears", 0))]));
      s = passUntil(s, (x) => x.turn.step === "end");
      expect(stackSources(s)).toEqual(["Slow Banishment"]);
      s = resolveAll(s);
      expect(s.zones.exile).toEqual([]);
      expect(s.zones.hand[0].map((id) => objName(s, id))).toContain("Grizzly Bears");
    });
  });

  it("607.2a: linked abilities: what one exiled, the other returns", () => {
    let s = table([{ battlefield: [FOREST, SWAMP], hand: [WARDEN_OF_EXILE, KILL] }, { battlefield: [HILL_GIANT] }]);
    s = resolveTop(cast(s, 0, handCard(s, 0, "Exile Keeper")));
    s = answer(s, { targets: [O(onField(s, "Hill Giant", 1))] });
    s = resolveAll(s);
    expect(s.zones.exile.map((id) => objName(s, id))).toEqual(["Hill Giant"]);
    s = cast(s, 0, handCard(s, 0, "Test Kill"), [O(onField(s, "Exile Keeper", 0))]);
    s = resolveAll(s);
    expect(s.zones.exile).toEqual([]);
    expect(onField(s, "Hill Giant", 1)).toBeDefined();
  });

  it("514.3a: something triggers during cleanup, so players get priority and another cleanup step follows", () => {
    let s = table([{ battlefield: [DISCARD_WATCH], hand: Array<CardDef>(8).fill(FOREST) }, {}]);
    s = passUntil(s, (x) => x.pendingDecision?.kind === "chooseObjects");
    expect(s.turn.step).toBe("cleanup");
    const log: GameEvent[] = [];
    s = run(s, 0, { kind: "answer", decision: s.pendingDecision!.id, choice: { objects: s.zones.hand[0].slice(0, 1) } }, log);
    expect(s.turn.step).toBe("cleanup");
    expect(s.turn.cleanupAgain).toBe(true);
    expect(s.pendingDecision!.kind).toBe("priority");
    expect(stackSources(s)).toEqual(["Discard Watcher"]);
    for (let i = 0; i < 6 && s.turn.number === 1; i++) s = run(s, s.pendingDecision!.seat, { kind: "pass" }, log);
    expect(life(s, 0)).toBe(41);
    expect(log.filter((e) => e.type === "stepBegin" && e.step === "cleanup")).toHaveLength(1); // the second cleanup step
    expect(s.turn.number).toBe(2);
  });

  it("702.21a ward: an opponent's spell is countered unless its controller pays; paying lets it resolve", () => {
    let s = table([{ battlefield: [SWAMP, MOUNTAIN, MOUNTAIN], hand: [KILL] }, { battlefield: [WARDED] }]);
    s = cast(s, 0, handCard(s, 0, "Test Kill"), [O(onField(s, "Warded Bear", 1))]);
    expect(stackControllers(s)).toEqual([0, 1]);
    s = resolveTop(s);
    expect(s.pendingDecision!.kind).toBe("payOrNot");
    s = answer(s, { pay: "auto" });
    s = resolveAll(s);
    expect(s.zones.graveyard[1].map((id) => objName(s, id))).toEqual(["Warded Bear"]);
  });

  it("800.4a: a player who leaves takes their waiting triggered abilities with them", () => {
    let s = table([{ battlefield: [SOUL_JAR, SCRIBE, BEARS, SWAMP], hand: [KILL] }, { battlefield: [SOUL_JAR] }, {}]);
    s = cast(s, 0, handCard(s, 0, "Test Kill"), [O(onField(s, "Grizzly Bears", 0))]);
    s = resolveTop(s);
    expect(s.pendingDecision!.kind).toBe("orderTriggers");
    expect(s.pendingTriggers).toHaveLength(3);
    s = act(s, { kind: "concede" }, 1);
    expect(s.pendingTriggers.map((t) => t.controller)).toEqual([0, 0]);
    s = answer(s, s.pendingDecision!.default!);
    expect(stackControllers(s)).toEqual([0, 0]);
  });

  it("603.3b: two abilities of one card that trigger together are put in order too", () => {
    let s = table([{ battlefield: [FOREST], hand: [TWIN_OMEN] }, {}]);
    s = resolveTop(cast(s, 0, handCard(s, 0, "Twin Omen")));
    expect(s.pendingDecision!.kind).toBe("orderTriggers");
    s = resolveAll(s);
    expect(life(s, 0)).toBe(41);
  });
});

describe("903.9a: a commander's dies abilities trigger before the command zone is offered (fix moved from PR 3)", () => {
  const start = (removal: CardDef) => {
    let s = table([{ battlefield: [FOREST, FOREST, SWAMP, PLAINS, SOUL_JAR], hand: [removal], commanders: [PHOENIX_LORD] }, {}]);
    s = resolveAll(cast(s, 0, s.zones.command.find((id) => byId(s, id).owner === 0)!));
    const cmd = onField(s, "Test Commander", 0);
    s = cast(s, 0, handCard(s, 0, objName(s, s.zones.hand[0][0])), [O(cmd)]);
    return resolveTop(s);
  };

  it("dies: its own abilities and Soul Jar's trigger, then the return is offered, then they go on the stack", () => {
    let s = start(KILL);
    expect(s.pendingDecision!.kind).toBe("commanderToCommandZone");
    expect(s.pendingTriggers.map((t) => t.name)).toEqual(["Soul Jar", "Test Commander", "Test Commander"]);
    expect(s.zones.stack).toEqual([]); // nothing on the stack yet: 903.9a is a state-based action (117.5)
    const hand = s.zones.hand[0].length;
    s = answer(s, { yes: true });
    expect(s.zones.command.map((id) => objName(s, id))).toEqual(["Test Commander"]);
    expect(s.pendingDecision!.kind).toBe("orderTriggers");
    s = resolveAll(s);
    expect(life(s, 0)).toBe(43); // Soul Jar 1 + leaves 2
    expect(s.zones.hand[0].length).toBe(hand + 1); // dies: draw
  });

  it("dies, owner keeps it in the graveyard: the abilities still resolve", () => {
    let s = start(KILL);
    s = answer(s, { yes: false });
    s = resolveAll(s);
    expect(s.zones.graveyard[0].map((id) => objName(s, id))).toContain("Test Commander");
    expect(life(s, 0)).toBe(43);
  });

  it("exiled: only the leaves-the-battlefield ability triggers, before the return is offered", () => {
    let s = start(BANISH);
    expect(s.pendingDecision!.kind).toBe("commanderToCommandZone");
    expect(s.pendingTriggers.map((t) => t.name)).toEqual(["Test Commander"]);
    s = answer(s, { yes: true });
    s = resolveAll(s);
    expect(life(s, 0)).toBe(42);
    expect(s.zones.command).toHaveLength(1);
  });
});

describe("auto-yield hooks", () => {
  it("order your triggers, pass on your own triggers or one card's, and auto-pay", () => {
    let s = table([{ battlefield: [SOUL_JAR, SCRIBE, BEARS, SWAMP], hand: [KILL] }, { battlefield: [SOUL_JAR] }]);
    expect(autoAnswer(s, 0, { passOwnTriggers: true })).toBeNull(); // empty stack: ask
    s = act(s, { kind: "cast", object: handCard(s, 0, "Test Kill") });
    s = answer(s, { targets: [O(onField(s, "Grizzly Bears", 0))] });
    expect(autoAnswer(s, 0, { autoPay: true })).toEqual({ kind: "answer", decision: s.pendingDecision!.id, choice: { pay: "auto" } });
    s = act(s, autoAnswer(s, 0, { autoPay: true })!);
    s = resolveTop(s);
    expect(s.pendingDecision!.kind).toBe("orderTriggers");
    expect(autoAnswer(s, 1, { orderTriggers: true })).toBeNull(); // not seat 1's question
    s = act(s, autoAnswer(s, 0, { orderTriggers: true })!);
    // top of the stack: seat 1's Soul Jar trigger; seat 0 passes on triggers from Soul Jars it names
    const top = byId(s, s.zones.stack[s.zones.stack.length - 1]);
    expect(top.controller).toBe(1);
    expect(autoAnswer(s, 0, { passOwnTriggers: true })).toBeNull();
    expect(autoAnswer(s, 0, { passTriggersFrom: [top.ability!.sourceCard] })).toEqual({ kind: "pass" });
    s = resolveTop(s);
    expect(autoAnswer(s, 0, { passOwnTriggers: true })).toEqual({ kind: "pass" });
  });
});
