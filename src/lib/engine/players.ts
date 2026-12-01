// Players losing and leaving (104, 800.4a), and a drawn game (104.4b).

import { chars } from "./chars";
import { leaverEffects } from "./effects";
import { pmapDelete } from "./pmap";
import { ceaseToExist, living, maybeObj, obj, placeObject, setSeat } from "./state";
import { passMonarchFrom } from "./monarch";
import { passInitiativeFrom } from "./dungeons";
import { dropTriggersOf } from "./triggers";
import type { GameEvent, GameState, ObjectId, Seat } from "./types";

/** 104.4b: the game is a draw (a loop of mandatory actions). */
export function drawGame(s: GameState, ev: GameEvent[], reason: string): GameState {
  ev.push({ type: "gameDrawn", reason });
  ev.push({ type: "gameOver", winner: null });
  return { ...s, over: true, winner: null, pendingDecision: null, casting: null, resolving: null };
}

/**
 * 800.4a, in its order: the player loses and every object they own leaves the game; effects that give
 * them control of anything end; objects on the stack they control that aren't cards cease to exist; then
 * anything they still control is exiled. A stolen creature goes back to its owner as the effect ends.
 */
export function eliminate(s00: GameState, ev: GameEvent[], seat: Seat, reason: string): GameState {
  const s0 = passInitiativeFrom(passMonarchFrom(s00, ev, seat), ev, seat); // 726.4 (engine 0.25.0), 727.4 (engine 0.36.0): the designations pass on first
  let s = dropTriggersOf(setSeat(s0, seat, { lost: true, lossReason: reason, drewFromEmpty: false }), seat);
  ev.push({ type: "lose", seat, reason });
  const owned = (id: ObjectId) => obj(s0, id).owner === seat;
  const gone: ObjectId[] = [];
  const keep = (list: ObjectId[]) => list.filter((id) => (owned(id) ? (gone.push(id), false) : true));
  const z = s.zones;
  s = {
    ...s,
    zones: {
      library: { ...z.library, [seat]: [] },
      hand: { ...z.hand, [seat]: [] },
      graveyard: { ...z.graveyard, [seat]: [] },
      battlefield: keep(z.battlefield),
      stack: keep(z.stack),
      exile: keep(z.exile),
      command: keep(z.command),
      ...(z.phased ? { phased: keep(z.phased) } : {}), // 702.26k: phased-out permanents a leaver owns leave too
    },
  };
  for (const id of [...z.library[seat], ...z.hand[seat], ...z.graveyard[seat]]) gone.push(id);
  let objects = s.objects;
  for (const id of gone) objects = pmapDelete(objects, id);
  s = { ...s, objects, priority: { ...s.priority, passedInRow: s.priority.passedInRow.filter((x) => x !== seat) } };
  s = leaverEffects(s, ev, seat);
  for (const id of [...s.zones.stack]) {
    const o = obj(s, id);
    if (chars(s, id).controller === seat && (o.ability || o.isCopy)) s = ceaseToExist(s, ev, id);
  }
  for (const id of [...s.zones.battlefield, ...s.zones.stack]) {
    if (maybeObj(s, id) && chars(s, id).controller === seat) [s] = placeObject(s, ev, id, "exile");
  }
  if (s.casting?.seat === seat) s = { ...s, casting: null };
  if (s.resolving && s.pendingDecision?.seat === seat) s = { ...s, resolving: { ...s.resolving, waiting: null } };
  if (s.pendingDecision?.seat === seat) s = { ...s, pendingDecision: null };
  const left = living(s);
  if (left.length <= 1) {
    const winner = left[0] ?? null;
    ev.push({ type: "gameOver", winner });
    return { ...s, over: true, winner, pendingDecision: null, casting: null, resolving: null };
  }
  return s;
}

