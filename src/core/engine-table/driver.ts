// Playtester alpha: runs the bots and the human's auto-pass until the human has a real choice to make.

import { step } from "@/lib/engine/engine";
import { decider } from "@/lib/engine/player-control";
import { randomAction } from "@/lib/engine/random-player";
import { current, play, type Session } from "@/lib/engine/session";
import { maybeObj } from "@/lib/engine/state";
import { chars } from "@/lib/engine/chars";
import { canAfford } from "./afford";
import type { Action, GameEvent, GameState, Seat } from "@/lib/engine/types";
import { botAction, type BotMemo } from "./bot";

export type PassPrefs = {
  /** Stop at every priority, even with nothing to do (off: pass when only passing or mana is possible). */
  stopAlways: boolean;
};

/** Should the human's priority be passed for them? Only when the rules give them nothing worth stopping for. */
export function autoPass(s: GameState, human: Seat, prefs: PassPrefs): boolean {
  const d = s.pendingDecision;
  if (!d || d.kind !== "priority" || decider(d) !== human || prefs.stopAlways) return false;
  // Worth stopping for: something you can pay for that isn't a land's ability (a fetch land shouldn't stop every turn).
  const useful = d.options.some((a) => {
    if (a.kind === "pass" || a.kind === "activateMana") return false;
    if (a.kind === "activate" && chars(s, a.object).types.includes("Land")) return false;
    return canAfford(s, human, a);
  });
  if (!useful) return true;
  const top = s.zones.stack[s.zones.stack.length - 1];
  if (top !== undefined) {
    // Your own spell or ability on top: let it resolve. Someone else's: stop, you may want to answer it.
    return maybeObj(s, top)?.controller === human;
  }
  // Empty stack: stop in your own main phases; elsewhere pass.
  return !(s.turn.activeSeat === human && (s.turn.step === "main1" || s.turn.step === "main2"));
}

export type RunResult = { session: Session; memos: Record<Seat, BotMemo>; events: { events: GameEvent[]; before: GameState; after: GameState }[]; error?: string };

/** Sends the human's action, then plays bots and auto-passes until the human is asked something (or the game ends). */
export function advance(sess0: Session, memos0: Record<Seat, BotMemo>, human: Seat, prefs: PassPrefs, first?: Action, limit = 3000): RunResult {
  let sess = sess0;
  let memos = memos0;
  const events: RunResult["events"] = [];
  const send = (seat: Seat, action: Action): string | undefined => {
    const before = current(sess);
    const r = play(sess, seat, action);
    if (r.result.error) return r.result.error;
    sess = r.session;
    if (r.result.events.length) events.push({ events: r.result.events, before, after: r.result.state });
    return undefined;
  };
  if (first) {
    const err = send(human, first);
    if (err) return { session: sess0, memos: memos0, events: [], error: err };
  }
  for (let i = 0; i < limit; i++) {
    const s = current(sess);
    const d = s.pendingDecision;
    if (s.over || !d) break;
    const who = decider(d);
    if (who === human) {
      if (!autoPass(s, human, prefs)) break;
      send(human, { kind: "pass" });
      continue;
    }
    const b = botAction(s, who, memos[who]);
    memos = { ...memos, [who]: b.memo };
    if (send(who, b.action)) {
      // The bot's choice was refused: fall back to a random legal one, then the default, then pass.
      const r = randomAction(s, b.memo.rng);
      const fallback = r?.action ?? { kind: "pass" };
      if (send(r?.seat ?? who, fallback) && send(who, { kind: "pass" })) {
        if (send(who, { kind: "concede" })) return { session: sess, memos, events, error: `seat ${who} is stuck on "${d.prompt}"` };
      }
    }
  }
  return { session: sess, memos, events };
}

/** Replays a step without the session (tests). */
export const stepOnce = step;


export { canAfford };
