// Plot (702.170, 116.2k), engine 0.33.0: "Plot [cost] (You may pay [cost] and exile this card from your hand. Cast
// it as a sorcery on a later turn without paying its mana cost. Plot only as a sorcery.)" Plotting is a special
// action (116.2k); the plotted card's permission is the one the `plot` block gives (markPlotted in lang/run.ts).

import { faceKeyword } from "./lang/abilities";
import { markPlotted } from "./lang/run";
import { canPay, payMana } from "./face-down";
import { moveObject } from "./replace";
import { maybeObj } from "./state";
import type { GameEvent, GameState, ObjectId, Seat } from "./types";

const isMain = (s: GameState) => s.turn.step === "main1" || s.turn.step === "main2";

/** The card's plot cost (from its first face with plot), or null. */
function plotCost(s: GameState, id: ObjectId): string | null {
  const o = maybeObj(s, id);
  if (!o) return null;
  for (let i = 0; i < o.def.faces.length; i++) {
    const k = faceKeyword(o, i, "plot");
    if (k) return typeof k.cost === "string" ? k.cost : "";
  }
  return null;
}

/** Why `seat` can't plot this card now, or null (702.170a: from your hand, only as a sorcery). */
export function plotRefusal(s: GameState, seat: Seat, id: ObjectId | undefined): string | null {
  if (id === undefined) return "name the card to plot";
  const o = maybeObj(s, id);
  if (!o || o.zone !== "hand" || o.owner !== seat) return "plot exiles a card from your hand";
  const cost = plotCost(s, id);
  if (cost === null) return "that card has no plot";
  if (!(s.turn.activeSeat === seat && isMain(s) && s.zones.stack.length === 0)) return "plot only as a sorcery (702.170a)";
  if (cost && !canPay(s, seat, cost)) return `you can't pay ${cost}`;
  return null;
}

/** Pays the plot cost and exiles the card plotted. */
export function plotCard(s0: GameState, ev: GameEvent[], seat: Seat, id: ObjectId): GameState {
  const cost = plotCost(s0, id) ?? "";
  const paid = cost ? payMana(s0, ev, seat, cost) : s0;
  if (!paid) return s0;
  const [s, nid] = moveObject(paid, ev, id, "exile");
  if (maybeObj(s, nid)?.zone !== "exile") return s;
  return markPlotted(s, ev, { controller: seat, self: nid, vars: {}, x: 0, castWith: [] }, [nid]);
}

/** The plot special actions `seat` could take now. */
export function plotActions(s: GameState, seat: Seat): ObjectId[] {
  if (s.turn.activeSeat !== seat || !isMain(s) || s.zones.stack.length) return [];
  return (s.zones.hand[seat] ?? []).filter((id) => plotCost(s, id) !== null && !plotRefusal(s, seat, id));
}
