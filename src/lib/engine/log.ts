// The action log: setup + every action in order. Replaying it gives the same game, event for event
// (engine-design.md section 1). Every log pins the engine version and the card-script manifest.

import { step } from "./engine";
import { createGame, type GameSetup } from "./setup";
import { ENGINE_VERSION } from "./version";
import type { Action, GameEvent, GameState, Seat } from "./types";

export type LoggedAction = { seat: Seat; action: Action };

export type GameLog = {
  engineVersion: string;
  setup: GameSetup;
  actions: LoggedAction[];
};

export function newLog(setup: GameSetup): GameLog {
  return { engineVersion: ENGINE_VERSION, setup, actions: [] };
}

/**
 * Replays a log. Refused actions are kept in a log on purpose (they change nothing), so replay skips them
 * the same way. Pass `onEvent` to receive the resolved event stream.
 */
export function replay(log: GameLog, onEvent?: (e: GameEvent) => void): GameState {
  if (log.engineVersion !== ENGINE_VERSION) throw new Error(`log is from engine ${log.engineVersion}, this is ${ENGINE_VERSION}`);
  const start = createGame(log.setup);
  start.events.forEach((e) => onEvent?.(e));
  let s = start.state;
  for (const { seat, action } of effectiveActions(log.actions)) {
    const r = step(s, seat, action);
    r.events.forEach((e) => onEvent?.(e));
    s = r.state;
  }
  return s;
}

/**
 * The actions that make up the game now: a rewind (session.ts) drops every action after the point it went
 * back to, so `{ kind: "rewind", toAction: n }` keeps the first n of the actions before it.
 */
export function effectiveActions(actions: LoggedAction[]): LoggedAction[] {
  const out: LoggedAction[] = [];
  for (const a of actions) {
    if (a.action.kind === "rewind") out.length = Math.max(0, Math.min(out.length, a.action.toAction));
    else out.push(a);
  }
  return out;
}

/** Did this game use a rewind? Such games are marked, and the deck lab and stats never count them (engine-design.md section 7). */
export const usedRewind = (log: GameLog) => log.actions.some((a) => a.action.kind === "rewind");
