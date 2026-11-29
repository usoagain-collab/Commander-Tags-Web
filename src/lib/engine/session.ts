// A game with its history: undo (engine-design.md section 7) and bug reports (PR 5).
//
// `step()` is a pure function of one state, so undo lives one level up. A session keeps the action log and
// the states of the current turn (they share structure, so they're cheap), plus the state at the start of
// every turn. Going back further than this turn replays the log from the nearest turn start.
//
// Who may undo what:
// - Solo (you and bots): anything, back to the first action. The game is marked as rewound, and the deck
//   lab and stats never count it.
// - Private, strict and Loose tables: never past an information boundary, an action that showed anyone a
//   hidden card or used the random number generator (views.ts `revealsInformation`). Inside that, your own
//   actions only; at private and Loose tables other players' actions too when everyone agrees (`agreed`).
//
// A rewind is itself logged, so a replay shows it (log.ts `effectiveActions`).

import { stateDigest } from "./digest";
import { step } from "./engine";
import { effectiveActions, newLog, replay, usedRewind, type GameLog, type LoggedAction } from "./log";
import { createGame, type GameSetup } from "./setup";
import { ENGINE_VERSION } from "./version";
import { revealsInformation } from "./views";
import type { Action, GameEvent, GameState, Seat, StepResult } from "./types";

export type HistoryEntry = LoggedAction & { revealed: boolean };

export type Session = {
  log: GameLog;
  /** The actions that make up the game now (rewound ones dropped), each marked if it revealed anything. */
  history: HistoryEntry[];
  /** states[i]: the game after i actions of `history`. Kept from the current turn's start; older ones are null. */
  states: (GameState | null)[];
  /** The history index where each kept turn began, newest last (a turn's first state is always kept). */
  turnStarts: number[];
  rewound: boolean;
};

export function openSession(setup: GameSetup): { session: Session; result: StepResult } {
  const result = createGame(setup);
  return { session: { log: newLog(setup), history: [], states: [result.state], turnStarts: [0], rewound: false }, result };
}

export const current = (sess: Session): GameState => sess.states[sess.states.length - 1]!;

/**
 * Plays an action. Refused actions change nothing and aren't kept. A rewind goes through `rewindRefusal`
 * first. Returns the new session and the step's result (for a rewind, the state it went back to, no events).
 */
export function play(sess: Session, seat: Seat, action: Action): { session: Session; result: StepResult } {
  const now = current(sess);
  if (action.kind === "rewind") {
    const why = rewindRefusal(sess, seat, action.toAction, !!action.agreed);
    if (why) return { session: sess, result: { state: now, events: [], decision: now.pendingDecision, error: why } };
    const back = stateAt(sess, action.toAction);
    const states = sess.states.slice(0, action.toAction + 1);
    states[action.toAction] = back;
    const session: Session = {
      log: { ...sess.log, actions: [...sess.log.actions, { seat, action }] },
      history: sess.history.slice(0, action.toAction),
      states,
      turnStarts: sess.turnStarts.filter((i) => i <= action.toAction), // 0 is always one, and turn starts are always kept
      rewound: true,
    };
    return { session, result: { state: back, events: [], decision: back.pendingDecision } };
  }
  const result = step(now, seat, action);
  if (result.error) return { session: sess, result };
  const revealed = revealsInformation(now, result.state, result.events);
  const history = [...sess.history, { seat, action, revealed }];
  let states = [...sess.states, result.state];
  let turnStarts = sess.turnStarts;
  if (result.state.turn.number !== now.turn.number) {
    // A new turn: keep its first state; drop the states of the turn before, except its start.
    const keep = new Set([...turnStarts, history.length]);
    states = states.map((x, i) => (keep.has(i) || i === states.length - 1 ? x : null));
    turnStarts = [...turnStarts, history.length];
  }
  return { session: { log: { ...sess.log, actions: [...sess.log.actions, { seat, action }] }, history, states, turnStarts, rewound: sess.rewound }, result };
}

/** Why this seat can't go back to the game as it was after `toAction` actions, or null. */
export function rewindRefusal(sess: Session, seat: Seat, toAction: number, agreed = false): string | null {
  if (!Number.isInteger(toAction) || toAction < 0 || toAction >= sess.history.length) return "nothing to undo there";
  const mode = current(sess).table.mode;
  if (mode === "solo") return null;
  const undone = sess.history.slice(toAction);
  if (undone.some((e) => e.revealed)) return "can't undo past a card being shown, drawn or shuffled";
  if (undone.some((e) => e.seat !== seat)) {
    if (mode === "strict") return "you can only undo your own actions, before anyone else acts";
    if (!agreed) return "undoing other players' actions needs everyone to agree";
  }
  return null;
}

/** The game after `n` actions: a kept state, or a replay from the nearest turn start before it. */
export function stateAt(sess: Session, n: number): GameState {
  const kept = sess.states[n];
  if (kept) return kept;
  const from = turnStartBefore(sess, n);
  let s = sess.states[from] ?? replayTo(sess, from);
  for (let i = from; i < n; i++) s = step(s, sess.history[i].seat, sess.history[i].action).state;
  return s;
}

function turnStartBefore(sess: Session, n: number): number {
  let best = 0;
  for (const i of sess.turnStarts) if (i <= n && sess.states[i]) best = Math.max(best, i);
  return best;
}

function replayTo(sess: Session, n: number): GameState {
  return replay({ ...sess.log, actions: sess.history.slice(0, n).map(({ seat, action }) => ({ seat, action })) });
}

// ---------------------------------------------------------------- bug reports

/** A saved game that replays exactly: the setup and every action, pinned to the engine and card scripts it used. */
export type BugReport = {
  format: "dg-bug-report/1";
  engineVersion: string;
  scriptsManifest: string;
  note: string;
  log: GameLog;
  /** Actions in the game as it stands (after rewinds), and the final state's digest, to check the replay. */
  actions: number;
  digest: string;
  rewound: boolean;
};

export function bugReport(log: GameLog, end: GameState, note = ""): BugReport {
  return {
    format: "dg-bug-report/1",
    engineVersion: log.engineVersion,
    scriptsManifest: end.scriptsManifest,
    note: note.slice(0, 2000),
    log,
    actions: effectiveActions(log.actions).length,
    digest: stateDigest(end),
    rewound: usedRewind(log),
  };
}

/** Replays a report. `matches` says whether it ended in the very state it was saved from. */
export function replayBugReport(report: BugReport, onEvent?: (e: GameEvent) => void): { state: GameState; matches: boolean } {
  if (report.format !== "dg-bug-report/1") throw new Error(`not a bug report this engine reads (${String(report.format)})`);
  if (report.engineVersion !== ENGINE_VERSION) throw new Error(`this report was made with engine ${report.engineVersion}; open it with that version (this is ${ENGINE_VERSION})`);
  const state = replay(report.log, onEvent);
  if (state.scriptsManifest !== report.scriptsManifest) throw new Error(`this report used card scripts ${report.scriptsManifest}; this game loaded ${state.scriptsManifest}`);
  return { state, matches: stateDigest(state) === report.digest };
}
