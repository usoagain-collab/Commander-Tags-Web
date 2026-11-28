// PR 3 gate: a full four-player game from scripted actions, ending in combat kills and commander-damage
// kills, with the right winner and reasons. The whole game is logged and replayed from JSON.

import { describe, expect, it } from "vitest";
import { step } from "./engine";
import { checkInvariants } from "./invariants";
import { newLog, replay } from "./log";
import { createGame, type GameSetup } from "./setup";
import { stateDigest } from "./digest";
import { byId, objName } from "./test-helpers";
import { FOREST, MOUNTAIN, RAVAGER, TWIN } from "./test-cards";
import type { Action, CardDef, GameEvent, GameState, Seat } from "./types";

const fill = (c: CardDef, n: number) => Array<CardDef>(n).fill(c);

const setup: GameSetup = {
  seed: 7,
  seats: [
    { deck: fill(FOREST, 40), commanders: [RAVAGER] }, // seat 0: the commander beats down
    { deck: fill(FOREST, 40) },
    { deck: [...fill(TWIN, 3), ...fill(MOUNTAIN, 37)] }, // seat 2: three double strikers, aimed at seat 3
    { deck: fill(FOREST, 40) },
  ],
  firstSeat: 0,
  libraryOrder: "asListed",
  mulligans: false,
  table: { startingLife: 25 },
};

/** The script: what each seat does when asked. Anything not covered takes the default or passes. */
function scripted(s: GameState): { seat: Seat; action: Action } {
  const d = s.pendingDecision!;
  const seat = d.seat;
  const answer = (choice: object): { seat: Seat; action: Action } => ({ seat, action: { kind: "answer", decision: d.id, choice } as Action });
  const living = (p: Seat) => !s.seats[p].lost;
  if (d.kind === "priority") {
    const mine = s.turn.activeSeat === seat && s.turn.step === "main1" && s.zones.stack.length === 0;
    if (mine) {
      const land = d.options.find((o) => o.kind === "playLand");
      if (land) return { seat, action: land };
      const untapped = s.zones.battlefield.filter((id) => byId(s, id).controller === seat && !byId(s, id).status.tapped && byId(s, id).def.faces[0].typeLine.startsWith("Basic Land")).length;
      const cast = d.options.find((o) => o.kind === "cast");
      if (cast && untapped >= (seat === 0 ? 2 : 1)) return { seat, action: cast }; // Ravager {1}{G}, Twin Blade {R}
    }
    return { seat, action: { kind: "pass" } };
  }
  if (d.kind === "payCost") return answer({ pay: "auto" });
  if (d.kind === "declareAttackers") {
    const target = seat === 0 ? ([1, 2, 3] as Seat[]).find(living) : seat === 2 && living(3) ? 3 : undefined;
    if (target === undefined) return answer({ attacks: [] });
    return answer({ attacks: (d.candidates ?? []).map((attacker) => ({ attacker, target: { p: target } })) });
  }
  if (d.kind === "declareBlockers") return answer({ blocks: [] });
  return answer(d.default!);
}

describe("PR 3 gate: a scripted four-player game", () => {
  it("ends with the right winner, each loss for the right reason, and replays exactly", () => {
    const log = newLog(setup);
    const start = createGame(setup);
    let s = start.state;
    const events: GameEvent[] = [...start.events];
    for (let i = 0; i < 5000 && !s.over; i++) {
      const { seat, action } = scripted(s);
      const r = step(s, seat, action);
      if (r.error) throw new Error(`refused: ${r.error} ${JSON.stringify(action)} (turn ${s.turn.number}, ${s.turn.step})`);
      expect(checkInvariants(r.state)).toEqual([]);
      log.actions.push({ seat, action });
      events.push(...r.events);
      s = r.state;
    }
    expect(s.over).toBe(true);
    expect(s.winner).toBe(0);

    const losses = events.filter((e): e is Extract<GameEvent, { type: "lose" }> => e.type === "lose");
    // Seat 3 falls first to the Twin Blades; the commander, cast on turn 5 with two lands, then kills seat 1 and seat 2.
    expect(losses.map((e) => e.seat)).toEqual([3, 1, 2]);
    expect(losses[0].reason).toMatch(/life total 0 or less/);
    expect(losses[1].reason).toMatch(/21 or more combat damage from one commander \(704\.6c\)/);
    expect(losses[2].reason).toMatch(/21 or more combat damage from one commander/);

    // Seat 1: three hits from the 7/7 commander, 21 in all, with 4 life left: commander damage, not life, killed them.
    expect(s.seats[1].life).toBe(4);
    expect(Object.values(s.seats[1].commanderDamage)).toEqual([21]);
    // Seat 3: double strike from one, two, then three Twin Blades (6 + 12 + 18).
    expect(s.seats[3].life).toBeLessThanOrEqual(0);
    expect(Object.values(s.seats[3].commanderDamage)).toEqual([]);
    // The commander was cast once, for {1}{G}.
    expect(Object.values(s.gameMemory.commanderCasts)).toEqual([1]);
    const ravager = s.zones.battlefield.find((id) => objName(s, id) === "Ravager of the Wilds")!;
    expect(byId(s, ravager).isCommander).toBe(true);

    // Commander damage events add up per commander.
    const cd = events.filter((e) => e.type === "commanderDamage");
    expect(cd.map((e) => e.type === "commanderDamage" && e.total)).toEqual([7, 14, 21, 7, 14, 21]);

    const again = replay(JSON.parse(JSON.stringify(log)));
    expect(stateDigest(again)).toBe(stateDigest(s));
  });
});
