// Leaving the game mid-turn (800.4a, 800.4j): the turn finishes without its player, then the next one starts.

import { describe, expect, it } from "vitest";
import { act, answer, onField, passTo, passUntil, table } from "./test-helpers";
import { BEARS, FOREST, HILL_GIANT } from "./test-cards";
import type { GameState, Ref } from "./types";

const P = (p: number): Ref => ({ p });

describe("a player leaves during their own turn (800.4j)", () => {
  it("the turn's steps go on with no active player: no attacks, no cleanup discard, then the next player's turn", () => {
    let s = table([{ battlefield: [BEARS, FOREST], hand: Array(9).fill(HILL_GIANT) }, { battlefield: [BEARS] }, {}]);
    s = act(s, { kind: "concede" }, 0);
    expect(s.seats[0].lost).toBe(true);
    expect(s.zones.battlefield).toHaveLength(1); // seat 0's cards left with them (800.4a)
    expect(s.turn).toMatchObject({ number: 1, activeSeat: 0, step: "main1" });
    expect(s.pendingDecision).toMatchObject({ kind: "priority", seat: 1 });
    const steps: string[] = [];
    s = passUntil(
      s,
      (x) => {
        if (x.turn.number === 1 && steps[steps.length - 1] !== x.turn.step) steps.push(x.turn.step);
        return x.turn.activeSeat === 1;
      },
      200,
    );
    // Combat had no attackers (508.8), so only its first and last steps happened; cleanup asked nobody to discard.
    expect(steps).toEqual(["main1", "beginCombat", "declareAttackers", "endCombat", "main2", "end"]);
    expect(s.turn).toMatchObject({ number: 2, activeSeat: 1 });
  });

  it("leaving while asked to declare attackers: the rest of the turn goes on", () => {
    let s = table([{ battlefield: [BEARS] }, {}, {}]);
    s = passTo(s, "declareAttackers");
    s = act(s, { kind: "concede" }, 0);
    expect(s.pendingDecision).toMatchObject({ kind: "priority", seat: 1 });
    expect(s.combat?.attackers ?? []).toEqual([]);
    s = passUntil(s, (x) => x.turn.activeSeat === 1, 200);
    expect(s.turn.number).toBe(2);
  });

  it("leaving after attacking: the attackers left with their owner, and combat ends quietly", () => {
    let s = table([{ battlefield: [BEARS] }, {}, {}]);
    const bears = onField(s, "Grizzly Bears", 0);
    s = answer(passTo(s, "declareAttackers"), { attacks: [{ attacker: bears, target: P(1) }] });
    s = act(s, { kind: "concede" }, 0);
    s = passUntil(s, (x) => x.turn.activeSeat === 1, 200);
    expect(s.seats[1].life).toBe(40);
  });
});

describe("a defending player leaves mid-combat (800.4a)", () => {
  it("the other defenders still block and take damage", () => {
    let s = table([{ battlefield: [BEARS, BEARS] }, { battlefield: [BEARS] }, {}]);
    const [a, b] = [onField(s, "Grizzly Bears", 0, 0), onField(s, "Grizzly Bears", 0, 1)];
    s = answer(passTo(s, "declareAttackers"), { attacks: [{ attacker: a, target: P(1) }, { attacker: b, target: P(2) }] });
    s = passTo(s, "declareBlockers");
    expect(s.pendingDecision).toMatchObject({ kind: "declareBlockers", seat: 1 });
    s = act(s, { kind: "concede" }, 1);
    // Seat 2 had nothing to block with, so the game moves on to damage.
    s = passUntil(s, (x: GameState) => x.turn.step === "main2", 200);
    expect(s.seats[2].life).toBe(38);
    expect(s.seats[0].life).toBe(40);
  });

  it("a non-active player who leaves while holding priority passes it on (800.4k)", () => {
    let s = table([{}, {}, {}, {}]);
    s = act(s, { kind: "pass" });
    expect(s.pendingDecision).toMatchObject({ kind: "priority", seat: 1 });
    s = act(s, { kind: "concede" }, 1);
    expect(s.pendingDecision).toMatchObject({ kind: "priority", seat: 2 });
    s = passUntil(s, (x) => x.turn.activeSeat !== 0, 200);
    expect(s.turn.activeSeat).toBe(2); // seat 1 is skipped
  });
});
