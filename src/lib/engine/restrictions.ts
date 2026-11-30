// Restrictions on what objects and players do, from rule effects (613.11: effects that change the rules of
// the game rather than an object's characteristics, so they aren't in a layer). They come from static
// abilities (`static: { effects: [{ ruleEffect: {...} }] }`, read live while the source is on the
// battlefield) and from resolving spells and abilities (the `ruleEffect` block, whose objects are fixed as it
// resolves, 611.2c). One rule change may hold several of these keys:
//
//   cantAttack: <objects>                 508.1c: these creatures can't attack
//   cantBlock: <objects>, blocking?: <objects>   509.1b: these can't block (only those attackers, with `blocking`)
//   cantAttackOrBlock: <objects>          both of the above
//   cantBeBlocked: <objects>              509.1b: no creature can block these
//   doesntUntap: <objects>                502.3: these don't untap during their controller's untap step
//   mustAttack: <objects>                 508.1d: these creatures attack each combat if able
//   goaded: <objects>                     701.15b: these attack each combat if able, and attack a player other than
//                                         the rule's controller (the goading player) if able
//   noMaxHandSize: <players>              402.2, 514.1: these players don't discard in cleanup
//
// <objects> is any object reference ("self", { attachedTo: "self" }, { select }); a resolved effect stores
// `{ ids: [...] }` instead. <players> is "you", "opponents", "each" or a seat number.

import { rulesInForce } from "./chars";
import { objIds, refsOf, type EvalCtx } from "./lang/eval";
import type { Json, JsonObject } from "./lang/script-types";
import type { RuleChange } from "./layers";
import type { GameState, ObjectId, Seat } from "./types";

export const RESTRICTION_KEYS = ["cantAttack", "cantBlock", "cantAttackOrBlock", "cantBeBlocked", "doesntUntap"] as const;
export type RestrictionKey = (typeof RESTRICTION_KEYS)[number];

const isObj = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

function ctxOf(r: RuleChange): EvalCtx {
  return { controller: r.controller, self: r.source, vars: r.effect?.vars ?? {}, x: 0, castWith: [] };
}

/** The objects a rule change's field names: fixed ids for a resolved effect, or worked out now for a static one. */
export function ruleObjects(s: GameState, r: RuleChange, arg: Json | undefined): ObjectId[] {
  if (arg === undefined || arg === null) return [];
  if (isObj(arg) && Array.isArray(arg.ids)) return arg.ids as number[];
  return objIds(refsOf(s, ctxOf(r), arg));
}

/** Is `seat` one of the players a rule change names, from its controller's point of view? */
export function ruleCovers(who: unknown, controller: Seat, seat: Seat): boolean {
  if (who === "opponent" || who === "opponents") return seat !== controller;
  if (who === "you") return seat === controller;
  if (typeof who === "number") return seat === who;
  return who === "each" || who === "any" || who === true;
}

const anyRule = (s: GameState, key: string) => rulesInForce(s).some((r) => r.rule[key] !== undefined);

/** Is this object under a restriction (cantAttack also counts cantAttackOrBlock; cantBlock without `blocking` only). */
export function restricted(s: GameState, key: RestrictionKey, id: ObjectId): boolean {
  const keys: string[] = key === "cantAttack" || key === "cantBlock" ? [key, "cantAttackOrBlock"] : [key];
  if (!keys.some((k) => anyRule(s, k))) return false;
  return rulesInForce(s).some((r) => keys.some((k) => r.rule[k] !== undefined && (k !== "cantBlock" || r.rule.blocking === undefined) && ruleObjects(s, r, r.rule[k]).includes(id)));
}

/**
 * 508.1d, 701.15b: the attack requirements on the active player's creatures that could attack: each must attack
 * if able, and a goaded one must avoid its goaders' seats (and their planeswalkers) when another target is open.
 */
export function attackRequirements(s: GameState, candidates: ObjectId[]): Map<ObjectId, Seat[]> {
  const out = new Map<ObjectId, Seat[]>();
  if (!anyRule(s, "mustAttack") && !anyRule(s, "goaded")) return out;
  for (const r of rulesInForce(s)) {
    for (const k of ["mustAttack", "goaded"] as const) {
      if (r.rule[k] === undefined) continue;
      for (const id of ruleObjects(s, r, r.rule[k])) {
        if (!candidates.includes(id)) continue;
        const avoid = out.get(id) ?? [];
        out.set(id, k === "goaded" && !avoid.includes(r.controller) ? [...avoid, r.controller] : avoid);
      }
    }
  }
  return out;
}

/** 509.1b: may `blocker` block `attacker`, as far as rule effects go? ("can't block", "can't be blocked", Champion of Lambholt) */
export function blockAllowed(s: GameState, blocker: ObjectId, attacker: ObjectId): boolean {
  if (!anyRule(s, "cantBlock") && !anyRule(s, "cantAttackOrBlock") && !anyRule(s, "cantBeBlocked")) return true;
  for (const r of rulesInForce(s)) {
    if (r.rule.cantBeBlocked !== undefined && ruleObjects(s, r, r.rule.cantBeBlocked).includes(attacker)) return false;
    if (r.rule.cantAttackOrBlock !== undefined && ruleObjects(s, r, r.rule.cantAttackOrBlock).includes(blocker)) return false;
    if (r.rule.cantBlock !== undefined && ruleObjects(s, r, r.rule.cantBlock).includes(blocker)) {
      if (r.rule.blocking === undefined || ruleObjects(s, r, r.rule.blocking).includes(attacker)) return false;
    }
  }
  return true;
}

/** 402.2: does this player have no maximum hand size? */
export function noMaxHandSize(s: GameState, seat: Seat): boolean {
  return rulesInForce(s).some((r) => r.rule.noMaxHandSize !== undefined && ruleCovers(r.rule.noMaxHandSize, r.controller, seat));
}

/**
 * 305.2: one land a turn, plus each "you may play an additional land on each of your turns" (305.2a, a static
 * ruleEffect `additionalLands: N` for its controller, or the same rule for this turn from a resolved spell).
 */
export function landsPerTurn(s: GameState, seat: Seat): number {
  let n = 1;
  for (const r of rulesInForce(s)) if (typeof r.rule.additionalLands === "number" && r.controller === seat) n += r.rule.additionalLands;
  return n;
}
