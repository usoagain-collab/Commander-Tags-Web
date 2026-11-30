// 724 (engine 0.31.0): one player controlling another.
//
// Control of a player changes only who makes that player's choices (724.3, 724.5): objects keep their controllers,
// the controlled player is still the active player, and every decision stays the controlled player's own
// decision (`Decision.seat`). `Decision.by` says who makes it: `step` takes the answer from that seat and plays it
// as the controlled player (engine.ts), and views show the decision, and what the controlled player may see, to
// the controller too (724.4, views.ts).
//
// Two sources of control:
// - "gain control of target opponent during that player's next turn" (`controlPlayer`, Emrakul, the Promised
//   End): waits in `state.playerControl` until that player's next turn begins (724.1, 724.1b), then lasts the whole
//   turn; it ends as the next turn begins. A later effect on the same player wins (724.1a).
// - "You control your opponents while they're searching their libraries" (rule `controlSearches`, Opposition
//   Agent, 724.2): only the search decision itself.

import { rulesInForce } from "./chars";
import { pmapGet } from "./pmap";
import type { Decision, GameEvent, GameState, PlayerControl, Seat } from "./types";

/** The players controlling others right now, by controlled seat, with when their control began (724.1a). */
function turnControl(s: GameState, seat: Seat): PlayerControl | undefined {
  const list = s.playerControl;
  if (!list?.length) return undefined;
  let best: PlayerControl | undefined;
  for (const c of list) {
    if (c.player !== seat || c.turn !== s.turn.number || s.seats[c.controller]?.lost) continue;
    if (!best || c.timestamp > best.timestamp) best = c;
  }
  return best;
}

/** 724.2: Opposition Agent: the newest `controlSearches` rule from an opponent of the searching player. */
function searchControl(s: GameState, seat: Seat): { by: Seat; timestamp: number } | undefined {
  let best: { by: Seat; timestamp: number } | undefined;
  for (const r of rulesInForce(s)) {
    const who = r.rule.controlSearches;
    if (who === undefined || r.controller === seat || s.seats[r.controller]?.lost) continue;
    if (who !== "opponents") continue;
    const ts = pmapGet(s.objects, r.source)?.timestamp ?? 0;
    if (!best || ts > best.timestamp) best = { by: r.controller, timestamp: ts };
  }
  return best;
}

/** 724.5: who makes this decision for its seat (the seat itself unless someone controls that player now). */
export function deciderFor(s: GameState, d: Pick<Decision, "seat" | "purpose" | "library">): Seat {
  const turn = turnControl(s, d.seat);
  const search = d.purpose === "search" && d.library === d.seat ? searchControl(s, d.seat) : undefined;
  // 724.1a: the newest effect wins; 724.9: control of yourself is no change
  const pick = turn && search ? (search.timestamp > turn.timestamp ? search.by : turn.controller) : (search?.by ?? turn?.controller ?? d.seat);
  return pick;
}

/** The seat that answers a decision: its controller's (724.5) or its own. */
export const decider = (d: Pick<Decision, "seat" | "by">): Seat => d.by ?? d.seat;

/** Sets `by` on the pending decision when its player is controlled. Returns the same state when nothing changes. */
export function routeDecision(s: GameState): GameState {
  const d = s.pendingDecision;
  if (!d || (!s.playerControl?.length && d.purpose !== "search")) return d?.by === undefined ? s : { ...s, pendingDecision: withoutBy(d) };
  const by = deciderFor(s, d);
  if (by === d.seat) return d.by === undefined ? s : { ...s, pendingDecision: withoutBy(d) };
  if (d.by === by) return s;
  return { ...s, pendingDecision: { ...d, by } };
}

function withoutBy(d: Decision): Decision {
  const { by: _by, ...rest } = d;
  void _by;
  return rest;
}

/** 724.4: the players whose view this seat also gets right now (the players it controls). */
export function controlledBy(s: GameState, viewer: Seat): Seat[] {
  const out: Seat[] = [];
  for (const seat of s.seatOrder) if (seat !== viewer && turnControl(s, seat)?.controller === viewer) out.push(seat);
  const d = s.pendingDecision;
  if (d && d.by === viewer && d.seat !== viewer && !out.includes(d.seat)) out.push(d.seat);
  return out;
}

/**
 * 724.1, 724.1a-b: as a turn begins, control from the turn before ends, and the newest waiting control of this
 * turn's player begins (the others for that player are overwritten). "After that turn, that player takes an
 * extra turn" is set up now, so it comes right after this turn (500.7).
 */
export function beginTurnControl(s0: GameState, ev: GameEvent[], seat: Seat): GameState {
  const list = s0.playerControl;
  if (!list?.length) return s0;
  let s = s0;
  const keep: PlayerControl[] = [];
  for (const c of list) {
    if (c.turn !== undefined) {
      ev.push({ type: "playerControlEnded", seat: c.player, by: c.controller });
      continue;
    }
    keep.push(c);
  }
  const mine = keep.filter((c) => c.player === seat && !s.seats[c.controller]?.lost);
  const rest = keep.filter((c) => c.player !== seat && !s.seats[c.controller]?.lost);
  if (!mine.length) return { ...s, playerControl: rest.length ? rest : undefined };
  const win = mine.reduce((a, b) => (b.timestamp > a.timestamp ? b : a));
  const now: PlayerControl = { ...win, turn: s.turn.number };
  if (win.controller !== seat) ev.push({ type: "playerControlled", seat, by: win.controller });
  if (win.extraTurnAfter) {
    // 500.7: "after that turn, that player takes an extra turn": the newest extra turn comes first
    ev.push({ type: "extraTurn", seat });
    const tags = [null, ...(s.gameMemory.extraTurnTags ?? s.gameMemory.extraTurns.map(() => null))];
    s = { ...s, gameMemory: { ...s.gameMemory, extraTurns: [seat, ...s.gameMemory.extraTurns], extraTurnTags: tags } };
  }
  return { ...s, playerControl: [...rest, now] };
}
