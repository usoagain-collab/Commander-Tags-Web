// Derived characteristics, cached once per state (engine-design.md section 5).
// A new state is a new WeakMap key, so the cache can't go stale, and nothing is computed until read.
//
// The work is in layers.ts (613). When no object in play has a static continuous effect or a
// characteristic-defining ability and no resolved effect is running, every object is just its printed face
// plus counters, worked out one object at a time as it's read. Otherwise the first read of a state runs the
// layer system over the battlefield, the stack and the command zone at once and keeps the table.

import { derive, domainOf, hasLayerAbilities, isViewing, needsLayers, plainChars, playerKeywords, ruleChanges, viewing, type RuleChange } from "./layers";
import { pmapGet } from "./pmap";
import type { Characteristics, GameState, KeywordAbility, ObjectId, Seat } from "./types";

type Cache = { full: Map<ObjectId, Characteristics> | null; lazy: Map<ObjectId, Characteristics>; layered: boolean; players?: Map<Seat, KeywordAbility[]>; rules?: RuleChange[] };
const cache = new WeakMap<GameState, Cache>();

function cacheOf(s: GameState): Cache {
  let c = cache.get(s);
  if (!c) {
    c = { full: null, lazy: new Map(), layered: needsLayers(s) };
    cache.set(s, c);
  }
  return c;
}

/**
 * An object outside the layer table: printed values and counters, plus its own characteristic-defining abilities,
 * which work in every zone (604.3; engine 0.33.0: changeling too, 702.73a, so a changeling card in a hand, library
 * or graveyard is every creature type).
 */
function outside(s: GameState, id: ObjectId, c: Cache): Characteristics {
  const hit = c.lazy.get(id);
  if (hit) return hit;
  const o = pmapGet(s.objects, id);
  if (!o) throw new Error(`chars: no object ${id}`);
  let ch = plainChars(o);
  if (hasLayerAbilities(o.def) && o.def.script?.faces.some((f) => f.abilities.some((a) => a.kind === "cda" || (a.kind === "keyword" && a.keyword === "changeling")))) ch = derive(s, [id], id).get(id) ?? ch;
  c.lazy.set(id, ch);
  return ch;
}

/** The characteristics of object `id` in `state`. Throws for an id that isn't in the state. */
export function chars(state: GameState, id: ObjectId): Characteristics {
  // While the layer system runs on this state, selectors see the values built so far (613: each layer reads the last).
  const v = viewing(state, id);
  if (v) return v;
  const c = cacheOf(state);
  if (isViewing(state)) return outside(state, id, c); // an object the layer system isn't working on

  if (c.layered) {
    c.full ??= derive(state, domainOf(state));
    const hit = c.full.get(id);
    if (hit) return hit;
  }
  return outside(state, id, c);
}

export function hasType(state: GameState, id: ObjectId, type: string): boolean {
  return chars(state, id).types.includes(type);
}

export function hasKeyword(state: GameState, id: ObjectId, keyword: string): boolean {
  return chars(state, id).keywords.some((k) => k.keyword === keyword);
}

/** The controller of a permanent or spell after layer 2; a card elsewhere is its owner's (108.4a). */
export function controllerOf(state: GameState, id: ObjectId): Seat {
  const o = pmapGet(state.objects, id);
  if (!o) throw new Error(`controllerOf: no object ${id}`);
  return o.zone === "battlefield" || o.zone === "stack" ? chars(state, id).controller : o.owner;
}

/** 613.10: keyword abilities a player has (hexproof, shroud, protection). */
export function playerAbilities(state: GameState, seat: Seat): KeywordAbility[] {
  const c = cacheOf(state);
  c.players ??= new Map();
  let hit = c.players.get(seat);
  if (!hit) {
    hit = playerKeywords(state, seat, (id) => chars(state, id));
    c.players.set(seat, hit);
  }
  return hit;
}

/** 613.11: the rule changes in force in this state. */
export function rulesInForce(state: GameState): RuleChange[] {
  const c = cacheOf(state);
  c.rules ??= ruleChanges(state, (id) => chars(state, id));
  return c.rules;
}
