// Exert (701.43), engine 0.23.0. To exert a permanent, its controller chooses to have it not untap during their next
// untap step (701.43a). It can be exerted even if it isn't tapped or was already exerted this turn; exerted twice, it
// still misses only the next untap step (701.43b). "You may exert this creature as it attacks" (701.43d) is chosen
// while declaring attackers (combat.ts, the keyword `exert`); "Exert this permanent" can also be a cost (Arena of Glory).

import { addEffect } from "./effects";
import { obj } from "./state";
import type { GameEvent, GameState, ObjectId, Seat } from "./types";

export function exertObject(s0: GameState, ev: GameEvent[], seat: Seat, id: ObjectId): GameState {
  const o = obj(s0, id);
  const s = addEffect(s0, ev, {
    controller: seat,
    source: id,
    sourceCard: o.cardId,
    name: "exert",
    parts: [{ layer: "rule", op: "rule", arg: { doesntUntap: { ids: [id] } } }],
    vars: {},
    until: "nextUntapStep",
  });
  ev.push({ type: "exerted", seat, object: id });
  const was = s.turnMemory.exerted ?? [];
  return { ...s, turnMemory: { ...s.turnMemory, exerted: was.includes(id) ? was : [...was, id] } };
}

/** 701.43: has this permanent been exerted this turn? */
export const exertedThisTurn = (s: GameState, id: ObjectId): boolean => (s.turnMemory.exerted ?? []).includes(id);
