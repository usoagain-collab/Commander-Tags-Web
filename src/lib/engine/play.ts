// Casting spells (601.2) and activating abilities (602.2), one decision at a time, with mana abilities
// (605) and the mana sources auto-pay may tap. Every choice made while casting can be undone: when a cast
// can't finish, the game goes back to the checkpoint taken before it began (734).
//
// Order of choices, as 601.2b-h lays it out: modes, then kicker (an optional additional cost) and X, then
// targets and how to divide, then the objects that pay non-mana costs, then the mana. Costs are paid at the
// end, all together (601.2h).
/* eslint-disable @typescript-eslint/no-explicit-any -- scripts are checked by validate.ts before they get here */

import { castableFaces, FACE_DOWN } from "./cards";
import { exertObject } from "./exert";
import { energyOf, payEnergy } from "./monarch";
import { castableForetold } from "./face-down";
import { tapForManaTriggers } from "./triggers";
import { chars, controllerOf, hasKeyword, playerAbilities, rulesInForce } from "./chars";
import { activationForbidden, cantBeSacrificed, crewPower, lifeLocked, ruleCovers, ruleObjects, splitSecondOnStack } from "./restrictions";
import { findPermission, grantedEscape, grantedFlashback, hasRetrace, hasFlashPermission, noteUse, permissionFor, permittedCandidates, spendsAnyColor } from "./permissions";
import { becomeUnprepared } from "./prepare";
import { addGeneric, anyColorCost, anyTypeCost, costWithX, isFreeCost, manaValue, parseCost, payFromPool, phyrexianCount, planAutoPay, poolTotal, withPhyrexianLife, type ManaSource } from "./mana";
import { pmapGet, pmapSet } from "./pmap";
import { activatableAt, activatedAbilitiesOf, costAbilities, costParts, faceKeyword, manaAbilitiesOf, manaPart, spellAbility, spendOf, triggerAt, type Activatable, type CostPart, type TriggerDef } from "./lang/abilities";
import { apnap, charsOf, inSharedTypeGroup, isObjRef, manaReader, matches, numberOf, refKey, selectAll, test, topOfLibrary, valRefs, type EvalCtx } from "./lang/eval";
import { groupRefusal, protectedFrom, tapPlan } from "./lang/run";
import type { Ability, Json, JsonObject, Step } from "./lang/script-types";
import { castWords, freshStatus, maybeObj, nextDecisionId, obj, setObj, setSeat, setTapped } from "./state";
import { attackedThisTurn } from "./turn-memory";
import { discardObject, moveObject, putCounters, sacrificeObject } from "./replace";
import { freezeSpend, mayPayFor, poolFor, spendFor, trimOrigins } from "./spend";
import type { Action, CardDef, ManaOrigin, CastInProgress, Choice, Decision, GameEvent, GameObject, GameState, ManaPool, ManaType, NextSpell, ObjectId, PendingTrigger, Ref, RiderCounters, Seat } from "./types";

const isMain = (s: GameState) => s.turn.step === "main1" || s.turn.step === "main2";
const sorceryTime = (s: GameState, seat: Seat) => s.turn.activeSeat === seat && isMain(s) && s.zones.stack.length === 0;

// ---------------------------------------------------------------- mana sources and mana abilities

/** Can this permanent pay a {T} or {Q} cost now? (302.6: a creature needs haste or to have been there since the turn began.) */
export function canTapForCost(s: GameState, id: ObjectId): boolean {
  const o = obj(s, id);
  if (!chars(s, id).types.includes("Creature")) return true;
  if (!o.summoningSick || hasKeyword(s, id, "haste")) return true;
  // engine 0.20.0, 302.6: "You may activate abilities of creatures you control as though those creatures had haste"
  // (Thousand-Year Elixir): rule hasteForAbilities: <selector>, read from the rule's controller's point of view
  return rulesInForce(s).some((r) => r.rule.hasteForAbilities !== undefined && matches(s, { controller: r.controller, self: r.source, vars: {}, x: 0, castWith: [] }, { o: id }, r.rule.hasteForAbilities));
}

/**
 * 702.142a: how many times a creature may boast this turn. Rule boastTwice ("you" = during the rule's
 * controller's turns, for creatures they control: Birgi) raises it to two.
 */
function boastLimit(s: GameState, id: ObjectId, seat: Seat): number {
  const twice = rulesInForce(s).some((r) => r.rule.boastTwice === "you" && r.controller === seat && s.turn.activeSeat === seat && controllerOf(s, id) === seat);
  return twice ? 2 : 1;
}

/** Auto-pay may use a mana ability whose cost is {T}, or {T} plus mana from the pool (a Signet's "{1}, {T}"). */
// A life payment ({T}, Pay 1 life: Mana Confluence) is fine too, if the player has the life; such a source is used after the plain ones.
const autoPayable = (parts: CostPart[]) =>
  parts.some((p) => "tap" in p) && parts.every((p) => "tap" in p || ("mana" in p && !parseCost(p.mana).unsupported.length) || ("payLife" in p && typeof p.payLife === "number"));
const lifeIn = (parts: CostPart[]) => parts.reduce((n, p) => n + ("payLife" in p && typeof p.payLife === "number" ? p.payLife : 0), 0);

/** 602.5b: "Activate only if ..." holds now for this source. */
const conditionHolds = (s: GameState, seat: Seat, id: ObjectId, cond: Json | undefined) => cond === undefined || test(s, { controller: seat, self: id, vars: {}, x: 0, castWith: [] }, cond);

/**
 * What auto-pay may tap for the seat: untapped permanents with mana abilities whose only cost is {T}
 * (it never sacrifices a Treasure on its own). With `convoke`, untapped creatures can be tapped too.
 */
export function manaSources(s: GameState, seat: Seat, convoke = false, except: ObjectId[] = [], forObject?: ObjectId, improvise = false): ManaSource[] {
  const out: ManaSource[] = [];
  for (const id of s.zones.battlefield) {
    const o = obj(s, id);
    if (o.status.tapped || except.includes(id)) continue;
    const c = chars(s, id);
    if (c.controller !== seat) continue;
    const options = canTapForCost(s, id) && !activationForbidden(s, id, true)
      ? manaAbilitiesOf(c.abilities, c.subtypes, manaReader(s, id))
          .filter((m) => autoPayable(m.parts) && lifeIn(m.parts) <= s.seats[seat].life && conditionHolds(s, seat, id, m.if))
          // 106.6: restricted mana only for what it may pay for
          .filter((m) => !spendOf(m) || (forObject !== undefined && mayPayFor(s, { source: id, controller: seat, spend: freezeSpend(s, id, spendOf(m)!) }, forObject)))
          .flatMap((m) => {
            const cost = manaPart(m.parts);
            return m.options.filter((bundle) => bundle.length > 0).map((bundle) => ({ ability: m.index, bundle, ...(cost ? { cost } : {}), ...(m.effect || lifeIn(m.parts) ? { effect: true } : {}) }));
          })
      : [];
    const src: ManaSource = { object: id, options };
    if (convoke && c.types.includes("Creature")) src.convoke = c.colors.slice();
    // 702.126a: improvise: each artifact tapped pays for {1} (no colors). One with mana abilities taps for mana instead.
    else if (improvise && c.types.includes("Artifact")) src.convoke = [];
    if (options.length || src.convoke) out.push(src);
  }
  // engine 0.18.0 (605.1a): mana abilities that work from the hand (Elvish Spirit Guide). They cost the card, so
  // auto-pay uses them only after every other source (as abilities with an effect).
  for (const id of s.zones.hand[seat] ?? []) {
    if (except.includes(id)) continue;
    const c = chars(s, id);
    const ms = manaAbilitiesOf(c.abilities, c.subtypes, manaReader(s, id), "hand").filter((m) => m.parts.length > 0 && m.parts.every((p) => "exile" in p && (p.exile as { object?: string })?.object === "self") && !activationForbidden(s, id, true) && conditionHolds(s, seat, id, m.if));
    const options = ms.flatMap((m) => m.options.filter((b) => b.length > 0).map((bundle) => ({ ability: m.index, bundle, effect: true })));
    if (options.length) out.push({ object: id, options });
  }
  return out;
}

/** Mana abilities the seat can activate right now, one action per color it can choose. */
export function manaActions(s: GameState, seat: Seat): Action[] {
  const out: Action[] = [];
  for (const id of [...s.zones.battlefield, ...(s.zones.hand[seat] ?? [])]) {
    const c = chars(s, id);
    if (c.controller !== seat) continue;
    const zone = obj(s, id).zone;
    for (const m of manaAbilitiesOf(c.abilities, c.subtypes, manaReader(s, id), zone)) {
      if (!m.options.length || manaCostRefusal(s, id, m.parts, m.if)) continue;
      if (m.limit && s.turnMemory.activated.includes(manaLimitKey(s, id, m.index))) continue; // 602.5b (engine 0.22.0)
      if (m.instant && (s.casting || s.resolving)) continue; // 602.5d (engine 0.19.0)
      const colors = [...new Set(m.options.map((b) => b[0]).filter((c) => c !== undefined))];
      // 106.1b: a mixed combination ({R}{G}) is its own choice, named by the whole bundle
      if (m.options.some((b) => new Set(b).size > 1)) for (const mana of m.options) out.push({ kind: "activateMana", object: id, ability: m.index, mana });
      else if (m.options.length > 1) for (const color of colors) out.push({ kind: "activateMana", object: id, ability: m.index, color });
      else out.push({ kind: "activateMana", object: id, ability: m.index });
    }
  }
  return out;
}

/** engine 0.22.0: the turnMemory key of a mana ability that can be activated only once each turn. */
const manaLimitKey = (s: GameState, id: ObjectId, index: number) => `${obj(s, id).cardId}:mana:${index}`;

function manaCostRefusal(s: GameState, id: ObjectId, parts: CostPart[], cond?: Json): string | null {
  const o = obj(s, id);
  const seat = controllerOf(s, id);
  if (!conditionHolds(s, seat, id, cond)) return "its condition isn't met (602.5b)";
  const forbidden = activationForbidden(s, id, true);
  if (forbidden) return forbidden;
  for (const p of parts) {
    if ("tap" in p && (o.status.tapped || !canTapForCost(s, id))) return o.status.tapped ? "it's already tapped" : "it arrived this turn (no haste)";
    if ("untap" in p && !o.status.tapped) return "it isn't tapped";
    if ("untap" in p && !canTapForCost(s, id)) return "it arrived this turn (no haste; {Q} counts too, 302.6)";
    if ("mana" in p) {
      const c0 = parseCost(p.mana);
      if (c0.unsupported.length) return `not yet: costs with ${c0.unsupported.join(" ")}`;
      const c = spendsAnyColor(s, seat, id, true) ? anyColorCost(c0) : c0; // 609.4b (engine 0.18.0)
      // 601.2g: other mana abilities may be activated to pay it; auto-pay picks them (never this one)
      if (!payFromPool(s.seats[seat].pool, c) && !planAutoPay(s.seats[seat].pool, c, manaSources(s, seat, false, [id]))) return `you can't pay ${p.mana} for it`;
    }
    if ("sacrifice" in p && (p.sacrifice as any).object !== "self") {
      const spec = p.sacrifice as any;
      if (sacrificeCandidates(s, seat, id, spec).length < (typeof spec.count === "number" ? spec.count : spec.count === "any" ? 0 : 1)) return "nothing to sacrifice for it";
    }
    // 701.17b (engine 0.19.0): a mill cost needs that many cards in the library
    if ("mill" in p && (s.zones.library[seat]?.length ?? 0) < millCount(s, seat, id, p)) return "not enough cards in your library to mill";
    // 107.14 (engine 0.25.0): a player can pay {E} only with that many energy counters
    if ("energy" in p && energyOf(s, seat) < p.energy) return `you don't have ${p.energy} energy`;
    // 119.4: a player can pay life only up to their life total
    if ("payLife" in p && manaLifeCost(s, seat, id, p) > s.seats[seat].life) return `you can't pay ${manaLifeCost(s, seat, id, p)} life`;
    if ("payLife" in p && manaLifeCost(s, seat, id, p) > 0 && lifeLocked(s, seat, "lose")) return "you can't pay life now (119.8, 119.10)";
    // engine 0.22.0: "Remove three +1/+1 counters from this creature" in a mana ability's cost (Runaway Steam-Kin)
    if ("removeCounters" in p && (p.removeCounters as any).from === undefined) {
      const r = p.removeCounters as any;
      if ((o.counters[r.kind] ?? 0) < (typeof r.amount === "number" ? r.amount : 1)) return `not enough ${r.kind} counters`;
    }
  }
  return null;
}

/** 605.3a, 701.21a: what a mana ability's "Sacrifice a creature" can sacrifice: its controller's permanents that match. */
/** 702.166a (engine 0.25.0): "you may sacrifice an artifact, enchantment, or token" */
const BARGAIN_COST = { sacrifice: { select: { anyOf: [{ type: "artifact" }, { type: "enchantment" }, { kind: "token" }] } } } as CostPart & { sacrifice: { select: JsonObject } };

function sacrificeCandidates(s: GameState, seat: Seat, self: ObjectId, spec: any): ObjectId[] {
  const ctx: EvalCtx = { controller: seat, self, vars: {}, x: 0, castWith: [] };
  return s.zones.battlefield.filter((id) => controllerOf(s, id) === seat && !cantBeSacrificed(s, id) && (spec.select === undefined || matches(s, ctx, { o: id }, spec.select)));
}

/** engine 0.33.0: what a mana ability's "Discard a card" can discard: cards in hand (not the source) that match. */
function manaDiscardCandidates(s: GameState, seat: Seat, self: ObjectId, spec: any): ObjectId[] {
  const ctx: EvalCtx = { controller: seat, self, vars: {}, x: 0, castWith: [] };
  return (s.zones.hand[seat] ?? []).filter((id) => id !== self && (spec.select === undefined || matches(s, ctx, { o: id }, spec.select)));
}

/** engine 0.37.0: what a mana ability's "Exile a card from your graveyard" can exile (the selector's zone, else your graveyard). */
function manaExileCandidates(s: GameState, seat: Seat, self: ObjectId, spec: any): ObjectId[] {
  const ctx: EvalCtx = { controller: seat, self, vars: {}, x: 0, castWith: [] };
  const zone = spec.select?.zone ?? "graveyard";
  const pool = zone === "hand" ? s.zones.hand[seat] ?? [] : zone === "battlefield" ? s.zones.battlefield.filter((id) => controllerOf(s, id) === seat) : zone === "exile" ? [] : s.zones.graveyard[seat] ?? [];
  return pool.filter((id) => id !== self && matches(s, ctx, { o: id }, { ...(spec.select ?? {}), zone }));
}

/** 701.26a: what a mana ability's "Tap an untapped creature you control" can tap (Springleaf Drum). */
function manaTapCandidates(s: GameState, seat: Seat, self: ObjectId, parts: CostPart[]): ObjectId[] {
  const p = parts.find((q) => "tapUntapped" in q) as { tapUntapped: any } | undefined;
  if (!p) return [];
  const ctx: EvalCtx = { controller: seat, self, vars: {}, x: 0, castWith: [] };
  const tapsSelf = parts.some((q) => "tap" in q);
  return untappedFor(s, seat, ctx, p.tapUntapped.select).filter((id) => !tapsSelf || id !== self);
}

/** engine 0.19.0: how many cards a "Mill N" cost mills. */
function millCount(s: GameState, seat: Seat, self: ObjectId, p: CostPart): number {
  if (!("mill" in p)) return 0;
  return Math.max(0, numberOf(s, { controller: seat, self, vars: {}, x: 0, castWith: [] }, p.mill as Json));
}

/** engine 0.19.0: the cost parts every way of paying shares that need no choice: milling and putting counters on the source. */
function payFixedParts(s0: GameState, ev: GameEvent[], seat: Seat, self: ObjectId, parts: CostPart[], x = 0): GameState {
  let s = s0;
  for (const p of parts) {
    if ("mill" in p) {
      const n = Math.max(0, numberOf(s, { controller: seat, self, vars: {}, x, castWith: [] }, p.mill as Json));
      for (const id of topOfLibrary(s, seat, n)) [s] = moveObject(s, ev, id, "graveyard");
    }
    if ("discard" in p && (p.discard as any)?.all === true) {
      // engine 0.19.0: "Discard your hand" as a cost (Lion's Eye Diamond)
      for (const id of [...(s.zones.hand[seat] ?? [])]) {
        if (id === self) continue;
        [s] = discardObject(s, ev, seat, id);
      }
    }
    if ("energy" in p) s = payEnergy(s, ev, seat, p.energy); // 107.14 (engine 0.25.0)
    if ("putCounters" in p && maybeObj(s, self)) {
      const spec = p.putCounters as any;
      const n = spec.amount === undefined ? 1 : Math.max(0, numberOf(s, { controller: seat, self, vars: {}, x, castWith: [] }, spec.amount));
      s = putCounters(s, ev, { o: self }, spec.kind, n, seat);
    }
  }
  return s;
}

function manaLifeCost(s: GameState, seat: Seat, self: ObjectId, p: CostPart): number {
  if (!("payLife" in p)) return 0;
  return typeof p.payLife === "number" ? p.payLife : Math.max(0, numberOf(s, { controller: seat, self, vars: {}, x: 0, castWith: [] }, p.payLife as Json));
}

/** Activates a mana ability (605.3: it resolves at once, without the stack). A string is a refusal. */
export function activateManaAbility(
  s0: GameState,
  ev: GameEvent[],
  seat: Seat,
  id: ObjectId,
  ability: number,
  color?: ManaType,
  more: { mana?: ManaType[]; sacrifice?: ObjectId[]; triggerColor?: ManaType } = {},
): GameState | string {
  const o = maybeObj(s0, id);
  if (!o || (o.zone !== "battlefield" && o.zone !== "hand")) return "that isn't on the battlefield";
  if (o.zone === "hand" ? o.owner !== seat : controllerOf(s0, id) !== seat) return "you don't control that";
  const m = manaAbilitiesOf(chars(s0, id).abilities, chars(s0, id).subtypes, manaReader(s0, id), o.zone).find((x) => x.index === ability);
  if (!m) return "no such mana ability";
  if (!m.options.length) return "it has no color of mana to make (903.4f: no commander, or no color chosen)";
  const why = manaCostRefusal(s0, id, m.parts, m.if);
  if (why) return why;
  // 602.5b (engine 0.22.0): "Activate only once each turn"
  if (m.limit && s0.turnMemory.activated.includes(manaLimitKey(s0, id, m.index))) return "only once each turn";
  // 602.5d (engine 0.19.0): "Activate only as an instant": only when its controller could cast an instant, so not
  // while a spell is being cast or an ability activated (601.2g) and not in the middle of resolving something
  if (m.instant && (s0.casting || s0.resolving || s0.pendingDecision?.kind !== "priority" || s0.pendingDecision.seat !== seat)) return "only as an instant (when you have priority)";
  let bundle = m.options[0];
  const key = (b: ManaType[]) => [...b].sort().join("");
  const mixed = m.options.some((b) => new Set(b).size > 1);
  const named = () => m.options.map((b) => b.map((x) => `{${x}}`).join("")).join(", ");
  if (more.mana) {
    // 106.1b: one exact combination ({R}{G} from Fire-Lit Thicket)
    const pick = m.options.find((b) => key(b) === key(more.mana!));
    if (!pick) return `it can add ${named()}`;
    bundle = pick;
  } else if (m.options.length > 1) {
    // engine 0.19.0: a color it would add none of (Nykthos with no devotion to it) is a legal choice that adds nothing
    const pick = m.options.find((b) => b[0] === color && (!mixed || new Set(b).size === 1)) ?? (color ? m.options.find((b) => b.length === 0) : undefined);
    if (!pick) return mixed ? `choose the mana: ${named()}` : `choose a color: ${[...new Set(m.options.map((b) => b[0]))].join(", ")}`;
    bundle = pick;
  } else if (color && bundle.length && !bundle.includes(color)) {
    // engine 0.16.0: a color it can't make is refused (Reflecting Pool with only an Island: not {R})
    return `it can add ${named()}`;
  }
  // 605.3a, 601.2h: "Sacrifice a creature" in a mana ability's cost: the player picks what to sacrifice.
  // 701.26a: "Tap an untapped creature you control" is chosen the same way (the answer's objects are tapped).
  // engine 0.33.0: "Discard a card" (Skirge Familiar) is chosen the same way; the answer's cards are discarded.
  // engine 0.37.0: "Exile a card from your graveyard" (Molt Tender) is chosen the same way; the answer's cards are exiled.
  const sacParts = m.parts.filter((p) => ("sacrifice" in p && (p.sacrifice as any).object !== "self") || "tapUntapped" in p || ("discard" in p && (p.discard as any)?.all !== true) || ("exile" in p && (p.exile as any)?.object !== "self" && (p.exile as any)?.select !== undefined));
  const tapping = sacParts.length > 0 && "tapUntapped" in sacParts[0];
  const discarding = sacParts.length > 0 && "discard" in sacParts[0];
  const exiling = sacParts.length > 0 && "exile" in sacParts[0];
  let sacrificed: ObjectId[] = [];
  let tapped: ObjectId[] = [];
  let discarded: ObjectId[] = [];
  let exiled: ObjectId[] = [];
  if (sacParts.length) {
    const spec = tapping ? (sacParts[0] as any).tapUntapped : discarding ? (sacParts[0] as any).discard : exiling ? (sacParts[0] as any).exile : (sacParts[0] as any).sacrifice;
    const n = typeof spec.count === "number" ? spec.count : 1;
    const candidates = tapping ? manaTapCandidates(s0, seat, id, m.parts) : discarding ? manaDiscardCandidates(s0, seat, id, spec) : exiling ? manaExileCandidates(s0, seat, id, spec) : sacrificeCandidates(s0, seat, id, spec);
    if ((tapping || discarding || exiling) && candidates.length < n) {
      // 601.2h, 734: the activation began and its cost can't be paid, so it is undone (nothing was tapped)
      ev.push({ type: "castRolledBack", seat, reason: discarding ? `not enough cards to discard (${n} needed)` : exiling ? `not enough cards to exile (${n} needed)` : `nothing untapped to tap for it (${n} needed)` });
      return s0;
    }
    const verb = tapping ? "untapped to tap" : discarding ? "to discard" : exiling ? "to exile" : "to sacrifice";
    if (!more.sacrifice) {
      const [s1, did] = nextDecisionId(s0);
      const decision: Decision = { id: did, seat, kind: "chooseObjects", purpose: tapping || discarding || exiling ? "cost" : "sacrifice", prompt: `Choose ${n} ${verb}`, options: [], candidates, min: n, max: n, default: { objects: candidates.slice(0, n) }, hiddenFromOthers: discarding };
      return { ...s1, pendingDecision: decision, manaPaying: { seat, object: id, ability, ...(color ? { color } : {}), mana: bundle, resume: s0.pendingDecision } };
    }
    if (more.sacrifice.length !== n || new Set(more.sacrifice).size !== n || !more.sacrifice.every((x) => candidates.includes(x))) return `choose ${n} ${verb}`;
    if (tapping) tapped = more.sacrifice;
    else if (discarding) discarded = more.sacrifice;
    else if (exiling) exiled = more.sacrifice;
    else sacrificed = more.sacrifice;
  }
  // 605.4a (engine 0.28.0): a triggered mana ability this sets off that adds "one mana of any color" (Fertile
  // Ground) resolves right after it, and its controller (the one tapping) picks the color first. Auto-pay doesn't ask.
  if (more.triggerColor === undefined && m.parts.some((p) => "tap" in p) && o.zone === "battlefield" && tapForManaTriggers(s0, id, bundle).some((t) => t.controller === seat && JSON.stringify(t.effect).includes('"anyColor"'))) {
    const [s1, did] = nextDecisionId(s0);
    const decision: Decision = { id: did, seat, kind: "chooseColor", prompt: "Choose a color for the additional mana", options: [], default: { color: "W" }, hiddenFromOthers: false };
    return { ...s1, pendingDecision: decision, manaPaying: { seat, object: id, ability, ...(color ? { color } : {}), mana: bundle, resume: s0.pendingDecision, ...(more.sacrifice ? { sacrifice: more.sacrifice } : {}), triggerColor: true } };
  }
  if (more.triggerColor !== undefined && !["W", "U", "B", "R", "G"].includes(more.triggerColor)) return "choose one of W, U, B, R, G";
  let s = s0;
  for (const x of tapped) s = setTapped(s, ev, x, true);
  for (const x of discarded) [s] = discardObject(s, ev, seat, x);
  for (const x of exiled) [s] = moveObject(s, ev, x, "exile");
  for (const p of m.parts) {
    if ("tap" in p) s = setTapped(s, ev, id, true);
    if ("untap" in p) s = setTapped(s, ev, id, false);
    if ("exert" in p) s = exertObject(s, ev, seat, id); // 701.43a (engine 0.23.0): "Exert this permanent"
  }
  s = payFixedParts(s, ev, seat, id, m.parts);
  // engine 0.22.0: counters removed from the source as the cost (122.1)
  for (const p of m.parts) {
    if (!("removeCounters" in p)) continue;
    const r = p.removeCounters as any;
    const now = obj(s, id);
    const n = typeof r.amount === "number" ? r.amount : 1;
    const left = (now.counters[r.kind] ?? 0) - n;
    const counters = { ...now.counters };
    if (left > 0) counters[r.kind] = left;
    else delete counters[r.kind];
    s = setObj(s, { ...now, counters });
    ev.push({ type: "counters", object: id, kind: r.kind, amount: -n, total: Math.max(0, left) });
  }
  if (m.limit) s = { ...s, turnMemory: { ...s.turnMemory, activated: [...s.turnMemory.activated, manaLimitKey(s, id, m.index)] } };
  // Its own mana cost comes out of the pool (a Signet's {1}); generic is paid with {C} first, then WUBRG.
  const own = manaPart(m.parts);
  let paid: GameState["seats"][number]["pool"] | undefined;
  if (own) {
    // Not enough in the pool: tap other sources for it first (601.2g, as auto-pay would).
    if (!payFromPool(s.seats[seat].pool, parseCost(own))) s = tapPlan(s, ev, seat, planAutoPay(s.seats[seat].pool, parseCost(own), manaSources(s, seat, false, [id]))!);
    const pool = s.seats[seat].pool;
    const left = payFromPool(pool, parseCost(own))!;
    paid = { ...pool };
    for (const k of Object.keys(pool) as ManaType[]) paid[k] = pool[k] - left[k];
  }
  s = tapPlan(s, ev, seat, [{ object: id, ability, bundle, ...(paid ? { paid } : {}) }], more.triggerColor); // adds the mana and runs the rest
  // 605.3a: the permanents its cost sacrifices (after its mana is added, so one that sacrifices itself still adds it)
  for (const x of sacrificed) if (maybeObj(s, x)) [s] = sacrificeObject(s, ev, x);
  // tapPlan taps too, which is harmless when {T} was already paid; a sacrifice-only ability untaps nothing
  if (m.parts.some((p) => "sacrifice" in p && (p.sacrifice as any).object === "self")) [s] = sacrificeObject(s, ev, id);
  return s;
}

/** 903.8: how many times this commander card has been cast from the command zone so far. */
export const commanderTax = (s: GameState, card: number): number => s.gameMemory.commanderCasts[card] ?? 0;

// ---------------------------------------------------------------- what can be cast and activated

/** Alternative costs from a keyword, cast from the hand (702.74a evoke, 702.185a warp, 702.109a dash, 702.152a blitz). */
/** 702.37c: a card with morph may be cast face down for {3}. */
export const MORPH_CAST_COST = "{3}";

export const ALT_KEYWORDS = ["evoke", "warp", "dash", "blitz", "impending", "bestow", "freerunning", "sneak"] as const; // bestow: engine 0.30.0; freerunning: 0.35.0

/**
 * 702.173a (engine 0.35.0): freerunning may be paid only if this player dealt combat damage to a player this turn
 * with an Assassin or a commander they controlled.
 */
function freerunningOk(s: GameState, seat: Seat): boolean {
  return Object.entries(s.turnMemory.combatDamaged ?? {}).some(([k, seats]) => {
    const id = Number(k);
    const c = seats.length ? charsOf(s, id) : null;
    if (!c || c.controller !== seat) return false;
    const o = maybeObj(s, id) ?? pmapGet(s.lastKnown, id);
    return c.subtypes.includes("Assassin") || !!o?.isCommander;
  });
}

/** The ways a card can be cast now (601.3), as actions. Payment isn't checked: an unpayable cast rolls back. */
export function castActions(s: GameState, seat: Seat): Action[] {
  const out: Action[] = [];
  const tryCast = (id: ObjectId, face: number, via?: string) => {
    if (!castRefusal(s, seat, id, face, via)) out.push({ kind: "cast", object: id, face, ...(via ? { via } : {}) });
  };
  for (const id of s.zones.hand[seat] ?? []) {
    const o = obj(s, id);
    for (const face of castableFaces(o.def)) {
      tryCast(id, face);
      if (faceKeyword(o, face, "overload")) tryCast(id, face, "overload");
      for (const k of ALT_KEYWORDS) if (faceKeyword(o, face, k)) tryCast(id, face, k);
      for (const c of costAbilities(o, face)) if (c.alternative !== undefined && typeof c.name === "string") tryCast(id, face, c.name);
    }
    // 702.37c (engine 0.23.0): cast face down for {3}
    if (faceKeyword(o, 0, "morph") || faceKeyword(o, 0, "disguise")) tryCast(id, 0, "morph");
    // 702.102a (engine 0.29.0): fuse: both halves of a split card from your hand
    if (canFuse(o)) tryCast(id, 0, "fuse");
  }
  for (const id of s.zones.graveyard[seat] ?? []) {
    const o = obj(s, id);
    for (const face of castableFaces(o.def)) if (faceKeyword(o, face, "flashback") || grantedFlashback(s, id)) tryCast(id, face, "flashback");
    for (const face of castableFaces(o.def)) if (faceKeyword(o, face, "escape") || grantedEscape(s, id) !== null) tryCast(id, face, "escape");
    // 702.180a (engine 0.29.0): harmonize: cast from your graveyard for its harmonize cost
    for (const face of castableFaces(o.def)) if (faceKeyword(o, face, "harmonize")) tryCast(id, face, "harmonize");
    // 702.146a (engine 0.35.0): disturb: cast this card transformed from your graveyard for its disturb cost
    if (o.def.layout === "transform" && faceKeyword(o, 0, "disturb")) tryCast(id, 1, "disturb");
    // 702.187b (engine 0.26.0): mayhem: a card you discarded this turn, cast from your graveyard for its mayhem cost
    if ((s.turnMemory.discarded ?? []).includes(id)) for (const face of castableFaces(o.def)) if (faceKeyword(o, face, "mayhem")) tryCast(id, face, "mayhem");
    // 702.81a (engine 0.26.0): retrace: cast from your graveyard, discarding a land card as an additional cost
    if (hasRetrace(s, id)) for (const face of castableFaces(o.def)) tryCast(id, face, "retrace");
    // 702.127a (engine 0.25.0): an aftermath half may be cast from your graveyard
    for (const face of castableFaces(o.def)) if (faceKeyword(o, face, "aftermath")) tryCast(id, face);
  }
  for (const id of s.zones.exile) {
    const o = obj(s, id);
    if (o.onAdventure && o.owner === seat) tryCast(id, 0);
    // 702.143a (engine 0.23.0): a foretold card, after the turn it was foretold, for its foretell cost
    if (castableForetold(s, seat, id)) for (const face of castableFaces(o.def)) if (faceKeyword(o, face, "foretell")) tryCast(id, face, "foretell");
  }
  // 601.3b: permissions to cast from other zones (Lurrus, Bonehoard Dracosaur), or without paying (Omniscience, 118.9).
  for (const id of permittedCandidates(s, seat)) {
    const o = obj(s, id);
    if (o.zone !== "hand" && !(o.zone === "exile" && o.onAdventure)) for (const face of castableFaces(o.def)) tryCast(id, face);
    if (permissionFor(s, seat, id, "spell", true)) for (const face of castableFaces(o.def)) tryCast(id, face, "free");
    // 118.9 (engine 0.22.0): "pay life equal to its mana value rather than pay its mana cost" (Bolas's Citadel)
    if (permissionFor(s, seat, id, "spell", false, "payLife")) for (const face of castableFaces(o.def)) tryCast(id, face, "lifeInstead");
  }
  // 903.8: a player may cast a commander they own from the command zone.
  for (const id of s.zones.command) {
    const o = obj(s, id);
    if (o.isCommander && o.owner === seat) for (const face of castableFaces(o.def)) tryCast(id, face);
  }
  return out;
}

/** 700.13 (engine 0.25.0): is this target an opponent, a permanent, spell or ability an opponent controls, or a card in an opponent's graveyard? */
function isCrimeTarget(s: GameState, seat: Seat, r: Ref): boolean {
  if ("p" in r) return r.p !== seat;
  const t = maybeObj(s, r.o);
  if (!t) return false;
  if (t.zone === "graveyard") return t.owner !== seat;
  if (t.zone === "battlefield" || t.zone === "stack") return chars(s, r.o).controller !== seat;
  return false;
}

/** 702.138a: how many other graveyard cards a printed escape cost exiles (null: no printed escape). */
function escapeExileCount(o: GameObject, face: number): number | null {
  const k = faceKeyword(o, face, "escape");
  if (!k) return null;
  const part = costParts(k.cost as Json).find((p) => "exile" in p) as { exile: JsonObject } | undefined;
  return typeof part?.exile.count === "number" ? part.exile.count : part ? 1 : 0;
}

export function castRefusal(s: GameState, seat: Seat, id: ObjectId, face?: number, via?: string): string | null {
  const o = maybeObj(s, id);
  if (!o) return "no such card";
  // 702.146a (engine 0.35.0): disturb casts the card transformed, back face up (712.8a)
  if (via === "disturb") {
    if (o.def.layout !== "transform" || !faceKeyword(o, 0, "disturb")) return "that card has no disturb";
    if (o.zone !== "graveyard" || o.owner !== seat) return "disturb casts a card from your graveyard";
    if (face !== undefined && face !== 1) return "disturb casts the card transformed";
    return castRefusalRest(s, seat, id, 1, via);
  }
  return castRefusalRest(s, seat, id, face, via);
}

function castRefusalRest(s: GameState, seat: Seat, id: ObjectId, face?: number, via?: string): string | null {
  const o = obj(s, id);
  const faces = via === "disturb" ? [1] : castableFaces(o.def);
  if (faces.length === 0) return "that card can't be cast";
  if (face !== undefined && !faces.includes(face)) return "that face can't be cast";
  // 702.102a (engine 0.29.0): a fused split spell is both halves at once (cast as face 0)
  if (via === "fuse") {
    if (!canFuse(o)) return "that card has no fuse";
    if (o.zone !== "hand" || o.owner !== seat) return "a fused split spell is cast from your hand (702.102a)";
  } else if (face === undefined && faces.length > 1) return "choose which face to cast";
  const fi = face ?? faces[0];
  const namedAlt = !!via && costAbilities(o, fi).some((c) => c.name === via && c.alternative !== undefined);
  // 613.11 rule changes: "can't cast spells" (Silence).
  if (rulesInForce(s).some((r) => r.rule.cantCastSpells !== undefined && ruleCovers(r.rule.cantCastSpells, r.controller, seat))) return "you can't cast spells now";
  // 702.61a: no other spell while a spell with split second is on the stack
  if (splitSecondOnStack(s)) return "a spell with split second is on the stack (702.61a)";
  // 702.127a (engine 0.25.0): an aftermath half can't be cast from any zone other than a graveyard
  if (faceKeyword(o, fi, "aftermath") && o.zone !== "graveyard") return "that half is cast only from a graveyard (aftermath, 702.127a)";
  // Where it can be cast from (601.3).
  if (via === "morph") {
    // 702.37c (engine 0.23.0): "You may cast this card as a 2/2 face-down creature with no text, no name, no
    // subtypes, and no mana cost by paying {3} rather than paying its mana cost." From your hand only here.
    if (o.zone !== "hand" || o.owner !== seat) return "a card is cast face down from your hand";
    if (!faceKeyword(o, 0, "morph") && !faceKeyword(o, 0, "disguise")) return "that card has no morph or disguise";
  } else if (via === "disturb") {
    // 702.146a (engine 0.35.0): checked in castRefusal (from your graveyard, transformed)
  } else if (via === "foretell") {
    // 702.143a (engine 0.23.0): cast a card you foretold, after the turn you foretold it, for its foretell cost
    if (!castableForetold(s, seat, id)) return "foretell casts a card you foretold in an earlier turn from exile";
    if (!faceKeyword(o, fi, "foretell")) return "that face has no foretell cost";
  } else if (via === "flashback" || via === "escape") {
    // 702.34a flashback, 702.138a escape (engine 0.15.0): cast from your graveyard for that cost
    if (o.zone !== "graveyard" || o.owner !== seat) return `${via} casts a card from your graveyard`;
    if (!faceKeyword(o, fi, via) && !(via === "flashback" && grantedFlashback(s, id)) && !(via === "escape" && grantedEscape(s, id) !== null)) return `that card has no ${via}`;
    // 601.2h (engine 0.25.0): escape's "exile N other cards from your graveyard" needs that many other cards there
    if (via === "escape") {
      const need = escapeExileCount(o, fi) ?? grantedEscape(s, id) ?? 0;
      if ((s.zones.graveyard[seat]?.length ?? 0) - 1 < need) return `escape needs ${need} other cards in your graveyard to exile`;
    }
  } else if (via === "harmonize") {
    // 702.180a (engine 0.29.0): "You may cast this card from your graveyard by paying [cost] rather than its mana cost"
    if (o.zone !== "graveyard" || o.owner !== seat) return "harmonize casts a card from your graveyard";
    if (!faceKeyword(o, fi, "harmonize")) return "that card has no harmonize";
  } else if (via === "mayhem") {
    // 702.187b (engine 0.26.0): "As long as you discarded this card this turn, you may cast it from your graveyard by paying [cost]"
    if (o.zone !== "graveyard" || o.owner !== seat) return "mayhem casts a card from your graveyard";
    if (!faceKeyword(o, fi, "mayhem")) return "that card has no mayhem";
    if (!(s.turnMemory.discarded ?? []).includes(id)) return "mayhem needs that card to have been discarded this turn";
  } else if (via === "retrace") {
    // 702.81a (engine 0.26.0): from your graveyard, for its mana cost plus discarding a land card
    if (o.zone !== "graveyard" || o.owner !== seat) return "retrace casts a card from your graveyard";
    if (!hasRetrace(s, id)) return "that card has no retrace";
  } else if (via === "lifeInstead") {
    // 118.9b (engine 0.22.0): only a permission that says so lets a spell be cast for life (Bolas's Citadel)
    if (!permissionFor(s, seat, id, "spell", false, "payLife")) return "nothing lets you pay life rather than that card's mana cost";
  } else if (via === "free" && !namedAlt) {
    // 118.9: "without paying its mana cost", allowed by a permission for this card where it is (Omniscience)
    if (!permissionFor(s, seat, id, "spell", true)) return "nothing lets you cast that without paying its mana cost";
  } else if (o.zone === "exile" && o.onAdventure && o.owner === seat) {
    if (fi !== 0) return "a card on an adventure is cast as its other face (715.4)";
  } else if (o.zone === "command" && o.isCommander) {
    if (o.owner !== seat) return "only a commander's owner can cast it from the command zone (903.8)";
    if (via) return "a commander is cast from the command zone for its mana cost plus the tax";
  } else if (o.zone === "graveyard" && o.owner === seat && !via && faceKeyword(o, fi, "aftermath")) {
    // 702.127a (engine 0.25.0): "You may cast this half of this split card from your graveyard"
  } else if (o.zone !== "hand" && permissionFor(s, seat, id, "spell")) {
    // allowed by a permission (601.3b); its limit is recorded when the cast begins
  } else if (o.zone === "exile") return "that card can't be cast from exile";
  else if (o.zone === "library") return "nothing lets you cast that from your library";
  else if (o.zone === "command") return "only a commander's owner can cast it from the command zone (903.8)";
  else if (o.zone !== "hand" || o.owner !== seat) return "that card isn't in your hand";
  if (via === "overload" && !faceKeyword(o, fi, "overload")) return "that card has no overload";
  // 702.74a evoke, 702.185a warp (from your hand only): alternative costs from a keyword
  // engine 0.21.0: 702.109a dash, 702.152a blitz (from your hand, like warp)
  if (via && (ALT_KEYWORDS as readonly string[]).includes(via) && !faceKeyword(o, fi, via)) return `that card has no ${via}`;
  if ((via === "warp" || via === "dash" || via === "blitz") && o.zone !== "hand") return `${via} casts a card from your hand`;
  if (via === "sneak" && (o.zone !== "hand" || s.turn.activeSeat !== seat || s.turn.step !== "declareBlockers")) return "sneak casts a card from your hand during your declare blockers step (702.190a)";
  if (via === "freerunning" && !freerunningOk(s, seat)) return "freerunning needs combat damage to a player this turn from your Assassin or commander (702.173a)";
  if (via && via !== "flashback" && via !== "escape" && via !== "retrace" && via !== "mayhem" && via !== "harmonize" && via !== "disturb" && via !== "fuse" && via !== "overload" && via !== "lifeInstead" && via !== "foretell" && via !== "morph" && !(ALT_KEYWORDS as readonly string[]).includes(via) && !(via === "free" && !namedAlt)) {
    const alt = costAbilities(o, fi).find((c) => c.name === via && c.alternative !== undefined);
    if (!alt) return `that card has no alternative cost "${via}"`;
    if (alt.if !== undefined && !test(s, { controller: seat, self: id, vars: {}, x: 0, castWith: [via] }, alt.if as Json)) return `you can't use "${via}" now`;
  }
  // 708.4 (engine 0.23.0): a face-down spell is a 2/2 creature spell with no name, text or mana cost
  const f = via === "morph" ? FACE_DOWN : o.def.faces[fi];
  if (!via && f.manaCost === null) return "a card with no mana cost can't be cast without another way to pay";
  const cost = parseCost(f.manaCost);
  if (cost.unsupported.length) return `not yet: costs with ${cost.unsupported.join(" ")}`;
  // 702.8a, 601.3e: "as though it had flash" (Vedalken Orrery, Borne Upon a Wind)
  const flashKw = via !== "morph" ? faceKeyword(o, fi, "flash") : undefined;
  const flashIf = flashKw?.ifTargets as Json | undefined;
  // 702.190a (engine 0.35.0): sneak: "any time you could cast an instant during your declare blockers step"
  const instant = f.types.includes("Instant") || (!!flashKw && flashIf === undefined) || hasFlashPermission(s, seat, id) || via === "sneak";
  // 307.1, 702.8a: sorcery timing unless it's an instant or has flash.
  // 601.3b, 601.3d (engine 0.27.0): "as though it had flash if it targets a commander": it may begin at instant
  // timing, and then only targets that make the condition true are offered
  if (!instant && !sorceryTime(s, seat) && flashIf === undefined) return "that can only be cast in your main phase with an empty stack";
  // 601.3 (engine 0.33.0): "Cast this spell only ..." (castOnlyIf on the face's spell ability)
  const onlyIf = (o.def.script?.faces[fi]?.abilities ?? []).find((a) => a.kind === "spell" && (a as { castOnlyIf?: Json }).castOnlyIf !== undefined) as { castOnlyIf?: Json } | undefined;
  if (onlyIf && !conditionHolds(s, seat, id, onlyIf.castOnlyIf)) return "its casting condition isn't met (601.3)";
  // 702.170d (engine 0.29.0): a plotted card is cast only as a sorcery
  if (instant && via === "free" && o.zone === "exile" && !sorceryTime(s, seat) && findPermission(s, seat, id, "spell", true)?.p.asSorcery) return "a plotted card is cast only as a sorcery (702.170d)";
  // engine 0.15.0, 101.2: "Each opponent can cast spells only any time they could cast a sorcery" (Teferi, Time Raveler)
  if (instant && !sorceryTime(s, seat) && rulesInForce(s).some((r) => r.rule.sorceryTimingOnly !== undefined && ruleCovers(r.rule.sorceryTimingOnly, r.controller, seat)))
    return "you can cast spells only any time you could cast a sorcery now";
  // engine 0.15.0: "Your opponents can't cast spells with even mana values" (Void Winnower): cantCast { players, select }
  for (const r of rulesInForce(s)) {
    const cc = r.rule.cantCast as { players?: unknown; select?: Json } | undefined;
    if (!cc || !ruleCovers(cc.players, r.controller, seat)) continue;
    if (matches(s, { controller: r.controller, self: r.source, vars: {}, x: 0, castWith: [] }, { o: id }, cc.select)) return "a rule says you can't cast that spell";
  }
  // engine 0.20.0, 101.2: "Each player can't cast more than one noncreature spell each turn" (Deafening Silence):
  // maxSpells { players, count, types?, notTypes? } counts this turn's spells of those types (as they were cast)
  for (const r of rulesInForce(s)) {
    const m = r.rule.maxSpells as { players?: unknown; count?: number; types?: string[]; notTypes?: string[] } | undefined;
    if (!m || !ruleCovers(m.players, r.controller, seat)) continue;
    const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
    const fits = (types: string[]) => (!m.types || m.types.some((t) => types.includes(cap(t)))) && !(m.notTypes ?? []).some((t) => types.includes(cap(t)));
    if (!fits(f.types)) continue;
    const before = (s.turnMemory.casts ?? []).filter((c) => c.seat === seat && fits(c.types)).length;
    if (before >= (m.count ?? 1)) return `a rule says you can't cast more than ${m.count ?? 1} of those spells each turn`;
  }
  // 205.4d, 101.2 (engine 0.15.0): a legendary sorcery needs a legendary creature or planeswalker you control
  if (f.types.includes("Sorcery") && (f.supertypes ?? []).includes("Legendary") && !s.zones.battlefield.some((b) => { const c = chars(s, b); return c.controller === seat && c.supertypes.includes("Legendary") && (c.types.includes("Creature") || c.types.includes("Planeswalker")); }))
    return "you may cast a legendary sorcery only if you control a legendary creature or planeswalker (205.4d)";
  return null;
}

/** Activated abilities the seat could start activating, as actions (602.1). */
export function activateActions(s: GameState, seat: Seat): Action[] {
  const out: Action[] = [];
  // engine 0.33.0: abilities that work in the command zone (Derevi's "{2}: put Derevi onto the battlefield from the command zone")
  const command = s.zones.command.filter((id) => maybeObj(s, id)?.owner === seat && maybeObj(s, id)?.def.layout !== "emblem");
  const ids = [...s.zones.battlefield, ...(s.zones.hand[seat] ?? []), ...(s.zones.graveyard[seat] ?? []), ...command];
  for (const id of ids) {
    activatedAbilitiesOf(chars(s, id).abilities).forEach((_, ability) => {
      if (!activateRefusal(s, seat, id, ability)) out.push({ kind: "activate", object: id, ability });
    });
  }
  return out;
}

/** engine 0.28.0 (602.5d): "During your turn, you may activate equip abilities any time you could cast an instant" (Forge Anew). */
/**
 * engine 0.37.0 (606.3): how many rules in force name this permanent under a loyalty key: `extraLoyalty` (one more
 * loyalty activation each turn per rule: Oath of Teferi, The Chain Veil) or `loyaltyInstant` (its loyalty abilities
 * any time you could cast an instant: Teferi, Master of Time; The Wandering Emperor).
 */
function loyaltyRule(s: GameState, id: ObjectId, key: "extraLoyalty" | "loyaltyInstant"): number {
  return rulesInForce(s).filter((r) => r.rule[key] !== undefined && ruleObjects(s, r, r.rule[key] as Json).includes(id)).length;
}

function equipAnyTime(s: GameState, seat: Seat): boolean {
  return s.turn.activeSeat === seat && rulesInForce(s).some((r) => r.rule.equipInstant === true && r.controller === seat);
}

/**
 * engine 0.28.0 (118.9): "You may pay {0} rather than pay the equip cost of the first equip ability you activate during
 * each of your turns" (Forge Anew): the mana part of that equip cost is {0}. Every equip activation is noted (`equip:<seat>`).
 */
function freeEquip(s: GameState, c: CastInProgress, o: GameObject): boolean {
  if (!o.ability || stackActivatable(o)?.from !== "equip" || s.turn.activeSeat !== c.seat) return false;
  if (s.turnMemory.activated.includes(`equip:${c.seat}`)) return false;
  return rulesInForce(s).some((r) => r.rule.freeFirstEquip === true && r.controller === c.seat);
}

export function activateRefusal(s: GameState, seat: Seat, id: ObjectId, ability: number): string | null {
  const o = maybeObj(s, id);
  if (!o) return "no such object";
  const a = activatedAbilitiesOf(chars(s, id).abilities)[ability];
  if (!a) return "no such ability";
  if (a.zone !== o.zone) return a.zone === "hand" ? "that ability works from your hand" : `that ability works on the ${a.zone}`;
  if (controllerOf(s, id) !== seat) return "you don't control that";
  const forbidden = activationForbidden(s, id, false);
  if (forbidden) return forbidden;
  if (a.sorcery && !sorceryTime(s, seat) && !(a.from === "equip" && equipAnyTime(s, seat)) && !(a.kind === "loyalty" && loyaltyRule(s, id, "loyaltyInstant") > 0)) return "that can only be activated in your main phase with an empty stack";
  if (a.kind === "loyalty") {
    // engine 0.37.0 (606.3): "activate the loyalty abilities of planeswalkers you control twice each turn" (extraLoyalty)
    if (s.turnMemory.loyaltyUsed.filter((x) => x === id).length >= 1 + loyaltyRule(s, id, "extraLoyalty")) return "this planeswalker already used a loyalty ability this turn (606.3)";
    if ((a.loyalty ?? 0) < 0 && (o.counters.loyalty ?? 0) < -(a.loyalty ?? 0)) return "not enough loyalty";
  }
  if (a.oncePerTurn && s.turnMemory.activated.includes(`${o.cardId}:${a.face}:${a.index}`)) return "only once each turn";
  // 702.177a (engine 0.35.0): an exhaust ability works once per object
  if (a.exhaust && o.marks?.includes(`exhausted:${a.face}:${a.index}`)) return "each exhaust ability can be activated only once (702.177a)";
  if (a.boast) {
    // 702.142a: only if this creature attacked this turn, and only once each turn (twice under a boastTwice rule)
    if (!attackedThisTurn(s, id)) return "boast only if this creature attacked this turn (702.142a)";
    const key = `${o.cardId}:${a.face}:${a.index}`;
    const used = s.turnMemory.activated.filter((k) => k === key).length;
    if (used >= boastLimit(s, id, seat)) return used === 1 ? "this creature already boasted this turn" : "no more boasts this turn";
  }
  if (!conditionHolds(s, seat, id, a.if)) return "its condition isn't met (602.5b)";
  if (a.levelUp !== undefined && (o.classLevel ?? 1) !== a.levelUp - 1) return `only while this Class is level ${a.levelUp - 1} (717.2a)`;
  for (const p of a.parts) {
    if ("tap" in p && (o.status.tapped || !canTapForCost(s, id))) return o.status.tapped ? "it's already tapped" : "it arrived this turn (no haste)";
    if ("untap" in p && !o.status.tapped) return "it isn't tapped";
    if ("untap" in p && !canTapForCost(s, id)) return "it arrived this turn (no haste; {Q} counts too, 302.6)";
    if ("removeCounters" in p && (p.removeCounters as any).from === undefined) {
      const r = p.removeCounters as any;
      if ((o.counters[r.kind] ?? 0) < (typeof r.amount === "number" ? r.amount : 1)) return `not enough ${r.kind} counters`;
    }
    // 701.17b (engine 0.19.0)
    if ("mill" in p && (s.zones.library[seat]?.length ?? 0) < millCount(s, seat, id, p)) return "not enough cards in your library to mill";
    // 107.14 (engine 0.25.0): {E} needs that many energy counters
    if ("energy" in p && energyOf(s, seat) < p.energy) return `you don't have ${p.energy} energy`;
    if ("returnToHand" in p && (p.returnToHand as any).object === "self" && o.zone !== "battlefield") return "it isn't on the battlefield";
    // engine 0.33.0 (601.2h): "return an unblocked attacker you control to hand" (ninjutsu) needs one to return
    if ("returnToHand" in p && (p.returnToHand as any).select !== undefined) {
      const spec = p.returnToHand as any;
      const ctx: EvalCtx = { controller: seat, self: id, vars: {}, x: 0, castWith: [] };
      const need = typeof spec.count === "number" ? spec.count : 1;
      if (s.zones.battlefield.filter((x) => controllerOf(s, x) === seat && matches(s, ctx, { o: x }, spec.select)).length < need) return "there's nothing to return to hand for its cost";
    }
    if ("tapCreatures" in p) {
      const need = Number((p.tapCreatures as any).power ?? 0);
      const total = crewCandidates(s, seat, id).reduce((n, c) => n + crewPower(s, c), 0);
      if (total < need) return `crew needs untapped creatures with total power ${need}`;
    }
  }
  return null;
}

/** 701.26a: the untapped permanents this player controls that fit a "tap an untapped ..." cost. */
const untappedFor = (s: GameState, seat: Seat, ctx: EvalCtx, select: Json) =>
  s.zones.battlefield.filter((id) => chars(s, id).controller === seat && !obj(s, id).status.tapped && matches(s, ctx, { o: id }, select));

/** 602.2 (engine 0.22.0): the tapped permanents this player controls that fit an "untap a tapped ..." cost. */
const tappedFor = (s: GameState, seat: Seat, ctx: EvalCtx, select: Json, self: ObjectId) =>
  s.zones.battlefield.filter((id) => id !== self && chars(s, id).controller === seat && obj(s, id).status.tapped && matches(s, ctx, { o: id }, select));

const crewCandidates = (s: GameState, seat: Seat, self: ObjectId) =>
  s.zones.battlefield.filter((id) => id !== self && chars(s, id).controller === seat && !obj(s, id).status.tapped && chars(s, id).types.includes("Creature"));

// ---------------------------------------------------------------- beginning a cast or an activation

export function beginCast(s1: GameState, ev: GameEvent[], seat: Seat, id: ObjectId, face: number, via?: string, preset: Partial<CastInProgress> = {}): GameState {
  const o = obj(s1, id);
  // A cast by a permission uses it up for the turn ("once each turn"; rolled back with the cast).
  const byPermission = via === "free" || via === "lifeInstead" ? o.zone !== "stack" : o.zone !== "hand" && !(o.zone === "exile" && o.onAdventure) && !(o.zone === "command" && o.isCommander) && via !== "flashback" && via !== "escape" && via !== "retrace" && via !== "mayhem" && via !== "harmonize" && via !== "disturb" && via !== "foretell" && via !== "madness";
  const found = byPermission ? findPermission(s1, seat, id, "spell", via === "free", via === "lifeInstead" ? "payLife" : undefined) : null;
  // 107.3b (engine 0.22.0): an alternative cost without X (life equal to its mana value) makes X 0
  const pre: Partial<CastInProgress> = via === "lifeInstead" && preset.x === undefined ? { ...preset, x: 0 } : preset;
  const s0 = noteUse(s1, found?.key ?? null);
  // 601.2a: the card moves to the stack. Its upFace says which face is being cast (712.8f).
  const [s, spell] = moveObject({ ...s0, pendingDecision: null }, ev, id, "stack", {
    controller: seat,
    ...(via === "morph" ? { faceDown: faceKeyword(o, 0, "morph") ? ("morph" as const) : ("disguise" as const) } : {}), // 708.4: cast face down (702.168a: disguise)
    // 712.8a (engine 0.32.0): a transforming card cast "transformed" goes on the stack back face up (712.6b)
    upFace: o.def.layout === "modal_dfc" || o.def.layout === "transform" ? face : 0,
    castInfo: { face, fromZone: o.zone, turn: s0.turn.number, ...(via ? { via } : {}), ...(found?.p.exileAfter || preset.exileAfter ? { exileAfter: true } : {}), ...(s0.turn.activeSeat === seat && (s0.turn.step === "main1" || s0.turn.step === "main2") ? { mainPhase: true } : {}), ...(sorceryTime(s0, seat) ? { sorceryTime: true } : {}) },
  });
  // 601.3b (engine 0.27.0): begun at instant timing only through "as though it had flash if it targets ...": the
  // targets offered are the ones that make that true
  const fk = via !== "morph" ? faceKeyword(o, face, "flash") : undefined;
  const flashIf = fk?.ifTargets !== undefined && !chars(s0, id).types.includes("Instant") && !sorceryTime(s0, seat) && !hasFlashPermission(s0, seat, id) ? (fk.ifTargets as Json) : undefined;
  const casting: CastInProgress = { kind: "spell", object: spell, seat, cost: "", checkpoint: s1, face, targets: {}, divide: {}, ...(flashIf !== undefined ? { flashIf } : {}), ...(via ? { via } : {}), ...(found?.p.altCost && !via ? { altCost: found.p.altCost } : {}), ...(found?.p.additional !== undefined ? { permissionCost: found.p.additional as Json } : {}), ...(found?.p.anyColor ? { anyColor: true } : {}), ...(found?.p.anyType ? { anyType: true } : {}), ...pre };
  return nextCastStep({ ...s, casting }, ev);
}

export function beginActivation(s0: GameState, ev: GameEvent[], seat: Seat, id: ObjectId, ability: number): GameState {
  const src = obj(s0, id);
  const a = activatedAbilitiesOf(chars(s0, id).abilities)[ability];
  // 602.2a: the ability is created on the stack. It isn't a card; it has its source's text (113.7).
  const abilityId = s0.nextObjectId;
  const o: GameObject = {
    id: abilityId,
    cardId: src.cardId,
    def: a.def, // where the ability's text lives (its own card, a copied original, or a granted ability)
    owner: seat,
    controller: seat,
    zone: "stack",
    status: freshStatus(a.def === src.def ? src.status.upFace : 0),
    counters: {},
    damage: 0,
    deathtouchHit: false,
    summoningSick: false,
    attachedTo: null,
    timestamp: s0.nextTimestamp,
    ability: { source: id, sourceCard: src.cardId, face: a.face, index: a.index, ...(a.part ? { part: a.part } : {}) },
  };
  const s: GameState = {
    ...s0,
    pendingDecision: null,
    nextObjectId: abilityId + 1,
    nextTimestamp: s0.nextTimestamp + 1,
    objects: pmapSet(s0.objects, abilityId, o),
    zones: { ...s0.zones, stack: [...s0.zones.stack, abilityId] },
  };
  const casting: CastInProgress = { kind: "ability", object: abilityId, seat, cost: "", checkpoint: s0, face: a.face, targets: {}, divide: {} };
  return nextCastStep({ ...s, casting }, ev);
}

// ---------------------------------------------------------------- what the spell or ability needs

type TargetSpec = { id: string; select: any; min: number; max: number; divide?: number; differentFrom?: Json; prompt?: string; share?: "creatureType"; group?: Json };

/** The activated ability behind a stack ability, from its source's script. */
export function stackActivatable(o: GameObject): Activatable | null {
  if (!o.ability || o.ability.trigger) return null;
  return activatableAt(o.def, o.ability.face, o.ability.index, o.ability.part ?? 0);
}

/** The triggered ability behind a stack object (603.3): its printed text, or a delayed trigger's own effect. */
export function stackTrigger(o: GameObject): TriggerDef | null {
  const t = o.ability?.trigger;
  if (!t || !o.ability) return null;
  if (o.ability.index < 0) return { def: o.def, face: 0, index: -1, when: {}, effect: t.effect ?? [], ...(t.targets !== undefined ? { targets: t.targets } : {}), optional: false, zone: "battlefield", from: "delayed" };
  return triggerAt(o.def, o.ability.face, o.ability.index, o.ability.part ?? 0) ?? null;
}

/** The modes chosen for a spell (601.2b) or a triggered ability (603.3c). */
/** 107.3: the X a spell was cast with or an ability was activated with. */
export const xOf = (o: GameObject): number | undefined => (o.ability ? o.ability.x : o.castInfo?.x);
export const modesOf = (o: GameObject): number[] | undefined => o.ability?.trigger?.modes ?? o.ability?.modes ?? o.castInfo?.modes;

/** What "self" means for a stack object: the spell itself, or the ability's source (602.2a, 113.7a). */
export const selfOf = (o: GameObject): ObjectId => o.ability?.source ?? o.id;

/**
 * 107.3m, 702.74a: how the permanent a triggered ability comes from was cast (its X, an evoke or kicker cost paid),
 * read as it last was if it has left (608.2h). Only for triggered abilities; nothing for other stack objects.
 */
export function triggerSourceCast(s: GameState, o: GameObject): GameObject["castInfo"] {
  if (!o.ability?.trigger) return undefined;
  const src = maybeObj(s, o.ability.source) ?? pmapGet(s.lastKnown, o.ability.source);
  // engine 0.15.0: a "when you cast this spell" trigger keeps the spell's X and cast choices (Hydroid Krasis), even once it is countered
  if (o.ability.trigger.sourceCast) return o.ability.trigger.sourceCast;
  return src && !src.ability && src.zone === "battlefield" ? src.castInfo : undefined;
}

export { castWords };

type Plan = {
  /** `used`: modes this ability can't choose now ("choose one that hasn't been chosen this turn", engine 0.16.0) and `key` where they're kept. */
  modes?: { min: number; max: number; options: any[]; used?: number[]; key?: string; ever?: boolean; repeat?: boolean; pawprints?: number; entwine?: number };
  kicker?: Json;
  /** 702.175a (engine 0.16.0): the offspring cost, asked like kicker. */
  offspring?: Json;
  /** 702.174a (engine 0.16.0): the spell has gift ("you may choose an opponent" as an additional cost). */
  gift?: boolean;
  /** 601.2b (engine 0.16.0): a cost ability's `choice`: one of these additional costs must be chosen. */
  costChoice?: Json[];
  hasX: boolean;
  effect: Step[];
  specs: TargetSpec[];
};

/**
 * 700.2d (engine 0.18.0): "You may choose the same mode more than once": a mode chosen N times appears N times in
 * sequence. Each later copy gets its own targets: its target ids (and the `$id` references to them) take a suffix.
 */
function modeParts(options: any[], chosen: number[]): { effect: Step[]; targets: any[] } {
  const seen: Record<number, number> = {};
  const effect: Step[] = [];
  const targets: any[] = [];
  for (const i of chosen) {
    const k = (seen[i] = (seen[i] ?? 0) + 1);
    const m = options[i] ?? {};
    if (k === 1) {
      effect.push(...((m.effect as Step[]) ?? []));
      targets.push(...((m.targets as any[]) ?? []));
      continue;
    }
    const ids = new Set(((m.targets as any[]) ?? []).map((t) => t.id as string));
    const rename = (v: any): any =>
      typeof v === "string" ? (v.startsWith("$") && ids.has(v.slice(1)) ? `${v}_${k}` : v) : Array.isArray(v) ? v.map(rename) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, rename(b)])) : v;
    effect.push(...(rename(m.effect ?? []) as Step[]));
    targets.push(...((m.targets as any[]) ?? []).map((t) => ({ ...rename(t), id: `${t.id}_${k}` })));
  }
  return { effect, targets };
}

/** Everything the stack object will need chosen, given the choices made so far. */
export function planFor(s: GameState, o: GameObject, c: { seat: Seat; face: number; via?: string; modes?: number[]; kicked?: boolean; kicks?: number; offspring?: boolean; gift?: Seat | null; x?: number; spliced?: ObjectId[]; targets: Record<string, Ref[]> }): Plan {
  // engine 0.35.0 (107.3m): an enters trigger's target count reads its source's cast (X, times kicked), as castCtx does
  const src = c.x === undefined ? triggerSourceCast(s, o) : undefined;
  const ctx: EvalCtx = { controller: c.seat, self: selfOf(o), vars: { ...(o.ability?.trigger?.vars ?? {}), ...c.targets }, x: c.x ?? src?.x ?? 0, castWith: src ? [...new Set([...castingWords(s, o, c), ...castWords(src)])] : castingWords(s, o, c) };
  let effect: Step[] = [];
  let topTargets: Json | undefined;
  let modes: Plan["modes"];
  let kicker: Json | undefined;
  let offspring: Json | undefined;
  let gift = false;
  let costChoice: Json[] | undefined;
  let hasX = false;
  const trig = stackTrigger(o);
  if (trig) {
    if (trig.modes) {
      const m = trig.modes as any;
      const n = m.count;
      const min = typeof n === "object" ? numberOf(s, ctx, n.min ?? 1) : numberOf(s, ctx, n ?? 1);
      const max = typeof n === "object" ? numberOf(s, ctx, n.max ?? n.min ?? 1) : min;
      modes = { min, max, options: m.options, ...(m.repeat ? { repeat: true } : {}) };
      if (m.notThisTurn === true && o.ability) {
        // engine 0.16.0 (700.2): "choose one that hasn't been chosen this turn": kept per source and ability
        const key = `${o.ability.source}:${o.ability.face}:${o.ability.index}`;
        modes = { ...modes, key, used: s.turnMemory.modesChosen?.[key] ?? [] };
      } else if (m.notChosen === true && o.ability) {
        // engine 0.25.0 (700.2): "choose one that hasn't been chosen": kept for the source object (a new object after
        // a zone change, 400.7, starts over)
        const key = `${o.ability.source}:${o.ability.face}:${o.ability.index}`;
        modes = { ...modes, key, ever: true, used: s.gameMemory.modesChosen?.[key] ?? [] };
      }
      effect = modeParts(m.options, c.modes ?? []).effect;
    } else effect = trig.effect;
    topTargets = trig.targets;
  } else if (o.ability) {
    const a = stackActivatable(o);
    effect = a?.effect ?? [];
    topTargets = a?.targets;
    if (a?.modes) {
      // 700.2, 602.2b: an activated ability's modes are chosen as it is activated (Koma)
      const m = a.modes as any;
      const n = m.count;
      const min = typeof n === "object" ? numberOf(s, ctx, n.min ?? 1) : numberOf(s, ctx, n ?? 1);
      const max = typeof n === "object" ? numberOf(s, ctx, n.max ?? n.min ?? 1) : min;
      modes = { min, max, options: m.options, ...(m.repeat ? { repeat: true } : {}) };
      effect = [...effect, ...modeParts(m.options, c.modes ?? []).effect];
    }
    // 107.3, 601.2b: X in an activated ability's cost ({X}{R}{G}, "Sacrifice X Treasures", "−X") is announced as it is activated
    hasX = !!a && (a.loyaltyX === true || parseCost(manaPart(a.parts)).x > 0 || a.parts.some((p) => Object.values(p).some((v) => !!v && typeof v === "object" && (v as any).count?.x === true)));
  } else if (o.status.faceDown) {
    // 708.2a, 708.4 (engine 0.23.0): a face-down spell has no text; it resolves as a 2/2 creature and nothing else
  } else if (c.via === "fuse") {
    // 702.102d (engine 0.29.0): a fused split spell: the left half's instructions, then the right half's. The right
    // half's target ids are renamed ("t" becomes "h2_t") so the two halves' choices stay apart
    const [l, r] = [spellAbility(o, 0), renameTargets(spellAbility(o, 1))];
    effect = [...((l?.effect as Step[]) ?? []), ...((r?.effect as Step[]) ?? [])];
    topTargets = [...((l?.targets as Json[]) ?? []), ...((r?.targets as Json[]) ?? [])];
  } else {
    const sp = spellAbility(o, c.face);
    kicker = faceKeyword(o, c.face, "kicker")?.cost as Json | undefined;
    offspring = faceKeyword(o, c.face, "offspring")?.cost as Json | undefined;
    gift = !!faceKeyword(o, c.face, "gift");
    costChoice = costAbilities(o, c.face).find((a) => Array.isArray(a.choice))?.choice as Json[] | undefined;
    // 601.2b (engine 0.21.0): X in an additional cost ("As an additional cost to cast this spell, pay X life") is announced too
    hasX = parseCost(o.def.faces[c.face].manaCost).x > 0 || costAbilities(o, c.face).some((a) => a.additional !== undefined && JSON.stringify(a.additional).includes('"x":true'));
    if (sp?.modes) {
      const m = sp.modes as any;
      const n = m.count;
      const min = typeof n === "object" ? numberOf(s, ctx, n.min ?? 1) : numberOf(s, ctx, n ?? 1);
      const max = typeof n === "object" ? numberOf(s, ctx, n.max ?? n.min ?? 1) : min;
      // 700.2i: "choose up to five {P} worth of modes": the count is the pawprint total, each mode costs its own
      const paw = typeof m.pawprints === "number" ? m.pawprints : undefined;
      // 702.42a (engine 0.33.0): entwine: all the modes may be chosen, paying the entwine cost too
      const entwine = !!faceKeyword(o, c.face, "entwine") && paw === undefined;
      modes = { min: paw !== undefined ? 1 : min, max: paw ?? (entwine ? m.options.length : max), options: m.options, ...(m.repeat ? { repeat: true } : {}), ...(paw !== undefined ? { pawprints: paw } : {}), ...(entwine ? { entwine: max } : {}) };
      effect = modeParts(m.options, c.modes ?? []).effect;
    } else effect = (sp?.effect as Step[]) ?? [];
    topTargets = sp?.targets;
    if (!topTargets) {
      // 303.4a: an Aura spell targets what it can enchant.
      const en = faceKeyword(o, c.face, "enchant");
      if (en) topTargets = [{ id: "enchant", select: en.select as Json }];
      // 702.103b (engine 0.30.0): a bestowed spell is an Aura spell with enchant creature
      else if (c.via === "bestow" && faceKeyword(o, c.face, "bestow")) topTargets = [{ id: "enchant", select: { type: "creature" } }];
    }
    // 702.47b-d (engine 0.30.0): spliced cards' rules text follows the main spell's, in the order chosen; their target
    // ids are renamed ("t" becomes "s1_t") so each card's choices stay apart
    const spliced = splicedDefs(s, o, c.spliced);
    if (spliced.length) {
      const more = spliced.map((d, i) => renameTargets(spellOfDef(d), `s${i + 1}_`));
      effect = [...effect, ...more.flatMap((a) => (a?.effect as Step[]) ?? [])];
      topTargets = [...((topTargets as Json[]) ?? []), ...more.flatMap((a) => (a?.targets as Json[]) ?? [])];
    }
  }
  const raw: any[] = [...((topTargets as any[]) ?? [])];
  if (modes) raw.push(...modeParts(modes.options, c.modes ?? []).targets);
  collectTargets(s, ctx, effect, raw);
  const specs = raw.map((t): TargetSpec => {
    const n = t.count;
    // engine 0.34.0: a count that is a number expression ({ x: true }) is exact; only { min, max } is a range
    const range = typeof n === "object" && n !== null && ("min" in n || "max" in n);
    const min = n === undefined ? 1 : range ? numberOf(s, ctx, n.min ?? 0) : numberOf(s, ctx, n);
    const max = n === undefined ? 1 : range ? numberOf(s, ctx, n.max ?? n.min ?? 1) : min;
    return { id: t.id, select: t.select, min, max, divide: t.divide === undefined ? undefined : numberOf(s, ctx, t.divide), differentFrom: t.differentFrom, prompt: t.prompt, ...(t.share ? { share: t.share } : {}), ...(t.group ? { group: t.group } : {}) };
  });
  return { modes, kicker, offspring, gift, costChoice, hasX, effect, specs };
}

/** 702.102a (engine 0.29.0): a split card both of whose halves have fuse. */
function canFuse(o: GameObject): boolean {
  return o.def.layout === "split" && o.def.faces.length === 2 && !!faceKeyword(o, 0, "fuse") && !!faceKeyword(o, 1, "fuse");
}

/** 702.47 (engine 0.30.0): the rules text spliced onto a spell: chosen cards while it is cast, then what it keeps. */
function splicedDefs(s: GameState, o: GameObject, ids: ObjectId[] | undefined): CardDef[] {
  if (o.ability) return [];
  if (ids) return ids.flatMap((id) => (maybeObj(s, id) ? [obj(s, id).def] : []));
  return o.zone === "stack" ? o.castInfo?.spliced ?? [] : [];
}

const spellOfDef = (d: CardDef): Ability | undefined => d.script?.faces[0]?.abilities.find((a) => a.kind === "spell");
const spliceOf = (d: CardDef) => d.script?.faces[0]?.abilities.find((a) => a.kind === "keyword" && a.keyword === "splice") as (Ability & { onto?: string; cost?: Json }) | undefined;

/**
 * 702.47a-b (engine 0.30.0): the cards in the caster's hand that may be spliced onto this spell: splice onto one of its
 * subtypes, a plain (not modal) spell, and every target it needs can be chosen.
 */
function spliceCandidates(s: GameState, c: CastInProgress, o: GameObject): ObjectId[] {
  if (o.ability || c.kind !== "spell") return [];
  const hand = s.zones.hand[c.seat] ?? [];
  if (!hand.length) return [];
  const subtypes = chars(s, o.id).subtypes;
  const ctx = castCtx(s, c);
  return hand.filter((id) => {
    const d = obj(s, id).def;
    const k = spliceOf(d);
    const sp = spellOfDef(d);
    if (!k || !sp || sp.modes !== undefined || !subtypes.includes(String(k.onto))) return false;
    return ((sp.targets as any[]) ?? []).every((t) => {
      const n = t.count;
      const min = n === undefined ? 1 : typeof n === "object" && n !== null && ("min" in n || "max" in n) ? numberOf(s, ctx, n.min ?? 0) : numberOf(s, ctx, n);
      return legalTargets(s, ctx, c.object, { id: t.id, select: t.select, min, max: min }).length >= min;
    });
  });
}

/** engine 0.29.0: a fused right half's ability with its target ids (and every "$id" use of them) renamed "h2_<id>". */
function renameTargets(a: Ability | undefined, prefix = "h2_"): Ability | undefined {
  if (!a) return a;
  const ids = new Set<string>();
  const find = (v: unknown, inTargets: boolean): void => {
    if (Array.isArray(v)) v.forEach((x) => find(x, inTargets));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
      if (inTargets && k === "id" && typeof x === "string") ids.add(x);
      else find(x, k === "targets");
    }
  };
  find(a, false);
  const walk = (v: unknown, inTargets: boolean): unknown => {
    if (typeof v === "string") {
      const m = /^\$([A-Za-z_][\w]*)(.*)$/.exec(v);
      return m && ids.has(m[1]) ? `$${prefix}${m[1]}${m[2]}` : v;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, inTargets));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inTargets && k === "id" && typeof x === "string" && ids.has(x) ? `${prefix}${x}` : walk(x, k === "targets")]));
    return v;
  };
  return walk(a, false) as Ability;
}

/** `targets` steps inside the effect, following `if` branches decided by how it was cast (Cyclonic Rift). */
function collectTargets(s: GameState, ctx: EvalCtx, steps: Step[], out: any[]) {
  for (const st of steps ?? []) {
    if ("if" in st) {
      collectTargets(s, ctx, ((test(s, ctx, st.if as Json) ? st.then : st.else) as Step[]) ?? [], out);
      continue;
    }
    if ("targets" in st) out.push(...((st.targets as any[]) ?? []));
  }
}

/**
 * 702.11b: hexproof, or "hexproof from [quality]" (702.11d; engine 0.15.0: `from` is a list of colors, as in
 * protection), against a source of these colors.
 */
function hexproofAgainst(keywords: { keyword: string; [k: string]: unknown }[], colors: string[]): boolean {
  return keywords.some((k) => {
    if (k.keyword !== "hexproof") return false;
    if (!Array.isArray(k.from)) return true;
    const from = k.from.map((c) => ({ white: "W", blue: "U", black: "B", red: "R", green: "G" })[c as string] ?? c);
    // engine 0.35.0: "hexproof from monocolored" / "from colorless"
    return colors.some((c) => from.includes(c)) || (from.includes("multicolored") && colors.length > 1) || (from.includes("monocolored") && colors.length === 1) || (from.includes("colorless") && colors.length === 0);
  });
}

/** 115, 702.11b, 702.16b: can this be chosen as a target of the spell or ability? */
export function legalTarget(s: GameState, ctx: EvalCtx, stackObj: ObjectId, spec: { select: any; differentFrom?: Json }, ref: Ref): boolean {
  if (!matches(s, ctx, ref, spec.select)) return false;
  if ("o" in ref) {
    if (ref.o === stackObj) return false; // 115.5: a spell or ability can't target itself
    const c = chars(s, ref.o);
    // 113.6: a permanent card's hexproof and protection work only on the battlefield
    const onField = maybeObj(s, ref.o)?.zone === "battlefield";
    const src = charsOf(s, ctx.self);
    if (onField && hexproofAgainst(c.keywords, src?.colors ?? []) && c.controller !== ctx.controller) return false;
    // 702.18a: shroud: it can't be the target of spells or abilities, its controller's included
    if (onField && c.keywords.some((k) => k.keyword === "shroud")) return false;
    if (onField && src && protectedFrom(c.keywords, src.colors, { s, id: ctx.self, holder: c.controller })) return false;
  } else if ("p" in ref) {
    // 702.11d, 702.18a, 702.16b: a player's own hexproof, shroud and protection ("You have hexproof", 613.10)
    const k = playerAbilities(s, ref.p);
    if (k.length) {
      if (hexproofAgainst(k as unknown as { keyword: string }[], charsOf(s, ctx.self)?.colors ?? []) && ref.p !== ctx.controller) return false;
      if (k.some((x) => x.keyword === "shroud")) return false;
      const src = charsOf(s, ctx.self);
      if (src && protectedFrom(k as unknown as { keyword: string }[], src.colors, { s, id: ctx.self, holder: ref.p })) return false;
    }
  }
  if (spec.differentFrom !== undefined) {
    const other = typeof spec.differentFrom === "string" && spec.differentFrom.startsWith("$") ? valRefs(ctx.vars[spec.differentFrom.slice(1)]) : [];
    if (other.some((r) => refKey(r) === refKey(ref))) return false;
  }
  return true;
}

/** engine 0.17.0: the refs that are in a group of at least `min` sharing one creature type. */
function sharedTypeRefs(s: GameState, refs: Ref[], min: number): Ref[] {
  const objs = refs.filter(isObjRef);
  const ok = inSharedTypeGroup(objs.map((r) => chars(s, r.o)), min);
  return objs.filter((_, i) => ok[i]);
}

function legalTargets(s: GameState, ctx: EvalCtx, stackObj: ObjectId, spec: TargetSpec): Ref[] {
  return selectAll(s, ctx, spec.select).filter((r) => legalTarget(s, ctx, stackObj, spec, r));
}

// ---------------------------------------------------------------- the next choice

function ask(s0: GameState, d: Omit<Decision, "id" | "seat" | "hiddenFromOthers" | "options"> & Partial<Pick<Decision, "options" | "hiddenFromOthers">>): GameState {
  const c = s0.casting!;
  const [s, id] = nextDecisionId(s0);
  const options: Action[] = d.options ?? [];
  // A triggered ability can't be taken back (603.3): its choices have no cancel.
  const cancel: Action[] = c.kind === "trigger" ? [] : [{ kind: "answer", decision: id, choice: { cancel: true } }];
  return { ...s, pendingDecision: { hiddenFromOthers: false, ...d, options: [...options, ...cancel], id, seat: c.seat, source: c.object } };
}

function castCtx(s: GameState, c: CastInProgress): EvalCtx {
  const o = obj(s, c.object);
  // engine 0.17.0 (603.3d): a trigger's bindings (`as:`) are known while its targets are chosen (Kogla, Scrap Trawler)
  // engine 0.33.0 (107.3m): an enters trigger's targets can depend on the X its source was cast with (as on resolution)
  const src = c.x === undefined ? triggerSourceCast(s, o) : undefined;
  return { controller: c.seat, self: selfOf(o), vars: { ...(o.ability?.trigger?.vars ?? {}), ...c.targets }, x: c.x ?? src?.x ?? 0, castWith: src ? [...new Set([...castingWords(s, o, c), ...castWords(src)])] : castingWords(s, o, c) };
}

/**
 * engine 0.20.0: the castWith words while a spell is being cast (601.2c): "If you cast this spell during your main
 * phase, ... up to one other target" (Return to Dust) is known as targets are chosen. A spell's castInfo has it.
 */
function castingWords(s: GameState, o: GameObject, c: Parameters<typeof castWords>[0]): string[] {
  return castWords(!o.ability && o.castInfo?.mainPhase ? { ...c, mainPhase: true } : c);
}

/** Asks for the next thing the cast or activation needs, or finishes it. */
export function nextCastStep(s: GameState, ev: GameEvent[]): GameState {
  const c = s.casting!;
  const o = obj(s, c.object);
  const plan = planFor(s, o, c);
  const name = chars(s, c.object).name;
  if (plan.modes && c.modes === undefined) {
    const { min, max, used = [] } = plan.modes;
    const free = plan.modes.options.map((_, i) => i).filter((i) => !used.includes(i));
    // 603.3c: with every mode already chosen this turn, no mode can be chosen and the ability is removed
    if (free.length < Math.max(min, 1)) return rollback(s, ev, "every mode was chosen this turn (603.3c)");
    return ask(s, { kind: "chooseModes", prompt: `Choose ${min === max ? min : `${min} to ${max}`} for ${name}${used.length ? " (not one chosen this turn)" : ""}`, min, max: plan.modes.repeat ? max : Math.min(max, free.length), default: { modes: plan.modes.repeat ? Array(min).fill(free[0]) : free.slice(0, min) } });
  }
  // 601.2b (engine 0.16.0): "As an additional cost to cast this spell, discard a card or pay 3 life": one is chosen
  if (plan.costChoice && c.costChoice === undefined) {
    const able = plan.costChoice.map((cost, i) => (costOptionPayable(s, c, cost, i) ? i : -1)).filter((i) => i >= 0);
    if (able.length <= 1) return nextCastStep({ ...s, casting: { ...c, costChoice: able[0] ?? 0 } }, ev);
    return ask(s, { kind: "chooseModes", purpose: "cost", prompt: `Choose the additional cost for ${name}`, min: 1, max: 1, default: { modes: [able[0]] } });
  }
  if (plan.kicker !== undefined && c.kicked === undefined) return ask(s, { kind: "yesNo", purpose: "kicker", prompt: `Kick ${name}?`, default: { yes: false } });
  // 702.33c (engine 0.18.0): multikicker: the player announces how many times they'll pay it (601.2b)
  if (!o.ability && faceKeyword(o, c.face, "multikicker") && c.kicks === undefined) return ask(s, { kind: "chooseX", purpose: "multikicker", prompt: `How many times to kick ${name}?`, min: 0, max: 99, default: { number: 0 } });
  // 702.157a (engine 0.35.0): squad: "you may pay [cost] any number of times", announced like multikicker
  if (!o.ability && faceKeyword(o, c.face, "squad") && c.squads === undefined) return ask(s, { kind: "chooseX", purpose: "squad", prompt: `How many times to pay the squad cost of ${name}?`, min: 0, max: 99, default: { number: 0 } });
  // 702.175a (engine 0.16.0): offspring is an optional additional cost, like kicker
  if (plan.offspring !== undefined && c.offspring === undefined) return ask(s, { kind: "yesNo", purpose: "offspring", prompt: `Pay the offspring cost of ${name}?`, default: { yes: false } });
  // 702.166a (engine 0.25.0): bargain, an optional additional cost; asked only when something can be sacrificed (601.2b)
  if (!o.ability && faceKeyword(o, c.face, "bargain") && c.bargained === undefined) {
    if (!sacrificeCandidates(s, c.seat, c.object, BARGAIN_COST.sacrifice).length) return nextCastStep({ ...s, casting: { ...c, bargained: false } }, ev);
    return ask(s, { kind: "yesNo", purpose: "bargain", prompt: `Bargain ${name} (sacrifice an artifact, enchantment, or token)?`, default: { yes: false } });
  }
  // 702.27a (engine 0.33.0): buyback, an optional additional cost
  if (!o.ability && faceKeyword(o, c.face, "buyback") && c.boughtBack === undefined) return ask(s, { kind: "yesNo", purpose: "buyback", prompt: `Pay the buyback cost of ${name}?`, default: { yes: false } });
  // 601.2b (engine 0.29.0): "As an additional cost to cast green permanent spells, you may pay 2 life" (Defiler of
  // Vigor): one yes/no for each such optional cost, in the order the permanents are found
  if (!o.ability && c.kind === "spell") {
    const offered = optionalCostsFor(s, c, o);
    const done = c.optionalCosts ?? [];
    if (done.length < offered.length) {
      const next = offered[done.length];
      if (costParts(next.r.cost as Json).reduce((n, p) => n + lifeOf(s, c, p), 0) > s.seats[c.seat].life) return nextCastStep({ ...s, casting: { ...c, optionalCosts: [...done, false] } }, ev);
      return ask(s, { kind: "yesNo", purpose: "optionalCost", prompt: typeof next.r.prompt === "string" ? next.r.prompt : `Pay the optional additional cost from ${chars(s, next.src).name} for ${name}?`, default: { yes: false } });
    }
  }
  // 702.47a-b (engine 0.30.0): splice: as an Arcane spell is cast, cards with splice onto Arcane may be revealed
  // from the hand (601.2b), each at most once; their order is the order chosen
  if (!o.ability && c.kind === "spell" && c.spliced === undefined) {
    const can = spliceCandidates(s, c, o);
    if (!can.length) return nextCastStep({ ...s, casting: { ...c, spliced: [] } }, ev);
    return ask(s, { kind: "chooseObjects", purpose: "splice", prompt: `Splice cards onto ${name}? (choose them in the order their effects happen)`, candidates: can, min: 0, max: can.length, ordered: true, default: { objects: [] } });
  }
  // 702.174a (engine 0.16.0): gift: "As an additional cost to cast this spell, you may choose an opponent"
  if (plan.gift && c.gift === undefined) {
    const opps = apnap(s).filter((p) => p !== c.seat);
    if (!opps.length) return nextCastStep({ ...s, casting: { ...c, gift: null } }, ev);
    return ask(s, { kind: "yesNo", purpose: "gift", prompt: `Promise a gift for ${name}?`, default: { yes: false } });
  }
  if (plan.hasX && c.x === undefined) {
    // engine 0.34.0 (107.3): "X can't be 0" (minX)
    const lo = xMin(s, o, c.face);
    const hi = xLimit(s, o, c.face);
    if (lo > hi) return rollback(s, ev, `X can't be less than ${lo}`);
    return ask(s, { kind: "chooseX", prompt: `Choose X for ${name}`, min: lo, max: hi, default: { number: lo } });
  }
  const ctx = castCtx(s, c);
  for (const spec of plan.specs) {
    if (!(spec.id in c.targets)) {
      const refs1 = legalTargets(s, ctx, c.object, spec);
      // 601.3b (engine 0.27.0): cast as though it had flash only if it targets a commander (Timely Ward)
      const refs0 = c.flashIf !== undefined ? refs1.filter((r) => matches(s, ctx, r, c.flashIf)) : refs1;
      // engine 0.17.0: "target creatures that share a creature type": only ones that can be in such a group
      const refs = spec.share === "creatureType" ? sharedTypeRefs(s, refs0, Math.max(spec.min, 2)) : refs0;
      // 601.2c: a spell needs legal targets; with too few, the cast can't be made. 603.3d: a triggered
      // ability without the targets it needs is removed from the stack (rollback does that for triggers).
      if (refs.length < spec.min) return rollback(s, ev, `no legal target for ${name}`);
      // engine 0.35.0: "X targets" with X = 0 asks nothing
      if (spec.min === 0 && spec.max === 0) return nextCastStep({ ...s, casting: { ...c, targets: { ...c.targets, [spec.id]: [] } } }, ev);
      return ask(s, { kind: "chooseTargets", prompt: spec.prompt ?? `Choose ${spec.min === spec.max ? spec.min : `${spec.min} to ${spec.max}`} target${spec.max === 1 ? "" : "s"} for ${name}`, refs, min: spec.min, max: Math.min(spec.max, refs.length), default: { targets: refs.slice(0, Math.max(spec.min, 1)) } });
    }
    if (spec.divide !== undefined && !(spec.id in c.divide)) {
      const chosen = c.targets[spec.id];
      if (chosen.length <= 1) {
        return nextCastStep({ ...s, casting: { ...c, divide: { ...c.divide, [spec.id]: chosen.length ? [spec.divide] : [] } } }, ev);
      }
      // 601.2d (engine 0.33.0): each target gets at least 1, so dividing N among N targets has one answer: no question
      if (spec.divide === chosen.length) return nextCastStep({ ...s, casting: { ...c, divide: { ...c.divide, [spec.id]: chosen.map(() => 1) } } }, ev);
      const even = chosen.map((_, i) => Math.floor(spec.divide! / chosen.length) + (i < spec.divide! % chosen.length ? 1 : 0));
      return ask(s, { kind: "divide", prompt: `Divide ${spec.divide} among the targets`, refs: chosen, total: spec.divide, default: { amounts: even } });
    }
  }
  const parts = costPartsOf(s, c, o);
  // engine 0.30.0 (118.3, 601.2h): "Remove three counters from among other artifacts, creatures, and planeswalkers you
  // control": which counters is chosen as the cost is paid; one possible way is taken without a question
  const fromPart = parts.find((p) => "removeCounters" in p && (p.removeCounters as any).from !== undefined) as { removeCounters: any } | undefined;
  if (fromPart && c.counterPicks === undefined) {
    const r = fromPart.removeCounters;
    const n = r.amount === undefined ? 1 : numberOf(s, castCtx(s, c), r.amount);
    const choices = counterChoicesFor(s, c, r);
    const total = choices.reduce((k, x) => k + x.max, 0);
    if (total < n) return rollback(s, ev, `not enough counters to remove (${total} of ${n})`);
    const greedy = greedyCounters(choices, n);
    if (total === n || choices.length === 1) return nextCastStep({ ...s, casting: { ...c, counterPicks: greedy } }, ev);
    const modes = greedy.flatMap((g) => Array<number>(g.n).fill(choices.findIndex((x) => x.object === g.object && x.kind === g.kind)));
    return ask(s, { kind: "chooseModes", purpose: "counters", prompt: `Remove ${n} counters (${choices.map((x, i) => `${i}: ${x.kind} on ${chars(s, x.object).name}`).join(", ")})`, min: n, max: n, counterChoices: choices, default: { modes } });
  }
  if (c.costObjects === undefined) {
    // engine 0.26.0 (601.2h): each cost part that needs objects is asked in turn; one object pays only one part
    const picks = c.costPicks ?? [];
    const need = costChoice(s, c, parts, picks.length, picks.flat());
    if (need === "none") return nextCastStep({ ...s, casting: { ...c, costPicks: [...picks, []] } }, ev);
    // Too few objects to sacrifice, discard or exile: the cost can't be paid, so the cast rolls back (601.2h).
    if (need && need.kind === "chooseObjects" && (need.candidates?.length ?? 0) < (need.min ?? 0)) return rollback(s, ev, `nothing to ${need.purpose === "crew" ? "crew with" : "pay the cost with"}`);
    if (need) return ask(s, need);
    return nextCastStep({ ...s, casting: { ...c, costObjects: picks.flat() } }, ev);
  }
  const why = nonManaRefusal(s, c, parts);
  if (why) return rollback(s, ev, why);
  const cost = manaCostOf(s, c, o, parts);
  const ready: GameState = { ...s, casting: { ...s.casting!, cost, ready: true } };
  if (isFreeCost(parseCost(cost))) return completeCast(ready, ev, []);
  return askPayment(ready);
}

/**
 * 601.2b, 118.3 (engine 0.16.0): could this one of a `choice` of additional costs be paid? Life up to the life
 * total, a card to discard (other than the spell), a permanent to sacrifice; mana is left to the payment step.
 */
function costOptionPayable(s: GameState, c: CastInProgress, cost: Json, i: number): boolean {
  const ctx = castCtx(s, c);
  const parts = costParts(cost);
  if (parts.some((p) => "mana" in p)) {
    // a mana option: the whole mana cost with it must be payable from the pool or by tapping sources
    const o = obj(s, c.object);
    const withIt = { ...c, costChoice: i };
    const total = payCost(s, c, manaCostOf(s, withIt, o, costPartsOf(s, withIt, o)));
    if (!payFromPool(s.seats[c.seat].pool, total) && !planAutoPay(s.seats[c.seat].pool, total, manaSources(s, c.seat, false, [], c.object))) return false;
  }
  for (const p of parts) {
    if ("payLife" in p && typeof p.payLife === "number" && p.payLife > s.seats[c.seat].life) return false;
    if ("discard" in p) {
      const spec = p.discard as any;
      const n = typeof spec?.count === "number" ? spec.count : 1;
      if (s.zones.hand[c.seat].filter((id) => id !== c.object && (!spec?.select || matches(s, ctx, { o: id }, spec.select))).length < n) return false;
    }
    if ("sacrifice" in p && (p.sacrifice as any)?.object !== "self") {
      const spec = p.sacrifice as any;
      const n = typeof spec?.count === "number" ? spec.count : spec?.count === "any" ? 0 : 1;
      if (s.zones.battlefield.filter((id) => chars(s, id).controller === c.seat && !cantBeSacrificed(s, id) && (!spec?.select || matches(s, ctx, { o: id }, spec.select))).length < n) return false;
    }
    // engine 0.37.0: "tap an untapped artifact you control" as one choice of additional cost (Disruption Protocol)
    if ("tapUntapped" in p) {
      const spec = p.tapUntapped as any;
      const n = typeof spec?.count === "number" ? spec.count : 1;
      if (!spec?.upTo && untappedFor(s, c.seat, ctx, spec?.select).length < n) return false;
    }
  }
  return true;
}

/** engine 0.34.0 (107.3): the least X can be ("X can't be 0" is minX 1). */
function xMin(s: GameState, o: GameObject, face: number): number {
  const a = o.ability ? stackActivatable(o) : null;
  const min = o.ability ? (a?.def.script?.faces[a.face]?.abilities[a.index] as { minX?: Json } | undefined)?.minX : (spellAbility(o, face)?.minX as Json | undefined);
  return min === undefined ? 0 : Math.max(0, numberOf(s, { controller: o.controller, self: o.id, vars: {}, x: 0, castWith: [] }, min));
}

/** 107.3: the most X can be: a "−X" loyalty ability removes at most the loyalty it has (606.6); otherwise 99. */
function xLimit(s: GameState, o: GameObject, face: number): number {
  const a = o.ability ? stackActivatable(o) : null;
  if (a?.loyaltyX) return Math.max(0, obj(s, selfOf(o)).counters.loyalty ?? 0);
  // engine 0.24.0 (601.2b): a spell's own limit on X ("X can't be greater than the number of players in the game")
  const max = !o.ability ? (spellAbility(o, face)?.maxX as Json | undefined) : undefined;
  if (max !== undefined) return Math.max(0, numberOf(s, { controller: o.controller, self: o.id, vars: {}, x: 0, castWith: [] }, max));
  return 99;
}

/** Every cost part, before X and reductions (601.2f). */
function costPartsOf(s: GameState, c: CastInProgress, o: GameObject): CostPart[] {
  if (o.ability) {
    const a = stackActivatable(o);
    return a?.parts ?? [];
  }
  const f = c.face;
  // 702.37c, 708.4 (engine 0.23.0): a face-down spell costs {3}, and it has no additional costs from its text
  if (c.via === "morph") return [{ mana: MORPH_CAST_COST }];
  let base: CostPart[];
  // 702.34a (engine 0.18.0): flashback given by an effect costs the card's mana cost
  if (c.via === "flashback" && !faceKeyword(o, f, "flashback")) base = costParts(o.def.faces[f].manaCost ?? "");
  // 702.138a (engine 0.25.0): escape given by a static rule: the card's mana cost plus exiling other graveyard cards
  else if (c.via === "escape" && !faceKeyword(o, f, "escape")) base = [...costParts(o.def.faces[f].manaCost ?? ""), { exile: { select: { zone: "graveyard", owner: "you", kind: "card", other: true }, count: grantedEscape(s, c.object, true) ?? 0 } }];
  // 702.81a (engine 0.26.0): retrace is not an alternative cost: the mana cost, plus discarding a land card
  else if (c.via === "retrace") base = [...costParts(o.def.faces[f].manaCost ?? ""), { discard: { select: { kind: "card", type: "land" } } }];
  else if (c.via === "flashback" || c.via === "escape") base = costParts(faceKeyword(o, f, c.via)?.cost as Json);
  // 702.146a (engine 0.35.0): disturb's cost is printed on the front face
  else if (c.via === "disturb") base = costParts(faceKeyword(o, 0, "disturb")?.cost as Json);
  // 702.143a (engine 0.23.0): a foretold card is cast for its foretell cost
  else if (c.via === "foretell") base = costParts(faceKeyword(o, f, "foretell")?.cost as Json);
  // 702.102c (engine 0.29.0): a fused split spell's total cost is both halves' mana costs
  else if (c.via === "fuse") base = o.def.faces.flatMap((x) => costParts(x.manaCost ?? ""));
  // 702.180a-b (engine 0.29.0): harmonize's cost, and "you may tap an untapped creature you control" to reduce it
  // by that creature's power
  else if (c.via === "harmonize") base = [...costParts(faceKeyword(o, f, "harmonize")?.cost as Json), { tapUntapped: { select: { type: "creature", controller: "you" }, count: 1, upTo: true, reducePower: true } }];
  // 702.190a (engine 0.35.0): sneak: its cost, and returning an unblocked creature you control to its owner's hand
  else if (c.via === "sneak") base = [...costParts(faceKeyword(o, f, "sneak")?.cost as Json), { returnToHand: { select: { type: "creature", controller: "you", attacking: true, unblocked: true }, count: 1 } }];
  else if (c.via === "overload" || c.via === "miracle" || c.via === "madness" || c.via === "mayhem" || (ALT_KEYWORDS as readonly string[]).includes(c.via ?? "")) base = costParts(faceKeyword(o, f, c.via!)?.cost as Json);
  // 118.9 (engine 0.22.0): life equal to its mana value (202.3: X is 0 here, 107.3b), rather than its mana cost
  else if (c.via === "lifeInstead") base = manaValue(o.def.faces[f].manaCost) > 0 ? [{ payLife: manaValue(o.def.faces[f].manaCost) }] : [];
  else if (c.via) base = costParts(costAbilities(o, f).find((a) => a.name === c.via)?.alternative as Json);
  // 118.9 (engine 0.29.0): a permission's alternative cost (airbend: {2} rather than its mana cost)
  else if (c.altCost !== undefined) base = costParts(c.altCost);
  else base = costParts(o.def.faces[f].manaCost ?? "");
  const extra: CostPart[] = [];
  for (const a of costAbilities(o, f)) {
    if (a.additional === undefined || a.optional) continue;
    if (a.if !== undefined && !test(s, castCtx(s, c), a.if as Json)) continue;
    extra.push(...costParts(a.additional as Json));
  }
  if (c.kicked) extra.push(...costParts(faceKeyword(o, f, "kicker")?.cost as Json));
  for (let i = 0; i < (c.kicks ?? 0); i++) extra.push(...costParts(faceKeyword(o, f, "multikicker")?.cost as Json));
  for (let i = 0; i < (c.squads ?? 0); i++) extra.push(...costParts(faceKeyword(o, f, "squad")?.cost as Json)); // 702.157a (engine 0.35.0)
  if (c.offspring) extra.push(...costParts(faceKeyword(o, f, "offspring")?.cost as Json));
  if (c.bargained) extra.push(BARGAIN_COST); // 702.166a (engine 0.25.0)
  if (c.boughtBack) extra.push(...costParts(faceKeyword(o, f, "buyback")?.cost as Json)); // 702.27a (engine 0.33.0)
  // 702.42a (engine 0.33.0): all modes chosen beyond the usual count: the entwine cost is an additional cost
  { const em = !o.ability ? planFor(s, o, c).modes : undefined;
    if (em?.entwine !== undefined && (c.modes?.length ?? 0) > em.entwine) extra.push(...costParts(faceKeyword(o, f, "entwine")?.cost as Json)); }
  // 702.47a (engine 0.30.0): each spliced card's splice cost is an additional cost
  for (const d of splicedDefs(s, o, c.spliced)) extra.push(...costParts(spliceOf(d)?.cost as Json));
  if (c.permissionCost !== undefined) extra.push(...costParts(c.permissionCost)); // 118.8 (engine 0.29.0)
  // 601.2b (engine 0.29.0): optional additional costs offered by other permanents, where the answer was yes
  if (c.optionalCosts?.some(Boolean)) optionalCostsFor(s, c, o).forEach((x, i) => c.optionalCosts![i] && extra.push(...costParts(x.r.cost as Json)));
  // 601.2b (engine 0.16.0): the chosen one of a cost ability's `choice` costs
  for (const a of costAbilities(o, f)) if (Array.isArray(a.choice)) extra.push(...costParts((a.choice as Json[])[c.costChoice ?? 0]));
  // 702.172a: spree: each chosen mode adds its own cost (also when cast without paying the mana cost, 702.172b)
  const opts = ((spellAbility(o, f)?.modes as JsonObject | undefined)?.options as JsonObject[] | undefined) ?? [];
  for (const i of c.modes ?? []) if (opts[i]?.cost !== undefined) extra.push(...costParts(opts[i].cost));
  // 702.120a (engine 0.21.0): escalate: the cost once more for each mode chosen beyond the first
  const esc = faceKeyword(o, f, "escalate");
  if (esc) for (let i = 1; i < (c.modes ?? []).length; i++) extra.push(...costParts(esc.cost as Json));
  // 601.2f, 118.9 (engine 0.27.0): "cost an additional 3 life to cast" (Terror of the Peaks), once the targets are known
  if (Object.values(c.targets ?? {}).some((refs) => refs.length)) {
    for (const { controller, r, ctx } of staticCostEffects(s, "costIncrease")) {
      if (r.life === undefined || !coversCaster(r.player, c.seat, controller) || !targetsFit(s, c, ctx, r.targets)) continue;
      if (r.select !== undefined && !matches(s, ctx, { o: o.id }, r.select)) continue;
      extra.push({ payLife: Math.max(0, numberOf(s, ctx, r.life)) });
    }
  }
  // 207.2c, 601.2f (engine 0.21.0): strive: "costs [cost] more to cast for each target beyond the first"
  const strive = faceKeyword(o, f, "strive");
  if (strive) {
    const n = Object.values(c.targets ?? {}).reduce((k, refs) => k + refs.length, 0);
    for (let i = 1; i < n; i++) extra.push(...costParts(strive.cost as Json));
  }
  return [...base, ...extra];
}

function manaCostOf(s: GameState, c: CastInProgress, o: GameObject, parts: CostPart[]): string {
  if (freeEquip(s, c, o)) return "{0}";
  let cost = manaPart(parts);
  if (parseCost(cost).x) cost = costWithX(cost, c.x ?? 0);
  if (!o.ability && o.castInfo?.fromZone === "command") {
    // 903.8: {2} more for each earlier time its owner cast it from the command zone.
    cost = addGeneric(cost, 2 * commanderTax(s, o.cardId));
  }
  if (!o.ability) {
    // 702.41a: affinity for [text] costs {1} less for each one you control.
    const aff = chars(s, o.id).keywords.find((k) => k.keyword === "affinity"); // printed or granted (Sami, layer 6)
    if (aff) {
      const n = selectAll(s, castCtx(s, c), { ...(aff.for as object), controller: "you" }).length;
      cost = addGeneric(cost, -n);
    }
  }
  // 601.2f: cost increases first (engine 0.15.0: "spells your opponents cast cost {1} more", Defense Grid), then
  // reductions, which take only generic mana off (they never go below {0}).
  const more = costIncrease(s, c, o);
  if (more > 0) cost = addGeneric(cost, more);
  const less = costReduction(s, c, o) + pickedReduction(s, c, parts);
  if (less > 0) cost = addGeneric(cost, -less);
  // engine 0.28.0 (601.2f): reductions of colored mana only ("cost {W}{U}{B}{R}{G} less", Morophon)
  if (!o.ability) cost = coloredReduction(s, c, o, cost);
  // 601.2f (engine 0.15.0): "this effect can't reduce the mana in that cost to less than one mana" (Training Grounds)
  const floored = abilityReduction(s, c, o, cost);
  if (floored > 0) cost = addGeneric(cost, -floored);
  return lifeForMana(s, c.seat, spendOnly(s, o, cost));
}

/**
 * 601.2f (engine 0.29.0): reductions that count the objects chosen for a cost: `reduceEach` takes that much generic
 * mana off for each one ("costs {2} less for each card exiled this way", March of Swirling Mist), `reducePower` their
 * total power (harmonize's tapped creature, 702.180b).
 */
function pickedReduction(s: GameState, c: CastInProgress, parts: CostPart[]): number {
  const picks = c.costPicks ?? [];
  let n = 0;
  parts.filter(isChoicePart).forEach((p, i) => {
    const spec = Object.values(p)[0] as { reduceEach?: number; reducePower?: boolean } | undefined;
    const ids = picks[i] ?? [];
    if (typeof spec?.reduceEach === "number") n += spec.reduceEach * ids.length;
    if (spec?.reducePower) n += ids.reduce((k, id) => k + Math.max(0, maybeObj(s, id) ? chars(s, id).power ?? 0 : 0), 0);
  });
  return n;
}

/**
 * 106.6 (engine 0.28.0): "Spend only mana of the chosen color to activate this ability" (Throne of Eldraine): each
 * generic mana must be paid with that color, so {3} is paid as {G}{G}{G}. (A source with no chosen color is left as it is.)
 */
function spendOnly(s: GameState, o: GameObject, cost: string): string {
  const only = o.ability ? stackActivatable(o)?.spendOnly : undefined;
  if (!only) return cost;
  const col = only === "chosen" ? maybeObj(s, o.ability!.source)?.chosen?.color : only;
  const p = parseCost(cost);
  if (!p.generic || !col) return cost;
  return addGeneric(cost, -p.generic) + `{${col}}`.repeat(p.generic);
}

/**
 * engine 0.28.0 (K'rrik, 118.9 with 107.4f): "for each {B} in a cost, you may pay 2 life rather than pay that mana":
 * a rule `lifeForMana: "B"` makes each plain {B} in its controller's costs payable like a Phyrexian {B/P}. Hybrid
 * symbols aren't {B} and stay as they are.
 */
function lifeForMana(s: GameState, seat: Seat, cost0: string): string {
  if (!cost0.includes("{")) return cost0;
  let cost = cost0;
  for (const r of rulesInForce(s)) {
    const col = r.rule.lifeForMana;
    if (typeof col === "string" && r.controller === seat) cost = cost.split(`{${col}}`).join(`{${col}/P}`);
  }
  return cost;
}

/** The static effects of permanents on the battlefield, with their source and controller. */
function staticCostEffects(s: GameState, key: string): { src: ObjectId; controller: Seat; r: Record<string, any>; ctx: EvalCtx }[] {
  const out: { src: ObjectId; controller: Seat; r: Record<string, any>; ctx: EvalCtx }[] = [];
  for (const src of s.zones.battlefield) {
    const sc = chars(s, src);
    for (const inst of sc.abilities) {
      if (inst.ability.kind !== "static" || !Array.isArray(inst.ability.effects)) continue;
      for (const e of inst.ability.effects as Record<string, any>[]) {
        const r = e?.[key];
        if (!r) continue;
        const ctx: EvalCtx = { controller: sc.controller, self: src, vars: {}, x: 0, castWith: [] };
        if (inst.ability.if !== undefined && !test(s, ctx, inst.ability.if)) continue; // 611.3a
        out.push({ src, controller: sc.controller, r, ctx });
      }
    }
  }
  return out;
}

/** Does a static cost effect's `player` ("you", the default, "opponents" or "each") cover this caster? */
/** engine 0.27.0: a costIncrease with `targets` applies only when one of the spell's chosen targets matches it. */
const targetsFit = (s: GameState, c: CastInProgress, ctx: EvalCtx, sel: Json | undefined) =>
  sel === undefined || Object.values(c.targets ?? {}).some((refs) => refs.some((r) => ("o" in r ? !!maybeObj(s, r.o) : true) && matches(s, ctx, r, sel)));

const coversCaster = (who: string | undefined, caster: Seat, controller: Seat) => (who ?? "you") === "each" || ((who ?? "you") === "you" ? caster === controller : caster !== controller);

/**
 * 601.2f (engine 0.15.0): "[Spells] cost {N} more to cast": static `costIncrease: { select?, amount, player?,
 * notOnCastersTurn? }` (Grand Arbiter Augustin IV, Thalia; Defense Grid: "except during its controller's turn").
 */
function costIncrease(s: GameState, c: CastInProgress, o: GameObject): number {
  if (o.ability) return 0;
  let n = 0;
  for (const { controller, r, ctx } of staticCostEffects(s, "costIncrease")) {
    if (!coversCaster(r.player, c.seat, controller)) continue;
    if (r.notOnCastersTurn && s.turn.activeSeat === c.seat) continue;
    if (r.life !== undefined || !targetsFit(s, c, ctx, r.targets)) continue; // life: an extra cost part (costPartsOf)
    if (r.select !== undefined && !matches(s, ctx, { o: o.id }, r.select)) continue;
    n += Math.max(0, numberOf(s, ctx, r.amount));
  }
  return n;
}

/**
 * 602.2b, 601.2f (engine 0.15.0): "Activated abilities of [creatures] you control cost {N} less to activate. This
 * effect can't reduce the mana in that cost to less than one mana": static `costReduction: { abilities: <selector
 * for the source>, amount, minOne? }`. Mana abilities aren't activated this way, so they aren't reduced here.
 */
function abilityReduction(s: GameState, c: CastInProgress, o: GameObject, cost: string): number {
  if (!o.ability) return 0;
  const source = (o.ability as { source: ObjectId }).source;
  let n = 0;
  let floor = false;
  for (const { controller, r, ctx } of staticCostEffects(s, "costReduction")) {
    if (r.abilities === undefined || !coversCaster(r.player, c.seat, controller)) continue;
    if (!maybeObj(s, source) || !matches(s, ctx, { o: source }, r.abilities)) continue;
    // engine 0.37.0: `equip: true` reduces only equip abilities ("Equip abilities you activate cost {1} less"),
    // `equip: { target }` only those targeting a matching creature ("equip abilities that target it", Cloud)
    if (r.equip !== undefined) {
      if (stackActivatable(o)?.from !== "equip") continue;
      const want0 = r.equip && typeof r.equip === "object" && !Array.isArray(r.equip) ? (r.equip as { target?: Json }).target : undefined;
      const want = want0 === "self" ? { self: true } : want0;
      if (want !== undefined && !Object.values({ ...(o.targets ?? {}), ...c.targets }).some((refs) => refs.some((t) => matches(s, ctx, t, want)))) continue;
    }
    n += Math.max(0, numberOf(s, ctx, r.amount));
    if (r.minOne) floor = true;
  }
  const p = parseCost(cost);
  const total = p.generic + p.hybrid.length + Object.values(p.symbols).reduce((a, b) => a + b, 0);
  return Math.min(n, p.generic, floor ? Math.max(0, total - 1) : p.generic);
}

/** How much generic mana comes off this spell or ability: its own "costs {N} less" and statics on the battlefield. */
function costReduction(s: GameState, c: CastInProgress, o: GameObject): number {
  const ctx = castCtx(s, c);
  if (o.ability) {
    const a = stackActivatable(o);
    return a?.reduce !== undefined ? Math.max(0, numberOf(s, ctx, a.reduce)) : 0;
  }
  let n = 0;
  for (const a of costAbilities(o, c.face)) {
    if (a.reduce === undefined) continue;
    if (a.if !== undefined && !test(s, ctx, a.if as Json)) continue;
    n += Math.max(0, numberOf(s, ctx, a.reduce as Json));
  }
  // "Red spells you cast cost {1} less to cast" (Ruby Medallion), from permanents on the battlefield.
  for (const src of s.zones.battlefield) {
    const sc = chars(s, src);
    for (const inst of sc.abilities) {
      if (inst.ability.kind !== "static" || !Array.isArray(inst.ability.effects)) continue;
      for (const e of inst.ability.effects as Record<string, any>[]) {
        const r = e?.costReduction;
        if (!r || r.abilities !== undefined || r.colored !== undefined) continue; // reductions for activated abilities: abilityReduction; colored: coloredReduction
        const who = r.player ?? "you";
        if (who === "you" && c.seat !== sc.controller) continue;
        if (who === "opponents" && c.seat === sc.controller) continue;
        const rctx: EvalCtx = { controller: sc.controller, self: src, vars: {}, x: 0, castWith: [] };
        if (inst.ability.if !== undefined && !test(s, rctx, inst.ability.if)) continue; // 611.3a
        if (r.select !== undefined && !matches(s, rctx, { o: o.id }, r.select)) continue;
        n += Math.max(0, numberOf(s, rctx, r.amount));
      }
    }
  }
  return n;
}

/**
 * 601.2f (engine 0.28.0): static `costReduction: { select, colored: "{W}{U}{B}{R}{G}" }`: each colored symbol of the
 * reduction takes off one symbol of that color from the cost (a plain one first, else a hybrid or Phyrexian symbol
 * that is partly that color); generic mana is never reduced, and a color the cost doesn't have does nothing.
 */
function coloredReduction(s: GameState, c: CastInProgress, o: GameObject, cost: string): string {
  let out = cost;
  // engine 0.29.0: an optional additional cost paid ("Those spells cost {G} less to cast if you paid life this way")
  const paidOptional = c.optionalCosts?.some(Boolean) ? optionalCostsFor(s, c, o).filter((_, i) => c.optionalCosts![i]).map((x) => ({ ...x, r: { colored: x.r.colored } as Record<string, any> })) : [];
  for (const { controller, r, ctx } of [...staticCostEffects(s, "costReduction"), ...paidOptional]) {
    if (typeof r.colored !== "string" || !coversCaster(r.player, c.seat, controller)) continue;
    if (r.select !== undefined && !matches(s, ctx, { o: o.id }, r.select)) continue;
    for (const [, color] of (r.colored as string).matchAll(/\{([WUBRG])\}/g)) {
      const syms: string[] = [...(out.match(/\{[^}]+\}/g) ?? [])];
      let i = syms.indexOf(`{${color}}`);
      if (i < 0) i = syms.findIndex((x) => x.includes("/") && x.slice(1, -1).split("/").includes(color));
      if (i < 0) continue;
      syms.splice(i, 1);
      out = syms.join("") || "{0}";
    }
  }
  return out;
}

/**
 * 601.2b (engine 0.29.0): static `optionalCost: { select, cost, colored?, player?, prompt? }` on a permanent: spells
 * matching `select` that its controller (or `player`) casts may have `cost` paid as an additional cost; when it is,
 * `colored` ("{G}") comes off the spell's colored mana (Defiler of Vigor). A face-down spell has no color to match.
 */
function optionalCostsFor(s: GameState, c: CastInProgress, o: GameObject): { src: ObjectId; controller: Seat; r: Record<string, any>; ctx: EvalCtx }[] {
  return staticCostEffects(s, "optionalCost").filter(({ controller, r, ctx }) => coversCaster(r.player, c.seat, controller) && (r.select === undefined || matches(s, ctx, { o: o.id }, r.select)));
}

/** A cost part whose objects are chosen as the cost is paid (601.2h): each one gets its own entry in `costPicks`. */
function isChoicePart(p: CostPart): boolean {
  if ("tapCreatures" in p || "tapUntapped" in p || "untapTapped" in p) return true;
  return (["sacrifice", "discard", "exile", "returnToHand"] as const).some((k) => {
    if (!(k in p)) return false;
    const spec = (p as any)[k];
    return spec.object !== "self" && spec.select !== undefined;
  });
}

/** engine 0.30.0: every kind of counter on every permanent a "remove counters from among" cost may take from. */
function counterChoicesFor(s: GameState, c: CastInProgress, r: any): { object: ObjectId; kind: string; max: number }[] {
  const ctx = castCtx(s, c);
  const out: { object: ObjectId; kind: string; max: number }[] = [];
  for (const id of s.zones.battlefield) {
    if (!matches(s, ctx, { o: id }, r.from)) continue;
    for (const [kind, n] of Object.entries(obj(s, id).counters)) if (n > 0 && (r.kind === "any" || r.kind === kind)) out.push({ object: id, kind, max: n });
  }
  return out;
}

/** The default answer: counters taken in order until there are enough. */
function greedyCounters(choices: { object: ObjectId; kind: string; max: number }[], n: number): { object: ObjectId; kind: string; n: number }[] {
  const out: { object: ObjectId; kind: string; n: number }[] = [];
  let left = n;
  for (const x of choices) {
    if (left <= 0) break;
    const k = Math.min(left, x.max);
    out.push({ object: x.object, kind: x.kind, n: k });
    left -= k;
  }
  return out;
}

/** A cost that needs objects chosen: sacrifice or discard something, or tap creatures to crew. */
function costChoice(s: GameState, c: CastInProgress, parts: CostPart[], skip = 0, taken: ObjectId[] = []): Parameters<typeof ask>[1] | "none" | null {
  const self = selfOf(obj(s, c.object));
  for (const p of parts.filter(isChoicePart).slice(skip)) {
    if ("tapCreatures" in p) {
      const need = Number((p.tapCreatures as any).power ?? 0);
      const candidates = crewCandidates(s, c.seat, self);
      return { kind: "chooseObjects", purpose: "crew", prompt: `Tap creatures with total power ${need} or more`, candidates, min: 1, max: candidates.length, power: need, default: { objects: candidates } };
    }
    if ("tapUntapped" in p) {
      const spec = p.tapUntapped as any;
      const tapsSelf = parts.some((q) => "tap" in q);
      // engine 0.34.0: objects already chosen for an earlier part of this cost (escalate's second tap) can't pay again
      const candidates = untappedFor(s, c.seat, castCtx(s, c), spec.select).filter((id) => (!tapsSelf || id !== self) && !taken.includes(id));
      const n = typeof spec.count === "number" ? spec.count : 1;
      // engine 0.29.0: upTo: "you may tap an untapped creature you control" (harmonize, 702.180b)
      if (spec.upTo) return candidates.length ? { kind: "chooseObjects", purpose: "cost", prompt: `Choose up to ${n} untapped to tap`, candidates, min: 0, max: Math.min(n, candidates.length), default: { objects: [] } } : "none";
      return { kind: "chooseObjects", purpose: "cost", prompt: `Choose ${n} untapped to tap`, candidates, min: n, max: n, default: { objects: candidates.slice(0, n) } };
    }
    if ("untapTapped" in p) {
      const spec = p.untapTapped as any;
      const candidates = tappedFor(s, c.seat, castCtx(s, c), spec.select, self);
      const n = typeof spec.count === "number" ? spec.count : 1;
      return { kind: "chooseObjects", purpose: "cost", prompt: `Choose ${n} tapped to untap`, candidates, min: n, max: n, default: { objects: candidates.slice(0, n) } };
    }
    for (const k of ["sacrifice", "discard", "exile", "returnToHand"] as const) {
      if (!(k in p)) continue;
      const spec = (p as any)[k];
      if (spec.object === "self" || spec.select === undefined) continue;
      const ctx = castCtx(s, c);
      // 118.3: "exile a card from your hand" (Force of Will) picks from the hand when the selector says so
      const pool = k === "discard" ? s.zones.hand[c.seat] : k === "exile" ? (spec.select?.zone === "hand" ? s.zones.hand[c.seat] : [...s.zones.graveyard[c.seat], ...s.zones.battlefield]) : s.zones.battlefield;
      const candidates = pool.filter((id) => ((k !== "sacrifice" && k !== "returnToHand") || controllerOf(s, id) === c.seat) && (k !== "sacrifice" || !cantBeSacrificed(s, id)) && matches(s, ctx, { o: id }, spec.select));
      // 107.3: "Sacrifice X Treasures", "Discard X cards": X was announced before (601.2b)
      const free = candidates.filter((id) => !taken.includes(id));
      // engine 0.27.0: "you may sacrifice one or more creatures": any number of them, none included
      if (spec.count === "any") return free.length ? { kind: "chooseObjects", purpose: "cost", prompt: `Choose any number to ${k}`, candidates: free, min: 0, max: free.length, default: { objects: [] } } : "none";
      const n = typeof spec.count === "number" ? spec.count : spec.count?.x === true ? c.x ?? 0 : 1;
      if (n === 0) return "none";
      return { kind: "chooseObjects", purpose: "cost", prompt: `Choose ${n} to ${k === "returnToHand" ? "return to hand" : k}`, candidates: free, min: n, max: n, default: { objects: free.slice(0, n) } };
    }
  }
  return null;
}

/** A life cost: a number, or one worked out as the cost is paid (War Room's "equal to the number of colors ..."). */
function lifeOf(s: GameState, c: CastInProgress, p: CostPart): number {
  if (!("payLife" in p)) return 0;
  if (typeof p.payLife === "number") return p.payLife;
  return Math.max(0, numberOf(s, { controller: c.seat, self: selfOf(obj(s, c.object)), vars: {}, x: c.x ?? 0, castWith: [] }, p.payLife as Json));
}

/** Non-mana costs that can't be paid make the cast roll back (601.2h, 119.4). */
function nonManaRefusal(s: GameState, c: CastInProgress, parts: CostPart[]): string | null {
  const life = parts.reduce((n, p) => n + lifeOf(s, c, p), 0);
  if (life > s.seats[c.seat].life) return `you can't pay ${life} life`;
  if (life > 0 && lifeLocked(s, c.seat, "lose")) return "you can't lose life now, so you can't pay life (119.8, 119.10)";
  const energy = parts.reduce((n, p) => n + ("energy" in p ? p.energy : 0), 0);
  if (energy > energyOf(s, c.seat)) return `you don't have ${energy} energy (107.14)`;
  for (const p of parts) if ("mill" in p && (s.zones.library[c.seat]?.length ?? 0) < Math.max(0, numberOf(s, castCtx(s, c), p.mill as Json))) return "not enough cards in your library to mill (701.17b)";
  for (const p of parts) {
    if (!("tapUntapped" in p)) continue;
    // 601.2h: Sephara's "tap four untapped creatures you control with flying"
    const spec = p.tapUntapped as any;
    if (spec.upTo) continue;
    const self = selfOf(obj(s, c.object));
    const n = typeof spec.count === "number" ? spec.count : 1;
    if (untappedFor(s, c.seat, castCtx(s, c), spec.select).filter((id) => !parts.some((q) => "tap" in q) || id !== self).length < n) return `you need ${n} untapped to tap`;
  }
  return null;
}

// ---------------------------------------------------------------- answers

const CAST_KINDS = new Set(["chooseModes", "yesNo", "chooseX", "chooseTargets", "divide", "chooseObjects", "payCost", "chooseOpponent"]);
export const isCastDecision = (s: GameState) => !!s.casting && !!s.pendingDecision && CAST_KINDS.has(s.pendingDecision.kind);

/** Takes an answer to a casting question. A string is a refusal (the question stays). */
export function answerCast(s0: GameState, ev: GameEvent[], choice: Choice): GameState | string {
  const c = s0.casting!;
  const d = s0.pendingDecision!;
  if ("cancel" in choice) return c.kind === "trigger" ? "a triggered ability can't be cancelled (603.3)" : rollback(s0, ev, "cancelled");
  const s = { ...s0, pendingDecision: null };
  const go = (patch: Partial<CastInProgress>) => nextCastStep({ ...s, casting: { ...c, ...patch } }, ev);
  switch (d.kind) {
    case "chooseModes": {
      if (!("modes" in choice)) return "choose modes";
      const m = choice.modes;
      if (d.purpose === "counters") {
        // engine 0.30.0: each mode is one counter of one kind on one permanent, chosen up to the number there
        const list = d.counterChoices ?? [];
        if (m.length !== d.min || !m.every((i) => Number.isInteger(i) && i >= 0 && i < list.length)) return `choose ${d.min} counters (0 to ${list.length - 1}, repeats allowed)`;
        const picks: { object: ObjectId; kind: string; n: number }[] = [];
        for (const i of m) {
          const at = picks.find((p) => p.object === list[i].object && p.kind === list[i].kind);
          if (at) at.n++;
          else picks.push({ object: list[i].object, kind: list[i].kind, n: 1 });
        }
        if (picks.some((p) => p.n > list.find((x) => x.object === p.object && x.kind === p.kind)!.max)) return "that permanent doesn't have that many of those counters";
        return go({ counterPicks: picks });
      }
      if (d.purpose === "cost") {
        const n = planFor(s, obj(s, c.object), c).costChoice?.length ?? 0;
        if (m.length !== 1 || !Number.isInteger(m[0]) || m[0] < 0 || m[0] >= n) return `choose one of the ${n} costs`;
        return go({ costChoice: m[0] });
      }
      const plan = planFor(s, obj(s, c.object), c);
      if (!plan.modes?.repeat && new Set(m).size !== m.length) return "a mode can't be chosen twice (700.2d)";
      if (plan.modes?.pawprints !== undefined) {
        // 700.2i: the chosen modes' pawprints add up to no more than the limit
        const paws = m.reduce((n, i) => n + Number(plan.modes!.options[i]?.pawprints ?? 1), 0);
        if (paws > plan.modes.pawprints) return `those modes are ${paws} {P}; the limit is ${plan.modes.pawprints}`;
      }
      if (m.length < (d.min ?? 1) || m.length > (d.max ?? 1)) return `choose ${d.min === d.max ? d.min : `${d.min} to ${d.max}`} modes`;
      // 702.42a (engine 0.33.0): with entwine, either the usual number of modes or all of them
      if (plan.modes?.entwine !== undefined && m.length > plan.modes.entwine && m.length < plan.modes.options.length) return `choose ${plan.modes.entwine} or all ${plan.modes.options.length} modes (entwine)`;
      if (!m.every((i) => Number.isInteger(i) && i >= 0 && i < (plan.modes?.options.length ?? 0))) return "no such mode";
      if (m.some((i) => plan.modes?.used?.includes(i))) return plan.modes?.ever ? "that mode was already chosen" : "that mode was already chosen this turn";
      // 603.3c: a modal triggered ability with no mode chosen is removed from the stack.
      if (c.kind === "trigger" && m.length === 0) return rollback(s0, ev, "no mode chosen (603.3c)");
      const key = plan.modes?.key;
      if (key && plan.modes?.ever) {
        // engine 0.25.0: remembered for as long as the source is the same object
        const gm = s.gameMemory;
        const memory = { ...gm, modesChosen: { ...gm.modesChosen, [key]: [...(gm.modesChosen?.[key] ?? []), ...m] } };
        return nextCastStep({ ...s, gameMemory: memory, casting: { ...c, modes: [...m].sort((a, b) => a - b) } }, ev);
      }
      if (key) {
        // engine 0.16.0: remembered from now on (a second trigger put on the stack at the same time can't choose it)
        const tm = s.turnMemory;
        const memory = { ...tm, modesChosen: { ...tm.modesChosen, [key]: [...(tm.modesChosen?.[key] ?? []), ...m] } };
        return nextCastStep({ ...s, turnMemory: memory, casting: { ...c, modes: [...m].sort((a, b) => a - b) } }, ev);
      }
      return go({ modes: [...m].sort((a, b) => a - b) });
    }
    case "yesNo": {
      if (!("yes" in choice)) return "answer yes or no";
      if (d.purpose === "offspring") return go({ offspring: choice.yes });
      if (d.purpose === "bargain") return go({ bargained: choice.yes });
      if (d.purpose === "buyback") return go({ boughtBack: choice.yes });
      if (d.purpose === "optionalCost") return go({ optionalCosts: [...(c.optionalCosts ?? []), choice.yes] });
      if (d.purpose === "gift") {
        if (!choice.yes) return go({ gift: null });
        // 702.174a: the opponent is chosen as the cost is paid; with one opponent there is nothing to ask
        const opps = apnap(s).filter((p) => p !== c.seat);
        if (opps.length === 1) return go({ gift: opps[0] });
        return ask(s, { kind: "chooseOpponent", purpose: "gift", prompt: "Choose an opponent to promise the gift to", default: { player: opps[0] } });
      }
      return go({ kicked: choice.yes });
    }
    case "chooseOpponent": {
      if (d.purpose !== "gift") return "not a casting question";
      const opps = apnap(s).filter((p) => p !== c.seat);
      if (!("player" in choice) || !opps.includes(choice.player)) return "choose an opponent";
      return go({ gift: choice.player });
    }
    case "chooseX":
      if (!("number" in choice) || !Number.isInteger(choice.number) || choice.number < (d.min ?? 0) || choice.number > (d.max ?? 99)) return `choose a whole number from ${d.min ?? 0} to ${d.max ?? 99}`;
      return go(d.purpose === "multikicker" ? { kicks: choice.number } : d.purpose === "squad" ? { squads: choice.number } : { x: choice.number });
    case "chooseTargets": {
      if (!("targets" in choice)) return "choose targets";
      const t = choice.targets;
      const keys = t.map(refKey);
      if (new Set(keys).size !== keys.length) return "the same target was chosen twice (115.3)";
      if (t.length < (d.min ?? 1) || t.length > (d.max ?? 1)) return `choose ${d.min === d.max ? d.min : `${d.min} to ${d.max}`} targets`;
      const legal = new Set((d.refs ?? []).map(refKey));
      if (!keys.every((k) => legal.has(k))) return "that isn't a legal target";
      const spec = planFor(s, obj(s, c.object), c).specs.find((x) => !(x.id in c.targets))!;
      if (spec.share === "creatureType" && t.length > 1 && sharedTypeRefs(s, t, t.length).length !== t.length) return "those targets don't share a creature type";
      // engine 0.25.0: "any number of target creature cards that each have a different mana value" (601.2c)
      const groupBad = spec.group ? groupRefusal(s, castCtx(s, c), t.flatMap((r) => ("o" in r ? [r.o] : [])), spec.group) : null;
      if (groupBad) return groupBad;
      return go({ targets: { ...c.targets, [spec.id]: t } });
    }
    case "divide": {
      if (!("amounts" in choice)) return "give an amount for each target";
      const a = choice.amounts;
      const refs = d.refs ?? [];
      if (a.length !== refs.length || a.some((n) => !Number.isInteger(n) || n < 1)) return "each target gets at least 1 (601.2d)";
      if (a.reduce((x, y) => x + y, 0) !== d.total) return `the amounts must add up to ${d.total}`;
      const spec = planFor(s, obj(s, c.object), c).specs.find((x) => x.divide !== undefined && !(x.id in c.divide))!;
      return go({ divide: { ...c.divide, [spec.id]: a } });
    }
    case "chooseObjects": {
      if (!("objects" in choice)) return "choose the objects";
      const picked = choice.objects;
      if (new Set(picked).size !== picked.length) return "an object was chosen twice";
      if (!picked.every((id) => d.candidates?.includes(id))) return "that can't be chosen";
      if (picked.length < (d.min ?? 0) || picked.length > (d.max ?? Infinity)) return `choose ${d.min === d.max ? d.min : `${d.min} to ${d.max}`}`;
      if (d.purpose === "splice") {
        if (picked.length) ev.push({ type: "reveal", seat: c.seat, objects: picked }); // 702.47a: revealed from the hand
        return go({ spliced: picked });
      }
      if (d.purpose === "crew") {
        const total = picked.reduce((n, id) => n + crewPower(s, id), 0);
        if (total < (d.power ?? 0)) return `those have total power ${total}; crew needs ${d.power}`;
      }
      return go({ costPicks: [...(c.costPicks ?? []), picked] });
    }
    case "payCost":
      return payOrRollback(s, ev, choice);
    default:
      return "not a casting question";
  }
}

// ---------------------------------------------------------------- paying (601.2g-h)

/** The cost a cast or activation pays, read as any-color mana where an effect allows it (609.4b, engine 0.18.0). */
function payCost(s: GameState, c: CastInProgress, cost: string): ReturnType<typeof parseCost> {
  const p = parseCost(cost);
  const o = obj(s, c.object);
  if (c.anyType) return anyTypeCost(p); // 609.4b (engine 0.26.0): any type of mana, colorless included
  return spendsAnyColor(s, c.seat, o.ability ? o.ability.source : c.object, !!o.ability, c.anyColor) ? anyColorCost(p) : p;
}

export function askPayment(s0: GameState): GameState {
  const c = s0.casting!;
  const pool = poolFor(s0, c.seat, c.object);
  const sources = paySources(s0, c);
  const options: Action[] = [];
  const [, nextId] = nextDecisionId(s0);
  const ways = phyrexianWays(s0, c);
  if (ways.some((k) => planAutoPay(pool, payCost(s0, c, withPhyrexianLife(c.cost, k)), sources))) options.push({ kind: "answer", decision: nextId, choice: { pay: "auto" } });
  if (ways.some((k) => payFromPool(pool, payCost(s0, c, withPhyrexianLife(c.cost, k))))) options.push({ kind: "answer", decision: nextId, choice: { pay: "pool" } });
  options.push(...manaActions(s0, c.seat).filter((a) => a.kind === "activateMana" && !reservedForCost(s0, c).includes(a.object)));
  return ask(s0, { kind: "payCost", prompt: `Pay ${c.cost} for ${chars(s0, c.object).name}`, options, default: { pay: "auto" } });
}

/** Objects the cost itself taps, sacrifices or discards: auto-pay leaves them alone. */
function reservedForCost(s: GameState, c: CastInProgress): ObjectId[] {
  const o = obj(s, c.object);
  const parts = costPartsOf(s, c, o);
  const self = selfOf(o);
  const out = [...(c.costObjects ?? [])];
  if (parts.some((p) => "tap" in p || "sacrifice" in p)) out.push(self);
  return out;
}

function paySources(s: GameState, c: CastInProgress): ManaSource[] {
  const o = obj(s, c.object);
  // engine 0.22.0: "the next spell you cast this turn has improvise" (Archway of Innovation) counts while it is cast
  const next = o.ability ? undefined : nextSpellFor(s, c.seat, o.id);
  const convoke = !o.ability && (hasKeyword(s, o.id, "convoke") || next?.keyword === "convoke");
  const improvise = !o.ability && (hasKeyword(s, o.id, "improvise") || next?.keyword === "improvise");
  const reserved = reservedForCost(s, c);
  const sources = manaSources(s, c.seat, convoke, reserved, c.object, improvise);
  // 702.66a (engine 0.16.0): delve: each card exiled from your graveyard while casting it pays for {1} (no colors)
  if (!o.ability && hasKeyword(s, o.id, "delve")) for (const id of s.zones.graveyard[c.seat] ?? []) if (!reserved.includes(id)) sources.push({ object: id, options: [], convoke: [] });
  return sources;
}

export function rollback(s: GameState, ev: GameEvent[], reason: string): GameState {
  const c = s.casting;
  if (!c) throw new Error("rollback without a spell being cast");
  if (c.kind === "trigger") {
    // 603.3d: a triggered ability that can't be put on the stack legally is simply removed.
    const o = obj(s, c.object);
    ev.push({ type: "triggerRemoved", source: o.ability!.source, reason });
    return c.checkpoint;
  }
  // 734: everything goes back to how it was before the cast began, including mana abilities used during it.
  // Their events were already sent with earlier steps; castRolledBack tells a screen to drop them.
  ev.push({ type: "castRolledBack", seat: c.seat, reason });
  return c.checkpoint;
}

/**
 * 107.4f, 601.2b: the ways to split a cost's Phyrexian symbols between mana and life: how many are paid with
 * 2 life each, fewest first (so auto-pay prefers mana). 119.4: only as much life as the player has.
 */
function phyrexianWays(s: GameState, c: CastInProgress): number[] {
  const n = phyrexianCount(c.cost);
  const lifeCost = costPartsOf(s, c, obj(s, c.object)).reduce((t, p) => t + lifeOf(s, c, p), 0);
  const out: number[] = [];
  for (let k = 0; k <= n; k++) if (k === 0 || 2 * k + lifeCost <= s.seats[c.seat].life) out.push(k);
  return out;
}

function payOrRollback(s0: GameState, ev: GameEvent[], choice: Choice): GameState | string {
  const c0 = s0.casting!;
  if (!("pay" in choice) || choice.pay === "decline") return rollback(s0, ev, "no payment given");
  const pool = poolFor(s0, c0.seat, c0.object);
  const n = phyrexianCount(c0.cost);
  if (choice.life !== undefined && (!Number.isInteger(choice.life) || choice.life < 0 || choice.life > n)) return `life: how many of the ${n} Phyrexian symbols to pay with 2 life each (0 to ${n})`;
  const ways = choice.life !== undefined ? phyrexianWays(s0, c0).filter((k) => k === choice.life) : phyrexianWays(s0, c0);
  if (!ways.length) return rollback(s0, ev, `you can't pay ${2 * (choice.life ?? 0)} life`);
  // The cost left once the chosen Phyrexian symbols are paid with life; the life is paid with the rest (601.2h).
  const paying = (k: number): GameState => ({ ...s0, casting: { ...c0, cost: withPhyrexianLife(c0.cost, k), ...(k ? { phyrexianLife: 2 * k } : {}) } });
  if (choice.pay === "pool") {
    const k = ways.find((x) => payFromPool(pool, payCost(s0, c0, withPhyrexianLife(c0.cost, x))));
    if (k === undefined) return rollback(s0, ev, `can't pay ${c0.cost} from the mana pool`);
    return completeCast(paying(k), ev, []);
  }
  for (const k of ways) {
    const s = paying(k);
    const sources = paySources(s, s.casting!);
    const cost = payCost(s, s.casting!, s.casting!.cost);
    // engine 0.34.0: an ability's own permanent pays for it only when nothing else can (a creature land stays untapped
    // to attack after paying its own animation cost from other lands)
    const own = obj(s, s.casting!.object).ability?.source;
    const others = own === undefined ? null : sources.filter((x) => x.object !== own);
    const plan = (others && others.length < sources.length ? planAutoPay(pool, cost, others) : null) ?? planAutoPay(pool, cost, sources);
    if (plan) return completeCast(s, ev, plan);
  }
  return rollback(s0, ev, `can't pay ${c0.cost}`);
}

/** Pays everything (601.2h), puts the finished spell or ability in place, and gives priority back (601.2i). */
export function completeCast(s0: GameState, ev: GameEvent[], plan: ReturnType<typeof planAutoPay> & object): GameState {
  const c = s0.casting!;
  let s = s0;
  const convoked: Ref[] = [];
  // Mana: convoke creatures tap and pay (702.51a); other sources tap for mana.
  for (const step of plan) {
    if (step.convoke) {
      // 702.66a (engine 0.16.0): a delve card is exiled from the graveyard; a convoke creature is tapped
      if (obj(s, step.object).zone === "graveyard") [s] = moveObject(s, ev, step.object, "exile");
      else {
        s = setTapped(s, ev, step.object, true);
        // engine 0.27.0 (702.51a, 118.3): the creatures tapped to convoke it ("each creature that convoked it")
        if (!convoked.some((r) => "o" in r && r.o === step.object)) convoked.push({ o: step.object });
      }
      s = setSeat(s, c.seat, { pool: { ...s.seats[c.seat].pool, [step.bundle[0]]: s.seats[c.seat].pool[step.bundle[0]] + 1 } });
    } else s = tapPlan(s, ev, c.seat, [step]);
  }
  [s] = trimOrigins(s, c.seat); // engine 0.30.0: forget origins of mana already gone
  const before = poolFor(s, c.seat, c.object);
  const after = payFromPool(before, payCost(s, c, c.cost));
  if (!after) throw new Error("payment plan didn't cover the cost");
  const spent: Partial<ManaPool> = Object.fromEntries(Object.entries(before).map(([k, v]) => [k, v - after[k as keyof typeof after]]).filter(([, v]) => v));
  if (poolTotal(before) !== poolTotal(after)) ev.push({ type: "manaSpent", seat: c.seat, mana: spent });
  // 106.6: restricted mana that may pay for it goes first; the rest comes out of the pool
  const paid = spendFor(s, c.seat, c.object, spent);
  s = paid.s;
  // engine 0.30.0: the noted origins of the mana just spent (Rain of Riches: "mana from a Treasure was spent to cast")
  const trimmed = trimOrigins(s, c.seat);
  s = trimmed[0];
  const manaFrom: ManaOrigin[] = trimmed[1];
  if (c.phyrexianLife) {
    // 107.4f: 2 life for each Phyrexian symbol paid that way
    s = setSeat(s, c.seat, { life: s.seats[c.seat].life - c.phyrexianLife });
    ev.push({ type: "lifeLoss", seat: c.seat, amount: c.phyrexianLife });
  }
  s = payNonMana(s, ev, c);
  if (convoked.length) s = setObj(s, { ...obj(s, c.object), paid: { ...(obj(s, c.object).paid ?? {}), paidConvoked: convoked } });
  let o = obj(s, c.object);
  o = { ...o, targets: c.targets, divide: c.divide };
  // 702.21a (ward) and other "becomes the target" triggers watch for this.
  for (const refs of Object.values(c.targets)) for (const r of refs) if ("o" in r) ev.push({ type: "targeted", object: o.id, target: r.o, seat: c.seat });
  // engine 0.34.0 (115.1): a player becoming a target ("whenever you become the target of a spell")
  for (const refs of Object.values(c.targets)) for (const r of refs) if ("p" in r) ev.push({ type: "targetedPlayer", object: o.id, player: r.p, seat: c.seat });
  // 700.13 (engine 0.25.0): targeting an opponent, something an opponent controls, or a card in an opponent's graveyard is a crime
  if (Object.values(c.targets).some((refs) => refs.some((r) => isCrimeTarget(s, c.seat, r)))) ev.push({ type: "crime", seat: c.seat, object: o.id });
  if (c.kind === "trigger") {
    o = { ...o, ability: { ...o.ability!, trigger: { ...o.ability!.trigger!, ...(c.modes ? { modes: c.modes } : {}) } } };
    ev.push({ type: "trigger", object: o.id, source: o.ability!.source, seat: c.seat });
    return { ...setObj(s, o), casting: null, pendingDecision: null };
  }
  // 601.2h: what was spent stays with the spell (adamant, "if {R} was spent to cast it"); 106.6: Cavern of Souls
  // 106.6 (engine 0.22.0): rider mana spent on it: counters its permanent will enter with (Opal Palace)
  const riderCounters: RiderCounters[] = paid.riders.flatMap((r) => {
    const c = (r.spend.rider as JsonObject | undefined)?.counters as JsonObject | undefined;
    return c ? [{ kind: String(c.kind), amount: c.amount, controller: r.controller, source: r.source }] : [];
  });
  // engine 0.22.0: a waiting "next spell you cast this turn" effect is used up by this spell
  const nextAt = c.kind === "spell" && !o.ability ? nextSpellIndex(s, c.seat, o.id) : -1;
  const next = nextAt < 0 ? undefined : s.turnMemory.nextSpell![nextAt];
  if (next) {
    s = { ...s, turnMemory: { ...s.turnMemory, nextSpell: s.turnMemory.nextSpell!.filter((_, i) => i !== nextAt) } };
    if (next.counters) riderCounters.push({ kind: next.counters.kind, amount: next.counters.amount, controller: next.seat, source: next.source });
  }
  // 106.6 (engine 0.23.0): "If any of that mana is spent on a creature spell, it gains haste until end of turn"
  const riderHaste = paid.riders.some((r) => (r.spend.rider as JsonObject | undefined)?.haste === true);
  const spentInfo = { ...(manaFrom.length ? { manaFrom } : {}), ...(riderHaste ? { riderHaste: true as const } : {}), ...(Object.keys(spent).length ? { spent } : {}), ...(paid.uncounterable || next?.uncounterable ? { uncounterable: true } : {}), ...(riderCounters.length ? { riderCounters } : {}) };
  if (!o.ability) o = { ...o, castInfo: { ...o.castInfo!, ...(c.modes ? { modes: c.modes } : {}), ...(c.kicked ? { kicked: true } : {}), ...(c.phyrexianLife ? { phyrexianPaid: c.phyrexianLife / 2 } : {}), ...(c.kicks ? { kicks: c.kicks } : {}), ...(c.squads ? { squads: c.squads } : {}), ...(c.gainsHaste ? { gainsHaste: true } : {}), ...(c.offspring ? { offspring: true } : {}), ...(c.bargained ? { bargained: true } : {}), ...(c.boughtBack ? { boughtBack: true } : {}), ...(c.gift !== undefined && c.gift !== null ? { gift: c.gift } : {}), ...(c.costChoice !== undefined ? { costChoice: c.costChoice } : {}), ...(c.x !== undefined ? { x: c.x } : {}), ...(c.spliced?.length ? { spliced: splicedDefs(s, o, c.spliced) } : {}), ...spentInfo } };
  s = { ...setObj(s, o), casting: null, pendingDecision: null };
  if (o.ability && (c.x !== undefined || c.modes)) {
    o = { ...o, ability: { ...o.ability, ...(c.x !== undefined ? { x: c.x } : {}), ...(c.modes ? { modes: c.modes } : {}) } };
    s = setObj(s, o);
  }
  if (o.ability) {
    const a = stackActivatable(o)!;
    const tm = s.turnMemory;
    s = {
      ...s,
      turnMemory: {
        ...tm,
        loyaltyUsed: a.kind === "loyalty" ? [...tm.loyaltyUsed, o.ability.source] : tm.loyaltyUsed,
        activated: [...tm.activated, ...(a.oncePerTurn || a.boast ? [`${o.ability.sourceCard}:${a.face}:${a.index}`] : []), ...(a.from === "equip" && s.turn.activeSeat === c.seat ? [`equip:${c.seat}`] : [])],
      },
    };
    // 702.177a (engine 0.35.0): note the exhaust ability as used on its source
    const exSrc = a.exhaust ? maybeObj(s, o.ability.source) : undefined;
    if (exSrc) s = setObj(s, { ...exSrc, marks: [...(exSrc.marks ?? []), `exhausted:${a.face}:${a.index}`] });
    ev.push({ type: "activate", seat: c.seat, object: o.id, source: o.ability.source });
  } else {
    const nth = (s.turnMemory.spellsCast[c.seat] ?? 0) + 1;
    const spellsCast = { ...s.turnMemory.spellsCast, [c.seat]: nth };
    const ch = chars(s, o.id);
    const cast = { seat: c.seat, object: o.id, types: ch.types, colors: ch.colors, manaValue: ch.manaValue, subtypes: ch.subtypes, name: ch.name, ...(o.castInfo?.fromZone ? { from: o.castInfo.fromZone } : {}), ...(manaFrom.length ? { manaFrom } : {}) };
    s = { ...s, turnMemory: { ...s.turnMemory, spellsCast, casts: [...(s.turnMemory.casts ?? []), cast] } };
    // engine 0.26.0: names cast this game ("you've cast another spell named Approach of the Second Sun this game")
    const names = s.gameMemory.castNames ?? {};
    s = { ...s, gameMemory: { ...s.gameMemory, castNames: { ...names, [c.seat]: [...(names[c.seat] ?? []), ch.name] } } };
    if (o.castInfo?.fromZone === "command") {
      const gm = s.gameMemory;
      s = { ...s, gameMemory: { ...gm, commanderCasts: { ...gm.commanderCasts, [o.cardId]: commanderTax(s, o.cardId) + 1 } } };
    }
    ev.push({ type: "cast", seat: c.seat, object: o.id, face: o.castInfo?.face ?? 0, nth, ...(o.castInfo?.fromZone ? { from: o.castInfo.fromZone } : {}) });
    // 723.3c, 601.2i (engine 0.31.0): casting a prepare spell's copy unprepares its permanent as the spell becomes cast
    if (o.preparedFrom !== undefined) s = becomeUnprepared(s, ev, o.preparedFrom);
    // 106.6, 603.7a (engine 0.22.0): "When that mana is spent to cast ...": one trigger for each such mana spent (106.6a),
    // controlled by the player who made the mana, waiting like any other triggered ability (603.3)
    for (const r of paid.riders) {
      const effect = (r.spend.rider as JsonObject | undefined)?.effect as Step[] | undefined;
      if (!effect || !r.sourceDef || r.sourceCard === undefined) continue;
      const t: PendingTrigger = { id: s.nextTimestamp, controller: r.controller, source: r.source, sourceCard: r.sourceCard, def: r.sourceDef, face: 0, index: -1, name: r.sourceDef.faces[0].name, trigger: { vars: { spell: [{ o: o.id }] }, moved: {}, effect } };
      s = { ...s, nextTimestamp: s.nextTimestamp + 1, pendingTriggers: [...s.pendingTriggers, t] };
    }
  }
  return s;
}

/**
 * engine 0.22.0 (601.2, 611.2c): the first waiting "next spell you cast this turn" effect of this player's that this
 * spell matches. It is used up as the spell becomes cast (601.2i); a cast that rolls back leaves it waiting.
 */
function nextSpellIndex(s: GameState, seat: Seat, spell: ObjectId): number {
  return (s.turnMemory.nextSpell ?? []).findIndex((n) => n.seat === seat && (n.select === undefined || matches(s, { controller: seat, self: n.source, vars: {}, x: 0, castWith: [] }, { o: spell }, n.select)));
}

function nextSpellFor(s: GameState, seat: Seat, spell: ObjectId): NextSpell | undefined {
  const i = nextSpellIndex(s, seat, spell);
  return i < 0 ? undefined : s.turnMemory.nextSpell![i];
}

function payNonMana(s0: GameState, ev: GameEvent[], c: CastInProgress): GameState {
  let s = s0;
  const o = obj(s, c.object);
  const parts = costPartsOf(s, c, o);
  const self = selfOf(o);
  const picks = [...(c.costPicks ?? [])];
  let chosen: ObjectId[] = [];
  // 118.3, 608.2h: what the costs used ("the sacrificed creature's power"), kept for the effect as $paidTapped and so on.
  const paid: Record<string, Ref[]> = {};
  const note = (k: string, id: ObjectId) => void (paid[k] = [...(paid[k] ?? []), { o: id }]);
  for (const p of parts) {
    if (isChoicePart(p)) chosen = picks.shift() ?? [];
    if ("tap" in p) s = setTapped(s, ev, self, true);
    else if ("untap" in p) s = setTapped(s, ev, self, false);
    else if ("exert" in p) s = exertObject(s, ev, c.seat, self); // 701.43a (engine 0.23.0)
    else if ("payLife" in p) {
      const n = lifeOf(s, c, p);
      s = setSeat(s, c.seat, { life: s.seats[c.seat].life - n });
      ev.push({ type: "lifeLoss", seat: c.seat, amount: n });
    } else if ("tapCreatures" in p || "tapUntapped" in p) {
      for (const id of chosen) {
        s = setTapped(s, ev, id, true);
        note("paidTapped", id);
      }
      chosen = [];
    } else if ("untapTapped" in p) {
      // 602.2 (engine 0.22.0): the chosen tapped permanents untap as the cost is paid
      for (const id of chosen) s = setTapped(s, ev, id, false);
      chosen = [];
    } else if ("removeCounters" in p && (p.removeCounters as any).from !== undefined) {
      // engine 0.30.0 (118.3): the counters chosen from among other permanents
      for (const pick of c.counterPicks ?? []) {
        const now = maybeObj(s, pick.object);
        if (!now) continue;
        const left = (now.counters[pick.kind] ?? 0) - pick.n;
        const counters: Record<string, number> = { ...now.counters, [pick.kind]: left };
        if (left <= 0) delete counters[pick.kind];
        s = setObj(s, { ...now, counters });
        ev.push({ type: "counters", object: pick.object, kind: pick.kind, amount: -pick.n });
      }
    } else if ("removeCounters" in p) {
      const r = p.removeCounters as any;
      const now = obj(s, self);
      const n = typeof r.amount === "number" ? r.amount : 1;
      const counters: Record<string, number> = { ...now.counters, [r.kind]: (now.counters[r.kind] ?? 0) - n };
      if (counters[r.kind] <= 0) delete counters[r.kind];
      s = setObj(s, { ...now, counters });
      ev.push({ type: "counters", object: self, kind: r.kind, amount: -n });
    } else {
      for (const k of ["sacrifice", "discard", "exile", "returnToHand"] as const) {
        if (!(k in p)) continue;
        const spec = (p as any)[k];
        if (spec.all === true) continue; // paid with the fixed parts
        const ids = spec.object === "self" ? [self] : chosen;
        if (spec.object !== "self") chosen = [];
        for (const id of ids) {
          if (!maybeObj(s, id)) continue;
          if (k !== "exile") note(k === "sacrifice" ? "paidSacrificed" : k === "discard" ? "paidDiscarded" : "paidReturned", id);
          // 702.49c (engine 0.33.0): what a returned attacker was attacking (ninjutsu)
          const was = k === "returnToHand" ? s.combat?.attackers.find((x) => x.id === id)?.target : undefined;
          if (was) paid.paidReturnedTarget = [...(paid.paidReturnedTarget ?? []), was];
          let nid: ObjectId;
          [s, nid] = k === "sacrifice" ? sacrificeObject(s, ev, id) : k === "discard" ? discardObject(s, ev, c.seat, id) : moveObject(s, ev, id, k === "exile" ? "exile" : k === "returnToHand" ? "hand" : "graveyard");
          // engine 0.20.0: $paidExiled is the card in exile (a card that wasn't on the battlefield has no last
          // known object to copy, so "create a token that's a copy of it" copies the exiled card: eternalize)
          if (k === "exile") note("paidExiled", maybeObj(s, nid) ? nid : id);
          // 702.29c: discarding the card itself to pay a cycling cost is cycling it
          if (k === "discard" && id === self && o.ability && stackActivatable(o)?.from === "cycling") ev.push({ type: "cycled", seat: c.seat, object: nid, x: c.x ?? 0 });
        }
      }
    }
  }
  s = payFixedParts(s, ev, c.seat, self, parts, c.x ?? 0);
  // 606.4: a loyalty ability's cost adds or removes loyalty counters.
  const a = o.ability ? stackActivatable(o) : null;
  const change = a?.kind === "loyalty" ? (a.loyaltyX ? -(c.x ?? 0) : a.loyalty ?? 0) : 0;
  if (change) {
    const pw = obj(s, self);
    s = setObj(s, { ...pw, counters: { ...pw.counters, loyalty: (pw.counters.loyalty ?? 0) + change } });
    ev.push({ type: "counters", object: self, kind: "loyalty", amount: change });
  }
  if (Object.keys(paid).length && maybeObj(s, c.object)) s = setObj(s, { ...obj(s, c.object), paid });
  return s;
}

// ---------------------------------------------------------------- targets on resolution (608.2b)

/** The stack object's targets that are still legal, and whether it had any. */
/** 115.7, 707.10c: a stack object's target specs with every legal target for each now (for changing targets). */
export function targetSpecsFor(s: GameState, id: ObjectId): { id: string; min: number; max: number; legal: Ref[] }[] {
  const o = obj(s, id);
  const chosen = o.targets ?? {};
  const info = o.castInfo;
  const plan = planFor(s, o, { seat: o.controller, face: o.ability ? o.ability.face : info?.face ?? 0, via: info?.via, modes: modesOf(o), kicked: info?.kicked, kicks: info?.kicks, offspring: info?.offspring, gift: info?.gift, x: xOf(o), targets: chosen });
  const ctx: EvalCtx = { controller: o.controller, self: selfOf(o), vars: { ...chosen }, x: xOf(o) ?? 0, castWith: castWords(info) };
  return plan.specs.map((spec) => ({ id: spec.id, min: spec.min, max: spec.max, legal: legalTargets(s, ctx, o.id, spec) }));
}

export function recheckTargets(s: GameState, o: GameObject): { vars: Record<string, Ref[]>; had: boolean; anyLegal: boolean } {
  const chosen = o.targets ?? {};
  const info = o.castInfo;
  const plan = planFor(s, o, { seat: o.controller, face: o.ability ? o.ability.face : info?.face ?? 0, via: info?.via, modes: modesOf(o), kicked: info?.kicked, kicks: info?.kicks, offspring: info?.offspring, gift: info?.gift, x: xOf(o), targets: chosen });
  // engine 0.33.0 (107.3m): a trigger's X-dependent targets are rechecked with the X its source was cast with
  const src = o.ability && xOf(o) === undefined ? triggerSourceCast(s, o) : undefined;
  const ctx: EvalCtx = { controller: o.controller, self: selfOf(o), vars: { ...(o.ability?.trigger?.vars ?? {}), ...chosen }, x: xOf(o) ?? src?.x ?? 0, castWith: src ? [...new Set([...castWords(info), ...castWords(src)])] : castWords(info) };
  const vars: Record<string, Ref[]> = {};
  let had = false;
  let anyLegal = false;
  for (const [id, refs] of Object.entries(chosen)) {
    const spec = plan.specs.find((x) => x.id === id);
    const still = refs.filter((r) => {
      if ("o" in r && !maybeObj(s, r.o)) return false; // it changed zones: a new object (400.7)
      return !spec || legalTarget(s, ctx, o.id, spec, r);
    });
    if (refs.length) had = true;
    if (still.length) anyLegal = true;
    vars[id] = still;
  }
  return { vars, had, anyLegal };
}

