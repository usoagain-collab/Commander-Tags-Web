// Playtester alpha (Dec 1, 2026): a simple opponent for games against the rules engine.
// It plays a land, casts what it can in its main phases (biggest first), attacks unless a blocker could kill
// its creature and live, blocks when the block is good or it must, and takes the engine's default for every
// other question. Pure: it reads the game state and returns an action, like a player sending one.

import { chars } from "@/lib/engine/chars";
import { printedFace } from "@/lib/engine/cards";
import { randomAction } from "@/lib/engine/random-player";
import { seedRng, type RngState } from "@/lib/engine/rng";
import { maybeObj } from "@/lib/engine/state";
import { canAfford as affordable } from "./afford";
import type { Action, Choice, Decision, GameState, ObjectId, Ref, Seat } from "@/lib/engine/types";

/** What a bot remembers between actions: casts it already tried this step (a cast it can't pay rolls back). */
export type BotMemo = { key: string; tried: Set<string>; rng: RngState };

export const newMemo = (seed: number | string = 1): BotMemo => ({ key: "", tried: new Set(), rng: seedRng(seed) });

const answer = (d: Decision, choice: Choice): Action => ({ kind: "answer", decision: d.id, choice });


function stats(s: GameState, id: ObjectId) {
  const c = chars(s, id);
  return { power: c.power ?? 0, toughness: c.toughness ?? 0, flying: c.keywords.some((k) => k.keyword === "flying"), controller: c.controller };
}

/** Is this ref someone else's (a player or their object)? Targets go to opponents first: most targeted spells hurt. */
function hostile(s: GameState, seat: Seat, r: Ref): boolean {
  if ("p" in r) return r.p !== seat;
  const o = maybeObj(s, r.o);
  if (!o) return false;
  return o.zone === "battlefield" || o.zone === "stack" ? chars(s, r.o).controller !== seat : o.owner !== seat;
}

function manaValueOf(s: GameState, id: ObjectId): number {
  const o = maybeObj(s, id);
  if (!o) return 0;
  const cost = printedFace(o).manaCost ?? "";
  let n = 0;
  for (const m of cost.matchAll(/\{([^}]+)\}/g)) n += /^\d+$/.test(m[1]) ? Number(m[1]) : m[1] === "X" ? 0 : 1;
  return n;
}

export function botAction(s: GameState, seat: Seat, memo: BotMemo): { action: Action; memo: BotMemo } {
  const d = s.pendingDecision;
  if (!d) return { action: { kind: "pass" }, memo };
  const key = `${s.turn.number}:${s.turn.step}`;
  let m = memo.key === key ? memo : { ...memo, key, tried: new Set<string>() };
  const done = (action: Action) => ({ action, memo: m });

  switch (d.kind) {
    case "priority": {
      const mine = s.turn.activeSeat === seat && (s.turn.step === "main1" || s.turn.step === "main2");
      if (!mine || s.zones.stack.length) return done({ kind: "pass" });
      const fresh = (a: Action) => !m.tried.has(JSON.stringify(a));
      const land = d.options.find((a) => a.kind === "playLand" && fresh(a));
      const casts = d.options
        .filter((a): a is Extract<Action, { kind: "cast" }> => a.kind === "cast" && !a.via && fresh(a) && affordable(s, seat, a))
        .sort((a, b) => manaValueOf(s, b.object) - manaValueOf(s, a.object));
      const pick = land ?? casts[0];
      if (!pick) return done({ kind: "pass" });
      m = { ...m, tried: new Set([...m.tried, JSON.stringify(pick)]) };
      return done(pick);
    }
    case "mulligan":
      return done(answer(d, { yes: false }));
    case "payCost": {
      const auto = d.options.find((o) => o.kind === "answer" && "pay" in o.choice && o.choice.pay === "auto");
      return done(auto ?? answer(d, { cancel: true }));
    }
    case "payOrNot":
      return done(answer(d, { pay: "decline" }));
    case "commanderToCommandZone":
      return done(answer(d, { yes: true, always: true }));
    case "manualResolve":
      return done(answer(d, { done: true }));
    case "yesNo":
      return done(answer(d, d.purpose === "may" ? { yes: true } : (d.default ?? { yes: true })));
    case "chooseTargets": {
      const refs = (d.refs ?? []).slice().sort((a, b) => Number(hostile(s, seat, b)) - Number(hostile(s, seat, a)));
      const n = Math.min(refs.length, Math.max(d.min ?? 1, 1), d.max ?? 1);
      return done(answer(d, { targets: refs.slice(0, n) }));
    }
    case "declareAttackers":
      return done(answer(d, { attacks: attacks(s, seat, d) }));
    case "declareBlockers":
      return done(answer(d, { blocks: blocks(s, seat, d) }));
  }
  if (d.default) return done(answer(d, d.default));
  const r = randomAction(s, m.rng);
  if (r) m = { ...m, rng: r.rng };
  return done(r?.action ?? { kind: "pass" });
}

function attacks(s: GameState, seat: Seat, d: Decision) {
  const players = (d.refs ?? []).filter((r): r is { p: Seat } => "p" in r);
  if (!players.length) return [];
  // The weakest opponent on life.
  const target = players.slice().sort((a, b) => s.seats[a.p].life - s.seats[b.p].life)[0];
  const blockers = s.zones.battlefield.filter((id) => {
    const o = maybeObj(s, id);
    return o && !o.status.tapped && chars(s, id).controller === target.p && chars(s, id).types.includes("Creature");
  });
  const out: { attacker: ObjectId; target: Ref }[] = [];
  for (const a of d.candidates ?? []) {
    const me = stats(s, a);
    if (me.power <= 0) continue;
    const killers = blockers.filter((b) => {
      const them = stats(s, b);
      return them.power >= me.toughness && them.toughness > me.power && (!me.flying || chars(s, b).keywords.some((k) => k.keyword === "flying" || k.keyword === "reach"));
    });
    if (!killers.length) out.push({ attacker: a, target });
  }
  return out;
}

function blocks(s: GameState, seat: Seat, d: Decision) {
  const rows = d.blockOptions ?? [];
  const incoming = (s.combat?.attackers ?? [])
    .filter((x) => "p" in x.target && x.target.p === seat)
    .reduce((n, x) => n + stats(s, x.id).power, 0);
  const lethal = incoming >= s.seats[seat].life;
  const used = new Set<ObjectId>();
  let out: { blocker: ObjectId; attacker: ObjectId }[] = [];
  // Good blocks first: the blocker survives, or trades with something at least as big.
  for (const row of rows) {
    const me = stats(s, row.blocker);
    const good = row.attackers.find((a) => {
      if (used.has(a)) return false;
      const them = stats(s, a);
      return me.toughness > them.power || (me.power >= them.toughness && them.power >= me.power);
    });
    if (good !== undefined) {
      out.push({ blocker: row.blocker, attacker: good });
      used.add(good);
    }
  }
  if (lethal) {
    // Chump the biggest attackers left until the damage isn't lethal.
    let left = incoming - out.reduce((n, b) => n + stats(s, b.attacker).power, 0);
    for (const row of rows) {
      if (left < s.seats[seat].life) break;
      if (out.some((b) => b.blocker === row.blocker)) continue;
      const big = row.attackers.filter((a) => !used.has(a)).sort((a, b) => stats(s, b).power - stats(s, a).power)[0];
      if (big === undefined) continue;
      out.push({ blocker: row.blocker, attacker: big });
      used.add(big);
      left -= stats(s, big).power;
    }
  }
  // Menace (702.111b): one blocker alone isn't allowed.
  for (const a of d.needsTwo ?? []) if (out.filter((b) => b.attacker === a).length === 1) out = out.filter((b) => b.attacker !== a);
  return out;
}

