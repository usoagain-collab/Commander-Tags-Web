// A player that picks a random legal answer to whatever is pending. For tests and benchmarks: it drives
// thousands of games through every path the engine has. It has its own seeded generator, separate from
// the game's, so the game's randomness is untouched.

import { nextFloat, nextInt, type RngState } from "./rng";
import type { Action, Choice, GameState, Seat } from "./types";

export type RandomPick = { seat: Seat; action: Action; rng: RngState };

export function randomAction(s: GameState, rng0: RngState, opts: { concedeChance?: number } = {}): RandomPick | null {
  const d = s.pendingDecision;
  if (!d) return null;
  let rng = rng0;
  let f: number;
  [f, rng] = nextFloat(rng);
  if (f < (opts.concedeChance ?? 0)) return { seat: d.seat, action: { kind: "concede" }, rng };

  const pick = <T>(xs: T[]): T => {
    let i: number;
    [i, rng] = nextInt(rng, xs.length);
    return xs[i];
  };
  const answer = (choice: Choice): RandomPick => ({ seat: d.seat, action: { kind: "answer", decision: d.id, choice }, rng });

  if (d.kind === "chooseObjects") {
    if (d.purpose === "crew" || d.purpose === "search") return answer(d.default ?? { objects: [] });
    const pool = (d.candidates ?? []).slice();
    const chosen: number[] = [];
    while (chosen.length < (d.min ?? 0)) {
      const i = pool.indexOf(pick(pool));
      chosen.push(pool.splice(i, 1)[0]);
    }
    return answer({ objects: chosen });
  }

  if (d.kind === "chooseTargets") {
    const pool = (d.refs ?? []).slice();
    const n = Math.max(d.min ?? 1, 1);
    const chosen = [];
    while (chosen.length < n && pool.length) chosen.push(pool.splice(pool.indexOf(pick(pool)), 1)[0]);
    return answer({ targets: chosen });
  }

  if (d.kind === "yesNo") {
    [f, rng] = nextFloat(rng);
    return answer({ yes: f < 0.5 });
  }

  if (d.kind === "payCost") {
    [f, rng] = nextFloat(rng);
    // Mostly auto-pay; sometimes tap by hand first, pay from the pool (which can fail and roll back), or cancel.
    if (f < 0.6) return answer({ pay: "auto" });
    if (f < 0.7) return answer({ pay: "pool" });
    if (f < 0.75) return answer({ cancel: true });
    const taps = d.options.filter((o) => o.kind === "activateMana");
    if (taps.length) return { seat: d.seat, action: pick(taps), rng };
    return answer({ pay: "auto" });
  }

  if (d.kind === "payOrNot") {
    [f, rng] = nextFloat(rng);
    return answer({ pay: f < 0.5 ? "auto" : "decline" });
  }

  if (d.kind === "declareAttackers") {
    // Each possible attacker attacks with even odds, at a random target.
    const attacks = [];
    for (const attacker of d.candidates ?? []) {
      [f, rng] = nextFloat(rng);
      if (f < 0.5) attacks.push({ attacker, target: pick(d.refs ?? []) });
    }
    return answer({ attacks });
  }

  if (d.kind === "declareBlockers") {
    let blocks: { blocker: number; attacker: number }[] = [];
    for (const row of d.blockOptions ?? []) {
      [f, rng] = nextFloat(rng);
      if (f < 0.5) blocks.push({ blocker: row.blocker, attacker: pick(row.attackers) });
    }
    // Menace (702.111b): one blocker alone isn't allowed, so drop it.
    for (const a of d.needsTwo ?? []) if (blocks.filter((b) => b.attacker === a).length === 1) blocks = blocks.filter((b) => b.attacker !== a);
    return answer({ blocks });
  }

  if (d.kind === "mulligan") {
    [f, rng] = nextFloat(rng);
    return answer({ yes: f < 0.3 });
  }

  if (d.kind === "bottomCards" || d.kind === "legendRule") {
    const pool = (d.candidates ?? []).slice();
    const chosen: number[] = [];
    while (chosen.length < (d.min ?? 0) && pool.length) chosen.push(pool.splice(pool.indexOf(pick(pool)), 1)[0]);
    return answer({ objects: chosen });
  }

  if (d.kind === "commanderToCommandZone") {
    [f, rng] = nextFloat(rng);
    const yes = f < 0.8;
    return answer({ yes, ...(yes && f < 0.2 ? { always: true } : {}) }); // sometimes "always" (stop asking)
  }

  if (d.kind === "orderTriggers") {
    // Any order (603.3b): a random permutation of the waiting abilities.
    const pool = (d.triggers ?? []).map((t) => t.id);
    const order: number[] = [];
    while (pool.length) order.push(pool.splice(pool.indexOf(pick(pool)), 1)[0]);
    return answer({ order });
  }

  if (d.kind === "orderReplacements") {
    // 616.1: the affected player picks any one of the effects that apply
    [f, rng] = nextFloat(rng);
    return answer({ replacement: Math.floor(f * (d.replacements?.length ?? 1)) });
  }

  if (d.kind !== "priority") return answer(d.default ?? { cancel: true });

  // Priority: pass about half the time, otherwise any legal starting action. A land is played when one can be,
  // most of the time, and spells and abilities are picked over tapping for mana nineteen times in twenty, so
  // games reach more spells and permanents (PR 4a: more triggers).
  const nonPass = d.options.filter((o) => o.kind !== "pass");
  [f, rng] = nextFloat(rng);
  if (nonPass.length === 0 || f < 0.5) return { seat: d.seat, action: { kind: "pass" }, rng };
  const lands = nonPass.filter((o) => o.kind === "playLand");
  const plays = nonPass.filter((o) => o.kind !== "activateMana");
  [f, rng] = nextFloat(rng);
  if (lands.length && f < 0.7) return { seat: d.seat, action: pick(lands), rng };
  [f, rng] = nextFloat(rng);
  return { seat: d.seat, action: pick(plays.length && f < 0.95 ? plays : nonPass), rng };
}
