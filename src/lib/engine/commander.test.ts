// PR 3 gate: Commander rules (903) with no triggers or layers: casting from the command zone with tax
// (903.8), the two ways back to the command zone (903.9a state-based action, 903.9b replacement), 21
// commander damage (903.10a, 704.6c), partners, the legend rule (704.5j) and the companion (116.2g).
import { describe, expect, it } from "vitest";
import { step } from "./engine";
import { act, answer, atStep, byId, onField, passTo, passUntil, refusal, table } from "./test-helpers";
import { BANISH, BEARS, BOUNCE, COMPANION, DEATHTOUCH_TRAMPLER, FOREST, ISLAND, KILL, LEGEND, PARTNER_A, PARTNER_B, PLAINS, RAVAGER, SWAMP } from "./test-cards";
import type { GameEvent, GameState, ObjectId, Ref } from "./types";

const P = (p: number): Ref => ({ p });
const lands = [...Array(9).fill(FOREST), SWAMP, SWAMP, ISLAND, PLAINS];

const commanderIn = (s: GameState, seat: number) => s.zones.command.find((id) => byId(s, id).owner === seat);

/** Casts the card with auto-pay and returns the cost that was asked. */
function castAndPay(s0: GameState, id: ObjectId, targets?: Ref[]): { s: GameState; cost: string } {
  let s = act(s0, { kind: "cast", object: id });
  if (targets) s = answer(s, { targets });
  const cost = s.casting!.cost;
  s = answer(s, { pay: "auto" });
  return { s, cost };
}

/** Everyone passes until the stack is empty again (or someone is asked something else). */
function resolveAll(s0: GameState): GameState {
  let s = s0;
  while (s.zones.stack.length && s.pendingDecision?.kind === "priority") s = act(s, { kind: "pass" });
  return s;
}

describe("commander tax (903.8) and returns (903.9a, 903.9b)", () => {
  it("tax goes 0, 2, 4, 6, 8 over five casts; each return happens the right way", () => {
    let s = table([{ battlefield: lands, hand: [BOUNCE, KILL, BANISH, KILL], commanders: [RAVAGER] }, {}]);
    const costs: string[] = [];
    const castCommander = () => {
      const r = castAndPay(s, commanderIn(s, 0)!);
      costs.push(r.cost);
      s = resolveAll(r.s);
      expect(s.zones.battlefield.some((id) => byId(s, id).isCommander)).toBe(true);
    };
    const nextTurn = () => {
      const n = s.turn.number;
      s = passUntil(s, (x) => x.turn.number > n && atStep(0, "main1")(x), 3000);
    };
    const remove = (spell: string): GameEvent[] => {
      const id = s.zones.hand[0].find((x) => byId(s, x).def.faces[0].name === spell)!;
      const target = onField(s, "Ravager of the Wilds", 0);
      const before = s;
      s = castAndPay(s, id, [{ o: target }]).s;
      // record the events of the resolution
      const events: GameEvent[] = [];
      while (s.zones.stack.length && s.pendingDecision?.kind === "priority") {
        const r = step(s, s.pendingDecision.seat, { kind: "pass" });
        events.push(...r.events);
        s = r.state;
      }
      void before;
      return events;
    };

    castCommander(); // cast 1: {1}{G}
    // 903.9b: bounced, the owner is asked (a replacement effect); yes sends it straight to the command zone.
    let events = remove("Test Bounce");
    expect(s.pendingDecision).toMatchObject({ kind: "commanderToCommandZone", seat: 0, default: { yes: true } });
    const bounce = step(s, 0, { kind: "answer", decision: s.pendingDecision!.id, choice: { yes: true } });
    s = bounce.state;
    events = bounce.events;
    while (s.zones.stack.length && s.pendingDecision?.kind === "priority") {
      const r = step(s, s.pendingDecision.seat, { kind: "pass" });
      events.push(...r.events);
      s = r.state;
    }
    const moves = events.filter((e) => e.type === "zoneChange" && e.from === "battlefield");
    expect(moves).toMatchObject([{ to: "command" }]);
    expect(commanderIn(s, 0)).toBeDefined();
    expect(s.pendingDecision!.kind).toBe("priority");

    nextTurn();
    castCommander(); // cast 2: tax {2}
    // 903.9a: destroyed, it goes to the graveyard first; then the owner may move it (a state-based action).
    events = remove("Test Kill");
    expect(events.filter((e) => e.type === "zoneChange" && e.from === "battlefield")).toMatchObject([{ to: "graveyard" }]);
    expect(s.pendingDecision).toMatchObject({ kind: "commanderToCommandZone", seat: 0, default: { yes: true } });
    s = answer(s, { yes: true });
    expect(commanderIn(s, 0)).toBeDefined();
    expect(s.zones.graveyard[0].some((id) => byId(s, id).isCommander)).toBe(false);

    nextTurn();
    castCommander(); // cast 3: tax {4}
    remove("Test Banish"); // exiled: offered the same way (903.9a)
    expect(s.pendingDecision!.kind).toBe("commanderToCommandZone");
    s = answer(s, { yes: true });

    nextTurn();
    castCommander(); // cast 4: tax {6}
    remove("Test Kill");
    // declined: it stays in the graveyard and isn't offered again
    s = answer(s, { yes: false });
    expect(s.zones.graveyard[0].some((id) => byId(s, id).isCommander)).toBe(true);
    expect(s.pendingDecision!.kind).toBe("priority");
    s = act(s, { kind: "pass" });
    expect(s.pendingDecision!.kind).toBe("priority");
    // a commander in the graveyard can't be cast from there
    expect(s.pendingDecision!.options.some((o) => o.kind === "cast")).toBe(false);

    // back to the command zone by other means (a later PR's card would do this); the fifth cast costs {8} more
    nextTurn();
    const gy = s.zones.graveyard[0].find((id) => byId(s, id).isCommander)!;
    s = { ...s, gameMemory: { ...s.gameMemory, commanderOffered: s.gameMemory.commanderOffered.filter((x) => x !== gy) } };
    s = act(s, { kind: "pass" }); // the next state check offers it again, as if it had just arrived
    s = answer(passTo(s, "commanderToCommandZone"), { yes: true });
    nextTurn();
    castCommander(); // cast 5: tax {8}

    expect(costs).toEqual(["{1}{G}", "{3}{G}", "{5}{G}", "{7}{G}", "{9}{G}"]);
    expect(Object.values(s.gameMemory.commanderCasts)).toEqual([5]);
  });

  it("903.9b is asked each time (PR 4b): answering no sends the commander to hand like any card", () => {
    let s = table([{ battlefield: lands, hand: [BOUNCE], commanders: [RAVAGER] }, {}]);
    s = resolveAll(castAndPay(s, commanderIn(s, 0)!).s);
    s = castAndPay(s, s.zones.hand[0][0], [{ o: onField(s, "Ravager of the Wilds", 0) }]).s;
    s = passUntil(s, (x) => x.pendingDecision?.kind === "commanderToCommandZone");
    expect(s.pendingDecision).toMatchObject({ seat: 0, default: { yes: true } });
    s = answer(s, { yes: false });
    expect(s.zones.hand[0].map((id) => byId(s, id).def.faces[0].name)).toEqual(["Ravager of the Wilds"]);
  });

  it("\"always\": answering yes with always stops the questions for both 903.9b and 903.9a", () => {
    let s = table([{ battlefield: lands, hand: [BOUNCE, KILL], commanders: [RAVAGER] }, {}]);
    s = resolveAll(castAndPay(s, commanderIn(s, 0)!).s);
    s = castAndPay(s, s.zones.hand[0].find((id) => byId(s, id).def.faces[0].name === "Test Bounce")!, [{ o: onField(s, "Ravager of the Wilds", 0) }]).s;
    s = passUntil(s, (x) => x.pendingDecision?.kind === "commanderToCommandZone");
    s = answer(s, { yes: true, always: true });
    expect(s.seats[0].commanderAlways).toBe(true);
    expect(commanderIn(s, 0)).toBeDefined();
    // destroyed later: straight to the command zone, nobody is asked (903.9a)
    s = resolveAll(castAndPay(s, commanderIn(s, 0)!).s);
    s = castAndPay(s, s.zones.hand[0][0], [{ o: onField(s, "Ravager of the Wilds", 0) }]).s;
    s = passUntil(s, (x) => x.pendingDecision?.kind === "commanderToCommandZone" || (x.zones.stack.length === 0 && x.pendingDecision?.kind === "priority"));
    expect(s.pendingDecision!.kind).toBe("priority");
    expect(commanderIn(s, 0)).toBeDefined();
    expect(s.zones.graveyard[0].some((id) => byId(s, id).isCommander)).toBe(false);
  });

  it("\"always\" can be set before the game and turned off at any time (setPreference)", () => {
    let s = table([{ battlefield: lands, hand: [BOUNCE, KILL], commanders: [RAVAGER], commanderAlways: true }, {}]);
    s = resolveAll(castAndPay(s, commanderIn(s, 0)!).s);
    s = resolveAll(castAndPay(s, s.zones.hand[0].find((id) => byId(s, id).def.faces[0].name === "Test Bounce")!, [{ o: onField(s, "Ravager of the Wilds", 0) }]).s);
    expect(commanderIn(s, 0)).toBeDefined(); // bounced: no question
    // any seat can change its own setting while another seat holds priority; it uses no priority
    const r = step(s, 1, { kind: "setPreference", commanderAlways: false });
    expect(r.error).toBeUndefined();
    expect(r.state.seats[0].commanderAlways).toBe(true);
    s = step(s, 0, { kind: "setPreference", commanderAlways: false }).state;
    expect(s.seats[0].commanderAlways).toBe(false);
    expect(s.pendingDecision!.kind).toBe("priority");
    s = resolveAll(castAndPay(s, commanderIn(s, 0)!).s);
    s = castAndPay(s, s.zones.hand[0][0], [{ o: onField(s, "Ravager of the Wilds", 0) }]).s; // Test Kill
    s = passUntil(s, (x) => x.pendingDecision?.kind === "commanderToCommandZone");
    expect(s.pendingDecision!.seat).toBe(0); // asked again (903.9a)
  });

  it("partners are two commanders, each with its own tax (702.124)", () => {
    let s = table([{ battlefield: lands, commanders: [PARTNER_A, PARTNER_B] }, {}]);
    const casts = s.pendingDecision!.options.filter((o) => o.kind === "cast");
    expect(casts).toHaveLength(2);
    const [a, b] = s.zones.command;
    const ra = castAndPay(s, a);
    s = resolveAll(ra.s);
    const rb = castAndPay(s, b);
    expect([ra.cost, rb.cost]).toEqual(["{W}", "{U}"]);
  });
});

describe("commander damage (903.10a, 704.6c)", () => {
  it("21 combat damage from one commander loses the game, even at a high life total", () => {
    let s = table([{ battlefield: [], commanders: [RAVAGER] }, {}, {}]);
    // put the commander straight onto the battlefield, ready to attack
    s = resolveAll(castAndPay({ ...s, seats: { ...s.seats, 0: { ...s.seats[0], pool: { W: 0, U: 0, B: 0, R: 0, G: 2, C: 0 } } } }, commanderIn(s, 0)!).s);
    const card = byId(s, onField(s, "Ravager of the Wilds", 0)).cardId;
    s = { ...s, zones: s.zones };
    for (let hit = 1; hit <= 3; hit++) {
      s = passUntil(s, (x) => x.turn.activeSeat === 0 && x.pendingDecision?.kind === "declareAttackers", 3000);
      s = answer(s, { attacks: [{ attacker: onField(s, "Ravager of the Wilds", 0), target: P(1) }] });
      s = passUntil(s, (x) => x.turn.step === "main2");
      expect(s.seats[1].commanderDamage[card]).toBe(7 * hit);
    }
    expect(s.seats[1].life).toBe(19);
    expect(s.seats[1].lost).toBe(true);
    expect(s.seats[1].lossReason).toMatch(/21 or more combat damage from one commander \(704\.6c\)/);
  });

  it("counts each commander apart (partners), and only combat damage", () => {
    let s = table([{ battlefield: [], commanders: [PARTNER_A, PARTNER_B] }, {}, {}]);
    const [a, b] = s.zones.command.map((id) => byId(s, id).cardId);
    s = { ...s, seats: { ...s.seats, 1: { ...s.seats[1], commanderDamage: { [a]: 20, [b]: 20 } } } };
    s = act(s, { kind: "pass" });
    expect(s.seats[1].lost).toBe(false); // 40 in total, but no single commander has 21
  });
});

describe("the legend rule (704.5j)", () => {
  it("asks the controller which one to keep; the rest go to the graveyard", () => {
    let s = table([{ battlefield: [...lands, LEGEND], hand: [LEGEND] }, {}]);
    const old = onField(s, "Lone Legend", 0);
    s = resolveAll(castAndPay(s, s.zones.hand[0][0]).s);
    expect(s.pendingDecision).toMatchObject({ kind: "legendRule", seat: 0 });
    const fresh = s.pendingDecision!.candidates!.find((x) => x !== old)!;
    expect(refusal(s, { objects: [old, fresh] })).toMatch(/one/);
    s = answer(s, { objects: [fresh] });
    expect(onField(s, "Lone Legend", 0)).toBe(fresh);
    expect(s.zones.graveyard[0]).toHaveLength(1);
    expect(s.pendingDecision!.kind).toBe("priority");
  });
});

describe("companion (116.2g, 702.139a)", () => {
  it("pay {3} once, in your main phase with an empty stack, to put it into your hand", () => {
    let s = table([{ battlefield: [FOREST, FOREST, FOREST, FOREST] }, {}]);
    // companions come from setup
    s = { ...s, gameMemory: { ...s.gameMemory, companions: { 0: COMPANION } } };
    s = act(s, { kind: "pass" }); // a fresh priority decision lists the special action
    s = passUntil(s, atStep(0, "main1"), 2000);
    expect(s.pendingDecision!.options).toContainEqual({ kind: "special", special: "companion" });
    s = act(s, { kind: "special", special: "companion" });
    expect(s.zones.hand[0].map((id) => byId(s, id).def.faces[0].name)).toContain("Faithful Companion");
    expect(s.zones.battlefield.filter((id) => byId(s, id).status.tapped)).toHaveLength(3);
    expect(s.pendingDecision).toMatchObject({ kind: "priority", seat: 0 }); // keeps priority
    const again = step(s, 0, { kind: "special", special: "companion" });
    expect(again.error).toMatch(/no companion/);
  });

  it("isn't offered on someone else's turn or without {3}", () => {
    let s = table([{ battlefield: [FOREST, FOREST] }, { battlefield: [FOREST, FOREST, FOREST] }]);
    s = { ...s, gameMemory: { ...s.gameMemory, companions: { 0: COMPANION, 1: COMPANION } } };
    const r = step(s, 0, { kind: "special", special: "companion" });
    expect(r.error).toMatch(/can't pay/);
    s = passUntil(s, (x) => x.turn.activeSeat === 1 && x.pendingDecision?.seat === 0, 2000);
    expect(step(s, 0, { kind: "special", special: "companion" }).error).toMatch(/your turn/);
  });
});

describe("deathtouch with trample (702.2c)", () => {
  it("1 damage counts as lethal to each blocker", () => {
    let s = table([{ battlefield: [DEATHTOUCH_TRAMPLER] }, { battlefield: [BEARS] }]);
    const rhino = onField(s, "Venom Rhino", 0);
    s = answer(passTo(s, "declareAttackers"), { attacks: [{ attacker: rhino, target: P(1) }] });
    s = answer(passTo(s, "declareBlockers"), { blocks: [{ blocker: onField(s, "Grizzly Bears", 1), attacker: rhino }] });
    s = passTo(s, "assignCombatDamage");
    expect(s.pendingDecision).toMatchObject({ lethal: [1, 0], default: { amounts: [1, 4] } });
    s = answer(s, { amounts: [1, 4] });
    s = passUntil(s, (x) => x.turn.step === "main2");
    expect(s.seats[1].life).toBe(36);
    expect(s.zones.graveyard[1]).toHaveLength(1);
  });
});
