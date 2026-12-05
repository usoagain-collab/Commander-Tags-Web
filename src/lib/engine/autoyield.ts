// Auto-yield hooks (engine-design.md, "Auto-pass"): small standing answers a player can turn on so the
// table doesn't stop for every triggered ability. The engine never calls this itself; a screen or a bot
// asks it before showing a decision, and sends the action it returns through `step` like any other.
// Every answer it gives is one the player could have sent by hand, so a game with auto-yield replays the
// same as one without it.

import { decider } from "./player-control";
import { maybeObj } from "./state";
import type { Action, CardInstanceId, GameState, Seat } from "./types";

export type AutoYield = {
  /** Put your own triggered abilities on the stack in the order they triggered (603.3b), without asking. */
  orderTriggers?: boolean;
  /** Pass priority while the top of the stack is a triggered ability you control. */
  passOwnTriggers?: boolean;
  /** Pass priority while the top of the stack is a triggered ability from one of these cards (by card id). */
  passTriggersFrom?: CardInstanceId[];
  /** Pay a spell's or ability's cost automatically when auto-pay can (601.2g-h). */
  autoPay?: boolean;
};

/** The action auto-yield sends for this seat now, or null when the seat should be asked. */
export function autoAnswer(s: GameState, seat: Seat, prefs: AutoYield): Action | null {
  const d = s.pendingDecision;
  if (!d || decider(d) !== seat) return null;
  if (d.kind === "orderTriggers" && prefs.orderTriggers && d.default) return { kind: "answer", decision: d.id, choice: d.default };
  if (d.kind === "payCost" && prefs.autoPay) {
    const auto = d.options.find((o) => o.kind === "answer" && "pay" in o.choice && o.choice.pay === "auto");
    return auto ?? null;
  }
  if (d.kind === "priority") {
    const top = s.zones.stack[s.zones.stack.length - 1];
    const o = top === undefined ? undefined : maybeObj(s, top);
    if (!o?.ability?.trigger) return null;
    if (prefs.passOwnTriggers && o.controller === seat) return { kind: "pass" };
    if (prefs.passTriggersFrom?.includes(o.ability.sourceCard)) return { kind: "pass" };
  }
  return null;
}
