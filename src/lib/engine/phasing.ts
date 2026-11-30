// Phasing (702.26). A phased-out permanent stays on the battlefield with the same object id (702.26d: it
// doesn't change zones), but the game treats it as though it doesn't exist (702.26b). The engine keeps it out of
// `zones.battlefield` and in `zones.phased` instead, so every "each permanent", state-based action, combat,
// static ability and trigger already looks past it; selectors that name it directly refuse it too (eval.ts).
//
// Direct and indirect (702.26g): Auras and Equipment attached to a permanent that phases out phase out with it,
// "indirectly", and phase in only with it. Everything phases in during its controller's next untap step, before
// that player untaps (702.26a), still attached as before (702.26i; 704.5m-n clean up anything left over).

import { chars } from "./chars";
import { maybeObj, obj, setObj } from "./state";
import type { GameEvent, GameState, ObjectId, Seat } from "./types";

export const phasedList = (s: GameState): ObjectId[] => s.zones.phased ?? [];

/** 702.26b: phase out these permanents (and, indirectly, whatever is attached to them, 702.26g). */
export function phaseOut(s0: GameState, ev: GameEvent[], ids: ObjectId[]): GameState {
  let s = s0;
  const direct = ids.filter((id) => s.zones.battlefield.includes(id));
  if (!direct.length) return s;
  // 702.26h: an object that would phase out directly and indirectly just phases out indirectly.
  const indirect = new Set<ObjectId>();
  const walk = (id: ObjectId) => {
    for (const x of s.zones.battlefield) {
      if (obj(s, x).attachedTo !== id || indirect.has(x)) continue;
      indirect.add(x);
      walk(x);
    }
  };
  direct.forEach(walk);
  const all = [...direct.filter((id) => !indirect.has(id)), ...indirect];
  for (const id of all) {
    const o = obj(s, id);
    // 702.26d: it phased out under its controller's control (after layer 2), which says when it phases in.
    const phasedController = chars(s, id).controller;
    s = setObj(s, { ...o, status: { ...o.status, phasedOut: true }, phasedController, ...(indirect.has(id) ? { phasedIndirect: true } : {}) });
  }
  const gone = new Set(all);
  s = { ...s, zones: { ...s.zones, battlefield: s.zones.battlefield.filter((x) => !gone.has(x)), phased: [...phasedList(s), ...all] } };
  // 702.26b, 506.4: removed from combat.
  if (s.combat) {
    const c = s.combat;
    s = { ...s, combat: { ...c, attackers: c.attackers.filter((x) => !gone.has(x.id)), blockers: c.blockers.filter((x) => !gone.has(x.id) && !gone.has(x.attacker)) } };
  }
  ev.push({ type: "phasedOut", objects: all });
  return s;
}

/** 702.26a: during `seat`'s untap step, before untapping, what phased out under their control phases in. */
export function phaseInFor(s0: GameState, ev: GameEvent[], seat: Seat): GameState {
  let s = s0;
  const list = phasedList(s);
  if (!list.length) return s;
  // 702.26n (simplified): a permanent that phased out under a player who has left phases in at the next untap step.
  const owner = (id: ObjectId) => obj(s, id).phasedController ?? obj(s, id).controller;
  const directIds = list.filter((id) => !obj(s, id).phasedIndirect && (owner(id) === seat || s.seats[owner(id)]?.lost));
  if (!directIds.length) return s;
  const back = new Set<ObjectId>();
  const walk = (id: ObjectId) => {
    back.add(id);
    for (const x of list) if (!back.has(x) && obj(s, x).phasedIndirect && obj(s, x).attachedTo === id) walk(x);
  };
  directIds.forEach(walk);
  for (const id of back) {
    const o = obj(s, id);
    const { phasedController: _c, phasedIndirect: _i, ...rest } = o;
    void _c;
    void _i;
    // 702.26i: an Aura or Equipment that phased out directly comes back unattached if its object is gone.
    const host = typeof rest.attachedTo === "number" ? maybeObj(s, rest.attachedTo) : undefined;
    const attachedTo = typeof rest.attachedTo === "number" && (!host || (host.zone !== "battlefield" && !back.has(host.id))) ? null : rest.attachedTo;
    s = setObj(s, { ...rest, attachedTo, status: { ...o.status, phasedOut: false } });
  }
  s = { ...s, zones: { ...s.zones, battlefield: [...s.zones.battlefield, ...list.filter((x) => back.has(x))], phased: list.filter((x) => !back.has(x)) } };
  ev.push({ type: "phasedIn", objects: [...back] });
  return s;
}
