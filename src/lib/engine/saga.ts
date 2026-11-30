// Sagas (715 in the Nov 2026 rules; 714 before), Classes (717) and Station (702.184, 722).
//
// A chapter ability is a triggered ability written `when: { event: "chapter", chapter: N | [N, ...] }`; it
// triggers when lore counters put on its Saga bring the count from below N to N or more (715.2b). As a Saga
// with chapter abilities enters, it gets a lore counter (715.3a), and another as its controller's precombat
// main phase begins (715.3c); once it has as many as its final chapter and no chapter ability of it is waiting
// or on the stack, it is sacrificed (715.4, a state-based action).
//
// A Class's level is a designation on the object (717.2b, not copiable; none = level 1). Its level bars are the
// `classLevel` keyword; an ability with `level: N` exists only while the level is N or more (717.2a). An ability
// with `station: N` exists only while the permanent has N or more charge counters (722.2a).

import { chars } from "./chars";
import { abilityAt } from "./lang/abilities";
import type { Ability, JsonObject } from "./lang/script-types";
import { maybeObj, obj } from "./state";
import type { GameState, ObjectId } from "./types";

const chaptersOf = (a: Ability | undefined): number[] => {
  if (!a || a.kind !== "triggered") return [];
  const w = a.when as JsonObject | undefined;
  if (!w || w.event !== "chapter") return [];
  return (Array.isArray(w.chapter) ? w.chapter : [w.chapter]).filter((n): n is number => typeof n === "number");
};

/** 715.2: the chapter numbers of a permanent's chapter abilities (after layers). Empty: not a Saga with chapters. */
export function sagaChapters(s: GameState, id: ObjectId): number[] {
  if (!maybeObj(s, id)) return [];
  const c = chars(s, id);
  if (!c.subtypes.includes("Saga")) return [];
  return c.abilities.flatMap((a) => chaptersOf(a.ability));
}

/** 715.4: a Saga with lore counters at or past its final chapter, and no chapter ability of it still to resolve. */
export function sagasToSacrifice(s: GameState): ObjectId[] {
  const waiting = new Set<ObjectId>();
  for (const t of s.pendingTriggers) if (chaptersOf(abilityAt({ def: t.def } as never, t.face, t.index)).length) waiting.add(t.source);
  for (const id of s.zones.stack) {
    const st = obj(s, id);
    if (st.ability?.trigger && chaptersOf(abilityAt(st, st.ability.face, st.ability.index)).length) waiting.add(st.ability.source);
  }
  return s.zones.battlefield.filter((id) => {
    const ch = sagaChapters(s, id);
    return ch.length > 0 && (obj(s, id).counters.lore ?? 0) >= Math.max(...ch) && !waiting.has(id);
  });
}
