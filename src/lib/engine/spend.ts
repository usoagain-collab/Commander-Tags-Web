// Mana with a spending restriction (106.6): "Spend this mana only to cast creature spells", "... or activate
// abilities of creatures", "... and that spell can't be countered" (Cavern of Souls).
//
// Such mana goes to the player's `restrictedMana` list, one entry per mana, not to the ordinary pool, so every
// payment that doesn't know about it (unless costs, the companion's {3}, a Signet's {1}) simply can't use it.
// Paying for a spell or an activated ability sees the pool plus the restricted mana that may pay for that
// object (`poolFor`), and takes restricted mana first, since it is the less useful kind (`spendFor`).
// It empties with the pool as each step and phase ends (106.4).
/* eslint-disable @typescript-eslint/no-explicit-any -- spend selectors are script JSON, checked by validate.ts */

import { matches, type EvalCtx } from "./lang/eval";
import type { JsonObject } from "./lang/script-types";
import { addToPool } from "./mana";
import { pmapGet } from "./pmap";
import { maybeObj, setSeat } from "./state";
import { chars } from "./chars";
import type { GameState, ManaOrigin, ManaPool, ManaType, ObjectId, RestrictedMana, Seat } from "./types";

/**
 * The restriction as the mana is made, with "the chosen creature type" and "the chosen color" written in
 * (607.2d: the mana keeps them even if the source leaves or its choice changes).
 */
export function freezeSpend(s: GameState, source: ObjectId, spend: JsonObject): RestrictedMana["spend"] {
  const chosen = maybeObj(s, source)?.chosen ?? {};
  const fix = (v: any): any => {
    if (Array.isArray(v)) return v.map(fix);
    if (!v || typeof v !== "object") return v;
    const out: Record<string, any> = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === "chosenType" && x === true) out.subtype = chosen.creatureType ?? "(none chosen)";
      else if (k === "chosenColor" && x === true) out.color = chosen.color ?? "(none chosen)";
      else out[k] = fix(x);
    }
    return out;
  };
  return fix(spend);
}

/** May this restricted mana pay for that object: a spell being cast, or an activated ability (by its source)? */
export function mayPayFor(s: GameState, r: Pick<RestrictedMana, "source" | "controller" | "spend">, id: ObjectId): boolean {
  const o = maybeObj(s, id);
  if (!o || o.zone !== "stack") return false;
  // 106.6 (engine 0.22.0): mana with a rider ("when that mana is spent to cast ...") may pay for anything
  if (r.spend.any) return true;
  const ctx: EvalCtx = { controller: r.controller, self: r.source, vars: {}, x: 0, castWith: [] };
  if (o.ability) {
    // "activate abilities of creatures": the ability's source as it is now (602.2a: it is still there while paying)
    const src = o.ability.source;
    return !o.ability.trigger && !!r.spend.abilities && !!maybeObj(s, src) && matches(s, ctx, { o: src }, r.spend.abilities);
  }
  return !!r.spend.spells && matches(s, ctx, { o: id }, r.spend.spells);
}

/** The mana a player can spend on this object: the pool plus the restricted mana allowed for it. */
export function poolFor(s: GameState, seat: Seat, id: ObjectId | undefined): ManaPool {
  const p = s.seats[seat];
  if (id === undefined || !p.restrictedMana?.length) return p.pool;
  return addToPool(p.pool, p.restrictedMana.filter((r) => mayPayFor(s, r, id)).map((r) => r.mana));
}

/**
 * Takes `spent` mana (by type) for this object: restricted mana it may use first, the rest from the pool.
 * Returns the state, whether any mana spent said "that spell can't be countered", and the rider mana spent on a
 * spell its rider names (106.6, engine 0.22.0).
 */
export function spendFor(s: GameState, seat: Seat, id: ObjectId, spent: Partial<ManaPool>): { s: GameState; uncounterable: boolean; riders: RestrictedMana[] } {
  const p = s.seats[seat];
  const pool = { ...p.pool };
  let restricted = p.restrictedMana ?? [];
  let uncounterable = false;
  const riders: RestrictedMana[] = [];
  const spell = maybeObj(s, id);
  for (const [k, n0] of Object.entries(spent) as [ManaType, number][]) {
    let n = n0;
    for (let i = 0; n > 0 && i < restricted.length; ) {
      const r = restricted[i];
      if (r.mana === k && mayPayFor(s, r, id)) {
        if (r.spend.uncounterable) uncounterable = true;
        // 106.6a: each mana spent makes its own trigger or effect
        const rider = r.spend.rider as any;
        if (rider && spell && !spell.ability && matches(s, { controller: r.controller, self: r.source, vars: {}, x: 0, castWith: [] }, { o: id }, rider.spells ?? {})) riders.push(r);
        restricted = [...restricted.slice(0, i), ...restricted.slice(i + 1)];
        n--;
      } else i++;
    }
    pool[k] -= n;
    if (pool[k] < 0) throw new Error("spendFor: more mana spent than there was");
  }
  return { s: setSeat(s, seat, { pool, ...(p.restrictedMana ? { restrictedMana: restricted } : {}) }), uncounterable, riders };
}

/** engine 0.30.0: notes where mana a mana ability just added to the pool came from (its source and that source's subtypes). */
export function noteOrigins(s: GameState, seat: Seat, source: ObjectId, bundle: ManaType[]): GameState {
  if (!bundle.length) return s;
  // a source sacrificed to make the mana (Treasure) is read by its last known characteristics (608.2h)
  const subtypes = maybeObj(s, source) ? chars(s, source).subtypes : pmapGet(s.lki, source)?.subtypes ?? [];
  return setSeat(s, seat, { manaOrigins: [...(s.seats[seat].manaOrigins ?? []), ...bundle.map((mana) => ({ mana, source, subtypes }))] });
}

/**
 * engine 0.30.0: drops noted origins the pool no longer holds (mana spent or lost), oldest first, and returns them.
 * Spending for a spell uses this right after paying, so what it drops is the mana spent on that spell (the player
 * spends the mana made first; mana from other sources than mana abilities isn't noted).
 */
export function trimOrigins(s: GameState, seat: Seat): [GameState, ManaOrigin[]] {
  const list = s.seats[seat].manaOrigins;
  if (!list?.length) return [s, []];
  const pool = s.seats[seat].pool;
  const room: Record<string, number> = { ...pool };
  const keep: typeof list = [];
  const dropped: ManaOrigin[] = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if ((room[e.mana] ?? 0) > 0) {
      room[e.mana]--;
      keep.unshift(e);
    } else dropped.unshift({ source: e.source, subtypes: e.subtypes });
  }
  if (!dropped.length) return [s, []];
  return [setSeat(s, seat, { manaOrigins: keep }), dropped];
}

/** Adds restricted mana a source just made (106.6). */
export function addRestricted(s: GameState, seat: Seat, source: ObjectId, spend: JsonObject, bundle: ManaType[]): GameState {
  if (!bundle.length) return s;
  const frozen = freezeSpend(s, source, spend);
  const src = maybeObj(s, source);
  const card = src && frozen.rider ? { sourceCard: src.cardId, sourceDef: src.def } : {};
  const added: RestrictedMana[] = bundle.map((mana) => ({ mana, source, controller: seat, spend: frozen, ...card }));
  return setSeat(s, seat, { restrictedMana: [...(s.seats[seat].restrictedMana ?? []), ...added] });
}
