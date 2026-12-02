// Restrictions on what objects and players do, from rule effects (613.11: effects that change the rules of
// the game rather than an object's characteristics, so they aren't in a layer). They come from static
// abilities (`static: { effects: [{ ruleEffect: {...} }] }`, read live while the source is on the
// battlefield) and from resolving spells and abilities (the `ruleEffect` block, whose objects are fixed as it
// resolves, 611.2c). One rule change may hold several of these keys:
//
//   cantAttack: <objects>                 508.1c: these creatures can't attack
//     defender?: "you" | "owner" | "attackedThisTurn"   (engine 0.24.0) only that player can't be attacked: the
//                                         rule's controller, the creature's owner, or a player it already attacked
//                                         this turn; planeswalkers?: true also covers that player's planeswalkers
//   cantBeSacrificed: <objects>           701.21a (engine 0.24.0): these permanents can't be sacrificed
//   cantBlock: <objects>, blocking?: <objects>   509.1b: these can't block (only those attackers, with `blocking`)
//   cantAttackOrBlock: <objects>          both of the above
//   cantBeBlocked: <objects>              509.1b: no creature can block these
//   doesntUntap: <objects>                502.3: these don't untap during their controller's untap step
//   mustAttack: <objects>                 508.1d: these creatures attack each combat if able
//   goaded: <objects>                     701.15b: these attack each combat if able, and attack a player other than
//                                         the rule's controller (the goading player) if able
//   cantActivate: <objects>               602.5: activated abilities of these objects (mana abilities too) can't be activated
//   untapDuringOthers: <objects>         502.3: these untap during each other player's untap step too (Seedborn Muse)
//   noMaxHandSize: <players>              402.2, 514.1: these players don't discard in cleanup
//   cantLose / cantWin: <players>         104.3, 104.2 (engine 0.15.0): these players can't lose / win the game
//   maxHandSize: { players, set?, add? }  402.2 (engine 0.15.0): their maximum hand size is `set`, then `add` more
//   attackTax: { cost?, amount?, planeswalkers? }  508.1d, 508.1g: creatures can't attack the rule's controller
//                                         (and with `planeswalkers`, planeswalkers they control) unless their
//                                         controller pays `cost` (a mana string) or `amount` generic mana for each
//
// <objects> is any object reference ("self", { attachedTo: "self" }, { select }); a resolved effect stores
// `{ ids: [...] }` instead. <players> is "you", "opponents", "each" or a seat number.

import { chars, controllerOf, rulesInForce } from "./chars";
import { pmapGet } from "./pmap";
import { maybeObj } from "./state";
import { matches, numberOf, objIds, refsOf, type EvalCtx } from "./lang/eval";
import type { Json, JsonObject } from "./lang/script-types";
import type { RuleChange } from "./layers";
import type { GameState, ObjectId, Ref, Seat } from "./types";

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

/** engine 0.32.0: is this permanent a battle (an attack target that isn't a player's own or their planeswalker)? */
const isBattle = (s: GameState, id: ObjectId) => !!maybeObj(s, id) && chars(s, id).types.includes("Battle");

const anyRule = (s: GameState, key: string) => rulesInForce(s).some((r) => r.rule[key] !== undefined);

/** Is this object under a restriction (cantAttack also counts cantAttackOrBlock; cantBlock without `blocking` only). */
export function restricted(s: GameState, key: RestrictionKey, id: ObjectId): boolean {
  const keys: string[] = key === "cantAttack" || key === "cantBlock" ? [key, "cantAttackOrBlock"] : [key];
  // 701.60c (engine 0.35.0): a suspected creature can't block
  if (key === "cantBlock" && maybeObj(s, id)?.marks?.includes("suspected")) return true;
  if (!keys.some((k) => anyRule(s, k))) return false;
  return rulesInForce(s).some((r) => keys.some((k) => r.rule[k] !== undefined && (k !== "cantBlock" || r.rule.blocking === undefined) && (k !== "cantAttack" || r.rule.defender === undefined) && ruleObjects(s, r, r.rule[k]).includes(id)));
}

/**
 * 508.1c (engine 0.24.0): may this creature attack that player or planeswalker, as far as rule effects naming a
 * defender go? ("can't attack you or planeswalkers you control", Promise of Loyalty; "can't attack its owner",
 * Alexios; "can't attack a player it has already attacked this turn", Port Razer). Returns a refusal, or null.
 */
export function attackTargetForbidden(s: GameState, attacker: ObjectId, target: Ref): string | null {
  // 508.1b (engine 0.27.0): "[this permanent] can't be attacked" (The Aetherspark while attached to a creature)
  if (!("p" in target) && anyRule(s, "cantBeAttacked") && rulesInForce(s).some((r) => r.rule.cantBeAttacked !== undefined && ruleObjects(s, r, r.rule.cantBeAttacked).includes(target.o)))
    return "that permanent can't be attacked (508.1b)";
  if (!anyRule(s, "defender")) return null;
  const seat = "p" in target ? target.p : controllerOf(s, target.o);
  for (const r of rulesInForce(s)) {
    if (r.rule.cantAttack === undefined || r.rule.defender === undefined) continue;
    if (!("p" in target) && r.rule.planeswalkers !== true && r.rule.defender !== "attackedThisTurn") continue;
    if (!("p" in target) && isBattle(s, target.o)) continue; // engine 0.32.0: a battle isn't "you or a planeswalker you control"
    if (!ruleObjects(s, r, r.rule.cantAttack).includes(attacker)) continue;
    const who = r.rule.defender;
    if (who === "you" && seat === r.controller) return "it can't attack that player (508.1c)";
    if (who === "owner" && seat === maybeObj(s, attacker)?.owner) return "it can't attack its owner (508.1c)";
    // only players count as "a player it has already attacked" (a planeswalker attacked doesn't)
    if (who === "attackedThisTurn" && "p" in target && (s.turnMemory.attackLog ?? []).some((a) => a.o === attacker && "p" in a.target && a.target.p === seat)) return "it can't attack a player it has already attacked this turn (508.1c)";
  }
  return null;
}

/** 701.21a (engine 0.24.0): "can't be sacrificed" (Alexios): a rule effect naming the permanent. */
export function cantBeSacrificed(s: GameState, id: ObjectId): boolean {
  if (!anyRule(s, "cantBeSacrificed")) return false;
  return rulesInForce(s).some((r) => r.rule.cantBeSacrificed !== undefined && ruleObjects(s, r, r.rule.cantBeSacrificed).includes(id));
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

/**
 * 508.1d (engine 0.26.0): "attacks that player this turn if able" (encore, 702.141a): rule { mustAttack, attackPlayer }
 * names the player each of those creatures must attack when it can.
 */
export function attackPlayerRequirements(s: GameState, candidates: ObjectId[]): Map<ObjectId, Seat> {
  const out = new Map<ObjectId, Seat>();
  if (!anyRule(s, "attackPlayer")) return out;
  for (const r of rulesInForce(s)) {
    if (r.rule.mustAttack === undefined || typeof r.rule.attackPlayer !== "number") continue;
    for (const id of ruleObjects(s, r, r.rule.mustAttack)) if (candidates.includes(id)) out.set(id, r.rule.attackPlayer);
  }
  return out;
}

/** 509.1b: may `blocker` block `attacker`, as far as rule effects go? ("can't block", "can't be blocked", Champion of Lambholt) */
export function blockAllowed(s: GameState, blocker: ObjectId, attacker: ObjectId): boolean {
  // 701.60c (engine 0.35.0): a suspected creature can't block
  if (maybeObj(s, blocker)?.marks?.includes("suspected")) return false;
  if (!anyRule(s, "cantBlock") && !anyRule(s, "cantAttackOrBlock") && !anyRule(s, "cantBeBlocked")) return true;
  for (const r of rulesInForce(s)) {
    // engine 0.20.0: "can't be blocked except by creatures with haste" (Gingerbrute): exceptBy names the blockers still allowed
    // engine 0.23.0: exceptBy sees the attacker as $attacker ("can't be blocked by creatures with greater power", the Ring)
    if (r.rule.cantBeBlocked !== undefined && ruleObjects(s, r, r.rule.cantBeBlocked).includes(attacker) && !(r.rule.exceptBy !== undefined && matches(s, { ...ctxOf(r), vars: { ...ctxOf(r).vars, attacker: [{ o: attacker }] } }, { o: blocker }, r.rule.exceptBy))) return false;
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

/** 104.3, 104.2 (engine 0.15.0): "You can't lose the game" / "Your opponents can't win the game" (Platinum Angel). */
export function cantLose(s: GameState, seat: Seat): boolean {
  return rulesInForce(s).some((r) => r.rule.cantLose !== undefined && ruleCovers(r.rule.cantLose, r.controller, seat));
}
/**
 * 119.10 (engine 0.17.0): "your life total can't change" (Flare of Fortitude): no gain, no loss, no paying life.
 * engine 0.33.0: with `dir`, also 119.7 "players can't gain life" (`cantGainLife`, Erebos) for "gain", and 119.8
 * "players can't lose life" (`cantLoseLife`, Everybody Lives!; no paying life either) for "lose".
 */
export function lifeLocked(s: GameState, seat: Seat, dir?: "gain" | "lose"): boolean {
  return rulesInForce(s).some((r) => {
    if (r.rule.lifeCantChange !== undefined && ruleCovers(r.rule.lifeCantChange, r.controller, seat)) return true;
    if (dir === "gain" && r.rule.cantGainLife !== undefined && ruleCovers(r.rule.cantGainLife, r.controller, seat)) return true;
    return dir === "lose" && r.rule.cantLoseLife !== undefined && ruleCovers(r.rule.cantLoseLife, r.controller, seat);
  });
}

/**
 * 615.12 (engine 0.33.0): "damage can't be prevented" (Sunspine Lynx: `damageCantBePrevented: true`), or only some
 * of it: `{ sources?: <objects>, combat?: true }` ("combat damage that would be dealt by creatures you control can't
 * be prevented", Questing Beast).
 */
export function damageUnpreventable(s: GameState, source: ObjectId, combat: boolean): boolean {
  return rulesInForce(s).some((r) => {
    const v = r.rule.damageCantBePrevented;
    if (v === undefined || v === false) return false;
    if (!isObj(v)) return true;
    if (v.combat === true && !combat) return false;
    return v.sources === undefined || ruleObjects(s, r, v.sources as Json).includes(source);
  });
}
/** 614.1a (engine 0.21.0): "damage that would reduce your life total to less than 1 reduces it to 1 instead" (Angel's Grace). */
export function lifeFloor(s: GameState, seat: Seat): boolean {
  return rulesInForce(s).some((r) => r.rule.lifeFloor !== undefined && ruleCovers(r.rule.lifeFloor, r.controller, seat));
}
export function cantWin(s: GameState, seat: Seat): boolean {
  return rulesInForce(s).some((r) => r.rule.cantWin !== undefined && ruleCovers(r.rule.cantWin, r.controller, seat));
}

/**
 * 402.2 (engine 0.15.0): a player's maximum hand size, after rule effects `maxHandSize: { players, set?, add? }`
 * ("Your maximum hand size is twenty", "Each opponent's maximum hand size is reduced by seven"). Effects that
 * set it apply first, then the ones that raise or lower it; it is never below 0.
 */
export function maxHandSize(s: GameState, seat: Seat): number {
  let n = s.seats[seat].maxHandSize;
  const rules = rulesInForce(s).filter((r) => isObj(r.rule.maxHandSize) && ruleCovers((r.rule.maxHandSize as JsonObject).players, r.controller, seat));
  for (const r of rules) if (typeof (r.rule.maxHandSize as JsonObject).set === "number") n = (r.rule.maxHandSize as JsonObject).set as number;
  for (const r of rules) if (typeof (r.rule.maxHandSize as JsonObject).add === "number") n += (r.rule.maxHandSize as JsonObject).add as number;
  return Math.max(0, n);
}

/**
 * 305.2: one land a turn, plus each "you may play an additional land on each of your turns" (305.2a, a static
 * ruleEffect `additionalLands: N` for its controller, or the same rule for this turn from a resolved spell).
 */
export function landsPerTurn(s: GameState, seat: Seat): number {
  let n = 1;
  // engine 0.15.0: `additionalLandsFor: "each"` / "opponents" (Rites of Flourishing: "Each player may play an additional land")
  for (const r of rulesInForce(s)) if (typeof r.rule.additionalLands === "number" && ruleCovers(r.rule.additionalLandsFor ?? "you", r.controller, seat)) n += r.rule.additionalLands;
  return n;
}

/**
 * 508.1d, 508.1g: the total cost to attack with this declaration ("Creatures can't attack you unless their
 * controller pays {2} for each creature they control that's attacking you", Ghostly Prison, Norn's Annex,
 * Sphere of Safety). One cost per attacking creature for each rule that covers its target, as one mana string.
 */
export function attackTax(s: GameState, attacks: { attacker: ObjectId; target: Ref }[]): string {
  if (!attacks.length || !anyRule(s, "attackTax")) return "";
  let cost = "";
  let generic = 0;
  for (const r of rulesInForce(s)) {
    const t = r.rule.attackTax;
    if (!isObj(t)) continue;
    for (const a of attacks) {
      if (!taxCovers(s, r.controller, t, a.target)) continue;
      if (typeof t.cost === "string") cost += t.cost;
      if (t.amount !== undefined) generic += Math.max(0, numberOf(s, ctxOf(r), t.amount));
    }
  }
  const m = cost.match(/\{\d+\}/g) ?? [];
  generic += m.reduce((n, x) => n + Number(x.slice(1, -1)), 0);
  const rest = cost.replace(/\{\d+\}/g, "");
  return (generic > 0 ? `{${generic}}` : "") + rest;
}

/** Is this attack target the rule's controller (or, with `planeswalkers`, a planeswalker they control)? */
function taxCovers(s: GameState, controller: Seat, t: JsonObject, target: Ref): boolean {
  if ("p" in target) return target.p === controller;
  if (!t.planeswalkers || isBattle(s, target.o)) return false; // engine 0.32.0: "you or planeswalkers you control" isn't a battle
  return controllerOf(s, target.o) === controller;
}

/**
 * 602.5, 702.61a: may this object's activated ability be activated now, as far as rule effects go? Not while a
 * rule says its abilities can't be activated (Drana and Linvala, Grand Abolisher, Koma), and, for an ability that
 * isn't a mana ability, not while a spell with split second is on the stack (702.61b: mana abilities still can).
 */
export function activationForbidden(s: GameState, id: ObjectId, manaAbility: boolean): string | null {
  if (!manaAbility && splitSecondOnStack(s)) return "a spell with split second is on the stack (702.61a)";
  if (!anyRule(s, "cantActivate")) return null;
  // engine 0.37.0: `exceptMana: true` spares mana abilities ("unless they're mana abilities", Pithing Needle)
  for (const r of rulesInForce(s)) if (r.rule.cantActivate !== undefined && !(manaAbility && r.rule.exceptMana === true) && ruleObjects(s, r, r.rule.cantActivate).includes(id)) return "its activated abilities can't be activated (602.5)";
  return null;
}

/** 702.61a: is a spell with split second on the stack? (Players can't cast other spells then.) */
export function splitSecondOnStack(s: GameState): boolean {
  return s.zones.stack.some((id) => {
    const o = pmapGet(s.objects, id);
    return !!o && !o.ability && chars(s, id).keywords.some((k) => k.keyword === "split second");
  });
}

/** 502.3: the permanents that untap in this (another player's) untap step by "untap ... during each other player's untap step". */
export function untapsForOthers(s: GameState, activeSeat: Seat): ObjectId[] {
  if (!anyRule(s, "untapDuringOthers")) return [];
  const out = new Set<ObjectId>();
  for (const r of rulesInForce(s)) {
    if (r.rule.untapDuringOthers === undefined || r.controller === activeSeat) continue;
    for (const id of ruleObjects(s, r, r.rule.untapDuringOthers)) if (s.zones.battlefield.includes(id)) out.add(id);
  }
  return [...out];
}

/**
 * 506.4, 508.1c, 509.1b (engine 0.18.0): "No more than two creatures can attack you each combat" (`maxAttackers:
 * { count, you: true }`, Crawlspace) and "No more than one creature can attack [block] each combat" (`maxAttackers:
 * { count }`, `maxBlockers: { count }`, Silent Arbiter). Returns a refusal, or "".
 */
export function attackCountRefusal(s: GameState, attacks: { attacker: ObjectId; target: Ref }[]): string {
  if (!anyRule(s, "maxAttackers")) return "";
  for (const r of rulesInForce(s)) {
    const m = r.rule.maxAttackers as { count?: number; you?: boolean; self?: boolean } | undefined;
    if (!m) continue;
    // engine 0.28.0 (508.1c): `self: true`: "No more than one creature can attack [this planeswalker] each combat" (The Eternal Wanderer)
    if (m.self) {
      if (attacks.filter((a) => "o" in a.target && a.target.o === r.source).length > (m.count ?? 0)) return `no more than ${m.count} creature${m.count === 1 ? "" : "s"} can attack that permanent each combat (508.1c)`;
      continue;
    }
    const n = m.you ? attacks.filter((a) => "p" in a.target && a.target.p === r.controller).length : attacks.length;
    if (n > (m.count ?? 0)) return m.you ? `no more than ${m.count} creature${m.count === 1 ? "" : "s"} can attack that player each combat (508.1c)` : `no more than ${m.count} creature${m.count === 1 ? "" : "s"} can attack each combat (508.1c)`;
  }
  return "";
}

/** The attack count limits in force: total, and per player attacked (engine 0.18.0). */
export function attackLimits(s: GameState): { total: number; perPlayer: Map<Seat, number> } {
  let total = Infinity;
  const perPlayer = new Map<Seat, number>();
  if (!anyRule(s, "maxAttackers")) return { total, perPlayer };
  for (const r of rulesInForce(s)) {
    const m = r.rule.maxAttackers as { count?: number; you?: boolean; self?: boolean } | undefined;
    if (!m || m.self) continue;
    if (m.you) perPlayer.set(r.controller, Math.min(perPlayer.get(r.controller) ?? Infinity, m.count ?? 0));
    else total = Math.min(total, m.count ?? 0);
  }
  return { total, perPlayer };
}

/**
 * 509.1a (engine 0.27.0): how many attackers this creature may block: one, plus one for each `blockAdditional`
 * rule covering it ("each creature you control can block an additional creature each combat", Brave the Sands).
 */
export function blocksAllowed(s: GameState, id: ObjectId): number {
  if (!anyRule(s, "blockAdditional")) return 1;
  let n = 1;
  for (const r of rulesInForce(s)) if (r.rule.blockAdditional !== undefined && ruleObjects(s, r, r.rule.blockAdditional).includes(id)) n++;
  return n;
}

/**
 * engine 0.32.0: rule `assignAsUnblocked: <objects>` ("For each non-Human creature you control, you may have that
 * creature assign its combat damage as though it weren't blocked", Zilortha). Read as combat damage is assigned (510.1).
 */
export function assignsAsUnblocked(s: GameState, id: ObjectId): boolean {
  if (!anyRule(s, "assignAsUnblocked")) return false;
  return rulesInForce(s).some((r) => r.rule.assignAsUnblocked !== undefined && ruleObjects(s, r, r.rule.assignAsUnblocked).includes(id));
}

/**
 * 702.3b, 508.1c (engine 0.34.0): rule `attackDespiteDefender: <objects>` ("can attack as though it didn't have
 * defender", Arcades, Assault Formation).
 */
export function attacksDespiteDefender(s: GameState, id: ObjectId): boolean {
  if (!anyRule(s, "attackDespiteDefender")) return false;
  return rulesInForce(s).some((r) => r.rule.attackDespiteDefender !== undefined && ruleObjects(s, r, r.rule.attackDespiteDefender).includes(id));
}

/**
 * 509.1b (engine 0.34.0): rule `blockLimit: { objects, max?, min? }`: "can't be blocked by more than one creature"
 * (max 1) and "can't be blocked except by three or more creatures" (min 3). The tightest limits win.
 */
export function blockLimitOf(s: GameState, attacker: ObjectId): { max: number; min: number } {
  const out = { max: Infinity, min: 1 };
  if (!anyRule(s, "blockLimit")) return out;
  for (const r of rulesInForce(s)) {
    const b = r.rule.blockLimit as { objects?: Json; max?: number; min?: number } | undefined;
    if (!b || b.objects === undefined || !ruleObjects(s, r, b.objects).includes(attacker)) continue;
    if (typeof b.max === "number") out.max = Math.min(out.max, b.max);
    if (typeof b.min === "number") out.min = Math.max(out.min, b.min);
  }
  return out;
}

/**
 * 510.1a (engine 0.34.0): rule `damageByToughness: <objects>` ("Each creature you control assigns combat damage equal
 * to its toughness rather than its power", Doran).
 */
export function damageByToughness(s: GameState, id: ObjectId): boolean {
  if (!anyRule(s, "damageByToughness")) return false;
  return rulesInForce(s).some((r) => r.rule.damageByToughness !== undefined && ruleObjects(s, r, r.rule.damageByToughness).includes(id));
}

/**
 * 702.122 (engine 0.34.0): rule `crewBonus: { objects, amount }` ("crews Vehicles as though its power were 2
 * greater"). The power this creature counts for while crewing.
 */
export function crewPower(s: GameState, id: ObjectId): number {
  let p = Math.max(0, chars(s, id).power ?? 0);
  if (!anyRule(s, "crewBonus")) return p;
  for (const r of rulesInForce(s)) {
    const b = r.rule.crewBonus as { objects?: Json; amount?: number } | undefined;
    if (b?.objects !== undefined && typeof b.amount === "number" && ruleObjects(s, r, b.objects).includes(id)) p += b.amount;
  }
  return p;
}

/** 509.1b (engine 0.18.0): how many more creatures can block this combat, given those already blocking. */
export function blockersLeft(s: GameState, already: number): number {
  if (!anyRule(s, "maxBlockers")) return Infinity;
  let left = Infinity;
  for (const r of rulesInForce(s)) {
    const m = r.rule.maxBlockers as { count?: number } | undefined;
    if (m) left = Math.min(left, (m.count ?? 0) - already);
  }
  return Math.max(0, left);
}

/**
 * 106.12, 614.1a (engine 0.20.0): `manaMultiplier: N` ("If you tap a permanent for mana, it produces twice as much of
 * that mana instead"): the product of every such rule its controller has. Only mana abilities with {T} in the cost
 * of a permanent count (106.12a); mana added by a triggered mana ability (Crypt Ghast) isn't multiplied.
 */
export function manaMultiplier(s: GameState, seat: Seat): number {
  let by = 1;
  for (const r of rulesInForce(s)) if (typeof r.rule.manaMultiplier === "number" && r.controller === seat) by *= r.rule.manaMultiplier;
  return by;
}
