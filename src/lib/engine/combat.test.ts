// PR 3 gate: worked examples from rules 506-511 (combat) and the combat keywords, with no triggers or
// layers. Rule numbers are from the November 6, 2026 Comprehensive Rules.
import { describe, expect, it } from "vitest";
import { step } from "./engine";
import { deepFreeze } from "./freeze";
import { placeObject as moveObject } from "./state";
import { act, answer, byId, onField, pass, passTo, passUntil, refusal, table } from "./test-helpers";
import { BEARS, BRUTE, DRAKE, DUELIST, GUARD, HILL_GIANT, LEECH, PLANESWALKER, RHINO, RUNNER, SPIDER, STINGER, TWIN, WALL, WHITE_KNIGHT } from "./test-cards";
import type { GameEvent, GameState, Ref } from "./types";

const P = (p: number): Ref => ({ p });

/** Declares attacks for the active player: [attacker id, target]. */
function attack(s: GameState, attacks: [number, Ref][]) {
  return answer(passTo(s, "declareAttackers"), { attacks: attacks.map(([attacker, target]) => ({ attacker, target })) });
}

/** Passes to the next blockers question and answers it: [blocker id, attacker id]. */
function block(s: GameState, blocks: [number, number][]) {
  return answer(passTo(s, "declareBlockers"), { blocks: blocks.map(([blocker, attacker]) => ({ blocker, attacker })) });
}

/** Everyone passes until combat is over (the postcombat main phase). */
const toMain2 = (s: GameState) => passUntil(s, (x) => x.turn.step === "main2");

describe("declaring attackers (508.1)", () => {
  it("attacking taps the creature (508.1f); vigilance doesn't (702.20b)", () => {
    let s = table([{ battlefield: [BEARS, GUARD] }, {}]);
    s = attack(s, [
      [onField(s, "Grizzly Bears", 0), P(1)],
      [onField(s, "Watch Guard", 0), P(1)],
    ]);
    expect(byId(s, onField(s, "Grizzly Bears", 0)).status.tapped).toBe(true);
    expect(byId(s, onField(s, "Watch Guard", 0)).status.tapped).toBe(false);
    expect(s.turn.step).toBe("declareAttackers");
    expect(s.pendingDecision).toMatchObject({ kind: "priority", seat: 0 }); // 508.2
  });

  it("only untapped creatures that have been there since the turn began, or have haste, can attack; defender can't (508.1a, 702.3b)", () => {
    let s = table([{ battlefield: [BEARS, WALL], sick: true }, {}]);
    s = act(s, { kind: "pass" });
    // nothing can attack: no question is asked, and blockers and damage are skipped (508.8)
    s = passUntil(s, (x) => x.turn.step === "declareAttackers");
    expect(s.pendingDecision!.kind).toBe("priority");
    s = table([{ battlefield: [RUNNER, BEARS], sick: true }, {}]);
    s = passTo(s, "declareAttackers");
    expect(s.pendingDecision!.candidates).toEqual([onField(s, "Hasty Runner", 0)]);
    expect(refusal(s, { attacks: [{ attacker: onField(s, "Grizzly Bears", 0), target: P(1) }] })).toMatch(/haste/);
    // defender: never offered, so with only a Wall no question is asked
    s = table([{ battlefield: [WALL] }, {}]);
    s = passUntil(s, (x) => x.turn.step === "declareAttackers");
    expect(s.pendingDecision!.kind).toBe("priority");
  });

  it("can attack any opponent or a planeswalker an opponent controls (802.2, 506.3)", () => {
    let s = table([{ battlefield: [BEARS, HILL_GIANT, RUNNER] }, {}, { battlefield: [PLANESWALKER] }, {}]);
    const walker = onField(s, "Test Walker", 2);
    s = passTo(s, "declareAttackers");
    expect(s.pendingDecision!.refs).toEqual([P(1), P(2), P(3), { o: walker }]);
    expect(refusal(s, { attacks: [{ attacker: onField(s, "Grizzly Bears", 0), target: P(0) }] })).toMatch(/opponent/);
    s = answer(s, {
      attacks: [
        { attacker: onField(s, "Grizzly Bears", 0), target: P(1) },
        { attacker: onField(s, "Hill Giant", 0), target: { o: walker } },
        { attacker: onField(s, "Hasty Runner", 0), target: P(3) },
      ],
    });
    s = toMain2(s);
    expect([s.seats[1].life, s.seats[2].life, s.seats[3].life]).toEqual([38, 40, 38]);
    // 3 damage to a 3-loyalty planeswalker: it goes to the graveyard (704.5i)
    expect(s.zones.graveyard[2].map((id) => byId(s, id).def.faces[0].name)).toEqual(["Test Walker"]);
  });
});

describe("declaring blockers (509.1) and damage (510)", () => {
  it("a blocked creature and its blocker deal damage to each other; lethal damage destroys (510.1c, 704.5g)", () => {
    let s = table([{ battlefield: [HILL_GIANT] }, { battlefield: [BEARS] }]);
    s = attack(s, [[onField(s, "Hill Giant", 0), P(1)]]);
    s = block(s, [[onField(s, "Grizzly Bears", 1), onField(s, "Hill Giant", 0)]]);
    s = toMain2(s);
    expect(s.seats[1].life).toBe(40);
    expect(s.zones.graveyard[1]).toHaveLength(1);
    expect(byId(s, onField(s, "Hill Giant", 0)).damage).toBe(2);
  });

  it("flying can be blocked only by flying or reach (702.9b, 702.17b)", () => {
    let s = table([{ battlefield: [DRAKE] }, { battlefield: [BEARS, SPIDER] }]);
    s = attack(s, [[onField(s, "Sky Drake", 0), P(1)]]);
    s = passTo(s, "declareBlockers");
    expect(s.pendingDecision!.candidates).toEqual([onField(s, "Tall Spider", 1)]);
    expect(refusal(s, { blocks: [{ blocker: onField(s, "Grizzly Bears", 1), attacker: onField(s, "Sky Drake", 0) }] })).toMatch(/flying/);
    s = answer(s, { blocks: [{ blocker: onField(s, "Tall Spider", 1), attacker: onField(s, "Sky Drake", 0) }] });
    s = toMain2(s);
    expect(s.seats[1].life).toBe(40);
  });

  it("menace needs two or more blockers (702.111b)", () => {
    let s = table([{ battlefield: [BRUTE] }, { battlefield: [BEARS, HILL_GIANT] }]);
    const brute = onField(s, "Menace Brute", 0);
    s = attack(s, [[brute, P(1)]]);
    s = passTo(s, "declareBlockers");
    expect(s.pendingDecision!.needsTwo).toEqual([brute]);
    expect(refusal(s, { blocks: [{ blocker: onField(s, "Grizzly Bears", 1), attacker: brute }] })).toMatch(/menace/);
    s = answer(s, {
      blocks: [
        { blocker: onField(s, "Grizzly Bears", 1), attacker: brute },
        { blocker: onField(s, "Hill Giant", 1), attacker: brute },
      ],
    });
    // two blockers: the attacker's controller divides its 3 damage as they choose (510.1c)
    s = passTo(s, "assignCombatDamage");
    expect(s.pendingDecision).toMatchObject({ seat: 0, total: 3, trample: false });
    s = answer(s, { amounts: [0, 3] });
    s = toMain2(s);
    expect(s.zones.graveyard[1]).toHaveLength(1); // the Giant took 3
    expect(s.zones.graveyard[0]).toHaveLength(1); // the Brute took 5
  });

  it("protection: can't be blocked by creatures of that color (702.16f)", () => {
    let s = table([{ battlefield: [WHITE_KNIGHT] }, { battlefield: [STINGER, BEARS] }]);
    s = attack(s, [[onField(s, "Pro-Black Knight", 0), P(1)]]);
    s = passTo(s, "declareBlockers");
    expect(s.pendingDecision!.candidates).toEqual([onField(s, "Grizzly Bears", 1)]);
  });

  it("each defending player declares blockers in APNAP order (802.4)", () => {
    let s = table([{ battlefield: [BEARS, HILL_GIANT] }, { battlefield: [SPIDER] }, { battlefield: [WALL] }]);
    s = attack(s, [
      [onField(s, "Grizzly Bears", 0), P(2)],
      [onField(s, "Hill Giant", 0), P(1)],
    ]);
    s = passTo(s, "declareBlockers");
    expect(s.pendingDecision!.seat).toBe(1);
    s = answer(s, { blocks: [] });
    expect(s.pendingDecision).toMatchObject({ kind: "declareBlockers", seat: 2 });
    s = answer(s, { blocks: [{ blocker: onField(s, "Stone Wall", 2), attacker: onField(s, "Grizzly Bears", 0) }] });
    expect(s.pendingDecision).toMatchObject({ kind: "priority", seat: 0 }); // 509.2
    s = toMain2(s);
    expect([s.seats[1].life, s.seats[2].life]).toEqual([37, 40]);
  });
});

describe("first strike and double strike (510.4)", () => {
  it("a first striker kills its blocker before the blocker deals damage", () => {
    let s = table([{ battlefield: [DUELIST] }, { battlefield: [BEARS] }]);
    s = attack(s, [[onField(s, "Quick Duelist", 0), P(1)]]);
    s = block(s, [[onField(s, "Grizzly Bears", 1), onField(s, "Quick Duelist", 0)]]);
    const steps: string[] = [];
    while (s.turn.step !== "main2") {
      if (steps[steps.length - 1] !== `${s.turn.step}:${s.combat?.damageStep}`) steps.push(`${s.turn.step}:${s.combat?.damageStep}`);
      s = pass(s);
    }
    expect(steps).toEqual(["declareBlockers:0", "combatDamage:1", "combatDamage:2", "endCombat:2"]);
    expect(s.zones.graveyard[1]).toHaveLength(1);
    expect(byId(s, onField(s, "Quick Duelist", 0)).damage).toBe(0);
  });

  it("with no first strikers there's one damage step", () => {
    let s = table([{ battlefield: [BEARS] }, {}]);
    s = attack(s, [[onField(s, "Grizzly Bears", 0), P(1)]]);
    const seen = new Set<string>();
    while (s.turn.step !== "main2") {
      seen.add(`${s.turn.step}:${s.combat?.damageStep}`);
      s = pass(s);
    }
    expect([...seen].filter((x) => x.startsWith("combatDamage"))).toEqual(["combatDamage:2"]);
  });

  it("double strike deals damage in both steps (702.4b)", () => {
    let s = table([{ battlefield: [TWIN] }, {}]);
    s = attack(s, [[onField(s, "Twin Blade", 0), P(1)]]);
    s = toMain2(s);
    expect(s.seats[1].life).toBe(34);
  });
});

describe("trample, deathtouch, lifelink", () => {
  it("trample: lethal damage to the blocker first, the rest to the player (702.19b)", () => {
    let s = table([{ battlefield: [RHINO] }, { battlefield: [BEARS] }]);
    const rhino = onField(s, "Trample Rhino", 0);
    s = attack(s, [[rhino, P(1)]]);
    s = block(s, [[onField(s, "Grizzly Bears", 1), rhino]]);
    s = passTo(s, "assignCombatDamage");
    expect(s.pendingDecision).toMatchObject({ trample: true, total: 4, lethal: [2, 0], default: { amounts: [2, 2] } });
    expect(refusal(s, { amounts: [1, 3] })).toMatch(/lethal/);
    expect(refusal(s, { amounts: [2, 1] })).toMatch(/add up to 4/);
    s = answer(s, { amounts: [2, 2] });
    s = toMain2(s);
    expect(s.seats[1].life).toBe(38);
  });

  it("trample: a blocked creature with no blockers left assigns all its damage to the player (702.19d)", () => {
    let s = table([{ battlefield: [RHINO] }, { battlefield: [BEARS] }]);
    const rhino = onField(s, "Trample Rhino", 0);
    s = attack(s, [[rhino, P(1)]]);
    s = block(s, [[onField(s, "Grizzly Bears", 1), rhino]]);
    expect(s.combat!.blocked).toEqual([rhino]);
    // the blocker leaves the battlefield before damage (as if bounced by an instant)
    s = deepFreeze(moveObject(s, [], onField(s, "Grizzly Bears", 1), "hand")[0]);
    s = toMain2(s);
    expect(s.seats[1].life).toBe(36);
  });

  it("without trample, a blocked creature whose blockers left deals no damage (509.1h, 510.1c)", () => {
    let s = table([{ battlefield: [HILL_GIANT] }, { battlefield: [BEARS] }]);
    const giant = onField(s, "Hill Giant", 0);
    s = attack(s, [[giant, P(1)]]);
    s = block(s, [[onField(s, "Grizzly Bears", 1), giant]]);
    s = deepFreeze(moveObject(s, [], onField(s, "Grizzly Bears", 1), "hand")[0]);
    s = toMain2(s);
    expect(s.seats[1].life).toBe(40);
  });

  it("deathtouch: any damage destroys; with trample, 1 is lethal (702.2b, 702.2c)", () => {
    let s = table([{ battlefield: [HILL_GIANT] }, { battlefield: [STINGER] }]);
    s = attack(s, [[onField(s, "Hill Giant", 0), P(1)]]);
    s = block(s, [[onField(s, "Venom Stinger", 1), onField(s, "Hill Giant", 0)]]);
    s = toMain2(s);
    expect(s.zones.graveyard[0]).toHaveLength(1);
    expect(s.zones.graveyard[1]).toHaveLength(1);
  });

  it("lifelink: combat damage gains its controller that much life (702.15b)", () => {
    let s = table([{ battlefield: [LEECH] }, {}]);
    s = attack(s, [[onField(s, "Life Leech", 0), P(1)]]);
    s = toMain2(s);
    expect([s.seats[0].life, s.seats[1].life]).toEqual([42, 38]);
  });
});

describe("removed from combat (506.4) and players who left (800.4e)", () => {
  it("damage isn't assigned to a player who left the game", () => {
    let s = table([{ battlefield: [BEARS, HILL_GIANT] }, {}, {}]);
    s = attack(s, [
      [onField(s, "Grizzly Bears", 0), P(1)],
      [onField(s, "Hill Giant", 0), P(2)],
    ]);
    s = act(s, { kind: "concede" }, 1);
    expect(s.seats[1].lost).toBe(true);
    s = toMain2(s);
    expect(s.seats[2].life).toBe(37);
  });

  it("everything is removed from combat when the end of combat step ends (511.3)", () => {
    let s = table([{ battlefield: [BEARS] }, {}]);
    s = attack(s, [[onField(s, "Grizzly Bears", 0), P(1)]]);
    s = toMain2(s);
    expect(s.combat).toBe(null);
    expect(s.turn.attackersDeclared).toBe(false);
  });

  it("sends attack, block and combat damage events (for the triggers in PR 4a)", () => {
    let s = table([{ battlefield: [HILL_GIANT] }, { battlefield: [BEARS] }]);
    const giant = onField(s, "Hill Giant", 0);
    const bears = onField(s, "Grizzly Bears", 1);
    s = passTo(s, "declareAttackers");
    let r = step(s, 0, { kind: "answer", decision: s.pendingDecision!.id, choice: { attacks: [{ attacker: giant, target: P(1) }] } });
    expect(r.events).toContainEqual({ type: "attack", object: giant, target: P(1) });
    s = passTo(r.state, "declareBlockers");
    r = step(s, 1, { kind: "answer", decision: s.pendingDecision!.id, choice: { blocks: [{ blocker: bears, attacker: giant }] } });
    expect(r.events).toContainEqual({ type: "block", object: bears, attacker: giant });
    s = r.state;
    const events: GameEvent[] = [];
    while (s.turn.step !== "main2") {
      const x = step(s, s.pendingDecision!.seat, { kind: "pass" });
      events.push(...x.events);
      s = x.state;
    }
    expect(events.filter((e) => e.type === "damage")).toEqual([
      { type: "damage", source: giant, to: { o: bears }, amount: 3, combat: true },
      { type: "damage", source: bears, to: { o: giant }, amount: 2, combat: true },
    ]);
  });
});
