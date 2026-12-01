// Playtester alpha: can a cast or activation be paid right now? Used by the table (glowing cards) and the bots.

import { step } from "@/lib/engine/engine";
import { decider } from "@/lib/engine/player-control";
import type { Action, Choice, GameState, Seat } from "@/lib/engine/types";

/**
 * Could this cast or activation be paid right now? A look-ahead on a copy of the game: start it, take the
 * default for any question before the payment, and auto-pay. Unknown (a question with no default) counts as yes,
 * so a playable card is never hidden; this only stops the screen from lighting up cards you can't pay for.
 */
export function canAfford(s: GameState, seat: Seat, a: Action): boolean {
  if (a.kind !== "cast" && a.kind !== "activate") return true;
  let r = step(s, seat, a);
  if (r.error) return false;
  for (let i = 0; i < 8; i++) {
    if (r.events.some((e) => e.type === "castRolledBack")) return false;
    const d = r.state.pendingDecision;
    if (!d || decider(d) !== seat || d.kind === "priority") return true;
    let choice: Choice | undefined = d.default;
    if (d.kind === "payCost") choice = { pay: "auto" };
    if (!choice) return true;
    r = step(r.state, seat, { kind: "answer", decision: d.id, choice });
    if (r.error) return d.kind !== "payCost";
  }
  return true;
}
