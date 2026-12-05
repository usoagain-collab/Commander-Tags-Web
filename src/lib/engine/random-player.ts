// A player that picks a random legal answer to whatever is pending. For tests and benchmarks: it drives
// thousands of games through every path the engine has. It has its own seeded generator, separate from
// the game's, so the game's randomness is untouched.

import { manualRefusal } from "./manual";
import { nextFloat, nextInt, type RngState } from "./rng";
import { canRefer } from "./views";
import type { Action, Choice, GameState, ManaType, ManualEdit, ObjectId, Seat, ZoneName } from "./types";

export type RandomPick = { seat: Seat; action: Action; rng: RngState };

/**
 * `manualChance` (PR 5): how often, at priority or while resolving a manual card, to make a random change by
 * hand instead. Left out, the player never does, so earlier PRs' random games stay exactly as they were.
 */
export function randomAction(s: GameState, rng0: RngState, opts: { concedeChance?: number; manualChance?: number } = {}): RandomPick | null {
  const r = randomFor(s, rng0, opts);
  // 724.5 (engine 0.31.0): a controlled player's choices are sent by the player controlling them (a concession stays the player's own, 724.6)
  const by = s.pendingDecision?.by;
  return r && by !== undefined && r.action.kind !== "concede" ? { ...r, seat: by } : r;
}

function randomFor(s: GameState, rng0: RngState, opts: { concedeChance?: number; manualChance?: number }): RandomPick | null {
  const d = s.pendingDecision;
  if (!d) return null;
  let rng = rng0;
  let f: number;
  [f, rng] = nextFloat(rng);
  if (f < (opts.concedeChance ?? 0)) return { seat: d.seat, action: { kind: "concede" }, rng };
  if (opts.manualChance && (d.kind === "priority" || d.kind === "manualResolve")) {
    [f, rng] = nextFloat(rng);
    if (f < (d.kind === "manualResolve" ? 0.4 : opts.manualChance)) {
      const m = randomManual(s, d.seat, rng);
      rng = m.rng;
      if (m.action) return { seat: d.seat, action: m.action, rng };
    }
  }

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

  // engine 0.32.0: a battle's protector (310.9a), any of the players offered
  if (d.kind === "chooseOpponent" && d.purpose === "protector" && d.refs?.length) {
    const r = pick(d.refs);
    return answer({ player: "p" in r ? r.p : (d.default as { player: Seat }).player });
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

// ---------------------------------------------------------------- PR 5: random changes by hand

const MANUAL_OPS: ManualEdit["op"][] = ["move", "move", "move", "draw", "mill", "shuffle", "search", "reveal", "tap", "counters", "life", "mana", "token", "attach", "control", "pt", "transform", "ability", "remove"];
const MOVE_TO: Exclude<ZoneName, "stack">[] = ["library", "hand", "graveyard", "battlefield", "exile"];
const MANA: ManaType[] = ["W", "U", "B", "R", "G", "C"];

/** A random change by hand that this seat may make now (or none, after a few tries). Only cards it can see. */
export function randomManual(s: GameState, seat: Seat, rng0: RngState): { action: Action | null; rng: RngState } {
  let rng = rng0;
  const int = (n: number) => {
    let i: number;
    [i, rng] = nextInt(rng, Math.max(1, n));
    return i;
  };
  const pick = <T>(xs: T[]): T | undefined => (xs.length ? xs[int(xs.length)] : undefined);
  const seen = (ids: ObjectId[]) => ids.filter((id) => canRefer(s, seat, id));
  const field = s.zones.battlefield;
  const visible = [...s.zones.hand[seat], ...field, ...s.zones.exile, ...s.seatOrder.flatMap((x) => [...s.zones.graveyard[x], ...seen(s.zones.library[x])])];
  const players = s.seatOrder.filter((x) => !s.seats[x].lost);
  for (let tries = 0; tries < 6; tries++) {
    const op = pick(MANUAL_OPS)!;
    const any = pick(visible);
    const onField = pick(field);
    const stackObj = pick(s.zones.stack);
    let edit: ManualEdit | null = null;
    if (op === "move" && any !== undefined) edit = { op, object: any, to: pick(MOVE_TO)!, bottom: int(2) === 0, tapped: int(3) === 0 };
    else if (op === "draw" || op === "mill") edit = { op, count: 1 + int(2) };
    else if (op === "shuffle" || op === "search") edit = { op, seat: pick(players) };
    else if (op === "reveal" && s.zones.hand[seat].length) edit = { op, object: pick(s.zones.hand[seat])! };
    else if (op === "tap" && onField !== undefined) edit = { op, object: onField, tapped: int(2) === 0 };
    else if (op === "counters") edit = { op, on: onField !== undefined && int(3) ? { o: onField } : { p: pick(players)! }, counter: pick(["+1/+1", "-1/-1", "poison", "charge"])!, amount: int(2) ? 1 : -1 };
    else if (op === "life") edit = { op, seat: pick(players)!, amount: int(2) ? 1 + int(3) : -(1 + int(5)) };
    else if (op === "mana") edit = { op, mana: pick(MANA)!, amount: 1 + int(2) };
    else if (op === "token") edit = { op, name: "Spirit", typeLine: "Token Creature — Spirit", power: "1", toughness: "1", count: 1 + int(2), tapped: int(2) === 0 };
    else if (op === "attach" && onField !== undefined) edit = { op, object: onField, to: int(2) ? pick(field.filter((x) => x !== onField)) ?? null : null };
    else if (op === "control" && onField !== undefined) edit = { op, object: onField, to: pick(players)! };
    else if (op === "pt" && onField !== undefined) edit = { op, object: onField, power: int(4), toughness: 1 + int(4), mode: int(2) ? "set" : "add", endOfTurn: int(2) === 0 };
    else if (op === "transform" && onField !== undefined) edit = { op, object: onField };
    else if (op === "ability" && onField !== undefined) edit = { op, object: onField, text: "Does something, by hand." };
    else if (op === "remove" && stackObj !== undefined) edit = { op, object: stackObj };
    if (!edit || manualRefusal(s, seat, edit)) continue;
    return { action: { kind: "manual", edit, suppressTriggers: int(3) === 0 }, rng };
  }
  return { action: null, rng };
}
