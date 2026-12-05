// 723 (engine 0.31.0): preparation cards. A preparation card (layout "prepare") has its normal characteristics in
// every zone (723.4); its prepare spell (the second face) is used only by a copy. As a permanent with a prepare
// spell becomes prepared, its controller makes a copy of it in exile that has only the prepare spell's
// characteristics (723.3c). While the permanent stays on the battlefield and prepared, the copy stays in exile (an
// exception to 704.5e) and the permanent's controller may cast it; the permanent becomes unprepared as that spell
// becomes cast (601.2i). A permanent that leaves the battlefield or becomes unprepared leaves the copy to 704.5e.

import { freshStatus, maybeObj, setObj } from "./state";
import { pmapSet } from "./pmap";
import type { CardDef, GameEvent, GameObject, GameState, ObjectId } from "./types";

/** The prepare spell as a card of its own: the copy's only characteristics (723.3c). */
function prepareSpellDef(def: CardDef): CardDef {
  return { oracleId: def.oracleId, layout: "normal", faces: [def.faces[1]], script: def.script ? { ...def.script, faces: [def.script.faces[1]] } : null };
}

export const hasPrepareSpell = (o: GameObject): boolean => o.def.layout === "prepare" && !!o.def.faces[1] && !o.status.faceDown;

/** 723.3a: the permanent becomes prepared (no change if it already is, or has no prepare spell), with its copy in exile. */
export function becomePrepared(s0: GameState, ev: GameEvent[], id: ObjectId): GameState {
  const o = maybeObj(s0, id);
  if (!o || o.zone !== "battlefield" || !hasPrepareSpell(o) || o.prepared !== undefined) return s0;
  const nid = s0.nextObjectId;
  const copy: GameObject = { id: nid, cardId: s0.nextCardId, def: prepareSpellDef(o.def), owner: o.controller, controller: o.controller, zone: "exile", status: freshStatus(0), counters: {}, damage: 0, deathtouchHit: false, summoningSick: false, attachedTo: null, timestamp: s0.nextTimestamp, isCopy: true, preparedFrom: id };
  let s: GameState = { ...s0, nextObjectId: nid + 1, nextCardId: s0.nextCardId + 1, nextTimestamp: s0.nextTimestamp + 1, objects: pmapSet(s0.objects, nid, copy), zones: { ...s0.zones, exile: [...s0.zones.exile, nid] } };
  s = setObj(s, { ...o, prepared: nid });
  ev.push({ type: "prepared", object: id, copy: nid, prepared: true });
  return s;
}

/** 723.3b: the permanent becomes unprepared (its copy, if still in exile, ceases to exist by 704.5e). */
export function becomeUnprepared(s: GameState, ev: GameEvent[], id: ObjectId): GameState {
  const o = maybeObj(s, id);
  if (!o || o.prepared === undefined) return s;
  const { prepared: _gone, ...rest } = o;
  void _gone;
  ev.push({ type: "prepared", object: id, copy: null, prepared: false });
  return setObj(s, rest);
}

/** 723.3c: a prepare spell's copy in exile stays while its permanent is on the battlefield and prepared with it. */
export function preparedCopyKept(s: GameState, copy: GameObject): boolean {
  if (copy.preparedFrom === undefined) return false;
  const p = maybeObj(s, copy.preparedFrom);
  return !!p && p.zone === "battlefield" && p.prepared === copy.id;
}
