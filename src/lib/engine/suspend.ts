// Suspend (702.62), engine 0.18.0. Exiling a card with suspend from your hand is a special action (116.2f): any
// time you have priority and could begin to cast it (sorcery timing unless it's an instant or has flash), pay
// its suspend cost and exile it with N time counters. Its two triggered abilities (remove a time counter each
// upkeep, then cast it when the last comes off) are keyword expansions in lang/abilities.ts.

import { chars } from "./chars";
import { faceKeyword } from "./lang/abilities";
import { tapPlan } from "./lang/run";
import { parseCost, payFromPool, planAutoPay } from "./mana";
import { manaSources } from "./play";
import { hasFlashPermission } from "./permissions";
import { moveObject, putCounters } from "./replace";
import { maybeObj, setSeat } from "./state";
import type { GameEvent, GameState, ObjectId, Seat } from "./types";

const isMain = (s: GameState) => s.turn.step === "main1" || s.turn.step === "main2";

/** The suspend keyword of a card's first castable face, if it has one. */
function suspendOf(s: GameState, id: ObjectId): { count: number; cost: string } | null {
  const o = maybeObj(s, id);
  if (!o) return null;
  for (let face = 0; face < o.def.faces.length; face++) {
    const k = faceKeyword(o, face, "suspend");
    if (k) return { count: Number(k.count), cost: String(k.cost) };
  }
  return null;
}

/** Why `seat` can't suspend this card now, or null (116.2f, 702.62a). */
export function suspendRefusal(s: GameState, seat: Seat, id: ObjectId | undefined): string | null {
  if (id === undefined) return "name the card to suspend";
  const o = maybeObj(s, id);
  if (!o || o.zone !== "hand" || o.owner !== seat) return "suspend exiles a card from your hand";
  const k = suspendOf(s, id);
  if (!k) return "that card has no suspend";
  const instant = o.def.faces.some((f) => f.types.includes("Instant")) || !!faceKeyword(o, 0, "flash") || hasFlashPermission(s, seat, id);
  const sorcery = s.turn.activeSeat === seat && isMain(s) && s.zones.stack.length === 0;
  if (!instant && !sorcery) return "you could only begin to cast it in your main phase with an empty stack (116.2f)";
  const cost = parseCost(k.cost);
  if (cost.unsupported.length) return `not yet: suspend costs with ${cost.unsupported.join(" ")}`;
  if (!planAutoPay(s.seats[seat].pool, cost, manaSources(s, seat))) return `you can't pay ${k.cost}`;
  return null;
}

/** Pays the suspend cost (auto-pay) and exiles the card with its time counters. The player keeps priority. */
export function suspendCard(s0: GameState, ev: GameEvent[], seat: Seat, id: ObjectId): GameState {
  const k = suspendOf(s0, id)!;
  const cost = parseCost(k.cost);
  const plan = planAutoPay(s0.seats[seat].pool, cost, manaSources(s0, seat))!;
  let s = tapPlan(s0, ev, seat, plan);
  const before = s.seats[seat].pool;
  const after = payFromPool(before, cost)!;
  s = setSeat(s, seat, { pool: after });
  const spent = Object.fromEntries(Object.entries(before).map(([m, v]) => [m, v - after[m as keyof typeof after]]).filter(([, v]) => v));
  if (Object.keys(spent).length) ev.push({ type: "manaSpent", seat, mana: spent });
  const name = chars(s, id).name;
  const [moved, nid] = moveObject(s, ev, id, "exile");
  if (maybeObj(moved, nid)?.zone !== "exile") return moved;
  ev.push({ type: "suspended", seat, object: nid, name });
  return putCounters(moved, ev, { o: nid }, "time", k.count);
}

/** The suspend special actions `seat` could take now. */
export function suspendActions(s: GameState, seat: Seat): ObjectId[] {
  return (s.zones.hand[seat] ?? []).filter((id) => suspendOf(s, id) && !suspendRefusal(s, seat, id));
}
