// Resolving a spell or ability's effect (608.2): the card language's blocks, run one step at a time.
// A step that needs a choice (discard, search, "may", "unless", scry...) returns a Decision and the
// resolution pauses in `state.resolving`; the answer resumes it at the same step. Everything stays plain
// data, so a paused resolution survives JSON, replays and rewinds like the rest of the state.
/* eslint-disable @typescript-eslint/no-explicit-any -- scripts are checked by validate.ts before they get here */

import { phaseOut } from "../phasing";
import { castableFaces, playableLandFaces } from "../cards";
import { bearerCandidates, ringTempts } from "../ring";
import { becomePrepared, becomeUnprepared } from "../prepare";
import { becomeMonarch, energyOf, payEnergy } from "../monarch";
import { increaseSpeed } from "../speed";
import { chars, controllerOf, hasKeyword, playerAbilities, rulesInForce } from "../chars";
import { addEffect, continuousFrom, freezeExcept, type NewEffect } from "../effects";
import { creatureTypeNamed } from "../creature-types";
import { copiableValues, isCreatureType } from "../layers";
import { pmapDelete, pmapGet, pmapSet } from "../pmap";
import { completeDungeon, dungeonChoices, dungeonOf, enterDungeon, moveMarker, nextRooms, roomName, takeInitiative } from "../dungeons";
import { planAutoPay, parseCost, payFromPool, addToPool, bundleOf, COLORS, type PayStep } from "../mana";
import { eliminate } from "../players";
import { cantBeSacrificed, cantLose, cantWin, damageUnpreventable, landsPerTurn, lifeFloor, lifeLocked, manaMultiplier } from "../restrictions";
import { nextFloat, nextInt, shuffled } from "../rng";
import { ceaseToExist, freshStatus, makeCardCopy, maybeObj, nextDecisionId, pairedOf, obj, setObj, setSeat, setTapped, spendShield } from "../state";
import { addRestricted, noteOrigins } from "../spend";
import { addShield, createTokens, destroyObject, discardObject, drawCard, sacrificeObject, gainLife, lifeLossAfterReplacement, millAfterReplacement, moveObject, putCounters, replaceEvent, simultaneously } from "../replace";
import { flushTriggers, tapForManaTriggers } from "../triggers";
import type { CardDef, ChosenValues, Choice, Decision, DelayedTrigger, GameEvent, GameObject, GameState, ManaType, NextSpell, ObjectId, PendingTrigger, PlayerControl, ProposedEvent, ReplacementInstance, Resolution, Seat, Step as TurnStep, Task, ZoneName } from "../types";
import { BLOCK_BY_NAME } from "./blocks";
import { cantBeCountered, costParts, giftSteps, landTypes, manaAbilitiesOf, manaPart, spendOf } from "./abilities";
import { apnap, turnOrderFrom, charsOf, manaReader, isObjRef, matches, numberOf, objIds, refKey, refsOf, seatOf, seatsOf, selectAll, test, topOfLibrary, valRefs, type EvalCtx } from "./eval";
import type { Json, JsonObject, Ref, Step, Val } from "./script-types";
import { LANGUAGE_VERSION } from "./script-types";
import { BUILT_IN_TOKENS, tokenDef, tokenFits } from "./tokens";
import type { TokenScript } from "./script-types";

type A = Record<string, any>;
type Ask = { decision: Omit<Decision, "id">; data: Val | null };
export type Out = { s: GameState; push?: Step[]; bind?: Record<string, Val>; ask?: Ask };
type Handler = (s: GameState, ev: GameEvent[], ctx: EvalCtx & { r: Resolution }, args: A, answer: Choice | undefined, data: Val | null) => Out | string;

/** Mana sources a seat can tap without sacrificing anything (set by the engine, which owns that logic). */
let manaSourcesFor: (s: GameState, seat: Seat, convoke: boolean) => import("../mana").ManaSource[] = () => [];
export function setManaSourceProvider(f: typeof manaSourcesFor) {
  manaSourcesFor = f;
}

/**
 * Casting a card in the middle of a resolution (608.2g; cascade, "you may cast that card"); set by the engine.
 * `free`: without paying its mana cost (118.9). `checkpoint`: the state a cancelled cast goes back to.
 */
let castFree: (s: GameState, ev: GameEvent[], seat: Seat, id: ObjectId, opts?: { free?: boolean; checkpoint?: GameState; gainsHaste?: boolean; via?: string; transformed?: boolean; exileAfter?: boolean }) => GameState = (s) => s;
export function setCastProvider(f: typeof castFree) {
  castFree = f;
}

/** A stack object's target specs and their legal targets now (115.7; set by the engine, which owns casting). */
let targetSpecs: (s: GameState, id: ObjectId) => { id: string; min: number; max: number; legal: Ref[] }[] = () => [];
export function setTargetProvider(f: typeof targetSpecs) {
  targetSpecs = f;
}

// ---------------------------------------------------------------- the loop

export function ctxOf(r: Resolution): EvalCtx & { r: Resolution } {
  return { controller: r.controller, self: r.self, vars: r.vars, x: r.x, castWith: r.castWith, moved: r.moved, r };
}

/** Runs the resolution until it finishes or needs a choice. */
export function runResolution(s0: GameState, ev: GameEvent[]): GameState {
  let s = s0;
  for (let guard = 0; guard < 10_000; guard++) {
    const r = s.resolving;
    if (!r || s.over) return s;
    if (r.todo.length === 0) return finishResolution(s, ev);
    const [task, ...rest] = r.todo;
    s = { ...s, resolving: { ...r, todo: rest } };
    if ("bind" in task) {
      s = { ...s, resolving: { ...s.resolving!, vars: { ...s.resolving!.vars, [task.bind]: task.value } } };
      continue;
    }
    const out = execute(s, ev, task.step, undefined, null);
    if (typeof out === "string") throw new Error(`effect step refused without an answer: ${out}`);
    s = apply(out, task.step, ev);
    // 603.2: abilities trigger as each step's events happen (they wait to go on the stack, 603.3).
    s = flushTriggers(s, ev);
    if (s.pendingDecision) return s;
  }
  throw new Error("a resolution ran 10,000 steps (loop guard, 104.4b)");
}

/** Feeds an answer to the step the resolution is waiting on. A string is a refusal (the decision stays). */
export function answerResolution(s0: GameState, ev: GameEvent[], choice: Choice): GameState | string {
  const r = s0.resolving;
  if (!r?.waiting) return "nothing is waiting for an answer";
  const local: GameEvent[] = [];
  const out = execute({ ...s0, resolving: { ...r, waiting: null }, pendingDecision: null }, local, r.waiting.step, choice, r.waiting.data);
  if (typeof out === "string") return out;
  ev.push(...local);
  const s = flushTriggers(apply(out, r.waiting.step, ev, local), ev);
  if (s.pendingDecision) return s;
  return runResolution(s, ev);
}

function apply(out: Out, step: Step, ev: GameEvent[], local?: GameEvent[]): GameState {
  let s = out.s;
  const r = s.resolving;
  if (!r) return s;
  let next: Resolution = r;
  const moved = { ...r.moved };
  for (const e of local ?? ev) if (e.type === "zoneChange") moved[e.oldId] = e.newId;
  next = { ...next, moved };
  if (out.bind) next = { ...next, vars: { ...next.vars, ...out.bind } };
  if (out.push?.length) next = { ...next, todo: [...out.push.map((st): Task => ({ step: st })), ...next.todo] };
  if (out.ask) {
    const [s1, id] = nextDecisionId(s);
    s = s1;
    next = { ...next, waiting: { step, data: out.ask.data } };
    s = { ...s, pendingDecision: { ...out.ask.decision, id } as Decision };
  }
  s = { ...s, resolving: next };
  // The resolving object can be gone if its controller lost mid-resolution (Door to Nothingness on yourself). A
  // spell that moved itself (engine 0.24.0: "Shuffle Black Sun's Zenith into its owner's library") keeps resolving.
  if (!maybeObj(s, next.object) && !s.over && (s.seats[next.controller]?.lost || !moved[next.object])) return { ...s, resolving: null, pendingDecision: s.pendingDecision && next.waiting ? null : s.pendingDecision };
  return s;
}

/** Runs one effect step. With no answer a step that needs a choice returns `ask`; called again with the answer, it finishes. */
export function execute(s: GameState, ev: GameEvent[], step: Step, answer: Choice | undefined, data: Val | null): Out | string {
  const ctx = ctxOf(s.resolving!);
  if ("if" in step) {
    const branch = test(s, ctx, step.if as Json) ? step.then : step.else;
    return { s, push: (branch as Step[] | undefined) ?? [] };
  }
  const [name] = Object.keys(step);
  const def = BLOCK_BY_NAME[name];
  let args = step[name] as A;
  if (def?.shorthand && (args === null || typeof args !== "object" || Array.isArray(args))) args = { [def.shorthand]: args };
  if (name === "let") {
    const bind: Record<string, Val> = {};
    for (const [k, e] of Object.entries(args)) {
      const c2 = { ...ctx, vars: { ...ctx.vars, ...bind } };
      // engine 0.27.0: { test: <condition> } binds true or false
      bind[k] = e && typeof e === "object" && !Array.isArray(e) && "test" in e ? test(s, c2, (e as JsonObject).test as Json) : numberOf(s, c2, e as Json);
    }
    return { s, bind };
  }
  if (name === "targets") return { s }; // chosen while casting (601.2c)
  const h = HANDLERS[name];
  if (!h || def?.runs !== "now") {
    ev.push({ type: "notYet", block: name, runs: def?.runs ?? "later", object: ctx.r.object });
    return { s };
  }
  return h(s, ev, ctx, args, answer, data);
}

/** 608.2n, 608.2k: an instant or sorcery goes to its owner's graveyard; an ability ceases to exist. */
function finishResolution(s0: GameState, ev: GameEvent[]): GameState {
  const r = s0.resolving!;
  const s: GameState = { ...s0, resolving: null };
  const o = maybeObj(s, r.object);
  if (!o || o.zone !== "stack") return s;
  if (o.ability) return ceaseToExist(s, ev, o.id);
  // 715.4: an Adventure that resolves is exiled, and its owner may cast the creature later.
  if (o.def.layout === "adventure" && o.castInfo?.face === 1 && o.castInfo.via !== "flashback") return moveObject(s, ev, o.id, "exile", { onAdventure: true })[0];
  if (o.castInfo?.fromZone === "hand" && !o.isCopy && chars(s, o.id).keywords.some((k) => k.keyword === "rebound")) return rebound(s, ev, o);
  if (!o.isCopy && chars(s, o.id).keywords.some((k) => k.keyword === "paradigm")) return paradigm(s, ev, o);
  // 702.27a (engine 0.33.0): a spell whose buyback cost was paid goes to its owner's hand as it resolves
  if (o.castInfo?.boughtBack) return leaveStack(s, ev, o.id, "hand");
  return leaveStack(s, ev, o.id, "graveyard");
}

/**
 * 702.88a (engine 0.18.0): rebound. "If this spell was cast from your hand, instead of putting it into your
 * graveyard as it resolves, exile it and, at the beginning of your next upkeep, you may cast this card from
 * exile without paying its mana cost."
 */
function rebound(s0: GameState, ev: GameEvent[], o: GameObject): GameState {
  const [s, id] = moveObject(s0, ev, o.id, "exile");
  const card = maybeObj(s, id);
  if (card?.zone !== "exile") return s;
  const d: DelayedTrigger = {
    id: s.nextTimestamp,
    controller: o.controller,
    source: id,
    sourceCard: card.cardId,
    def: card.def,
    when: { event: "beginStep", step: "upkeep", player: "you" },
    effect: [{ may: { prompt: `Cast ${card.def.faces[0].name} from exile without paying its mana cost? (rebound)`, do: [{ castSpell: { objects: "$__rebound", free: true, optional: false } }] } }],
    vars: { __rebound: [{ o: id }] },
    moved: {},
  };
  ev.push({ type: "delayedCreated", seat: o.controller, source: id });
  return { ...s, nextTimestamp: s.nextTimestamp + 1, delayedTriggers: [...s.delayedTriggers, d] };
}

/**
 * 702.191a (engine 0.34.0): paradigm. "Then exile this sorcery. After you first resolve a spell with this name, you
 * may cast a copy of it from exile without paying its mana cost at the beginning of each of your first main phases."
 */
function paradigm(s0: GameState, ev: GameEvent[], o: GameObject): GameState {
  const name = chars(s0, o.id).name;
  const [s, id] = moveObject(s0, ev, o.id, "exile");
  const card = maybeObj(s, id);
  if (card?.zone !== "exile") return s;
  // only the first one of this name its controller resolves sets up the trigger
  if (s.delayedTriggers.some((d) => d.forever && d.controller === o.controller && d.def.faces[0].name === card.def.faces[0].name) || !name) return s;
  const d: DelayedTrigger = {
    id: s.nextTimestamp,
    controller: o.controller,
    source: id,
    sourceCard: card.cardId,
    def: card.def,
    when: { event: "beginStep", step: "main1", player: "you", nth: 1 },
    effect: [{ may: { prompt: `Cast a copy of ${card.def.faces[0].name} without paying its mana cost? (paradigm)`, do: [{ castSpell: { objects: "$__paradigm", free: true, copy: true, optional: false } }] } }],
    vars: { __paradigm: [{ o: id }] },
    moved: {},
    forever: true,
  };
  ev.push({ type: "delayedCreated", seat: o.controller, source: id });
  return { ...s, nextTimestamp: s.nextTimestamp + 1, delayedTriggers: [...s.delayedTriggers, d] };
}

/** A spell leaving the stack without resolving, or after: flashback exiles it wherever it was going (702.34a). */
export function leaveStack(s: GameState, ev: GameEvent[], id: ObjectId, to: "graveyard" | "hand" | "exile" | "library", where: { bottom?: boolean; fromTop?: number } = {}): GameState {
  return leaveStackId(s, ev, id, to, where)[0];
}

/** engine 0.37.0: leaveStack, also giving the card's new id (null when a copy or an ability ceases to exist). */
export function leaveStackId(s: GameState, ev: GameEvent[], id: ObjectId, to: "graveyard" | "hand" | "exile" | "library", where: { bottom?: boolean; fromTop?: number } = {}): [GameState, ObjectId | null] {
  const o = obj(s, id);
  if (o.ability || o.isCopy) return [ceaseToExist(s, ev, id), null]; // 707.10a: a copy of a spell off the stack ceases to exist
  // 702.180c (engine 0.29.0): so does harmonize
  if (o.castInfo?.via === "flashback" || o.castInfo?.via === "harmonize") return moveObject(s, ev, id, "exile");
  // engine 0.29.0 (614.1a): "If a spell cast this way would be put into a graveyard, exile it instead" (The Great Work)
  if (o.castInfo?.exileAfter && to === "graveyard") return moveObject(s, ev, id, "exile");
  // 702.127a (engine 0.25.0): an aftermath half cast from a graveyard is exiled whenever it would leave the stack
  if (o.castInfo?.fromZone === "graveyard" && o.def.script?.faces[o.castInfo.face]?.abilities.some((a) => a.kind === "keyword" && (a as { keyword?: string }).keyword === "aftermath")) return moveObject(s, ev, id, "exile");
  return moveObject(s, ev, id, to, to === "library" ? where : {});
}

// ---------------------------------------------------------------- helpers

const one = (refs: Ref[]) => refs[0];
const objectsArg = (s: GameState, ctx: EvalCtx, a: A): Ref[] => {
  if (a.select !== undefined) return selectAll(s, ctx, a.select);
  return refsOf(s, ctx, a.objects ?? a.object);
};
// 702.26b: phased-out permanents can't be affected
const liveIds = (s: GameState, refs: Ref[]) => objIds(refs).filter((id) => { const o = maybeObj(s, id); return !!o && !o.status.phasedOut; });
const onField = (s: GameState, refs: Ref[]) => liveIds(s, refs).filter((id) => obj(s, id).zone === "battlefield");
const asRefs = (ids: ObjectId[]): Ref[] => ids.map((o) => ({ o }));
const bindAs = (a: A, v: Val): Record<string, Val> | undefined => (typeof a.as === "string" ? { [a.as]: v } : undefined);

function decision(d: Omit<Decision, "id" | "options" | "hiddenFromOthers"> & Partial<Pick<Decision, "options" | "hiddenFromOthers">>): Omit<Decision, "id"> {
  return { options: [], hiddenFromOthers: false, ...d };
}

function moveAll(s0: GameState, ev: GameEvent[], ids: ObjectId[], to: Parameters<typeof moveObject>[3], opts: Parameters<typeof moveObject>[4] = {}): [GameState, ObjectId[]] {
  let s = s0;
  const out: ObjectId[] = [];
  for (const id of ids) {
    if (!maybeObj(s, id)) continue;
    if (obj(s, id).zone === "stack") {
      // engine 0.37.0: a spell moved off the stack is bound and linked like any other moved card (Knowledge Pool)
      let sid: ObjectId | null;
      [s, sid] = leaveStackId(s, ev, id, to === "battlefield" || to === "command" || to === "stack" ? "exile" : (to as "graveyard" | "hand" | "exile" | "library"), { bottom: opts.bottom, fromTop: opts.fromTop });
      if (sid !== null && maybeObj(s, sid)) out.push(sid);
      continue;
    }
    const tok = obj(s, id);
    if (tok.isToken && tok.zone !== "battlefield") continue; // 111.8 (engine 0.33.0)
    let nid: ObjectId;
    [s, nid] = moveObject(s, ev, id, to, opts);
    out.push(nid);
  }
  return [s, out];
}

/** 701.21a: sacrifices permanents (each one's controller sacrifices it), with a `sacrificed` event each. */
function sacrificeAll(s0: GameState, ev: GameEvent[], ids: ObjectId[]): [GameState, ObjectId[]] {
  let s = s0;
  const out: ObjectId[] = [];
  simultaneously(s0, () => {
    for (const id of ids) {
      if (maybeObj(s, id)?.zone !== "battlefield") continue;
      let nid: ObjectId;
      [s, nid] = sacrificeObject(s, ev, id);
      out.push(nid);
    }
  });
  return [s, out];
}

/** Puts cards on top of their owners' libraries so that list[0] ends up on top. */
function putOnTop(s0: GameState, ev: GameEvent[], ids: ObjectId[]): GameState {
  let s = s0;
  for (const id of [...ids].reverse()) if (maybeObj(s, id)) [s] = moveObject(s, ev, id, "library");
  return s;
}

function putOnBottom(s0: GameState, ev: GameEvent[], ids: ObjectId[]): GameState {
  let s = s0;
  for (const id of ids) if (maybeObj(s, id)) [s] = moveObject(s, ev, id, "library", { bottom: true });
  return s;
}

function chooseCount(s: GameState, ctx: EvalCtx, a: A, available: number): { min: number; max: number } {
  if (a.count !== undefined) {
    // engine 0.35.0: `{ max: [a, b] }` is the number expression "the greater of", not a range
    if (typeof a.count === "object" && a.count !== null && ("min" in a.count || "max" in a.count) && !("max" in a.count && Array.isArray(a.count.max) && !("min" in a.count))) {
      const min = a.count.min === undefined ? 0 : numberOf(s, ctx, a.count.min);
      const max = a.count.max === undefined ? available : numberOf(s, ctx, a.count.max);
      return { min: Math.min(min, available), max: Math.min(max, available) };
    }
    const n = Math.min(numberOf(s, ctx, a.count), available);
    return { min: n, max: n };
  }
  const min = a.min === undefined ? (a.max === undefined ? Math.min(1, available) : 0) : numberOf(s, ctx, a.min);
  const max = a.max === undefined ? Math.max(min, 1) : numberOf(s, ctx, a.max);
  return { min: Math.min(min, available), max: Math.min(max, available) };
}

/** Checks a chooseObjects answer: right count, no repeats, all from the candidates. */
function pickObjects(answer: Choice | undefined, candidates: ObjectId[], min: number, max: number): ObjectId[] | string {
  if (!answer || !("objects" in answer)) return "choose the objects";
  const picked = answer.objects;
  if (new Set(picked).size !== picked.length) return "an object was chosen twice";
  if (picked.length < min || picked.length > max) return min === max ? `choose exactly ${min}` : `choose between ${min} and ${max}`;
  if (!picked.every((id) => candidates.includes(id))) return "that can't be chosen";
  return picked;
}

const idsData = (ids: ObjectId[]): Val => ids.map((o) => ({ o }));
const dataIds = (d: Val | null): ObjectId[] => objIds(valRefs(d ?? []));

/** Damage (120.3): to a creature it's marked, to a planeswalker it removes loyalty, to a player it's life loss. */
export function dealDamage(s0: GameState, ev: GameEvent[], source: ObjectId, to: Ref, amount: number, opts: { combat?: boolean } = {}): [GameState, number] {
  if (amount <= 0) return [s0, 0];
  let s = s0;
  const src = charsOf(s, source);
  const unpreventable = damageUnpreventable(s, source, !!opts.combat); // 615.12 (engine 0.33.0)
  if ("o" in to) {
    const o = maybeObj(s, to.o);
    if (!o || o.zone !== "battlefield") return [s, 0];
    const c = chars(s, to.o);
    if (src && !unpreventable && protectedFrom(c.keywords, src.colors, { s, id: source, holder: c.controller })) return [s, 0]; // 702.16e: damage is prevented
  } else if (s.seats[to.p]?.lost) return [s, 0];
  // 702.16e (engine 0.20.0): damage to a player with protection from its source is prevented too
  else if (src && !unpreventable && protectedFrom(playerAbilities(s, to.p), src.colors, { s, id: source, holder: to.p })) return [s, 0];
  // 614, 615: replacement and prevention effects (doubling, "prevent the next 3", Fog) see the damage first.
  const [s1, p] = replaceEvent(s, ev, { kind: "damage", source, to, amount, combat: !!opts.combat });
  s = s1;
  if (!p || p.kind !== "damage" || p.amount <= 0) return [s, 0];
  // 122.1c (engine 0.34.0): a shield counter is removed instead (unless the damage can't be prevented)
  if ("o" in p.to && !unpreventable) {
    const shielded = spendShield(s, ev, p.to.o);
    if (shielded) return [shielded, 0];
  }
  return dealDamageNow(s, ev, p.source, p.to, p.amount, opts);
}

/**
 * 120.4a, 120.10 (engine 0.19.0): how much damage would be lethal to this permanent: a creature's toughness minus
 * the damage marked on it (1 at most from a deathtouch source, with `deathtouch`), a planeswalker's loyalty, a
 * battle's defense. With several of those types, the smallest (so the excess is the greatest).
 */
export function lethalDamage(s: GameState, id: ObjectId, source: ObjectId, deathtouch: boolean): number {
  const o = obj(s, id);
  const c = chars(s, id);
  const out: number[] = [];
  if (c.types.includes("Creature")) {
    const left = Math.max(0, (c.toughness ?? 0) - o.damage);
    out.push(deathtouch && charsOf(s, source)?.keywords.some((k) => k.keyword === "deathtouch") ? Math.min(left, 1) : left);
  }
  if (c.types.includes("Planeswalker")) out.push(o.counters.loyalty ?? 0);
  if (c.types.includes("Battle")) out.push(o.counters.defense ?? 0);
  return out.length ? Math.min(...out) : 0;
}

/**
 * 303.4i (engine 0.19.0): an Aura put onto the battlefield attached to an object enters only if it could legally
 * enchant it (its enchant ability, protection); otherwise it stays where it is. Anything else may always enter.
 */
function auraMayEnter(s: GameState, ctx: EvalCtx, id: ObjectId, host: ObjectId | null, controller: Seat): boolean {
  const c = charsOf(s, id);
  if (!c?.subtypes.includes("Aura")) return true;
  if (host === null) return false;
  const o = obj(s, id);
  const en = o.def.script?.faces[o.status.upFace ?? 0]?.abilities.find((x) => x.kind === "keyword" && x.keyword === "enchant") as { select?: Json } | undefined;
  if (!en?.select || !matches(s, { ...ctx, controller, self: id }, { o: host }, en.select)) return false;
  const hc = chars(s, host);
  return !protectedFrom(hc.keywords, c.colors, { s, id, holder: hc.controller });
}

/**
 * 701.3a-c: attaches one Aura, Equipment or Fortification. engine 0.30.0: to a player too (an Aura with enchant player,
 * 303.4), and an attachment that couldn't legally be attached there doesn't move (701.3b): an Aura must fit its
 * enchant ability, an Equipment a creature (301.5c), a Fortification a land (301.6). Attaching to what it's already
 * on does nothing (701.3c).
 */
function attachOne(s: GameState, ev: GameEvent[], ctx: EvalCtx, what: ObjectId, toArg: Json): GameState {
  const ref = refsOf(s, ctx, toArg)[0];
  if (!ref) return s;
  const o = obj(s, what);
  const c = chars(s, what);
  // its enchant ability as it is now (Animate Dead's changes, 613.1f; bestow's, 702.103b)
  const en = c.subtypes.includes("Aura") ? (c.keywords.find((k) => k.keyword === "enchant") as { select?: Json } | undefined) : undefined;
  const fits = (r: Ref) => !en?.select || matches(s, { ...ctx, controller: c.controller, self: what }, r, en.select);
  if ("p" in ref) {
    if (!c.subtypes.includes("Aura") || o.attachedPlayer === ref.p || s.seats[ref.p]?.lost || !fits(ref)) return s;
    return { ...setObj(s, { ...o, attachedTo: null, attachedPlayer: ref.p, timestamp: s.nextTimestamp }), nextTimestamp: s.nextTimestamp + 1 };
  }
  const to = ref.o;
  if (to === what || maybeObj(s, to)?.zone !== "battlefield" || o.attachedTo === to) return s;
  const hc = chars(s, to);
  if (c.subtypes.includes("Aura") && !fits(ref)) return s;
  if (c.subtypes.includes("Equipment") && (!hc.types.includes("Creature") || (c.types.includes("Creature") && !c.keywords.some((k) => k.keyword === "reconfigure")))) return s; // 301.5c, 702.151b
  if (c.subtypes.includes("Fortification") && !hc.types.includes("Land")) return s;
  ev.push({ type: "attached", object: what, to });
  // 701.3a: attaching gives it a new timestamp (613.7e).
  const { attachedPlayer: _gone, ...rest } = o;
  void _gone;
  return { ...setObj(s, { ...rest, attachedTo: to, timestamp: s.nextTimestamp }), nextTimestamp: s.nextTimestamp + 1 };
}

/**
 * 303.4f (engine 0.33.0): an Aura put onto the battlefield by an effect that doesn't say what it will enchant: the
 * player it enters under chooses a permanent it could legally enchant (not one entering at the same time). An Aura
 * with nothing to enchant stays where it is. One question per Aura with a choice; picks ride in the step's data.
 * Returns the Auras' hosts (null = stays) or a question.
 */
function chooseAuraHosts(s: GameState, ctx: EvalCtx, ids: ObjectId[], controllerOf: (id: ObjectId) => Seat, answer: Choice | undefined, data: Val | null): { hosts: Map<ObjectId, ObjectId | null> } | { ask: Ask } | string {
  const auras = ids.filter((id) => charsOf(s, id)?.subtypes.includes("Aura"));
  const hosts = new Map<ObjectId, ObjectId | null>();
  if (!auras.length) return { hosts };
  const picks: [ObjectId, ObjectId | null][] = typeof data === "string" && data.startsWith("aura:") ? JSON.parse(data.slice(5)) : [];
  for (const [a, h] of picks) hosts.set(a, h);
  let pending = answer;
  for (const id of auras) {
    if (hosts.has(id)) continue;
    const seat = controllerOf(id);
    const legal = s.zones.battlefield.filter((h) => h !== id && auraMayEnter(s, ctx, id, h, seat));
    if (legal.length <= 1) {
      hosts.set(id, legal[0] ?? null);
      continue;
    }
    if (!pending) {
      const name = obj(s, id).def.faces[obj(s, id).status.upFace ?? 0]?.name ?? "the Aura";
      return { ask: { decision: decision({ seat, kind: "chooseObjects", purpose: "choose", prompt: `Choose what ${name} enchants as it enters`, candidates: legal, min: 1, max: 1, default: { objects: [legal[0]] } }), data: `aura:${JSON.stringify([...hosts])}` } };
    }
    if (!("objects" in pending) || pending.objects.length !== 1 || !legal.includes(pending.objects[0])) return "choose one permanent the Aura can enchant";
    hosts.set(id, pending.objects[0]);
    pending = undefined;
  }
  return { hosts };
}

/** 303.4f (engine 0.33.0): moves objects onto the battlefield, Auras attached to their chosen hosts (others never attach). */
function enterWithAuras(s0: GameState, ev: GameEvent[], ids: ObjectId[], hosts: Map<ObjectId, ObjectId | null>, opts: Parameters<typeof moveObject>[4]): [GameState, ObjectId[]] {
  const plain = ids.filter((id) => !hosts.has(id));
  let [s, moved] = moveAll(s0, ev, plain, "battlefield", opts);
  for (const [id, host] of hosts) {
    if (host === null) continue;
    let one: ObjectId[];
    [s, one] = moveAll(s, ev, [id], "battlefield", opts);
    s = attachOnEntry(s, ev, one, host);
    moved = [...moved, ...one];
  }
  return [s, moved];
}

/** 303.4i, 301.5e (engine 0.19.0): Auras enter attached to the host; Equipment too when it could equip it; others unattached (303.4h). */
function attachOnEntry(s0: GameState, ev: GameEvent[], ids: ObjectId[], host: ObjectId): GameState {
  let s = s0;
  for (const id of ids) {
    if (maybeObj(s, id)?.zone !== "battlefield" || maybeObj(s, host)?.zone !== "battlefield" || id === host) continue;
    const c = chars(s, id);
    const hc = chars(s, host);
    const ok = c.subtypes.includes("Aura") || (c.subtypes.includes("Equipment") && !c.types.includes("Creature") && hc.types.includes("Creature") && !protectedFrom(hc.keywords, c.colors, { s, id, holder: hc.controller }));
    if (!ok) continue;
    s = setObj(s, { ...obj(s, id), attachedTo: host });
    ev.push({ type: "attached", object: id, to: host });
  }
  return s;
}

/**
 * engine 0.19.0: which counters to take, kind by kind. `upTo`: for each kind a number from 0 up to what is there
 * (and what's left of `total`); otherwise `total` counters (1 for "a counter"), the kind asked only when there are
 * several to pick from. Progress between questions rides in the waiting step's data.
 */
function perKind(s: GameState, ctx: EvalCtx, kinds: [string, number][], total: number, upTo: boolean, answer: Choice | undefined, data: Val | null, verb: string): Out | string | { picks: Record<string, number> } {
  const seat = ctx.controller;
  if (!upTo) {
    if (kinds.length === 0) return { picks: {} };
    if (kinds.length === 1 || total >= kinds.reduce((n, [, c]) => n + c, 0)) {
      let left = total;
      const picks: Record<string, number> = {};
      for (const [k, n] of kinds) {
        picks[k] = Math.min(n, left);
        left -= picks[k];
      }
      return { picks };
    }
    if (!answer) return { s, ask: { decision: decision({ seat, kind: "chooseModes", purpose: "option", prompt: `Choose the kind of counter to ${verb}: ${kinds.map(([k]) => k).join(", ")}`, min: 1, max: 1, default: { modes: [0] } }), data: null } };
    if (!("modes" in answer) || answer.modes.length !== 1 || !Number.isInteger(answer.modes[0]) || !kinds[answer.modes[0]]) return `choose a kind (modes: [index]): ${kinds.map(([k]) => k).join(", ")}`;
    const [k, n] = kinds[answer.modes[0]];
    return { picks: { [k]: Math.min(n, total) } };
  }
  const prog = typeof data === "string" ? (JSON.parse(data) as { i: number; picks: Record<string, number> }) : { i: 0, picks: {} as Record<string, number> };
  if (answer) {
    const [k, n] = kinds[prog.i];
    const left = total - Object.values(prog.picks).reduce((x, y) => x + y, 0);
    const max = Math.min(n, left);
    if (!("number" in answer) || !Number.isInteger(answer.number) || answer.number < 0 || answer.number > max) return `choose a whole number from 0 to ${max}`;
    prog.picks = { ...prog.picks, [k]: answer.number };
    prog.i++;
  }
  const left = total - Object.values(prog.picks).reduce((x, y) => x + y, 0);
  if (prog.i >= kinds.length || left <= 0) return { picks: prog.picks };
  const [k, n] = kinds[prog.i];
  const max = Math.min(n, left);
  return { s, ask: { decision: decision({ seat, kind: "chooseNumber", prompt: `How many ${k} counters to ${verb} (0 to ${max})?`, min: 0, max, default: { number: max } }), data: JSON.stringify(prog) } };
}

/** Removes these counters from an object (as many as it has), one event per kind. */
function takeCounters(s0: GameState, ev: GameEvent[], id: ObjectId, picks: Record<string, number>): GameState {
  const o = obj(s0, id);
  const counters = { ...o.counters };
  for (const [kind, want] of Object.entries(picks)) {
    const have = counters[kind] ?? 0;
    const n = Math.min(have, want);
    if (n <= 0) continue;
    counters[kind] = have - n;
    if (counters[kind] === 0) delete counters[kind];
    ev.push({ type: "counters", object: id, kind, amount: -n, total: have - n });
  }
  return setObj(s0, { ...o, counters });
}

/** The damage itself, once replacement and prevention effects are done. */
function dealDamageNow(s0: GameState, ev: GameEvent[], source: ObjectId, to: Ref, amount: number, opts: { combat?: boolean }): [GameState, number] {
  let s = s0;
  const src = charsOf(s, source);
  if ("o" in to) {
    const o = maybeObj(s, to.o);
    if (!o || o.zone !== "battlefield") return [s, 0];
    const c = chars(s, to.o);
    if (c.types.includes("Creature")) {
      const deathtouch = !!src?.keywords.some((k) => k.keyword === "deathtouch");
      // 702.90b, 702.80a: damage from a source with infect or wither is dealt to a creature as -1/-1 counters
      const asCounters = !!src?.keywords.some((k) => k.keyword === "infect" || k.keyword === "wither");
      s = setObj(s, { ...o, damage: o.damage + (asCounters ? 0 : amount), deathtouchHit: o.deathtouchHit || deathtouch });
      if (asCounters) s = putCounters(s, ev, to, "-1/-1", amount, src?.controller);
    }
    if (c.types.includes("Planeswalker")) {
      const now = obj(s, to.o);
      s = setObj(s, { ...now, counters: { ...now.counters, loyalty: Math.max(0, (now.counters.loyalty ?? 0) - amount) } });
    }
    // 120.3h, 310.6 (engine 0.32.0): damage dealt to a battle removes that many defense counters from it
    if (c.types.includes("Battle")) {
      const now = obj(s, to.o);
      const have = now.counters.defense ?? 0;
      const n = Math.min(have, amount);
      if (n > 0) {
        const counters: Record<string, number> = { ...now.counters, defense: have - n };
        if (counters.defense === 0) delete counters.defense;
        s = setObj(s, { ...now, counters });
        ev.push({ type: "counters", object: to.o, kind: "defense", amount: -n, total: have - n });
      }
    }
  } else {
    if (s.seats[to.p]?.lost) return [s, 0];
    // 702.90b: damage from a source with infect is dealt to a player as poison counters, not life loss
    if (src?.keywords.some((k) => k.keyword === "infect")) s = putCounters(s, ev, to, "poison", amount, src.controller);
    else if (!lifeLocked(s, to.p, "lose")) {
      // 119.3a: damage makes its player lose that much life (not while their life total can't change, 119.10)
      // engine 0.22.0: the life lost after replacement effects ("they lose twice that much life instead", Bloodletter)
      let loss: number;
      [s, loss] = lifeLossAfterReplacement(s, ev, to.p, amount);
      const before = s.seats[to.p].life;
      // engine 0.21.0 (Angel's Grace): damage that would take the life total below 1 takes it to 1 instead
      const after = before - loss < 1 && lifeFloor(s, to.p) ? 1 : before - loss;
      s = setSeat(s, to.p, { life: after });
      if (before - after > 0) ev.push({ type: "lifeLoss", seat: to.p, amount: before - after });
    }
    // 702.164c: a player dealt combat damage by a creature with toxic N also gets N poison counters (toxic adds up)
    const toxic = opts.combat ? (src?.keywords ?? []).reduce((n, k) => n + (k.keyword === "toxic" ? Number((k as { amount?: number }).amount ?? 0) : 0), 0) : 0;
    if (toxic > 0) s = putCounters(s, ev, to, "poison", toxic, src?.controller);
    // 903.10a, 704.6c: combat damage a commander deals to a player is counted, per commander card.
    const from = maybeObj(s, source);
    if (opts.combat && from?.isCommander) {
      const total = (s.seats[to.p].commanderDamage[from.cardId] ?? 0) + amount;
      s = setSeat(s, to.p, { commanderDamage: { ...s.seats[to.p].commanderDamage, [from.cardId]: total } });
      ev.push({ type: "commanderDamage", seat: to.p, card: from.cardId, total });
    }
  }
  ev.push({ type: "damage", source, to, amount, ...(opts.combat ? { combat: true } : {}) });
  // 702.15b: lifelink. The source's controller gains that much life.
  if (src?.keywords.some((k) => k.keyword === "lifelink")) s = gainLife(s, ev, src.controller, amount);
  return [s, amount];
}

/**
 * 702.16a: does one of these protection keywords cover the source? `from` is "everything", a list of colors
 * (with "colorless" and "multicolored", engine 0.15.0), or a selector the source object must match (engine
 * 0.15.0: "protection from creatures", "from Humans"); `source` lets a selector be checked.
 */
function protectedFrom(keywords: { keyword: string; [k: string]: unknown }[], colors: string[], source?: { s: GameState; id: ObjectId; holder?: Seat }): boolean {
  return keywords.some((k) => {
    if (k.keyword !== "protection") return false;
    if (k.from === "everything") return true;
    if (k.from && typeof k.from === "object" && !Array.isArray(k.from)) {
      if (!source || !maybeObj(source.s, source.id)) return false;
      return matches(source.s, { controller: source.holder ?? 0, self: source.id, vars: {}, x: 0, castWith: [] }, { o: source.id }, k.from);
    }
    const from = (Array.isArray(k.from) ? k.from : []).map((c) => ({ white: "W", blue: "U", black: "B", red: "R", green: "G" })[c as string] ?? c);
    if ((from.includes("colorless") || from.includes("C")) && colors.length === 0) return true;
    if (from.includes("multicolored") && colors.length > 1) return true;
    return colors.some((c) => from.includes(c));
  });
}

export { protectedFrom };

function arrange(s0: GameState, ev: GameEvent[], seat: Seat, amount: number, answer: Choice | undefined, data: Val | null, bottomZone: "library" | "graveyard", purpose: "scry" | "surveil"): Out | string {
  if (!answer) {
    const top = topOfLibrary(s0, seat, amount);
    if (top.length === 0) return { s: s0 };
    return {
      s: s0,
      ask: {
        decision: decision({ seat, kind: "arrange", purpose, prompt: purpose === "scry" ? `Scry ${amount}` : `Surveil ${amount}`, candidates: top, default: { top, bottom: [] }, hiddenFromOthers: true }),
        data: idsData(top),
      },
    };
  }
  if (!("top" in answer)) return "say which cards stay on top (in order) and which go " + (purpose === "scry" ? "to the bottom" : "to the graveyard");
  const seen = dataIds(data);
  const all = [...answer.top, ...answer.bottom];
  if (all.length !== seen.length || new Set(all).size !== all.length || !all.every((id) => seen.includes(id))) return "every card looked at goes on top or " + (purpose === "scry" ? "bottom" : "into the graveyard") + ", once";
  let s = s0;
  if (bottomZone === "library") s = putOnBottom(s, ev, answer.bottom);
  else [s] = moveAll(s, ev, answer.bottom, "graveyard");
  // the cards kept on top: take them off and put them back in the chosen order
  const lib = s.zones.library[seat].filter((id) => !answer.top.includes(id));
  s = { ...s, zones: { ...s.zones, library: { ...s.zones.library, [seat]: [...lib, ...[...answer.top].reverse()] } } };
  ev.push({ type: "keywordAction", action: purpose, seat, amount: seen.length }); // engine 0.34.0: "whenever you scry"
  return { s };
}

// ---------------------------------------------------------------- group rules (engine 0.25.0)

const typesFor = (s: GameState, id: ObjectId, share: string): string[] => {
  const c = chars(s, id);
  if (share === "cardType") return c.types;
  // 205.3i: a land's subtypes are land types
  if (share === "landType") return c.types.some((t) => t.toLowerCase() === "land") ? c.subtypes : [];
  return c.subtypes.filter((t) => isCreatureType(t));
};

/**
 * engine 0.25.0: what chosen objects must have together. share: they have one land / creature / card type in common
 * (Myriad Landscape, 205.3); distinct: no two have the same mana value or name (Agadeem's Awakening); totalManaValue:
 * their mana values add up to no more than this (Lively Dirge). A refusal is a string.
 */
export function groupRefusal(s: GameState, ctx: EvalCtx, ids: ObjectId[], group: any): string | null {
  if (!group || ids.length === 0) return null;
  if (group.share && ids.length > 1) {
    const sets = ids.map((id) => typesFor(s, id, group.share));
    if (!sets[0].some((t) => sets.every((x) => x.includes(t)))) return `those don't share a ${group.share === "landType" ? "land type" : group.share === "cardType" ? "card type" : "creature type"}`;
  }
  if (group.distinct) {
    // engine 0.28.0: distinct "controller": "for each opponent, up to one target ... that player controls" (Grasp of Fate)
    const keys = ids.map((id) => (group.distinct === "name" ? chars(s, id).name : group.distinct === "controller" ? String(chars(s, id).controller) : String(chars(s, id).manaValue)));
    if (new Set(keys).size !== keys.length) return group.distinct === "name" ? "each must have a different name" : group.distinct === "controller" ? "each must be controlled by a different player" : "each must have a different mana value";
  }
  // engine 0.34.0 (701.23): eachOf: "a Forest card and a Plains card": the cards can be matched one to each selector
  if (Array.isArray(group.eachOf)) {
    const sels = group.eachOf as JsonObject[];
    if (ids.length > sels.length) return `at most one card for each of ${sels.length} kinds`;
    const fits = ids.map((id) => sels.map((sel, i) => (matches(s, ctx, { o: id }, sel) ? i : -1)).filter((i) => i >= 0));
    const assign = (k: number, used: Set<number>): boolean => k === fits.length || fits[k].some((i) => !used.has(i) && assign(k + 1, new Set([...used, i])));
    if (!assign(0, new Set())) return "each card must be a different one of the kinds named";
  }
  if (group.totalManaValue !== undefined) {
    const total = ids.reduce((n, id) => n + chars(s, id).manaValue, 0);
    const most = numberOf(s, ctx, group.totalManaValue);
    if (total > most) return `their total mana value is ${total}, more than ${most}`;
  }
  return null;
}

/** A default pick that keeps to the group rule: greedily adds candidates that keep it. */
export function groupDefault(s: GameState, ctx: EvalCtx, candidates: ObjectId[], n: number, group: any): ObjectId[] {
  if (!group) return candidates.slice(0, n);
  const out: ObjectId[] = [];
  for (const id of candidates) if (out.length < n && !groupRefusal(s, ctx, [...out, id], group)) out.push(id);
  return out;
}

export function payCostNow(s0: GameState, ev: GameEvent[], seat: Seat, cost: Json): GameState | null {
  let s = s0;
  const parts = costParts(cost);
  const mana = manaPart(parts);
  const life = parts.reduce((n, p) => n + ("payLife" in p ? lifeAmount(s, seat, p) : 0), 0);
  if (life > 0 && s.seats[seat].life < life) return null;
  const energy = parts.reduce((n, p) => n + ("energy" in p ? p.energy : 0), 0);
  if (energy > energyOf(s, seat)) return null; // 107.14 (engine 0.25.0)
  if (mana) {
    const parsed = parseCost(mana);
    const plan = planAutoPay(s.seats[seat].pool, parsed, manaSourcesFor(s, seat, false));
    if (!plan) return null;
    s = tapPlan(s, ev, seat, plan);
    const after = payFromPool(s.seats[seat].pool, parsed);
    if (!after) return null;
    s = setSeat(s, seat, { pool: after });
  }
  if (life > 0) {
    s = setSeat(s, seat, { life: s.seats[seat].life - life });
    ev.push({ type: "lifeLoss", seat, amount: life });
  }
  if (energy > 0) s = payEnergy(s, ev, seat, energy);
  return s;
}

export function tapPlan(s0: GameState, ev: GameEvent[], seat: Seat, plan: PayStep[], triggerColor?: ManaType): GameState {
  let s = s0;
  for (let step of plan) {
    const c = maybeObj(s, step.object) ? chars(s, step.object) : null;
    const zone = maybeObj(s, step.object)?.zone ?? "battlefield";
    const m = !step.convoke && step.ability >= 0 && c ? manaAbilitiesOf(c.abilities, c.subtypes, manaReader(s, step.object), zone).find((x) => x.index === step.ability) : undefined;
    if (step.paid) {
      // 605: the ability's own mana cost comes out of the pool first (a Signet's {1})
      const pool = { ...s.seats[seat].pool };
      for (const k of Object.keys(step.paid) as ManaType[]) pool[k] -= step.paid[k];
      if (Object.values(pool).some((n) => n < 0)) throw new Error("tapPlan: the pool can't pay that mana ability's cost");
      s = setSeat(s, seat, { pool });
    }
    // a mana ability without {T} in its cost (Ashnod's Altar) leaves its source untapped
    if (zone === "battlefield" && (!m || m.parts.some((p) => "tap" in p))) s = setTapped(s, ev, step.object, true);
    // engine 0.18.0: "Exile this card from your hand" as a mana ability's cost (Elvish Spirit Guide)
    if (m?.parts.some((p) => "exile" in p && (p.exile as { object?: string })?.object === "self")) [s] = moveObject(s, ev, step.object, "exile");
    // 119.4: "Pay 1 life" in its cost (Mana Confluence): paying life is losing it
    for (const p of m?.parts ?? []) {
      if (!("payLife" in p)) continue;
      const n = typeof p.payLife === "number" ? p.payLife : Math.max(0, numberOf(s, { controller: seat, self: step.object, vars: {}, x: 0, castWith: [] }, p.payLife as Json));
      s = setSeat(s, seat, { life: s.seats[seat].life - n });
      ev.push({ type: "lifeLoss", seat, amount: n });
    }
    // 106.12, 614.1a (engine 0.20.0): "If you tap a permanent for mana, it produces twice / three times as much of
    // that mana instead" (Mana Reflection, Nyxbloom Ancient): a {T} mana ability of a permanent; several multiply
    if (m && zone === "battlefield" && m.parts.some((p) => "tap" in p) && step.bundle.length) {
      const by = manaMultiplier(s, seat);
      if (by > 1) step = { ...step, bundle: Array.from({ length: by }, () => step.bundle).flat() };
    }
    // 106.6: mana with a spending restriction goes to its own list
    // engine 0.22.0: mana with a rider (Path of Ancestry) goes there too, so the spell it is spent on can be told
    s = m && spendOf(m) ? addRestricted(s, seat, step.object, spendOf(m)!, step.bundle) : noteOrigins(setSeat(s, seat, { pool: addToPool(s.seats[seat].pool, step.bundle) }), seat, step.object, step.bundle);
    for (const mt of new Set(step.bundle)) ev.push({ type: "manaAdded", seat, mana: mt, amount: step.bundle.filter((x) => x === mt).length });
    // 605.1a: the rest of the ability (a pain land's 1 damage to you) happens as it resolves, right away
    if (m?.effect) s = runNow(s, ev, seat, step.object, m.effect);
    // 106.12a: tapping a permanent for mana with a {T} ability; 605.4a: triggered mana abilities resolve at once
    if (m && step.bundle.length > 0 && m.parts.some((p) => "tap" in p)) {
      // engine 0.28.0: the color picked for "one mana of any color" goes to the tapping player's own triggers
      for (const tr of tapForManaTriggers(s, step.object, step.bundle)) s = runNow(s, ev, tr.controller, tr.source, tr.effect, tr.vars, tr.controller === seat && triggerColor ? { color: triggerColor } : undefined);
      // engine 0.20.0, 605.1b: a "whenever ... tapped for mana" ability that targets or adds no mana uses the stack
      ev.push({ type: "tappedForMana", seat, object: step.object, mana: step.bundle });
    }
  }
  return s;
}

/**
 * Runs an ability's steps at once, outside the stack (a mana ability's other effects, 605.3a). A question is
 * answered with its default; nothing waits. The resolution in progress, if any, is put back afterwards.
 */
export function runNow(s0: GameState, ev: GameEvent[], controller: Seat, self: ObjectId, steps: Step[], vars: Record<string, Val> = {}, colorAnswer?: Choice): GameState {
  const outer = s0.resolving;
  let s: GameState = { ...s0, resolving: { object: self, controller, self, todo: steps.map((step): Task => ({ step })), vars, castWith: [], x: 0, divide: {}, moved: {}, waiting: null } };
  for (let guard = 0; guard < 1000; guard++) {
    const r = s.resolving!;
    if (!r.todo.length) break;
    const [task, ...rest] = r.todo;
    s = { ...s, resolving: { ...r, todo: rest } };
    if ("bind" in task) {
      s = { ...s, resolving: { ...s.resolving!, vars: { ...s.resolving!.vars, [task.bind]: task.value } } };
      continue;
    }
    const local: GameEvent[] = [];
    let out = execute(s, local, task.step, undefined, null);
    if (typeof out === "string") throw new Error(`mana ability step refused: ${out}`);
    for (let n = 0; out.ask && n < 100; n++) {
      // a step may ask again after an answer (one color per mana, 106.1b), so keep answering with the default
      const answer = colorAnswer && out.ask.decision.kind === "chooseColor" ? colorAnswer : (out.ask.decision.default as Choice);
      const again: Out | string = execute(out.s, local, task.step, answer, out.ask.data);
      if (typeof again === "string") throw new Error(`mana ability step refused its default answer: ${again}`);
      out = again;
    }
    ev.push(...local);
    if (out.s.over || !out.s.resolving) return { ...out.s, resolving: out.s.over ? null : outer };
    let next = out.s.resolving;
    if (out.bind) next = { ...next, vars: { ...next.vars, ...out.bind } };
    if (out.push?.length) next = { ...next, todo: [...out.push.map((st): Task => ({ step: st })), ...next.todo] };
    s = { ...out.s, resolving: next };
  }
  return { ...s, resolving: outer };
}

/** 118.12: can this player pay the cost of an "unless" now? Object parts (sacrifice, discard) need enough to choose from. */
function unlessCheck(s0: GameState, ctx: EvalCtx, seat: Seat, pay: Json): { able: boolean; objectsOk: boolean; parts: ReturnType<typeof costParts> } {
  const parts = costParts(pay);
  const objectParts = parts.filter((p) => "sacrifice" in p || "discard" in p || "tapUntapped" in p) as ({ sacrifice: JsonObject } | { discard: JsonObject } | { tapUntapped: JsonObject })[];
  const objectsOk = objectParts.every((p) => {
    const spec = "sacrifice" in p ? p.sacrifice : "discard" in p ? p.discard : p.tapUntapped;
    // engine 0.37.0: "unless you sacrifice it" names the object instead of choosing one (Canoptek Wraith)
    if ("sacrifice" in p && spec.object !== undefined) return objIds(refsOf(s0, ctx, spec.object as Json)).some((id) => maybeObj(s0, id)?.zone === "battlefield" && chars(s0, id).controller === seat);
    // engine 0.34.0: "unless they tap an untapped creature they control" needs untapped ones to choose from
    const pool = "discard" in p ? s0.zones.hand[seat] : s0.zones.battlefield.filter((id) => chars(s0, id).controller === seat && (!("tapUntapped" in p) || !obj(s0, id).status.tapped));
    const n = typeof spec.count === "number" ? spec.count : 1;
    return pool.filter((id) => matches(s0, { ...ctx, controller: seat }, { o: id }, spec.select ?? {})).length >= n;
  });
  return { able: canPay(s0, seat, pay) && objectsOk, objectsOk, parts };
}

// 118.12: "unless [a player] sacrifices a land" (The Gitrog Monster): object parts of the cost are
// paid as that player's own choice, after the mana and life parts.
function payUnless(s0: GameState, ev: GameEvent[], ctx: EvalCtx, a: A, seat: Seat, pay: Json): Out | string {
  const { objectsOk, parts } = unlessCheck(s0, ctx, seat, pay);
  if (!objectsOk) return "can't pay that";
  const objectParts = parts.filter((p) => "sacrifice" in p || "discard" in p || "tapUntapped" in p) as ({ sacrifice: JsonObject } | { discard: JsonObject } | { tapUntapped: JsonObject })[];
  const paid = payCostNow(s0, ev, seat, pay);
  if (!paid) return "can't pay that";
  if (!objectParts.length) return { s: paid, bind: bindAs(a, true) };
  const payer = "__unlessPayer";
  const steps: unknown[] = objectParts.map((p) =>
    "sacrifice" in p && p.sacrifice.object !== undefined
      ? { sacrifice: { object: p.sacrifice.object } }
      : "sacrifice" in p
      ? { sacrifice: { player: `$${payer}`, select: p.sacrifice.select ?? {}, ...(p.sacrifice.count !== undefined ? { count: p.sacrifice.count } : {}) } }
      : "discard" in p
        ? { discard: { player: `$${payer}`, select: p.discard.select ?? { kind: "card" }, ...(p.discard.count !== undefined ? { count: p.discard.count } : {}) } }
        : { choose: { player: `$${payer}`, select: { ...((p.tapUntapped.select as JsonObject) ?? {}), controller: `$${payer}`, tapped: false, zone: "battlefield" }, count: p.tapUntapped.count ?? 1, as: "__unlessTap" } },
  );
  // engine 0.34.0: a tapUntapped part of an "unless" cost is chosen, then tapped
  if (objectParts.some((p) => "tapUntapped" in p)) steps.push({ tap: "$__unlessTap" });
  return { s: paid, push: steps as unknown as Step[], bind: { ...bindAs(a, true), [payer]: [{ p: seat }] } };
}

/** engine 0.21.0: a cost paid n times: a mana string repeated ("{1}" x 3 = "{1}{1}{1}"), anything else listed n times. */
function repeatCost(cost: Json, n: number): Json {
  if (typeof cost === "string" && cost !== "tap" && !cost.includes("{T}")) return cost.repeat(n);
  return Array.from({ length: n }, () => cost).flat() as Json;
}

/** engine 0.16.0: the key that "do this only once each turn" is kept under: the resolving ability's source. */
function onceKey(s: GameState): string | null {
  const r = s.resolving;
  const o = r ? maybeObj(s, r.object) : undefined;
  return r ? `once:${o?.ability ? o.ability.source : r.self}` : null;
}

/** engine 0.16.0: `counters: { "+1/+1": 1, flying: 1 }`, each amount a number expression (614.1c, 122.6). */
function countersArg(s: GameState, ctx: EvalCtx, v: Json): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [kind, n] of Object.entries((v ?? {}) as JsonObject)) out[kind] = Math.max(0, numberOf(s, ctx, n as Json));
  return out;
}

/** engine 0.34.0: a life amount in a cost paid now: a number or a number expression (never NaN). */
function lifeAmount(s: GameState, seat: Seat, p: unknown): number {
  const v = (p as { payLife: Json }).payLife;
  if (typeof v === "number") return v;
  const n = numberOf(s, { controller: seat, self: s.resolving?.self ?? -1, vars: s.resolving?.vars ?? {}, x: s.resolving?.x ?? 0, castWith: s.resolving?.castWith ?? [] }, v); // engine 0.36.0: X of the resolving spell (Killing Wave)
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

function canPay(s: GameState, seat: Seat, cost: Json): boolean {
  const parts = costParts(cost);
  const life = parts.reduce((n, p) => n + ("payLife" in p ? lifeAmount(s, seat, p) : 0), 0);
  if (life > s.seats[seat].life) return false;
  if (parts.reduce((n, p) => n + ("energy" in p ? p.energy : 0), 0) > energyOf(s, seat)) return false; // 107.14
  const mana = manaPart(parts);
  return !mana || !!planAutoPay(s.seats[seat].pool, parseCost(mana), manaSourcesFor(s, seat, false));
}

function tokenScript(s: GameState, ctx: EvalCtx, token: any): TokenScript | null {
  if (typeof token === "string") {
    if (BUILT_IN_TOKENS[token]) return BUILT_IN_TOKENS[token];
    // a source that left the battlefield (sacrificed as a cost) still names its own tokens (113.7a, last known information)
    const src = (charsOf(s, ctx.self) && maybeObj(s, ctx.self)) || pmapGet(s.lastKnown, ctx.self);
    const scriptTokens = (src ? src.def.script?.tokens : undefined) ?? (ctx as any).r?.tokens;
    return (scriptTokens ?? []).find((t: TokenScript) => t.id === token) ?? null;
  }
  return token as TokenScript;
}

// ---------------------------------------------------------------- the blocks

const HANDLERS: Record<string, Handler> = {
  // ---- cards
  draw(s0, ev, ctx, a) {
    let s = s0;
    const seat = seatOf(s, ctx, a.player);
    if (seat === null) return { s };
    const n = numberOf(s, ctx, a.amount);
    const from = ev.length;
    for (let i = 0; i < n; i++) s = drawCard(s, ev, seat);
    if (a.as === undefined) return { s };
    // engine 0.21.0: `as` binds the cards actually drawn (a replaced draw or an empty library draws none)
    const drawn = ev.slice(from).flatMap((e) => (e.type === "draw" && e.seat === seat ? [{ o: e.object }] : []));
    return { s, bind: { [a.as]: drawn } };
  },

  discard(s, ev, ctx, a, answer, data) {
    const seat = seatOf(s, ctx, a.player);
    if (seat === null) return { s };
    // 701.9a: "discard an artifact card" (select) picks only among matching cards; "discard them" (objects) names the cards
    const hand = a.select !== undefined ? s.zones.hand[seat].filter((id) => matches(s, ctx, { o: id }, a.select as Json)) : s.zones.hand[seat];
    const n = a.all ? hand.length : Math.min(numberOf(s, ctx, a.amount ?? 1), hand.length);
    const finish = (ids: ObjectId[], from: GameState = s): Out => {
      let s1 = from;
      const out: ObjectId[] = [];
      for (const id of ids) {
        let nid: ObjectId;
        [s1, nid] = discardObject(s1, ev, seat, id);
        out.push(nid);
      }
      return { s: s1, bind: bindAs(a, asRefs(out)) };
    };
    if (a.object !== undefined || a.objects !== undefined) return finish(liveIds(s, objectsArg(s, ctx, a)).filter((id) => s.zones.hand[seat].includes(id)));
    // engine 0.30.0 (701.9): "discard up to N" / "discard any number of cards" (with all): the player picks 0 to N
    if (a.upTo && n > 0 && !a.random) {
      if (!answer) {
        return {
          s,
          ask: {
            decision: decision({ seat, kind: "chooseObjects", purpose: "discard", prompt: a.all ? "Discard any number of cards" : `Discard up to ${n} card${n === 1 ? "" : "s"}`, candidates: hand.slice(), min: 0, max: n, default: { objects: [] }, hiddenFromOthers: true }),
            data: idsData(hand),
          },
        };
      }
      const chosen = pickObjects(answer, dataIds(data), 0, n);
      return typeof chosen === "string" ? chosen : finish(chosen);
    }
    if (n >= hand.length || n === 0) return finish(n === 0 ? [] : hand.slice());
    if (a.random) {
      let rng = s.rng;
      const pool = hand.slice();
      const picked: ObjectId[] = [];
      for (let i = 0; i < n; i++) {
        let f: number;
        [f, rng] = nextFloat(rng);
        picked.push(pool.splice(Math.floor(f * pool.length), 1)[0]);
      }
      return finish(picked, { ...s, rng });
    }
    if (!answer) {
      return {
        s,
        ask: {
          decision: decision({ seat, kind: "chooseObjects", purpose: "discard", prompt: `Discard ${n} card${n === 1 ? "" : "s"}`, candidates: hand.slice(), min: n, max: n, default: { objects: hand.slice(0, n) }, hiddenFromOthers: true }),
          data: idsData(hand),
        },
      };
    }
    const picked = pickObjects(answer, dataIds(data), n, n);
    return typeof picked === "string" ? picked : finish(picked);
  },

  mill(s0, ev, ctx, a) {
    const seat = seatOf(s0, ctx, a.player);
    if (seat === null) return { s: s0 };
    // engine 0.27.0 (701.17a, 614.1a): milling is an event replacement effects can change
    const [s1, n] = millAfterReplacement(s0, ev, seat, numberOf(s0, ctx, a.amount));
    const [s, moved] = moveAll(s1, ev, topOfLibrary(s1, seat, n), "graveyard");
    if (moved.length) ev.push({ type: "keywordAction", action: "mill", seat, amount: moved.length, objects: moved }); // engine 0.34.0
    return { s, bind: bindAs(a, asRefs(moved)) };
  },

  reveal(s, ev, ctx, a) {
    const ids = a.top !== undefined ? topOfLibrary(s, seatOf(s, ctx, a.player) ?? ctx.controller, numberOf(s, ctx, a.top)) : liveIds(s, objectsArg(s, ctx, a));
    ev.push({ type: "reveal", seat: ctx.controller, objects: ids });
    return { s, bind: bindAs(a, asRefs(ids)) };
  },

  look(s, ev, ctx, a) {
    const ids = a.top !== undefined ? topOfLibrary(s, seatOf(s, ctx, a.player) ?? ctx.controller, numberOf(s, ctx, a.top)) : liveIds(s, objectsArg(s, ctx, a));
    ev.push({ type: "look", seat: ctx.controller, objects: ids });
    return { s, bind: bindAs(a, asRefs(ids)) };
  },

  search(s, ev, ctx, a, answer, data) {
    const lib = seatOf(s, ctx, a.player) ?? ctx.controller;
    // 701.23: "its controller may search their library" (Path to Exile): the player whose library it is searches
    // and decides; `searcher` names someone else ("search target opponent's library").
    const who = a.searcher !== undefined ? seatOf(s, ctx, a.searcher) ?? ctx.controller : lib;
    const zone = a.zone ?? "library";
    // engine 0.27.0 (614.1a, 701.23): "If an opponent would search a library, that player searches the top four cards
    // of that library instead" (Aven Mindcensor): the searcher sees only the top N; the rest of the search is the same
    const top = zone === "library" ? searchTopLimit(s, who) : Infinity;
    const pool0 = (zone === "library" ? (top < Infinity ? topOfLibrary(s, lib, top) : s.zones.library[lib]) : zone === "graveyard" ? s.zones.graveyard[lib] : s.zones.hand[lib]) ?? [];
    // engine 0.32.0 (701.23): "search your library and/or graveyard": one choice among the cards of both
    const both = !!a.alsoGraveyard && zone === "library";
    const pool = both ? [...pool0, ...(s.zones.graveyard[lib] ?? [])] : pool0;
    const candidates = pool.filter((id) => matches(s, ctx, { o: id }, a.select));
    const max = a.count !== undefined && typeof a.count === "number" ? a.count : a.max !== undefined ? numberOf(s, ctx, a.max) : 1;
    // 701.23b: a search for cards with a stated quality may find fewer, even none.
    const min = 0;
    const finish = (ids: ObjectId[]): Out => {
      // engine 0.32.0: with alsoGraveyard, the library counts as searched unless every card found came from the
      // graveyard (a player who takes only a graveyard card needn't search the library)
      const fromLibrary = !both || ids.length === 0 || ids.some((id) => obj(s, id).zone === "library");
      if (fromLibrary) ev.push({ type: "searched", seat: who, library: lib, found: both ? ids.filter((id) => obj(s, id).zone === "library").length : ids.length });
      if (a.reveal && ids.length) ev.push({ type: "reveal", seat: who, objects: ids });
      let s0 = s;
      if (both && fromLibrary) {
        // "If you search your library this way, shuffle": done here. The cards found are moved by id by the next
        // steps, so shuffling before they leave gives the rest of the library the same random order.
        const [order, rng] = shuffled(s.zones.library[lib], s.rng);
        ev.push({ type: "shuffle", seat: lib });
        s0 = { ...s, rng, zones: { ...s.zones, library: { ...s.zones.library, [lib]: order } } };
      }
      // engine 0.31.0 (Opposition Agent): "While an opponent is searching their library, they exile each card they find"
      const agent = zone === "library" && who === lib && ids.length ? exileFoundRule(s0, who) : undefined;
      if (agent !== undefined) {
        const [s1, moved] = moveAll(s0, ev, ids, "exile");
        const src = maybeObj(s1, agent);
        const s2 = src ? setObj(s1, { ...src, linked: { ...(src.linked ?? {}), found: [...(src.linked?.found ?? []), ...moved] } }) : s1;
        return { s: s2, bind: bindAs(a, []) };
      }
      return { s: s0, bind: bindAs(a, asRefs(ids)) };
    };
    if (!answer) {
      if (candidates.length === 0) return finish([]);
      return {
        s,
        ask: {
          decision: decision({ seat: who, kind: "chooseObjects", purpose: "search", library: lib, prompt: `Search for up to ${max}`, candidates, min, max: Math.min(max, candidates.length), default: { objects: groupDefault(s, ctx, candidates, Math.min(max, candidates.length), a.group) }, hiddenFromOthers: true }),
          data: idsData(candidates),
        },
      };
    }
    const picked = pickObjects(answer, dataIds(data), min, max);
    if (typeof picked === "string") return picked;
    const bad = groupRefusal(s, ctx, picked, a.group);
    return bad ?? finish(picked);
  },

  shuffle(s, ev, ctx, a) {
    const seat = seatOf(s, ctx, a.player);
    if (seat === null) return { s };
    const [order, rng] = shuffled(s.zones.library[seat], s.rng);
    ev.push({ type: "shuffle", seat });
    return { s: { ...s, rng, zones: { ...s.zones, library: { ...s.zones.library, [seat]: order } } } };
  },

  scry(s, ev, ctx, a, answer, data) {
    return arrange(s, ev, seatOf(s, ctx, a.player) ?? ctx.controller, numberOf(s, ctx, a.amount), answer, data, "library", "scry");
  },

  surveil(s, ev, ctx, a, answer, data) {
    return arrange(s, ev, seatOf(s, ctx, a.player) ?? ctx.controller, numberOf(s, ctx, a.amount), answer, data, "graveyard", "surveil");
  },

  putOnTop(s, ev, ctx, a) {
    return { s: putOnTop(s, ev, liveIds(s, objectsArg(s, ctx, a))) };
  },

  putOnBottom(s0, ev, ctx, a, asked) {
    let ids = liveIds(s0, objectsArg(s0, ctx, a));
    let s = s0;
    // 401.4 (engine 0.28.0): "on the bottom of your library in any order": the owner lists them, first one on top
    if (a.order && ids.length > 1) {
      if (!asked) return { s, ask: { decision: decision({ seat: obj(s0, ids[0]).owner, kind: "chooseObjects", purpose: "choose", prompt: "Order the cards going to the bottom (first listed is on top)", candidates: ids, min: ids.length, max: ids.length, default: { objects: ids }, hiddenFromOthers: false }), data: null } };
      if (!("objects" in asked) || asked.objects.length !== ids.length || new Set(asked.objects).size !== ids.length || !asked.objects.every((x) => ids.includes(x))) return "list every card going to the bottom once";
      ids = asked.objects;
    }
    if (a.random) {
      let rng;
      [ids, rng] = shuffled(ids, s.rng);
      s = { ...s, rng };
    }
    return { s: putOnBottom(s, ev, ids) };
  },

  // ---- moving
  move(s0, ev, ctx, a0, answer0, data) {
    let a = a0;
    let answer = answer0;
    const controller = a.underControlOf !== undefined ? seatOf(s0, ctx, a.underControlOf) ?? ctx.controller : undefined;
    const ids0 = liveIds(s0, objectsArg(s0, ctx, a));
    // 508.4 (engine 0.37.0): cards put onto the battlefield attacking: their controller chooses the player they attack,
    // as for tokens (Alesha, Ilharg, Kinscaer Sentry)
    if (a.attacking === true && a.to === "battlefield" && ids0.length && a.attachTo === undefined) {
      const pk = attackPick(s0, ctx, a, answer, controller ?? obj(s0, ids0[0]).owner);
      if (typeof pk === "string") return pk;
      if ("ask" in pk) return { s: s0, ask: pk.ask };
      if (pk.a.attacking !== a.attacking) answer = undefined;
      a = pk.a;
    }
    const host = a.attachTo !== undefined && a.to === "battlefield" ? onField(s0, refsOf(s0, ctx, a.attachTo))[0] ?? null : undefined;
    const ids = host === undefined ? ids0 : ids0.filter((id) => auraMayEnter(s0, ctx, id, host, controller ?? obj(s0, id).owner));
    const opts = { tapped: !!a.tapped, faceDown: !!a.faceDown, bottom: a.position === "bottom", ...(typeof a.position === "number" ? { fromTop: a.position } : {}), ...(controller !== undefined ? { controller } : {}), ...(a.counters ? { counters: countersArg(s0, ctx, a.counters) } : {}) };
    let s1: GameState;
    let moved: ObjectId[];
    if (a.to === "battlefield" && host === undefined && !a.faceDown) {
      const r = chooseAuraHosts(s0, ctx, ids.filter((id) => obj(s0, id).zone !== "battlefield"), (id) => controller ?? obj(s0, id).owner, answer, data);
      if (typeof r === "string") return r;
      if ("ask" in r) return { s: s0, ask: r.ask };
      [s1, moved] = enterWithAuras(s0, ev, ids, r.hosts, opts);
    } else [s1, moved] = moveAll(s0, ev, ids, a.to, opts);
    let s = host === undefined || host === null ? s1 : attachOnEntry(s1, ev, moved, host);
    // 508.4 (engine 0.33.0): "onto the battlefield tapped and attacking" (ninjutsu, Ilharg)
    if (a.attacking !== undefined && a.to === "battlefield") s = enterAttacking(s, ctx, moved, a.attacking);
    // 607.2a (engine 0.28.0): `link` notes the moved objects on the source in the same step, before abilities that
    // trigger on the move are checked ("if it wasn't put onto the battlefield with this ability", Kodama of the East Tree)
    const src = typeof a.link === "string" ? maybeObj(s, ctx.self) : undefined;
    if (src) s = setObj(s, { ...src, linked: { ...(src.linked ?? {}), [a.link]: [...(src.linked?.[a.link] ?? []), ...moved] } });
    return { s, bind: bindAs(a, asRefs(moved)) };
  },

  destroy(s0, ev, ctx, a) {
    // 702.12b: indestructible permanents can't be destroyed.
    let s = s0;
    const moved: ObjectId[] = [];
    // 701.8a: "destroy all" destroys them at the same time, so who is indestructible is decided before any leave
    // (Wrath of God takes Bastion Protector, but the commander it made indestructible stays).
    const ids = onField(s0, objectsArg(s0, ctx, a)).filter((id) => !hasKeyword(s0, id, "indestructible"));
    simultaneously(s0, () => {
      for (const id of ids) {
        if (!maybeObj(s, id)) continue;
        let nid: ObjectId | null;
        [s, nid] = destroyObject(s, ev, id, !!a.noRegenerate);
        if (nid !== null) moved.push(nid);
      }
    });
    return { s, bind: bindAs(a, asRefs(moved)) };
  },

  exile(s0, ev, ctx, a) {
    // 610.3c (engine 0.18.0): "until [this] leaves the battlefield" does nothing if it already has
    if (a.untilLeaves && maybeObj(s0, ctx.self)?.zone !== "battlefield") return { s: s0, bind: bindAs(a, []) };
    const [s1, moved] = moveAll(s0, ev, liveIds(s0, objectsArg(s0, ctx, a)), "exile", { faceDown: !!a.faceDown });
    let s = s1;
    const held = moved.filter((id) => maybeObj(s, id)?.zone === "exile");
    if (a.untilLeaves && held.length) s = { ...s, exiledUntil: [...(s.exiledUntil ?? []), { source: ctx.self, objects: held }] };
    return { s, bind: bindAs(a, asRefs(moved)) };
  },

  sacrifice(s, ev, ctx, a, answer, data) {
    const finish = (ids: ObjectId[]): Out => {
      const [s1, moved] = sacrificeAll(s, ev, ids);
      return { s: s1, bind: bindAs(a, asRefs(moved)) };
    };
    if (a.select === undefined) {
      // "Sacrifice [this]": only a permanent its controller controls can be sacrificed (701.21a).
      return finish(onField(s, objectsArg(s, ctx, a)));
    }
    if (a.players !== undefined) return sacrificeEach(s, ev, ctx, a, answer, data);
    const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
    const candidates = s.zones.battlefield.filter((id) => chars(s, id).controller === seat && !cantBeSacrificed(s, id) && matches(s, { ...ctx, controller: seat }, { o: id }, a.select));
    const { min, max } = chooseCount(s, ctx, { count: a.count ?? 1 }, candidates.length);
    // engine 0.33.0: with a choice of how many (min below max, "sacrifice up to N"), the player is asked even when
    // there are N or fewer candidates
    // engine 0.35.0: sacrificing none (a count of 0, "half, rounded down" of 1) asks nothing
    if (max === 0) return finish([]);
    if (candidates.length <= max && min >= Math.min(max, candidates.length)) return finish(candidates);
    if (!candidates.length) return finish([]);
    if (!answer) {
      return {
        s,
        ask: {
          decision: decision({ seat, kind: "chooseObjects", purpose: "sacrifice", prompt: min < max ? `Sacrifice up to ${max}` : `Sacrifice ${max}`, candidates, min, max, default: { objects: candidates.slice(0, max) } }),
          data: idsData(candidates),
        },
      };
    }
    const picked = pickObjects(answer, dataIds(data), min, max);
    return typeof picked === "string" ? picked : finish(picked);
  },

  proliferate(s0, ev, ctx, a, answer, data) {
    // engine 0.30.0 (614.1a): proliferating is a replaceable event ("proliferate twice instead", Tekuthal): the
    // number of times is settled first, then each proliferation is its own choice
    if (a.__once === undefined) {
      const [s1, p] = replaceEvent(s0, ev, { kind: "proliferate", seat: ctx.controller, count: 1 });
      const n = p && p.kind === "proliferate" ? Math.max(0, p.count) : 0;
      return { s: s1, push: Array.from({ length: n }, () => ({ proliferate: { ...a, __once: true } }) as unknown as Step) };
    }
    // 701.34a: choose any number of permanents and/or players that have a counter, then give each one
    // additional counter of each kind it already has. Players: opponents with poison counters are chosen
    // (never yourself); permanents are the controller's choice.
    const has = (c: Record<string, number>) => Object.values(c).some((n) => n > 0);
    const candidates = s0.zones.battlefield.filter((id) => has(obj(s0, id).counters));
    if (candidates.length && !answer) {
      const mine = candidates.filter((id) => chars(s0, id).controller === ctx.controller);
      return {
        s: s0,
        ask: { decision: decision({ seat: ctx.controller, kind: "chooseObjects", purpose: "choose", prompt: "Proliferate: choose permanents with counters", candidates, min: 0, max: candidates.length, default: { objects: mine } }), data: idsData(candidates) },
      };
    }
    const picked = candidates.length ? pickObjects(answer, dataIds(data), 0, candidates.length) : [];
    if (typeof picked === "string") return picked;
    let s = s0;
    for (const id of picked) {
      const o = maybeObj(s, id);
      if (!o) continue;
      for (const [kind, n] of Object.entries(o.counters)) if (n > 0) s = putCounters(s, ev, { o: id }, kind, 1, ctx.controller);
    }
    for (const p of apnap(s)) if (p !== ctx.controller && s.seats[p].poison > 0) s = putCounters(s, ev, { p }, "poison", 1, ctx.controller);
    // engine 0.18.0: the proliferating player also chooses themself for their other counters (experience, energy)
    for (const [kind, n] of Object.entries(s.seats[ctx.controller].counters ?? {})) if (n > 0) s = putCounters(s, ev, { p: ctx.controller }, kind, 1, ctx.controller);
    ev.push({ type: "keywordAction", action: "proliferate", seat: ctx.controller, amount: 1 }); // engine 0.34.0
    return { s, bind: bindAs(a, asRefs(picked)) };
  },

  bounce(s0, ev, ctx, a) {
    return { s: moveAll(s0, ev, onField(s0, objectsArg(s0, ctx, a)), "hand")[0] };
  },

  returnToBattlefield(s0, ev, ctx, a, answer, data) {
    const controller = a.underControlOf !== undefined ? seatOf(s0, ctx, a.underControlOf) ?? undefined : undefined;
    const host = a.attachTo !== undefined ? onField(s0, refsOf(s0, ctx, a.attachTo))[0] ?? null : undefined;
    const ids = liveIds(s0, objectsArg(s0, ctx, a)).filter((id) => obj(s0, id).zone !== "battlefield" && obj(s0, id).zone !== "stack" && (host === undefined || auraMayEnter(s0, ctx, id, host, controller ?? obj(s0, id).owner)));
    // 614.1c, 611.2e: "It's an enchantment. (It's not a creature.)" (the Enduring cycle) applies as it enters
    const becomes = a.becomes !== undefined ? (({ objects: _o, ...rest }) => (void _o, rest))(continuousFrom(s0, ctx, { do: a.becomes, affects: [], duration: null }, effectName(s0, ctx))) : null;
    const opts = { tapped: !!a.tapped, ...(controller !== undefined ? { controller } : {}), ...(a.transformed ? { upFace: 1 } : {}), ...(becomes ? { effects: [becomes] } : {}), ...(a.counters ? { counters: countersArg(s0, ctx, a.counters) } : {}) };
    let s1: GameState;
    let moved: ObjectId[];
    // 303.4f (engine 0.33.0): an Aura returned with nothing named to enchant: its controller chooses as it enters
    if (host === undefined && !a.transformed && !becomes) {
      const r = chooseAuraHosts(s0, ctx, ids, (id) => controller ?? obj(s0, id).owner, answer, data);
      if (typeof r === "string") return r;
      if ("ask" in r) return { s: s0, ask: r.ask };
      [s1, moved] = enterWithAuras(s0, ev, ids, r.hosts, opts);
    } else [s1, moved] = moveAll(s0, ev, ids, "battlefield", opts);
    const s = host === undefined || host === null ? s1 : attachOnEntry(s1, ev, moved, host);
    return { s, bind: bindAs(a, asRefs(moved)) };
  },

  counter(s0, ev, ctx, a) {
    let s = s0;
    for (const id of liveIds(s, objectsArg(s, ctx, a))) {
      const o = obj(s, id);
      if (o.zone !== "stack") continue;
      if (cantBeCountered(chars(s, id).abilities) || o.castInfo?.uncounterable || uncounterableByRule(s, id)) {
        ev.push({ type: "cantBeCountered", object: id });
        continue;
      }
      ev.push({ type: "countered", object: id, by: ctx.controller });
      // 701.6a; engine 0.15.0: "if that spell is countered this way, exile it instead" (`to: "exile"`, Force of Negation)
      s = leaveStack(s, ev, id, a.to === "exile" || a.to === "hand" || a.to === "library" ? a.to : "graveyard");
    }
    return { s };
  },

  // ---- making
  createToken(s0, ev, ctx, a0, answer) {
    const t0 = tokenScript(s0, ctx, a0.token);
    if (!t0) return { s: s0 };
    // 508.4 (engine 0.34.0): the controller chooses which player the attacking tokens attack
    const pick = attackPick(s0, ctx, a0, answer, seatOf(s0, ctx, a0.controller) ?? ctx.controller);
    if (typeof pick === "string" || "ask" in pick) return typeof pick === "string" ? pick : { s: s0, ask: pick.ask };
    const a = pick.a;
    // engine 0.14.0: an X/X token's power and toughness are worked out now (111.4: they're set as it's created)
    const t = t0.pt && t0.pt.some((n) => typeof n !== "number") ? { ...t0, pt: t0.pt.map((n) => numberOf(s0, ctx, n as Json)) as [number, number] } : t0;
    const seat = seatOf(s0, ctx, a.controller) ?? ctx.controller;
    const n = a.count === undefined ? 1 : numberOf(s0, ctx, a.count);
    // 303.7 (engine 0.29.0): "create a Role token attached to it": an Aura token is created attached to that
    // permanent; with nothing on the battlefield to attach it to, it isn't created
    const host = a.attachTo !== undefined ? onField(s0, objectsArg(s0, ctx, { objects: a.attachTo }))[0] : undefined;
    if (a.attachTo !== undefined && host === undefined) return { s: s0, bind: bindAs(a, []) };
    const [s1, out] = createTokens(s0, ev, seat, tokenDef(t), n, !!a.tapped);
    let s = a.attacking === undefined ? s1 : enterAttacking(s1, ctx, out, a.attacking);
    if (host !== undefined) for (const id of out) if (maybeObj(s, id)) s = setObj(s, { ...obj(s, id), attachedTo: host });
    return { s, bind: bindAs(a, asRefs(out)) };
  },

  // ---- numbers
  gainLife(s, ev, ctx, a) {
    const n = numberOf(s, ctx, a.amount);
    let s1 = s;
    for (const seat of a.players !== undefined ? seatsOf(s, ctx, a.players) : [seatOf(s, ctx, a.player)].filter((x): x is Seat => x !== null)) s1 = gainLife(s1, ev, seat, n);
    return { s: s1 };
  },

  loseLife(s0, ev, ctx, a) {
    let s = s0;
    const n = numberOf(s, ctx, a.amount);
    let total = 0;
    const seats = a.players !== undefined ? seatsOf(s, ctx, a.players) : [seatOf(s, ctx, a.player)].filter((x): x is Seat => x !== null);
    for (const seat of seats) {
      if (n <= 0 || s.seats[seat].lost || lifeLocked(s, seat, "lose")) continue;
      // engine 0.22.0: after replacement effects (614.1a: "they lose twice that much life instead")
      let lost: number;
      [s, lost] = lifeLossAfterReplacement(s, ev, seat, n);
      if (lost <= 0 || s.seats[seat].lost) continue;
      s = setSeat(s, seat, { life: s.seats[seat].life - lost });
      ev.push({ type: "lifeLoss", seat, amount: lost });
      total += lost;
    }
    return { s, bind: bindAs(a, total) };
  },

  dealDamage(s0, ev, ctx, a) {
    let s = s0;
    const source = a.source !== undefined ? objIds(refsOf(s, ctx, a.source))[0] ?? ctx.self : ctx.self;
    const recipients = refsOf(s, ctx, a.to);
    // 601.2d: divided damage uses the amounts chosen while casting, matched to each target.
    const divided = a.divided ? dividedAmounts(ctx, a.to) : null;
    let total = 0;
    let excess = 0;
    const excessTo = a.excessTo !== undefined ? seatOf(s, ctx, a.excessTo) : null;
    for (const r of recipients) {
      const n = divided ? divided.get(refKey(r)) ?? 0 : numberOf(s, ctx, a.amount);
      let dealt: number;
      if (excessTo !== null && "o" in r && maybeObj(s, r.o)?.zone === "battlefield") {
        // 120.4a (engine 0.19.0): the event is modified first: lethal damage to the permanent, the rest to the player
        const lethal = Math.min(n, lethalDamage(s, r.o, source, true));
        let more: number;
        [s, dealt] = dealDamage(s, ev, source, r, lethal);
        [s, more] = dealDamage(s, ev, source, { p: excessTo }, n - lethal);
        total += dealt + more;
        continue;
      }
      // 120.10 (engine 0.37.0): excess damage: what a permanent was dealt beyond lethal (Windswift Slice, Hell to Pay)
      const lethal = typeof a.excess === "string" && "o" in r && maybeObj(s, r.o)?.zone === "battlefield" ? lethalDamage(s, r.o, source, true) : null;
      [s, dealt] = dealDamage(s, ev, source, r, n);
      total += dealt;
      if (lethal !== null) excess += Math.max(0, dealt - lethal);
    }
    // engine 0.17.0: `as` binds the damage dealt this way, after prevention (120.4; Creeping Bloodsucker)
    return { s, bind: { ...bindAs(a, total), ...(typeof a.excess === "string" ? { [a.excess]: excess } : {}) } };
  },

  addCounters(s0, ev, ctx, a) {
    let s = s0;
    const by = a.by === undefined ? ctx.controller : seatOf(s, ctx, a.by) ?? ctx.controller; // 122.6 (engine 0.34.0)
    // engine 0.27.0 (601.2d, 122.1): "distribute N counters among one or two targets": the amounts chosen while
    // casting or activating, matched to each target still legal
    if (a.divided) {
      const divided = dividedAmounts(ctx, a.on);
      for (const r of refsOf(s, ctx, a.on)) {
        const k = divided.get(refKey(r)) ?? 0;
        if (k > 0) s = putCounters(s, ev, r, a.kind, k, by);
      }
      return { s };
    }
    const n = a.amount === undefined ? 1 : numberOf(s, ctx, a.amount);
    if (n <= 0) return { s };
    for (const r of refsOf(s, ctx, a.on)) s = putCounters(s, ev, r, a.kind, n, by);
    return { s };
  },

  removeCounters(s0, ev, ctx, a, answer, data) {
    let s = s0;
    if (a.kind === "any") {
      // engine 0.19.0 (122.1): "remove up to N counters" of any kinds: the controller picks how many of each kind
      const id = liveIds(s, refsOf(s, ctx, a.on)).find((x) => ["battlefield", "exile"].includes(obj(s, x).zone));
      if (id === undefined) return { s };
      const total = a.amount === undefined ? Infinity : numberOf(s, ctx, a.amount);
      const kinds = Object.entries(obj(s, id).counters).filter(([, n]) => n > 0);
      const r = perKind(s, ctx, kinds, total, !!a.upTo, answer, data, "remove");
      if (typeof r === "string" || !("picks" in r)) return r;
      return { s: takeCounters(s, ev, id, r.picks) };
    }
    // engine 0.35.0: counters on players ("removes one rad counter from themselves", 729.1)
    for (const r of refsOf(s, ctx, a.on)) {
      if (!("p" in r)) continue;
      const seat = s.seats[r.p];
      const have = a.kind === "poison" ? seat.poison : seat.counters?.[a.kind] ?? 0;
      const n = a.amount === undefined ? have : Math.min(have, numberOf(s, ctx, a.amount));
      if (n <= 0) continue;
      s = a.kind === "poison" ? setSeat(s, r.p, { poison: have - n }) : setSeat(s, r.p, { counters: { ...(seat.counters ?? {}), [a.kind]: have - n } });
      ev.push({ type: "counters", object: null, seat: r.p, kind: a.kind, amount: -n });
    }
    // engine 0.18.0: a card in exile can lose counters too (suspend's time counters, 702.62a)
    for (const id of liveIds(s, refsOf(s, ctx, a.on)).filter((x) => ["battlefield", "exile"].includes(obj(s, x).zone))) {
      const o = obj(s, id);
      const counters = { ...o.counters };
      for (const kind of a.kind === "all" ? Object.keys(counters) : [a.kind]) {
        const have = counters[kind] ?? 0;
        const n = a.amount === undefined || a.kind === "all" ? have : Math.min(have, numberOf(s, ctx, a.amount));
        if (n <= 0) continue;
        counters[kind] = have - n;
        if (counters[kind] === 0) delete counters[kind];
        ev.push({ type: "counters", object: id, kind, amount: -n, total: have - n });
      }
      s = setObj(s, { ...o, counters });
    }
    return { s };
  },

  // 122.5 (engine 0.19.0): move counters. amount: a number (default 1; with no kind and several kinds on it, the
  // controller picks the kind), "any" (how many of each kind, each asked) or "all". Moving needs two different
  // objects, both still there (122.5); otherwise nothing moves.
  moveCounters(s0, ev, ctx, a, answer, data) {
    let s = s0;
    const from = liveIds(s, refsOf(s, ctx, a.from)).find((x) => ["battlefield", "exile"].includes(obj(s, x).zone));
    const to = refsOf(s, ctx, a.to).find((r) => !("o" in r) || maybeObj(s, r.o)?.zone === "battlefield");
    if (from === undefined || to === undefined || ("o" in to && to.o === from)) return { s };
    const kinds = Object.entries(obj(s, from).counters).filter(([k, n]) => n > 0 && (a.kind === undefined || k === a.kind));
    let picks: Record<string, number>;
    if (a.amount === "all") picks = Object.fromEntries(kinds);
    else {
      const any = a.amount === "any";
      const r = perKind(s, ctx, kinds, any ? Infinity : a.amount === undefined ? 1 : numberOf(s, ctx, a.amount as Json), any, answer, data, "move");
      if (typeof r === "string" || !("picks" in r)) return r;
      picks = r.picks;
    }
    s = takeCounters(s, ev, from, picks);
    for (const [k, n] of Object.entries(picks)) if (n > 0) s = putCounters(s, ev, to, k, n, ctx.controller);
    return { s };
  },

  // 122.8 (engine 0.19.0): "put those counters on target permanent": the same number of each kind it had
  putCountersOf(s0, ev, ctx, a) {
    let s = s0;
    const from = objIds(refsOf(s, ctx, a.from))[0];
    if (from === undefined) return { s };
    const had = (maybeObj(s, from) ?? pmapGet(s.lastKnown, from))?.counters ?? {};
    for (const r of refsOf(s, ctx, a.on)) {
      if ("o" in r && maybeObj(s, r.o)?.zone !== "battlefield") continue;
      for (const [k, n] of Object.entries(had)) if (n > 0) s = putCounters(s, ev, r, k, n, ctx.controller);
    }
    return { s };
  },

  // engine 0.19.0: "double the number of each kind of counter on [them]": put as many more of each kind
  doubleCounters(s0, ev, ctx, a) {
    let s = s0;
    for (const id of onField(s, objectsArg(s, ctx, a))) for (const [k, n] of Object.entries(obj(s, id).counters)) if (n > 0 && (a.kind === undefined || a.kind === k) && maybeObj(s, id)) s = putCounters(s, ev, { o: id }, k, n, ctx.controller);
    return { s };
  },

  addMana(s, ev, ctx, a0, asked, data) {
    // engine 0.33.0: a bare mana object (addMana: { oneOf: [...] }) is read as the mana, like the string shorthand
    const a = a0.mana === undefined ? { mana: a0 } : a0;
    const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
    let bundle: ManaType[];
    if (typeof a.mana === "string") bundle = bundleOf(a.mana);
    else if (a.mana.differentColors !== undefined) {
      // engine 0.35.0: "Add N mana of different colors": one color at a time, each different from those already chosen
      const n = Math.min(5, numberOf(s, ctx, a.mana.differentColors));
      const chosen = asked ? [...((data as unknown as ManaType[]) ?? [])] : [];
      if (asked) {
        if (!("color" in asked) || !(COLORS as string[]).includes(asked.color) || chosen.includes(asked.color)) return `choose a color not chosen yet: ${COLORS.filter((c) => !chosen.includes(c)).join(", ")}`;
        chosen.push(asked.color);
      }
      if (chosen.length >= n) {
        for (const c of chosen) ev.push({ type: "manaAdded", seat, mana: c, amount: 1 });
        return { s: poolWith(s, seat, chosen, a.lasts) };
      }
      const left = COLORS.filter((c) => !chosen.includes(c));
      return { s, ask: { decision: decision({ seat, kind: "chooseColor", prompt: `Choose a different color of mana (${n - chosen.length} left)`, options: [], default: { color: left[0] } }), data: chosen as unknown as Val } };
    } else if (a.mana.combination !== undefined) {
      // 106.1b: "in any combination": one color chosen for each mana, one question at a time
      const colors: ManaType[] = a.mana.combination === "any" ? COLORS : [...new Set(a.mana.combination as ManaType[])];
      const left = asked ? (data as unknown as number) : a.mana.amount === undefined ? 1 : numberOf(s, ctx, a.mana.amount);
      let s1 = s;
      if (asked) {
        if (!("color" in asked) || !colors.includes(asked.color)) return `choose one of ${colors.join(", ")}`;
        ev.push({ type: "manaAdded", seat, mana: asked.color, amount: 1 });
        s1 = poolWith(s, seat, [asked.color], a.lasts);
      }
      const rest = asked ? left - 1 : left;
      if (rest <= 0) return { s: s1 };
      return { s: s1, ask: { decision: decision({ seat, kind: "chooseColor", prompt: `Choose a color of mana (${rest} left)`, options: [], default: { color: colors[0] } }), data: rest as unknown as Val } };
    } else {
      const read = manaReader(s, ctx.self);
      const colors: ManaType[] =
        a.mana.anyColor !== undefined
          ? COLORS
          : a.mana.commanderColors
            ? read.commanderColors() // 903.4
            : a.mana.landsCouldMake !== undefined
              ? landTypes(a.mana, read) // 106.7 (engine 0.16.0)
              : a.mana.colorsAmong !== undefined
                ? read.colorsAmong(a.mana.colorsAmong) // engine 0.16.0
                : a.mana.produced === true
                  ? [...new Set(String(ctx.vars.__produced ?? "").split("").filter(Boolean) as ManaType[])] // engine 0.20.0: "any type that land produced"
                  : [...new Set((a.mana.oneOf as string[]).flatMap((c) => (c === "chosen" ? (read.chosenColor ? [read.chosenColor] : []) : [c as ManaType])))];
      const n = a.mana.anyColor !== undefined ? numberOf(s, ctx, a.mana.anyColor) : a.mana.amount === undefined ? 1 : numberOf(s, ctx, a.mana.amount);
      if (!colors.length) return { s }; // 903.4f: no commander (or no color chosen): no mana
      // a choice with one way to answer is made for you: "add {B} for each ..." asks nothing
      const answer = colors.length === 1 ? { color: colors[0] } : asked;
      if (!answer) {
        return {
          s,
          ask: { decision: decision({ seat, kind: "chooseColor", prompt: "Choose a color of mana", options: [], default: { color: colors[0] } }), data: colors as unknown as Val },
        };
      }
      if (!("color" in answer) || !colors.includes(answer.color)) return `choose one of ${colors.join(", ")}`;
      bundle = Array<ManaType>(n).fill(answer.color);
    }
    for (const m of new Set(bundle)) ev.push({ type: "manaAdded", seat, mana: m, amount: bundle.filter((x) => x === m).length });
    // engine 0.18.0 (106.4): "Until end of turn, you don't lose this mana as steps and phases end" / "This mana lasts
    // until end of combat": the mana stays in the pool through those step ends
    return { s: poolWith(s, seat, bundle, a.lasts) };
  },

  payLife(s, ev, ctx, a) {
    const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
    const n = numberOf(s, ctx, a.amount);
    // 119.4: you can pay life only if your life total is at least that much.
    if (s.seats[seat].life < n) return { s, bind: bindAs(a, false) };
    ev.push({ type: "lifeLoss", seat, amount: n });
    return { s: setSeat(s, seat, { life: s.seats[seat].life - n }), bind: bindAs(a, true) };
  },

  // ---- state
  fight(s0, ev, ctx, a) {
    // engine 0.27.0 (701.14a, 608.2c): pairs: "each of those tokens fights a different one of those creatures":
    // the two lists are matched one to one, in order, and each pair fights
    if (a.pairs) {
      let s = s0;
      const xs = refsOf(s, ctx, a.object);
      const ys = refsOf(s, ctx, a.with);
      for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
        const out = HANDLERS.fight(s, ev, ctx, { object: [xs[i]], with: [ys[i]] }, undefined, null);
        if (typeof out !== "string") s = out.s;
      }
      return { s };
    }
    let s = s0;
    const x = one(refsOf(s, ctx, a.object));
    const y = one(refsOf(s, ctx, a.with));
    if (!x || !y || !isObjRef(x) || !isObjRef(y)) return { s };
    // 701.14b: if either creature isn't on the battlefield (or isn't a creature), no damage is dealt.
    const ok = (id: ObjectId) => maybeObj(s, id)?.zone === "battlefield" && chars(s, id).types.includes("Creature");
    if (!ok(x.o) || !ok(y.o)) return { s };
    const px = chars(s, x.o).power ?? 0;
    const py = chars(s, y.o).power ?? 0;
    // 120.10 (engine 0.19.0): excess damage dealt to the second creature: what it was dealt beyond lethal damage
    const lethal = lethalDamage(s, y.o, x.o, false);
    const hit = dealDamage(s, ev, x.o, y, px);
    s = hit[0];
    const dealt = hit[1];
    [s] = dealDamage(s, ev, y.o, x, py);
    return { s, bind: a.excess ? { [a.excess]: Math.max(0, dealt - lethal) } : undefined };
  },

  tap(s0, ev, ctx, a) {
    let s = s0;
    for (const id of onField(s, objectsArg(s, ctx, a))) s = setTapped(s, ev, id, true);
    return { s };
  },

  phaseOut(s, ev, ctx, a) {
    return { s: phaseOut(s, ev, onField(s, objectsArg(s, ctx, a))) };
  },

  untap(s0, ev, ctx, a) {
    let s = s0;
    for (const id of onField(s, objectsArg(s, ctx, a))) s = setTapped(s, ev, id, false);
    return { s };
  },

  attach(s, ev, ctx, a) {
    const what = onField(s, refsOf(s, ctx, a.object))[0];
    if (a.to === "none") {
      // 702.151a (engine 0.18.0): reconfigure's "Unattach this permanent"
      if (what === undefined || obj(s, what).attachedTo === null) return { s };
      ev.push({ type: "attached", object: what, to: null });
      return { s: setObj(s, { ...obj(s, what), attachedTo: null }) };
    }
    // engine 0.30.0: several objects ("attach any number of Auras and Equipment you control to ...", Ardenn), one by one
    const whats = onField(s, refsOf(s, ctx, a.object));
    if (whats.length > 1) return { s: whats.reduce((s1, id) => attachOne(s1, ev, ctx, id, a.to), s) };
    return { s: what === undefined ? s : attachOne(s, ev, ctx, what, a.to) };
  },

  transform(s0, ev, ctx, a) {
    let s = s0;
    for (const id of onField(s, objectsArg(s, ctx, a))) {
      const o = obj(s, id);
      if (o.def.layout !== "transform") continue; // 701.28c: only a transforming double-faced permanent transforms
      // 701.28f (engine 0.36.0): an ability of this permanent transforms it only if it hasn't transformed since the
      // ability was put on the stack (Dowsing Device with two artifacts entering at once)
      const res = s.resolving ? maybeObj(s, s.resolving.object) : undefined;
      if (res?.ability && res.ability.sourceCard === o.cardId && o.transformedAt !== undefined && o.transformedAt > res.timestamp) continue;
      const upFace = o.status.upFace === 0 ? 1 : 0;
      s = { ...setObj(s, { ...o, status: { ...o.status, upFace, transformed: upFace === 1 }, timestamp: s.nextTimestamp, transformedAt: s.nextTimestamp }), nextTimestamp: s.nextTimestamp + 1 };
      // 614.1c (engine 0.29.0): "As this creature transforms into [its other face], ...": the face it becomes says
      // what happens with the transformation itself (Sephiroth's emblem), for the permanent's controller
      for (const r of o.def.script?.faces[upFace]?.abilities ?? []) {
        const w = r.replaces as JsonObject | undefined;
        if (r.kind === "replacement" && w?.event === "transforms") s = runNow(s, ev, controllerOf(s, id), id, (Array.isArray(r.with) ? r.with : [r.with]) as Step[]);
      }
      ev.push({ type: "transformed", object: id, face: upFace });
    }
    return { s };
  },

  // ---- game
  winGame(s0, ev, ctx, a) {
    let s = s0;
    const winner = seatOf(s, ctx, a.player);
    if (winner === null || s.seats[winner].lost || cantWin(s, winner)) return { s };
    // 104.2a, 104.3h: in multiplayer, "you win the game" makes every opponent lose (engine 0.15.0: except those
    // who can't lose the game).
    for (const seat of apnap(s)) if (seat !== winner && !s.over && !cantLose(s, seat)) s = eliminate(s, ev, seat, `${charsOf(s, ctx.self)?.name ?? "an effect"} won the game for seat ${winner}`);
    return { s };
  },

  loseGame(s, ev, ctx, a) {
    const seat = seatOf(s, ctx, a.player);
    if (seat === null || s.seats[seat].lost || cantLose(s, seat)) return { s };
    return { s: eliminate(s, ev, seat, `${charsOf(s, ctx.self)?.name ?? "an effect"} (104.3e)`) };
  },

  additionalCombat(s, ev, _ctx, a) {
    // 500.8: the new phase comes right after the phase in progress (a combat phase ends with its end of combat step).
    const step = s.turn.step;
    const phase = ["untap", "upkeep", "draw"].includes(step) ? "beginning" : step === "main1" || step === "main2" ? "main" : step === "end" || step === "cleanup" ? "ending" : "combat";
    const after: TurnStep = phase === "combat" ? "endCombat" : phase === "beginning" ? "draw" : phase === "ending" ? "cleanup" : step;
    if (phase === "ending") return { s }; // nothing comes after the ending phase in this turn
    const steps: TurnStep[] = ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat", ...(a.main ? (["main2"] as TurnStep[]) : [])];
    ev.push({ type: "phaseAdded", after, steps });
    // 500.8: the most recently created one occurs first, so new ones go in front.
    return { s: { ...s, turn: { ...s.turn, addedPhases: [{ after, steps }, ...(s.turn.addedPhases ?? [])] } } };
  },
  extraTurn(s, ev, ctx, a) {
    const seat = seatOf(s, ctx, a.player);
    if (seat === null) return { s };
    ev.push({ type: "extraTurn", seat });
    // engine 0.25.0: `as` binds a number naming that turn, for "at the beginning of that turn's end step" (Final Fortune)
    const tag = s.nextTimestamp;
    const tags = [a.as ? tag : null, ...(s.gameMemory.extraTurnTags ?? s.gameMemory.extraTurns.map(() => null))];
    const memory = { ...s.gameMemory, extraTurns: [seat, ...s.gameMemory.extraTurns], extraTurnTags: tags };
    return { s: { ...s, nextTimestamp: s.nextTimestamp + 1, gameMemory: memory }, bind: bindAs(a, tag) };
  },

  // ---- choices
  may(s, ev, ctx, a, answer) {
    const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
    // engine 0.16.0: "Do this only once each turn": once done, later resolutions this turn skip it (a "no" doesn't count)
    const once = a.onceEachTurn === true ? onceKey(s) : null;
    if (once && s.turnMemory.activated.includes(once)) return { s, bind: bindAs(a, false) };
    if (!answer) {
      return {
        s,
        ask: {
          decision: decision({ seat, kind: "yesNo", purpose: "may", prompt: a.prompt ?? "Do it?", default: { yes: false } }),
          data: null,
        },
      };
    }
    if (!("yes" in answer)) return "answer yes or no";
    const s1 = once && answer.yes ? { ...s, turnMemory: { ...s.turnMemory, activated: [...s.turnMemory.activated, once] } } : s;
    return { s: s1, push: answer.yes ? a.do : [], bind: bindAs(a, answer.yes) };
  },

  unless(s0, ev, ctx, a0, answer, data) {
    // engine 0.17.0: payGeneric: "unless that player pays {X}" with X a number worked out now (Esper Sentinel)
    const a1 = a0.payGeneric !== undefined ? { ...a0, pay: `{${Math.max(0, numberOf(s0, ctx, a0.payGeneric))}}` } : a0;
    // engine 0.21.0: "pay [cost] for each age counter on it" (702.24a): the cost repeated that many times
    const a = a1.times !== undefined ? { ...a1, pay: repeatCost(a1.pay, Math.max(0, numberOf(s0, ctx, a1.times))) } : a1;
    const seat = seatOf(s0, ctx, a.player);
    if (seat === null) return { s: s0, push: a.then };
    // engine 0.16.0: "unless that player sacrifices a nonland permanent or discards a card": they choose one of the
    // costs they can pay (118.3), or none
    if (Array.isArray(a.payOptions)) {
      const options = a.payOptions as Json[];
      if (!answer) {
        const able = options.map((c, i) => (unlessCheck(s0, ctx, seat, c).able ? i : -1)).filter((i) => i >= 0);
        if (!able.length) return { s: s0, push: a.then, bind: bindAs(a, false) };
        return {
          s: s0,
          ask: {
            decision: decision({ seat, kind: "chooseModes", purpose: "unless", prompt: `Choose a cost to pay (${able.map((i) => i + 1).join(", ")}), or none`, min: 0, max: 1, default: { modes: [] } }),
            data: able.join(","),
          },
        };
      }
      if (!("modes" in answer) || answer.modes.length > 1) return "choose one cost to pay, or none";
      if (!answer.modes.length) return { s: s0, push: a.then, bind: bindAs(a, false) };
      if (!String(data ?? "").split(",").map(Number).includes(answer.modes[0])) return "that cost can't be paid";
      return payUnless(s0, ev, ctx, a, seat, options[answer.modes[0]]);
    }
    const { able, parts } = unlessCheck(s0, ctx, seat, a.pay);
    if (!answer) {
      // 118.3: a cost with no mana in it (sacrifice a land) that can't be paid leaves nothing to ask;
      // a mana cost is still asked, since mana abilities can be activated while paying (605.3a).
      if (!able && !parts.some((p) => "mana" in p)) return { s: s0, push: a.then, bind: bindAs(a, false) };
      return {
        s: s0,
        ask: {
          decision: decision({ seat, kind: "payOrNot", purpose: "unless", prompt: `Pay ${typeof a.pay === "string" ? a.pay : "the cost"}?`, default: { pay: "decline" }, options: [] }),
          data: able,
        },
      };
    }
    if (!("pay" in answer) || (answer.pay !== "auto" && answer.pay !== "decline")) return "pay (auto) or decline";
    if (answer.pay === "decline") return { s: s0, push: a.then, bind: bindAs(a, false) };
    return payUnless(s0, ev, ctx, a, seat, a.pay);
  },

  choose(s, ev, ctx, a, answer, data) {
    const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
    if (a.opponent) {
      const opps = apnap(s).filter((p) => p !== ctx.controller);
      if (opps.length <= 1) return { s, bind: { [a.as]: opps.map((p) => ({ p })) } };
      if (!answer) return { s, ask: { decision: decision({ seat, kind: "chooseOpponent", prompt: "Choose an opponent", default: { player: opps[0] } }), data: opps.map((p) => ({ p })) } };
      if (!("player" in answer) || !opps.includes(answer.player)) return "choose an opponent";
      return { s, bind: { [a.as]: [{ p: answer.player }] } };
    }
    if (a.playerWith !== undefined) {
      // engine 0.24.0: one player among those the selector fits (asked like an opponent choice when several do)
      const fits = apnap(s).filter((p) => matches(s, ctx, { p }, { kind: "player", ...a.playerWith }));
      if (fits.length <= 1) return { s, bind: { [a.as]: fits.map((p) => ({ p })) } };
      if (!answer) return { s, ask: { decision: decision({ seat, kind: "chooseOpponent", prompt: a.prompt ?? "Choose a player", default: { player: fits[0] } }), data: fits.map((p) => ({ p })) } };
      if (!("player" in answer) || !fits.includes(answer.player)) return "choose one of those players";
      return { s, bind: { [a.as]: [{ p: answer.player }] } };
    }
    if (a.number !== undefined) {
      const min = typeof a.number === "object" ? numberOf(s, ctx, a.number.min ?? 0) : 0;
      const max = typeof a.number === "object" ? numberOf(s, ctx, a.number.max ?? 99) : numberOf(s, ctx, a.number);
      if (!answer) return { s, ask: { decision: decision({ seat, kind: "chooseNumber", prompt: `Choose a number from ${min} to ${max}`, min, max, default: { number: min } }), data: null } };
      if (!("number" in answer) || !Number.isInteger(answer.number) || answer.number < min || answer.number > max) return `choose a whole number from ${min} to ${max}`;
      // engine 0.20.0, 607.2d: the source remembers it for "the chosen number" (Talion)
      return { ...rememberChoice(s, ctx, { number: answer.number }), bind: { [a.as]: answer.number } };
    }
    if (Array.isArray(a.option)) {
      // engine 0.17.0, 607.2d: one of a list of words, remembered by the source as its chosen option
      const words = a.option as string[];
      if (!answer) return { s, ask: { decision: decision({ seat, kind: "chooseModes", purpose: "option", prompt: `Choose one: ${words.join(", ")}`, min: 1, max: 1, default: { modes: [0] } }), data: null } };
      if (!("modes" in answer) || answer.modes.length !== 1 || !Number.isInteger(answer.modes[0]) || answer.modes[0] < 0 || answer.modes[0] >= words.length) return `choose one of ${words.join(", ")} (modes: [index])`;
      const w = words[answer.modes[0]];
      return { ...rememberChoice(s, ctx, { option: w }), bind: { [a.as]: w } };
    }
    if (a.cardName) {
      // 201.3 (engine 0.26.0): "choose a card name": the name of a card (the screen offers real card names; the
      // engine takes any name, since cards outside the game can be named too)
      if (!answer) return { s, ask: { decision: decision({ seat, kind: "chooseCardName", prompt: a.prompt ?? "Choose a card name", default: { cardName: s.zones.library[seat].length ? obj(s, s.zones.library[seat][0]).def.faces[0].name : "Island" } }), data: null } };
      if (!("cardName" in answer) || typeof answer.cardName !== "string" || !answer.cardName.trim()) return `choose a card name, like { cardName: "Island" }`;
      // engine 0.37.0 (607.2d): the source remembers it for "the chosen name" (Pithing Needle, Phyrexian Revoker)
      return { ...rememberChoice(s, ctx, { cardName: answer.cardName.trim() }), bind: { [a.as]: answer.cardName.trim() } };
    }
    if (a.creatureType) {
      // 205.3m: any one creature type; 607.2d: the source remembers it for "the chosen type"
      if (!answer) return { s, ask: { decision: decision({ seat, kind: "chooseCreatureType", prompt: "Choose a creature type", default: { creatureType: likelyCreatureType(s, seat) } }), data: null } };
      const t = "creatureType" in answer && typeof answer.creatureType === "string" ? creatureTypeNamed(answer.creatureType) : null;
      if (!t) return `choose a creature type (205.3m), like { creatureType: "Elf" }`;
      return { ...rememberChoice(s, ctx, { creatureType: t }), bind: { [a.as]: t } };
    }
    if (a.color) {
      // "choose a color other than green" (Thriving lands): `except` leaves colors out
      const except = a.except === undefined ? [] : Array.isArray(a.except) ? a.except : [a.except];
      // engine 0.15.0: orColorless: "colorless or the color of your choice" (Giver of Runes) also takes "C"
      const allowed: string[] = [...COLORS.filter((c) => !except.includes(c)), ...(a.orColorless ? ["C"] : [])];
      if (!answer) return { s, ask: { decision: decision({ seat, kind: "chooseColor", prompt: a.orColorless ? "Choose colorless or a color" : "Choose a color", default: { color: allowed[0] as ManaType } }), data: null } };
      if (!("color" in answer) || !allowed.includes(answer.color as never)) return `choose a color: ${allowed.join(", ")}`;
      if (answer.color === "C") return { s, bind: { [a.as]: "C" } };
      // 607.2d: the source remembers it for "the chosen color" (as it enters, the choice rides on the move, 614.12)
      return { ...rememberChoice(s, ctx, { color: answer.color as ChosenValues["color"] }), bind: { [a.as]: answer.color } };
    }
    // 608.2c: "from among them" with a quality: `from` names the cards, `select` narrows them ("a creature card")
    const from0 = a.from !== undefined ? liveIds(s, refsOf(s, ctx, a.from)) : null;
    const candidates = from0 ? (a.select !== undefined ? from0.filter((id) => matches(s, ctx, { o: id }, a.select)) : from0) : liveIds(s, selectAll(s, ctx, a.select));
    const { min, max } = chooseCount(s, ctx, a, candidates.length);
    if (!answer) {
      if (max === 0) return { s, bind: { [a.as]: [] } };
      if (min === candidates.length && max === candidates.length && !a.ordered && !groupRefusal(s, ctx, candidates, a.group)) return { s, bind: { [a.as]: asRefs(candidates) } };
      return {
        s,
        ask: {
          decision: decision({ seat, kind: "chooseObjects", purpose: "choose", prompt: a.prompt ?? `Choose ${min === max ? min : `${min} to ${max}`}`, candidates, min, max, ordered: !!a.ordered, default: { objects: candidates.slice(0, min) }, hiddenFromOthers: true }),
          data: idsData(candidates),
        },
      };
    }
    const picked = pickObjects(answer, dataIds(data), min, max);
    if (typeof picked === "string") return picked;
    return groupRefusal(s, ctx, picked, a.group) ?? { s, bind: { [a.as]: asRefs(picked) } };
  },

  // 701.38a (engine 0.35.0): "each player votes for X or Y": each player, starting with `starting` (you) and going in
  // turn order, chooses one option. Words bind "<as>_<word>" to the number of votes each got; objects (`select`)
  // bind `as` to the objects with the most votes or tied for most, and "<as>_<n>"-style counts aren't kept.
  vote(s, ev, ctx, a, answer, data) {
    const first = a.starting === undefined ? ctx.controller : seatOf(s, ctx, a.starting) ?? ctx.controller;
    const voters = turnOrderFrom(s, first);
    const words = Array.isArray(a.options) ? (a.options as string[]) : null;
    const cands = words ? [] : liveIds(s, selectAll(s, ctx, a.select));
    const size = words ? words.length : cands.length;
    // data: [[{ p: next voter index }], tallies as { o: count } in option order]
    let at = 0;
    let tally: number[] = new Array(size).fill(0);
    if (answer && Array.isArray(data)) {
      const [cur, t] = data as Ref[][];
      at = (cur[0] as { p: number }).p;
      tally = t.map((r) => (r as { o: number }).o);
      let pick: number;
      if (words) {
        if (!("modes" in answer) || answer.modes.length !== 1 || !Number.isInteger(answer.modes[0]) || answer.modes[0] < 0 || answer.modes[0] >= words.length) return `vote for one of ${words.join(", ")} (modes: [index])`;
        pick = answer.modes[0];
      } else {
        const picked = pickObjects(answer, cands, 1, 1);
        if (typeof picked === "string") return picked;
        pick = cands.indexOf(picked[0]);
      }
      tally[pick]++;
      at++;
    }
    if (size > 0)
      for (; at < voters.length; ) {
        const seat = voters[at];
        const next: Val = [[{ p: at }], tally.map((o) => ({ o }))];
        if (words) return { s, ask: { decision: decision({ seat, kind: "chooseModes", purpose: "vote", prompt: `Vote: ${words.join(" or ")}`, min: 1, max: 1, default: { modes: [0] } }), data: next } };
        return { s, ask: { decision: decision({ seat, kind: "chooseObjects", purpose: "vote", prompt: a.prompt ?? "Vote for one", candidates: cands, min: 1, max: 1, default: { objects: cands.slice(0, 1) } }), data: next } };
      }
    ev.push({ type: "voted", seat: ctx.controller, votes: tally });
    if (words) return { s, bind: Object.fromEntries(words.map((w, i) => [`${a.as}_${w}`, tally[i]])) };
    const most = Math.max(0, ...tally);
    return { s, bind: { [a.as]: asRefs(cands.filter((_, i) => most > 0 && tally[i] === most)) } };
  },

  splitPiles(s, ev, ctx, a, answer, data) {
    const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
    const ids = liveIds(s, refsOf(s, ctx, a.objects));
    if (!answer) {
      return {
        s,
        ask: { decision: decision({ seat, kind: "splitPiles", prompt: "Separate these cards into two piles", candidates: ids, default: { piles: [ids, []] } }), data: idsData(ids) },
      };
    }
    if (!("piles" in answer) || answer.piles.length !== 2) return "make two piles (one may be empty)";
    const all = answer.piles.flat();
    const seen = dataIds(data);
    if (all.length !== seen.length || new Set(all).size !== all.length || !all.every((id) => seen.includes(id))) return "every card goes in exactly one pile";
    return { s, bind: { [a.as]: answer.piles.map((p) => asRefs(p)) } };
  },

  choosePile(s, ev, ctx, a, answer) {
    const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
    const v = typeof a.from === "string" ? ctx.vars[a.from.slice(1)] : undefined;
    const piles = (Array.isArray(v) && v.length && Array.isArray(v[0]) ? v : [v ?? [], []]) as Ref[][];
    if (!answer) return { s, ask: { decision: decision({ seat, kind: "choosePile", prompt: "Choose a pile", default: { pile: 0 } }), data: null } };
    if (!("pile" in answer) || !Number.isInteger(answer.pile) || answer.pile < 0 || answer.pile >= piles.length) return "choose pile 0 or 1";
    const bind: Record<string, Val> = { [a.as]: piles[answer.pile] };
    if (a.other) bind[a.other] = piles.filter((_, i) => i !== answer.pile).flat();
    return { s, bind };
  },

  // ---- control flow
  forEach(s, ev, ctx, a) {
    const as = a.as ?? "each";
    const items: Ref[] = a.player !== undefined ? seatsOf(s, ctx, a.player).map((p) => ({ p })) : a.select !== undefined ? selectAll(s, ctx, a.select) : refsOf(s, ctx, a.over);
    const push: Step[] = [];
    // engine 0.21.0: collect { var: into } gathers each pass's var into `into`; a var that is true adds the pass's item
    const collect = (a.collect ?? {}) as Record<string, string>;
    const bind: Record<string, Val> = {};
    const reset: Record<string, Val> = {};
    for (const [from, into] of Object.entries(collect)) {
      bind[into] = [];
      reset[from] = [];
    }
    for (const it of items) {
      push.push({ __bind: { ...reset, [as]: [it] } } as unknown as Step, ...(a.do as Step[]));
      if (Object.keys(collect).length) push.push({ __forEachCollect: { collect, item: it } } as unknown as Step);
    }
    return { s, bind, push };
  },
};

// 608.2c (engine 0.16.0): "repeat this process". `do` runs, then `__repeatNext` decides whether it runs again:
// `times` in all, or while `while` holds / until `until` holds (checked after each pass). A pass limit keeps a
// "repeat any number of times" from running forever (104.4b would make it a draw; here it simply stops).
HANDLERS.repeat = (s, ev, ctx, a) => {
  const times = a.times === undefined ? null : numberOf(s, ctx, a.times);
  if (times !== null && times <= 0) return { s };
  const bind: Record<string, Val> = {};
  for (const into of Object.values((a.collect ?? {}) as Record<string, string>)) bind[into] = [];
  return { s, bind, push: [...(a.do as Step[]), { __repeatNext: { ...a, left: times === null ? REPEAT_LIMIT - 1 : times - 1, counted: times !== null } } as unknown as Step] };
};
const REPEAT_LIMIT = 500;
HANDLERS.__repeatNext = (s, ev, ctx, a) => {
  const bind: Record<string, Val> = {};
  for (const [from, into] of Object.entries((a.collect ?? {}) as Record<string, string>)) bind[into] = [...valRefs(ctx.vars[into]), ...valRefs(ctx.vars[from])];
  const c2 = { ...ctx, vars: { ...ctx.vars, ...bind } };
  if (a.left <= 0) return { s, bind };
  if (a.while !== undefined && !test(s, c2, a.while as Json)) return { s, bind };
  if (a.until !== undefined && test(s, c2, a.until as Json)) return { s, bind };
  return { s, bind, push: [...(a.do as Step[]), { __repeatNext: { ...a, left: a.left - 1 } } as unknown as Step] };
};
BLOCK_BY_NAME.__repeatNext = { name: "__repeatNext", group: "structure", rule: "608.2c", runs: "now", core: false, fields: {} };

HANDLERS.__forEachCollect = (s, ev, ctx, a) => {
  const bind: Record<string, Val> = {};
  for (const [from, into] of Object.entries(a.collect as Record<string, string>)) {
    const v = ctx.vars[from];
    // engine 0.27.0: a chosen word (a creature type) is gathered as a word ("each player chooses a creature type")
    const prev = (Array.isArray(ctx.vars[into]) ? ctx.vars[into] : []) as unknown[];
    bind[into] = (typeof v === "string" ? [...prev, v] : [...valRefs(ctx.vars[into]), ...(v === true ? [a.item as Ref] : valRefs(v))]) as unknown as Val;
  }
  return { s, bind };
};
BLOCK_BY_NAME.__forEachCollect = { name: "__forEachCollect", group: "structure", rule: "608.2c", runs: "now", core: false, fields: {} };

// forEach binds its variable with an internal step; it never appears in scripts (the schema refuses it).
HANDLERS.__bind = (s, ev, ctx, a) => ({ s, bind: a as Record<string, Val> });
BLOCK_BY_NAME.__bind = { name: "__bind", group: "structure", rule: "", runs: "now", core: false, fields: {} };

// 603.12: a reflexive triggered ability ("When you do, ..."): it triggers right now, from this resolution,
// and goes on the stack the next time a player would receive priority, with its own targets (603.3d).
HANDLERS.reflexive = (s, ev, ctx, a) => {
  if (a.if !== undefined && !test(s, ctx, a.if as Json)) return { s };
  const card = maybeObj(s, ctx.r.object) ?? maybeObj(s, ctx.self);
  if (!card) return { s };
  const p: PendingTrigger = {
    id: s.nextTimestamp,
    controller: ctx.controller,
    source: ctx.self,
    sourceCard: card.cardId,
    def: card.def,
    face: 0,
    index: -1,
    name: (maybeObj(s, ctx.self) ? chars(s, ctx.self).name : card.def.faces[0].name),
    trigger: { vars: { ...ctx.r.vars }, moved: { ...ctx.r.moved }, effect: a.effect as Step[], ...(a.targets !== undefined ? { targets: a.targets } : {}) },
  };
  return { s: { ...s, nextTimestamp: s.nextTimestamp + 1, pendingTriggers: [...s.pendingTriggers, p] } };
};

// 603.7: a delayed triggered ability. It captures the variables of the resolution that made it (603.7c),
// and its controller and source are that spell's or ability's (603.7d-e).
HANDLERS.delayed = (s, ev, ctx, a) => {
  const made = maybeObj(s, ctx.r.object);
  const card = made ?? maybeObj(s, ctx.self);
  if (!card) return { s };
  const d: DelayedTrigger = {
    id: s.nextTimestamp,
    controller: ctx.controller,
    source: ctx.self,
    sourceCard: card.cardId,
    def: card.def,
    when: a.when,
    effect: a.effect,
    vars: { ...ctx.r.vars },
    moved: { ...ctx.r.moved },
    ...(a.thisTurn === true ? { thisTurn: s.turn.number } : {}),
    ...(a.thisTurn === true && a.once === true ? { once: true } : {}),
  };
  ev.push({ type: "delayedCreated", seat: ctx.controller, source: ctx.self });
  return { s: { ...s, nextTimestamp: s.nextTimestamp + 1, delayedTriggers: [...s.delayedTriggers, d] } };
};

// 607.2a: linked abilities. One ability notes objects on its source under a name; another reads them back.
HANDLERS.link = (s, ev, ctx, a) => {
  const src = maybeObj(s, ctx.self);
  if (!src) return { s };
  const ids = liveIds(s, refsOf(s, ctx, a.objects));
  // engine 0.37.0 (607.2a): "cards exiled with it" keeps every card noted so far; `replace: true` starts the list over
  const kept = a.replace === true ? [] : (src.linked?.[a.name] ?? []).filter((id) => !ids.includes(id));
  return { s: setObj(s, { ...src, linked: { ...(src.linked ?? {}), [a.name]: [...kept, ...ids] } }) };
};

// 702.85a: cascade. Exile from the top until a nonland card with a lower mana value; the controller may
// cast it without paying its mana cost; the rest go on the bottom in a random order.
/**
 * 702.95a, 702.95c-d (engine 0.30.0): soulbond pairs the source with the chosen creature, if both are still unpaired
 * creatures on the battlefield under the same player's control. Both remember the pair.
 */
HANDLERS.__pair = (s, ev, ctx, a) => {
  const self = maybeObj(s, ctx.self);
  const mate = objIds(refsOf(s, ctx, a.with as Json)).map((id) => maybeObj(s, id)).find((o) => !!o);
  if (!self || !mate || self.id === mate.id || self.zone !== "battlefield" || mate.zone !== "battlefield") return { s };
  if (pairedOf(s, self.id) !== null || pairedOf(s, mate.id) !== null) return { s };
  const c1 = chars(s, self.id);
  const c2 = chars(s, mate.id);
  if (!c1.types.includes("Creature") || !c2.types.includes("Creature") || c1.controller !== c2.controller || c1.controller !== ctx.controller) return { s };
  ev.push({ type: "paired", objects: [self.id, mate.id] });
  return { s: setObj(setObj(s, { ...self, pairedWith: mate.id }), { ...mate, pairedWith: self.id }) };
};

HANDLERS.__cascade = (s0, ev, ctx) => {
  let s = s0;
  const seat = ctx.controller;
  const mv = charsOf(s, ctx.self)?.manaValue ?? 0;
  const exiled: ObjectId[] = [];
  let hit: ObjectId | null = null;
  while (s.zones.library[seat].length) {
    const top = s.zones.library[seat][s.zones.library[seat].length - 1];
    let nid: ObjectId;
    [s, nid] = moveObject(s, ev, top, "exile");
    exiled.push(nid);
    const c = chars(s, nid);
    if (!c.types.includes("Land") && c.manaValue < mv) {
      hit = nid;
      break;
    }
  }
  const push: Step[] = [];
  if (hit !== null) push.push({ may: { prompt: `Cast ${chars(s, hit).name} without paying its mana cost?`, do: [{ __castFree: { object: hit } }] } });
  push.push({ putOnBottom: { objects: "$__cascaded", random: true } });
  return { s, push, bind: { __cascaded: asRefs(exiled) } };
};
// 701.57a (engine 0.15.0): "Discover N": exile cards from the top of your library until you exile a nonland card
// with mana value N or less. You may cast it without paying its mana cost (if the spell's mana value is N or
// less); if you don't, put it into your hand. Put the other exiled cards on the bottom in a random order.
// `as` binds the discovered card (nothing when none was found).
// engine 0.17.0, 701.50a: connive N = draw N, then discard N, then a +1/+1 counter for each nonland card discarded;
// the permanent's controller does it, and it still draws and discards if the permanent left (701.50c)
HANDLERS.connive = (s, ev, ctx, a) => {
  const ref = refsOf(s, ctx, a.object).find(isObjRef);
  const seat = ref && maybeObj(s, ref.o) ? chars(s, ref.o).controller : ctx.controller;
  const n = a.amount === undefined ? 1 : numberOf(s, ctx, a.amount);
  if (n <= 0) return { s };
  const push = [
    { __bind: { __conniver: [{ p: seat }] } },
    { draw: { amount: n, player: "$__conniver" } },
    { discard: { amount: n, player: "$__conniver", as: "__connived" } },
    { addCounters: { kind: "+1/+1", amount: { count: { is: "$__connived", not: { type: "land" }, lki: true } }, on: a.object } },
  ];
  return { s, push: push as unknown as Step[] };
};

// 701.47a (engine 0.20.0): "amass Orcs N": an Army token if you have none, then N +1/+1 counters on an Army you
// choose, which becomes an Orc too if it isn't one. `as` binds the amassed Army (701.47c).
HANDLERS.amass = (s, ev, ctx, a) => {
  const sub = String(a.subtype);
  const army = { type: "creature", subtype: "Army", controller: "you" };
  const as = typeof a.as === "string" ? a.as : "__amassed";
  const push = [
    { if: { not: { exists: army } }, then: [{ createToken: { token: { name: `${sub} Army`, types: ["creature"], subtypes: [sub, "Army"], colors: ["black"], pt: [0, 0] } } }] },
    { choose: { select: army, count: 1, prompt: `Choose an Army to amass ${sub} ${String(a.amount)}`, as } },
    { addCounters: { kind: "+1/+1", amount: a.amount, on: "$" + as } },
    { continuous: { layer: "4", affects: "$" + as, do: { addSubtypes: [sub] } } },
  ];
  return { s, push: push as unknown as Step[] };
};

// 701.53a (engine 0.35.0): "incubate N": create an Incubator token with N +1/+1 counters on it. `as` binds the token.
HANDLERS.incubate = (s, _ev, _ctx, a) => {
  const as = typeof a.as === "string" ? a.as : "__incubated";
  const push = [
    { createToken: { token: "Incubator", controller: a.player ?? "you", as } },
    { addCounters: { kind: "+1/+1", amount: a.amount, on: "$" + as } },
  ];
  return { s, push: push as unknown as Step[] };
};

// 701.40a (engine 0.23.0): "manifest the top card of your library": that player puts it onto the battlefield face down
// as a 2/2 creature with no text, no name, no subtypes and no mana cost; several are manifested one at a time (701.40f).
// It can be turned face up for its mana cost if it's a creature card (701.40b, face-down.ts). `as` binds them.
HANDLERS.manifest = (s0, ev, ctx, a) => {
  let s = s0;
  const seat = seatOf(s, ctx, a.player);
  if (seat === null) return { s };
  const lib = a.library !== undefined ? seatOf(s, ctx, a.library) : seat;
  if (lib === null) return { s };
  const n = a.amount === undefined ? 1 : numberOf(s, ctx, a.amount);
  const out: ObjectId[] = [];
  for (let i = 0; i < n && s.zones.library[lib].length; i++) {
    const top = s.zones.library[lib][s.zones.library[lib].length - 1];
    let nid: ObjectId;
    [s, nid] = moveObject(s, ev, top, "battlefield", { controller: seat, faceDown: "manifest" });
    if (maybeObj(s, nid)?.zone === "battlefield") out.push(nid);
  }
  return { s, bind: bindAs(a, asRefs(out)) };
};

// 701.42 (engine 0.36.0): meld. Both permanents are exiled; if both are then in exile, they become one melded
// permanent (712.4), its characteristics from the `into` token entry, its mana value the total of the two cards'
// (712.4c), owned and controlled by you. Leaving the battlefield, each card goes to that zone (state.ts placeObject).
HANDLERS.meld = (s0, ev, ctx, a) => {
  const one = onField(s0, refsOf(s0, ctx, a.object ?? "self"))[0];
  const two = onField(s0, objectsArg(s0, ctx, { objects: a.with }))[0];
  if (one === undefined || two === undefined || one === two) return { s: s0, bind: bindAs(a, []) };
  const mine = (id: ObjectId) => obj(s0, id).owner === ctx.controller && chars(s0, id).controller === ctx.controller;
  if (!mine(one) || !mine(two)) return { s: s0, bind: bindAs(a, []) }; // 701.42a: you must own and control both
  const spec = tokenScript(s0, ctx, a.into);
  if (!spec) return { s: s0, bind: bindAs(a, []) };
  const cards = [one, two].map((id) => ({ cardId: obj(s0, id).cardId, def: obj(s0, id).def, owner: obj(s0, id).owner }));
  const [s1, out] = moveAll(s0, ev, [one, two], "exile");
  let s = s1;
  if (out.length !== 2 || out.some((id) => maybeObj(s, id)?.zone !== "exile")) return { s, bind: bindAs(a, []) }; // 701.42b
  const base = tokenDef(spec);
  const cost = cards.map((c) => c.def.faces[0].manaCost ?? "").join("");
  const def: CardDef = { ...base, oracleId: `meld:${spec.name}`, layout: "meld", faces: [{ ...base.faces[0], manaCost: cost || null }] };
  const first = obj(s, out[0]);
  s = setObj(s, { ...first, def, meldedFrom: cards });
  const rest = out[1];
  s = { ...s, objects: pmapDelete(s.objects, rest), zones: { ...s.zones, exile: s.zones.exile.filter((x) => x !== rest) } };
  const moved = moveObject(s, ev, out[0], "battlefield", { controller: ctx.controller });
  s = moved[0];
  const nid = moved[1];
  return { s, bind: bindAs(a, maybeObj(s, nid)?.zone === "battlefield" ? asRefs([nid]) : []) };
};

// 701.62a (engine 0.36.0): "manifest dread": the player looks at the top two cards of their library, manifests one
// (701.40) and puts the other into their graveyard. With one card left, it is manifested. `as` binds the manifested
// permanent; a "manifestsDread" event follows (701.62b-c triggers).
HANDLERS.manifestDread = (s0, ev, ctx, a, answer, data) => {
  const seat = seatOf(s0, ctx, a.player);
  if (seat === null) return { s: s0 };
  const top = topOfLibrary(s0, seat, 2);
  if (!top.length) return { s: s0, bind: bindAs(a, []) };
  let pick: ObjectId;
  if (top.length === 1) pick = top[0];
  else if (!answer) {
    return { s: s0, ask: { decision: decision({ seat, kind: "chooseObjects", purpose: "choose", prompt: "Manifest dread: choose the card to manifest (the other goes to your graveyard)", candidates: top, min: 1, max: 1, default: { objects: [top[0]] }, hiddenFromOthers: true }), data: idsData(top) } };
  } else {
    const picked = pickObjects(answer, dataIds(data), 1, 1);
    if (typeof picked === "string") return picked;
    pick = picked[0];
  }
  const [s1, nid] = moveObject(s0, ev, pick, "battlefield", { controller: seat, faceDown: "manifest" });
  let s = s1;
  const rest = top.filter((id) => id !== pick && maybeObj(s, id)?.zone === "library");
  if (rest.length) [s] = moveAll(s, ev, rest, "graveyard");
  const made = maybeObj(s, nid)?.zone === "battlefield" ? [nid] : [];
  ev.push({ type: "keywordAction", action: "manifestDread", seat, amount: made.length, objects: made });
  return { s, bind: bindAs(a, asRefs(made)) };
};

// 701.54a (engine 0.23.0): "the Ring tempts you": the player chooses a creature they control as their Ring-bearer
// (none to choose: nothing is chosen, 701.54c), then the Ring emblem gets its next ability (ring.ts).
HANDLERS.ringTempts = (s, ev, ctx, a, answer, data) => {
  const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
  const candidates = bearerCandidates(s, seat);
  if (candidates.length <= 1) return { s: ringTempts(s, ev, seat, candidates[0] ?? null) };
  if (!answer) {
    return {
      s,
      ask: {
        decision: decision({ seat, kind: "chooseObjects", purpose: "choose", prompt: "Choose your Ring-bearer", candidates, min: 1, max: 1, default: { objects: [candidates[0]] }, hiddenFromOthers: false }),
        data: idsData(candidates),
      },
    };
  }
  const picked = pickObjects(answer, dataIds(data), 1, 1);
  return typeof picked === "string" ? picked : { s: ringTempts(s, ev, seat, picked[0]) };
};

// 701.49 (engine 0.36.0): venture into the dungeon (dungeons.ts). No dungeon: choose one (only Undercity with into:
// "Undercity", 701.49d; never Undercity otherwise) and enter its topmost room. Else move to a room an arrow leads to,
// choosing when there are two. On the bottommost room: complete it, then choose a new one (701.49c).
HANDLERS.venture = (s0, ev, ctx, a, answer, data) => {
  const seat = seatOf(s0, ctx, a.player) ?? ctx.controller;
  if (s0.seats[seat]?.lost) return { s: s0 };
  let s = s0;
  let cur = dungeonOf(s, seat);
  // the answer says which phase it belongs to: data "pick" = choosing a new dungeon, "room" = choosing a room
  if (cur && nextRooms(cur).length === 0 && data !== "pick") {
    s = completeDungeon(s, ev, cur);
    cur = undefined;
  }
  if (!cur) {
    const names = dungeonChoices(a.into as string | undefined);
    if (names.length === 1) return { s: enterDungeon(s, ev, seat, names[0]) };
    if (!answer || data !== "pick") return { s, ask: { decision: decision({ seat, kind: "chooseModes", purpose: "option", prompt: `Choose a dungeon: ${names.join(", ")}`, min: 1, max: 1, default: { modes: [0] } }), data: "pick" } };
    if (!("modes" in answer) || answer.modes.length !== 1 || !names[answer.modes[0]]) return `choose one of ${names.join(", ")} (modes: [index])`;
    return { s: enterDungeon(s, ev, seat, names[answer.modes[0]]) };
  }
  const next = nextRooms(cur);
  if (next.length === 1) return { s: moveMarker(s, ev, cur, next[0]) };
  const names = next.map((r) => roomName(cur!, r));
  if (!answer || data !== "room") return { s, ask: { decision: decision({ seat, kind: "chooseModes", purpose: "option", prompt: `Venture: choose a room: ${names.join(", ")}`, min: 1, max: 1, default: { modes: [0] } }), data: "room" } };
  if (!("modes" in answer) || answer.modes.length !== 1 || next[answer.modes[0]] === undefined) return `choose one of ${names.join(", ")} (modes: [index])`;
  return { s: moveMarker(s, ev, cur, next[answer.modes[0]]) };
};

// 727.3 (engine 0.36.0): a player takes the initiative (dungeons.ts)
HANDLERS.takeInitiative = (s, ev, ctx, a) => {
  const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
  return { s: takeInitiative(s, ev, seat) };
};

// 726.3 (engine 0.25.0): a player becomes the monarch; the current monarch stops being it (monarch.ts).
HANDLERS.becomeMonarch = (s, ev, ctx, a) => {
  const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
  return { s: becomeMonarch(s, ev, seat) };
};

// engine 0.31.0: secret simultaneous numbers (Wheel of Misfortune). Each player is asked in turn order with a
// `secret` decision; answers wait in the resolution's data, which no view shows, so nobody learns an earlier number
// before choosing (the same as choosing at once). Then one `numbersRevealed` event shows them all.
HANDLERS.secretNumber = (s, ev, ctx, a, answer, data) => {
  const players = (a.players !== undefined ? seatsOf(s, ctx, a.players) : apnap(s)).filter((p) => !s.seats[p]?.lost);
  const min = a.min !== undefined ? numberOf(s, ctx, a.min) : 0;
  const max = a.max !== undefined ? numberOf(s, ctx, a.max) : 999;
  const picks = typeof data === "string" ? (JSON.parse(data) as number[]) : [];
  if (answer) {
    if (!("number" in answer) || !Number.isInteger(answer.number) || answer.number < min || answer.number > max) return `choose a whole number from ${min} to ${max}`;
    picks.push(answer.number);
  }
  if (picks.length < players.length) {
    const seat = players[picks.length];
    return { s, ask: { decision: decision({ seat, kind: "chooseNumber", purpose: "secret", secret: true, prompt: `Secretly choose a number from ${min} to ${max}`, min, max, default: { number: min } }), data: JSON.stringify(picks) } };
  }
  const numbers = players.map((seat, i) => ({ seat, number: picks[i] }));
  ev.push({ type: "numbersRevealed", numbers });
  const high = numbers.length ? Math.max(...picks) : 0;
  const low = numbers.length ? Math.min(...picks) : 0;
  const bind: Record<string, Val> = {};
  if (a.highest) bind[a.highest] = high;
  if (a.lowest) bind[a.lowest] = low;
  if (a.highestPlayers) bind[a.highestPlayers] = numbers.filter((n) => n.number === high).map((n) => ({ p: n.seat }));
  if (a.notLowestPlayers) bind[a.notLowestPlayers] = numbers.filter((n) => n.number !== low).map((n) => ({ p: n.seat }));
  if (a.as) bind[a.as] = numbers.map((n) => ({ p: n.seat }));
  return { s, bind };
};

// 723.3a-c (engine 0.31.0): preparation cards (prepare.ts)
HANDLERS.prepare = (s0, ev, ctx, a) => {
  let s = s0;
  for (const id of liveIds(s0, refsOf(s0, ctx, a.object))) s = becomePrepared(s, ev, id);
  return { s };
};
HANDLERS.unprepare = (s0, ev, ctx, a) => {
  let s = s0;
  for (const id of liveIds(s0, refsOf(s0, ctx, a.object))) s = becomeUnprepared(s, ev, id);
  return { s };
};

// 724.1 (engine 0.31.0): control of a player during their next turn waits in `state.playerControl` until that turn
// begins (player-control.ts). 724.9: controlling yourself changes nothing. A later effect on the same player wins (724.1a).
HANDLERS.controlPlayer = (s, _ev, ctx, a) => {
  const seat = seatOf(s, ctx, a.player);
  if (seat === undefined || seat === null || seat === ctx.controller || s.seats[seat]?.lost) return { s };
  const entry: PlayerControl = { controller: ctx.controller, player: seat, timestamp: s.nextTimestamp, source: ctx.self, ...(a.extraTurnAfter ? { extraTurnAfter: true } : {}) };
  return { s: { ...s, nextTimestamp: s.nextTimestamp + 1, playerControl: [...(s.playerControl ?? []), entry] } };
};

HANDLERS.discover = (s0, ev, ctx, a) => {
  let s = s0;
  const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
  const n = numberOf(s, ctx, a.amount);
  const exiled: ObjectId[] = [];
  let hit: ObjectId | null = null;
  while (s.zones.library[seat].length) {
    const top = s.zones.library[seat][s.zones.library[seat].length - 1];
    let nid: ObjectId;
    [s, nid] = moveObject(s, ev, top, "exile");
    const c = chars(s, nid);
    if (!c.types.includes("Land") && c.manaValue <= n) {
      hit = nid;
      break;
    }
    exiled.push(nid);
  }
  const push: Step[] = [];
  if (hit !== null) {
    // engine 0.36.0: the discovering player (not the spell's controller) chooses and casts (701.57a, Zoyowa's Justice)
    push.push({ may: { player: "$__discoverer", prompt: `Discover ${n}: cast ${chars(s, hit).name} without paying its mana cost? (otherwise it goes to your hand)`, do: [{ __castFree: { object: hit, player: "$__discoverer" } }] } });
    push.push({ __discoverHand: { object: hit } });
  }
  push.push({ putOnBottom: { objects: "$__discovered", random: true } });
  return { s, push, bind: { __discoverer: [{ p: seat }], __discovered: asRefs(exiled), ...(typeof a.as === "string" ? { [a.as]: hit !== null ? asRefs([hit]) : [] } : {}) } };
};
// 701.57a: the discovered card goes to its owner's hand if it wasn't cast (still in exile).
HANDLERS.__discoverHand = (s, ev, ctx, a) => {
  const id = a.object as ObjectId;
  if (maybeObj(s, id)?.zone !== "exile") return { s };
  const [s1] = moveObject(s, ev, id, "hand");
  return { s: s1 };
};
BLOCK_BY_NAME.__discoverHand = { name: "__discoverHand", group: "structure", rule: "701.57a", runs: "now", core: false, fields: {} };

// 701.20 (engine 0.15.0): "reveal cards from the top of [a] library until [you reveal `count` cards matching
// select]". The cards stay on top of the library, revealed (with `exile`, each is exiled as it is revealed); `as`
// binds the matching cards, `rest` the others, for the steps that say where they go.
HANDLERS.revealUntil = (s0, ev, ctx, a) => {
  let s = s0;
  const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
  const want = a.count === undefined ? 1 : numberOf(s, ctx, a.count);
  const found: ObjectId[] = [];
  const rest: ObjectId[] = [];
  const lib = [...s.zones.library[seat]].reverse(); // top first
  for (const id0 of lib) {
    if (found.length >= want) break;
    let id = id0;
    if (a.exile) [s, id] = moveObject(s, ev, id0, "exile");
    if (matches(s, ctx, { o: id }, a.select)) found.push(id);
    else rest.push(id);
  }
  if (found.length + rest.length) ev.push({ type: "reveal", seat, objects: [...rest, ...found] });
  const bind: Record<string, Val> = {};
  if (typeof a.as === "string") bind[a.as] = asRefs(found);
  if (typeof a.rest === "string") bind[a.rest] = asRefs(rest);
  return { s, bind };
};

/** 305.2b, 305.3 (engine 0.23.0): can this player play a land now, during a resolution (their turn, a land play left)? */
const canPlayLandNow = (s: GameState, seat: Seat) => s.turn.activeSeat === seat && (s.turnMemory.landsPlayed[seat] ?? 0) < landsPerTurn(s, seat);

// 608.2g, 601.2: "you may cast [a spell] from among them [without paying its mana cost]" while resolving.
// One card at a time: the player picks one (or none), casts it, and the step comes back for the next.
// `as` binds whether a card was cast; a cast that is cancelled or can't be paid leaves it false.
HANDLERS.castSpell = (s, ev, ctx, a, answer, data) => {
  const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
  const asKey = typeof a.as === "string" ? a.as : null;
  const already = asKey ? ctx.vars[asKey] === true : false;
  // engine 0.34.0: the command zone (and the battlefield) are one shared list; "from your command zone" means the cards you own there
  const fromZone = (a.from ?? "hand") as ZoneName;
  const pool = a.objects !== undefined ? liveIds(s, refsOf(s, ctx, a.objects)) : fromZone === "command" || fromZone === "battlefield" ? s.zones[fromZone].filter((id) => obj(s, id).owner === seat) : (s.zones[fromZone as "hand"]?.[seat] ?? []).slice();
  const ok = (id: ObjectId) => {
    const o = obj(s, id);
    if (!["hand", "graveyard", "exile", "library", "command"].includes(o.zone)) return false;
    // engine 0.23.0 (305.2a-b, 305.3): `lands: true` ("you may play that card"): a land is played instead, only on the
    // player's own turn while they have a land play left
    const land = !castableFaces(o.def).length && playableLandFaces(o.def).length > 0;
    if (land && !(a.lands === true && canPlayLandNow(s, seat))) return false;
    if (!land && !castableFaces(o.def).length) return false; // 305.9: lands can't be cast
    return a.select === undefined || matches(s, ctx, { o: id }, a.select);
  };
  const candidates = answer ? dataIds(data) : pool.filter(ok);
  const left = a.count === "any" ? Infinity : a.count === undefined ? 1 : numberOf(s, ctx, a.count);
  const optional = a.optional !== false;
  // engine 0.18.0: a cast that must happen and has one card to cast isn't a question
  const forced = !answer && !optional && candidates.length === 1 && left > 0;
  if (!answer && !forced) {
    if (!candidates.length || left <= 0) return { s, bind: asKey ? { [asKey]: already } : undefined };
    const min = optional ? 0 : 1;
    return {
      s,
      ask: { decision: decision({ seat, kind: "chooseObjects", purpose: "cast", prompt: a.prompt ?? `Choose a spell to cast${a.free ? " without paying its mana cost" : ""}${optional ? " (or none)" : ""}`, candidates, min, max: 1, default: { objects: candidates.slice(0, min) } }), data: idsData(candidates) },
    };
  }
  const picked = forced ? candidates : pickObjects(answer!, candidates, optional ? 0 : 1, 1);
  if (typeof picked === "string") return picked;
  if (!picked.length) return { s, bind: asKey ? { [asKey]: already } : undefined };
  const id = picked[0];
  const rest = candidates.filter((x) => x !== id && maybeObj(s, x));
  const r = s.resolving!;
  const more: Step[] = left > 1 && rest.length ? [{ castSpell: { ...a, objects: asRefs(rest) as unknown as Json, count: left === Infinity ? "any" : left - 1 } }] : [];
  // The cast may be cancelled: then the step counts as not cast (the checkpoint), and the rest still follow.
  const before: GameState = { ...s, resolving: { ...r, todo: [...more.map((st): Task => ({ step: st })), ...r.todo], vars: asKey ? { ...r.vars, [asKey]: already } : r.vars } };
  if (!castableFaces(obj(s, id).def).length) {
    // engine 0.23.0 (305.2a): playing a land during resolution counts as the turn's land play
    const face = playableLandFaces(obj(s, id).def)[0];
    const [s1, nid] = moveObject(before, ev, id, "battlefield", { controller: seat, upFace: face });
    ev.push({ type: "landPlayed", seat, object: nid });
    const s2 = { ...s1, turnMemory: { ...s1.turnMemory, landsPlayed: { ...s1.turnMemory.landsPlayed, [seat]: (s1.turnMemory.landsPlayed[seat] ?? 0) + 1 } } };
    if (!asKey || !s2.resolving) return { s: s2 };
    return { s: { ...s2, resolving: { ...s2.resolving, vars: { ...s2.resolving.vars, [asKey]: true } } } };
  }
  // 707.12 (engine 0.29.0): `copy`: a copy of the card is made where it is and cast; the card itself stays put
  let castId = id;
  let from = before;
  if (a.copy) [from, castId] = makeCardCopy(before, id, seat);
  const after = castFree(from, ev, seat, castId, { free: !!a.free, checkpoint: before, ...(a.gainsHaste ? { gainsHaste: true } : {}), ...(typeof a.via === "string" ? { via: a.via } : {}), ...(a.transformed ? { transformed: true } : {}), ...(a.exileAfter ? { exileAfter: true } : {}) });
  if (!asKey || !after.resolving) return { s: after };
  return { s: { ...after, resolving: { ...after.resolving, vars: { ...after.resolving.vars, [asKey]: true } } } };
};

// 702.34a (engine 0.18.0): "target instant or sorcery card in your graveyard gains flashback until end of turn.
// The flashback cost is equal to its mana cost." Fixed to the cards found now (611.2c).
HANDLERS.grantFlashback = (s, ev, ctx, a) => {
  const ids = liveIds(s, refsOf(s, ctx, a.objects));
  if (!ids.length) return { s };
  return { s: addEffect(s, ev, ruleEffectFrom(s, ctx, { grantFlashback: ids }, a.duration ?? "endOfTurn")) };
};

// engine 0.22.0 (601.2, 611.2c): "the next spell you cast this turn ...": noted for the controller, used up by the
// first matching spell they cast this turn (play.ts reads it while casting and as the spell becomes cast)
HANDLERS.nextSpell = (s, _ev, ctx, a) => {
  const c = a.counters as JsonObject | undefined;
  const entry: NextSpell = {
    seat: ctx.controller,
    source: ctx.self,
    ...(a.select !== undefined ? { select: a.select as Json } : {}),
    ...(a.uncounterable ? { uncounterable: true as const } : {}),
    ...(a.keyword ? { keyword: a.keyword as "improvise" | "convoke" } : {}),
    ...(c ? { counters: { kind: String(c.kind), amount: Math.max(0, numberOf(s, ctx, (c.amount ?? 1) as Json)) } } : {}),
  };
  return { s: { ...s, turnMemory: { ...s.turnMemory, nextSpell: [...(s.turnMemory.nextSpell ?? []), entry] } } };
};

// 601.3, 305.1: "you may play / cast those cards this turn": a permission fixed to the objects found now (611.2c).
HANDLERS.grantPermission = (s, ev, ctx, a) => {
  const ids = liveIds(s, refsOf(s, ctx, a.objects));
  if (!ids.length) return { s };
  const player = seatOf(s, ctx, a.player) ?? ctx.controller;
  const permission: JsonObject = { objects: ids, what: a.what ?? "cards", player, ...(a.free ? { free: true } : {}), ...(a.anyColor ? { anyColor: true } : {}), ...(a.anyType ? { anyType: true } : {}), ...(a.exileAfter ? { exileAfter: true } : {}) };
  return { s: addEffect(s, ev, ruleEffectFrom(s, ctx, { permission }, a.duration ?? "endOfTurn")) };
};

// 702.174a-b (engine 0.16.0): the gift. The chosen opponent is in the spell's (or the permanent's) cast choices.
HANDLERS.__gift = (s, ev, ctx, a) => {
  const src = maybeObj(s, ctx.self) ?? pmapGet(s.lastKnown, ctx.self);
  const seat = src?.castInfo?.gift;
  if (seat === undefined || s.seats[seat]?.lost) return { s };
  return { s, push: giftSteps(a.gift as string), bind: { __gift: [{ p: seat }] } };
};
BLOCK_BY_NAME.__gift = { name: "__gift", group: "structure", rule: "702.174", runs: "now", core: false, fields: {} };

HANDLERS.__castFree = (s, ev, ctx, a) => {
  const id = a.object as ObjectId;
  if (maybeObj(s, id)?.zone !== "exile") return { s };
  const caster = a.player !== undefined ? (seatOf(s, ctx, a.player) ?? ctx.controller) : ctx.controller;
  return { s: castFree(s, ev, caster, id, { free: true }) };
};
// 702.170 (engine 0.29.0): "exile target spell. It becomes plotted": the card goes to exile, plotted, and its owner
// may cast it without paying its mana cost on a later turn, only as a sorcery (702.170d). A copy of a spell can't
// be exiled (it ceases to exist, 707.10a). `as` binds the plotted cards.
HANDLERS.plot = (s0, ev, ctx, a) => {
  let s = s0;
  const plotted: ObjectId[] = [];
  for (const id of liveIds(s0, refsOf(s0, ctx, a.objects))) {
    const o = obj(s, id);
    if (o.zone === "battlefield") continue;
    if (o.ability || o.isCopy) {
      s = ceaseToExist(s, ev, id);
      continue;
    }
    let nid: ObjectId;
    [s, nid] = moveObject(s, ev, id, "exile");
    if (maybeObj(s, nid)?.zone === "exile") plotted.push(nid);
  }
  return { s: markPlotted(s, ev, ctx, plotted), bind: bindAs(a, asRefs(plotted)) };
};

/** 702.170a: cards in exile become plotted: their owner may cast them free, as a sorcery, on a later turn. */
export function markPlotted(s0: GameState, ev: GameEvent[], ctx: EvalCtx, ids: ObjectId[]): GameState {
  let s = s0;
  for (const id of ids) {
    const o = obj(s, id);
    s = setObj(s, { ...o, plotted: true });
    ev.push({ type: "plotted", seat: o.owner, object: id });
    const permission: JsonObject = { objects: [id], what: "spells", player: o.owner, free: true, afterTurn: s.turn.number, asSorcery: true };
    s = addEffect(s, ev, { ...continuousFrom(s, ctx, { duration: "forever" }, "r" in ctx ? effectName(s, ctx as EvalCtx & { r: Resolution }) : chars(s, id).name), parts: [{ layer: "rule", op: "rule", arg: { permission } }] });
  }
  return s;
}

// engine 0.29.0 (701.65a): "airbend": exile the permanent or spell; while it stays exiled, its owner may cast it
// for {2} rather than its mana cost (a permission with that alternative cost, for that card only). A copy or a token
// ceases to exist instead of staying exiled (704.5d-e), so it can't be cast.
HANDLERS.airbend = (s0, ev, ctx, a) => {
  let s = s0;
  const bent: ObjectId[] = [];
  for (const id of liveIds(s0, refsOf(s0, ctx, a.objects))) {
    const o = obj(s, id);
    if (o.zone !== "battlefield" && o.zone !== "stack") continue;
    if (o.zone === "stack" && (o.ability || o.isCopy)) {
      s = ceaseToExist(s, ev, id);
      continue;
    }
    let nid: ObjectId;
    [s, nid] = moveObject(s, ev, id, "exile");
    const now = maybeObj(s, nid);
    if (now?.zone === "exile" && !now.isToken) bent.push(nid);
  }
  for (const id of bent) {
    const permission: JsonObject = { objects: [id], what: "spells", player: obj(s, id).owner, altCost: "{2}" };
    s = addEffect(s, ev, ruleEffectFrom(s, ctx, { permission }, "forever"));
  }
  return { s, bind: bindAs(a, asRefs(bent)) };
};

// 702.185a: a warped permanent is exiled; its owner may cast it from exile once the turn it was cast in is over.
HANDLERS.__warpExile = (s0, ev, ctx, a) => {
  const ids = onField(s0, objectsArg(s0, ctx, a));
  if (!ids.length) return { s: s0 };
  const owner = obj(s0, ids[0]).owner;
  const [s, moved] = moveAll(s0, ev, ids, "exile");
  const exiled = moved.filter((id) => maybeObj(s, id)?.zone === "exile");
  if (!exiled.length) return { s };
  const permission: JsonObject = { objects: exiled, what: "spells", player: owner, afterTurn: a.afterTurn as number };
  return { s: addEffect(s, ev, ruleEffectFrom(s, ctx, { permission }, "forever")) };
};
BLOCK_BY_NAME.__warpExile = { name: "__warpExile", group: "structure", rule: "702.185a", runs: "now", core: false, fields: {} };
// 717.2a-b: a level bar resolving: the Class's level becomes N (a designation, not a counter).
HANDLERS.__setLevel = (s, ev, ctx, a) => {
  const o = maybeObj(s, ctx.self);
  if (!o || o.zone !== "battlefield") return { s };
  const level = a.level as number;
  ev.push({ type: "levelUp", object: o.id, level });
  return { s: setObj(s, { ...o, classLevel: level }) };
};
// 701.64a (engine 0.28.0): "Harness [this permanent]": if it isn't harnessed, it becomes harnessed (only permanents can).
HANDLERS.harness = (s0, ev, ctx, a) => {
  let s = s0;
  for (const id of onField(s, objectsArg(s, ctx, a))) {
    const o = obj(s, id);
    if (o.harnessed) continue;
    ev.push({ type: "harnessed", object: id });
    s = setObj(s, { ...o, harnessed: true });
  }
  return { s };
};
/** engine 0.35.0: gives permanents a designation (monstrous, suspected, saddled), or takes it away (`off`). */
export function markObjects(s0: GameState, ev: GameEvent[], ids: ObjectId[], mark: string, off = false, seat?: Seat): GameState {
  let s = s0;
  for (const id of ids) {
    const o = maybeObj(s, id);
    if (!o || o.zone !== "battlefield") continue;
    const has = !!o.marks?.includes(mark);
    if (has === !off) continue;
    s = setObj(s, { ...o, marks: off ? (o.marks ?? []).filter((m) => m !== mark) : [...(o.marks ?? []), mark] });
    if (!off) ev.push({ type: "designated", object: id, mark, seat: seat ?? chars(s, id).controller });
  }
  return s;
}
// 701.37a (engine 0.35.0): monstrosity's effect: "If this permanent isn't monstrous, put N +1/+1 counters on it and it becomes monstrous."
// engine 0.37.0: also renown's effect (702.112a, `mark: "renowned"`)
HANDLERS.__monstrosity = (s0, ev, ctx, a) => {
  const mark = typeof a.mark === "string" ? a.mark : "monstrous";
  const o = maybeObj(s0, ctx.self);
  if (!o || o.zone !== "battlefield" || o.marks?.includes(mark)) return { s: s0 };
  const s1 = putCounters(s0, ev, { o: o.id }, "+1/+1", numberOf(s0, ctx, a.amount as Json), ctx.controller);
  return { s: markObjects(s1, ev, maybeObj(s1, o.id) ? [o.id] : [], mark, false, ctx.controller) };
};
// 701.39a (engine 0.37.0): "bolster N": choose a creature with the least toughness among creatures you control and put
// N +1/+1 counters on it. `as` binds it.
HANDLERS.bolster = (s, _ev, ctx, a) => {
  const mine = s.zones.battlefield.filter((id) => { const c = chars(s, id); return c.controller === ctx.controller && c.types.includes("Creature"); });
  if (!mine.length) return { s };
  const least = Math.min(...mine.map((id) => chars(s, id).toughness ?? 0));
  const tied = mine.filter((id) => (chars(s, id).toughness ?? 0) === least);
  const as = typeof a.as === "string" ? a.as : "__bolstered";
  const push = [
    { choose: { from: tied.map((o) => ({ o })), count: 1, prompt: `Choose a creature to bolster ${String(a.amount)}`, as } },
    { addCounters: { kind: "+1/+1", amount: a.amount, on: "$" + as } },
  ];
  return { s, push: push as unknown as Step[] };
};
// 701.60a-c (engine 0.35.0): "suspect it": it becomes suspected (menace and can't block while it is); `off`: it's no longer suspected
HANDLERS.suspect = (s, ev, ctx, a) => ({ s: markObjects(s, ev, onField(s, objectsArg(s, ctx, a)), "suspected", a.off === true, ctx.controller) });
// 702.171a (engine 0.35.0): saddle's effect: "This permanent becomes saddled until end of turn."
HANDLERS.__saddle = (s, ev, ctx) => ({ s: markObjects(s, ev, onField(s, [{ o: ctx.self }]), "saddled", false, ctx.controller) });
BLOCK_BY_NAME.__monstrosity = { name: "__monstrosity", group: "structure", rule: "701.37a", runs: "now", core: false, fields: {} };
BLOCK_BY_NAME.__saddle = { name: "__saddle", group: "structure", rule: "702.171a", runs: "now", core: false, fields: {} };
// 720.3a (engine 0.28.0): a Case's to-solve trigger resolving: it becomes solved (only while on the battlefield).
HANDLERS.__solve = (s, ev, ctx) => {
  const o = maybeObj(s, ctx.self);
  if (!o || o.zone !== "battlefield" || o.solved) return { s };
  ev.push({ type: "solved", object: o.id });
  return { s: setObj(s, { ...o, solved: true }) };
};
BLOCK_BY_NAME.__solve = { name: "__solve", group: "structure", rule: "720.3a", runs: "now", core: false, fields: {} };
// 702.179c-d (engine 0.28.0): "increase your speed by N" (the inherent speed trigger uses it with 1)
HANDLERS.increaseSpeed = (s, ev, ctx, a) => {
  const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
  return { s: increaseSpeed(s, ev, seat, a.amount === undefined ? 1 : numberOf(s, ctx, a.amount)) };
};
HANDLERS.__speedUp = (s, ev, ctx) => ({ s: increaseSpeed(s, ev, ctx.controller, 1) });
BLOCK_BY_NAME.__speedUp = { name: "__speedUp", group: "structure", rule: "702.179d", runs: "now", core: false, fields: {} };
BLOCK_BY_NAME.__pair = { name: "__pair", group: "structure", rule: "702.95a", runs: "now", core: false, fields: {} };
BLOCK_BY_NAME.__setLevel = { name: "__setLevel", group: "structure", rule: "717.2a", runs: "now", core: false, fields: {} };
// 702.110b (engine 0.33.0): exploit's sacrifice, as the event "exploits" triggers watch
HANDLERS.__exploits = (s, ev, ctx, a) => {
  for (const id of objIds(refsOf(s, ctx, a.objects ?? a.object ?? a))) ev.push({ type: "exploited", seat: ctx.controller, source: ctx.self, object: id });
  return { s };
};

// 701.66a (engine 0.33.0): earthbend N
HANDLERS.earthbend = (s0, ev, ctx, a) => {
  const land = onField(s0, objectsArg(s0, ctx, a)).find((id) => chars(s0, id).types.includes("Land"));
  if (land === undefined) return { s: s0, bind: bindAs(a, []) };
  const n = numberOf(s0, ctx, a.amount ?? 1);
  const back = (to: string) => ({ delayed: { when: { event: "zoneChange", from: "battlefield", to, object: "$__earthbent" }, effect: [{ returnToBattlefield: { object: { follow: "$__earthbent", to }, tapped: true, underControlOf: "you" } }] } });
  const push: JsonObject[] = [
    { continuous: { affects: "$__earthbent", do: { addTypes: ["creature"], setBasePT: [0, 0], gainAbility: [{ keyword: "haste" }] } } },
    { addCounters: { kind: "+1/+1", amount: n, on: "$__earthbent" } },
    back("graveyard"),
    back("exile"),
  ];
  return { s: s0, push, bind: { __earthbent: [{ o: land }], ...(bindAs(a, [{ o: land }]) ?? {}) } };
};

for (const name of ["__cascade", "__castFree", "__exploits"]) BLOCK_BY_NAME[name] = { name, group: "structure", rule: "702.85a", runs: "now", core: false, fields: {} };

// ---------------------------------------------------------------- replacement effects (614, 615)
// These steps only mean something inside a replacement's `with`: they change the event being replaced,
// which the replacement runner keeps in `resolving.replacing` (replace.ts). Anywhere else they do nothing.

type Rep = NonNullable<Resolution["replacing"]>;

/** Changes the event being replaced. `f` returns the new event (null: replaced by nothing) and anything to bind. */
function editEvent(s: GameState, ctx: { r: Resolution }, f: (e: ProposedEvent, rep: Rep) => { event: ProposedEvent | null; rep?: Partial<Rep>; bind?: Record<string, Val>; push?: Step[] } | null): Out {
  const rep = s.resolving?.replacing;
  if (!rep || !rep.event) return { s };
  const out = f(rep.event, rep);
  if (!out) return { s };
  void ctx;
  return { s: { ...s, resolving: { ...s.resolving!, replacing: { ...rep, ...(out.rep ?? {}), event: out.event } } }, bind: out.bind, push: out.push };
}

const entersField = (e: ProposedEvent) => e.kind === "move" && e.to === "battlefield";

// 614.1c-d: "enters tapped".
HANDLERS.enterTapped = (s, ev, ctx, a) =>
  editEvent(s, ctx, (e) => {
    const tapped = a.tapped === undefined ? true : !!a.tapped;
    if (e.kind === "tokens") return { event: { ...e, tapped } };
    if (e.kind === "move" && entersField(e)) return { event: { ...e, opts: { ...e.opts, tapped } } };
    return null;
  });

// 614.1c: "enters with N counters".
HANDLERS.enterWithCounters = (s, ev, ctx, a) =>
  editEvent(s, ctx, (e) => {
    if (e.kind !== "move" || !entersField(e)) return null;
    const n = a.amount === undefined ? 1 : numberOf(s, ctx, a.amount);
    return { event: { ...e, counters: { ...e.counters, [a.kind]: (e.counters[a.kind] ?? 0) + n } } };
  });

/** The number an event is about: tokens to create, counters to put, damage, life. */
function scaled(e: ProposedEvent, f: (n: number) => number): ProposedEvent | null {
  if (e.kind === "copySpell" || e.kind === "proliferate") return { ...e, count: f(e.count) };
  if (e.kind === "tokens") return { ...e, count: f(e.count), ...(e.extra ? { extra: e.extra.map((g) => ({ ...g, count: f(g.count) })) } : {}) };
  if (e.kind === "counters" || e.kind === "damage" || e.kind === "gainLife" || e.kind === "loseLife" || e.kind === "mill") return { ...e, amount: f(e.amount) };
  return null;
}

// 614.1a: "twice that many ... instead" (Doubling Season, Furnace of Rath).
HANDLERS.multiplyCount = (s, ev, ctx, a) => editEvent(s, ctx, (e) => ({ event: scaled(e, (n) => n * numberOf(s, ctx, a.by)) ?? e }));

// 614.1a: "that many plus one ... instead" (Hardened Scales).
HANDLERS.addCount = (s, ev, ctx, a) => editEvent(s, ctx, (e) => ({ event: scaled(e, (n) => Math.max(0, n + numberOf(s, ctx, a.amount))) ?? e }));

// 614.1a (engine 0.26.0): "half that many ..., rounded down, instead" (Vorinclex): the event's number becomes `amount`
// (the pattern's `as: { amount }` binds the number it would have been).
HANDLERS.setCount = (s, ev, ctx, a) => editEvent(s, ctx, (e) => ({ event: scaled(e, () => Math.max(0, numberOf(s, ctx, a.amount))) ?? e }));

// 614.1a (engine 0.16.0): "that many 4/4 Angel tokens are created instead" (Divine Visitation): the tokens that fit
// `only` (all of them without it) become the given token, in the same numbers.
HANDLERS.swapToken = (s, ev, ctx, a) =>
  editEvent(s, ctx, (e) => {
    if (e.kind !== "tokens") return null;
    const t = tokenScript(s, ctx, a.token);
    if (!t) return null;
    const def = tokenDef(t);
    return {
      event: {
        ...e,
        ...(tokenFits(e.def, a.only) ? { def, name: def.faces[0].name } : {}),
        ...(e.extra ? { extra: e.extra.map((g) => (tokenFits(g.def, a.only) ? { ...g, def } : g)) } : {}),
      },
    };
  });

// 614.1a (engine 0.16.0): "instead create those tokens plus [count] [token]" (Xorn, Chatterfang, Peregrin Took).
// `count` defaults to 1; the pattern's `as: { amount }` binds how many tokens fit it ("that many").
HANDLERS.addTokens = (s, ev, ctx, a) =>
  editEvent(s, ctx, (e) => {
    if (e.kind !== "tokens") return null;
    const t = tokenScript(s, ctx, a.token);
    const n = a.count === undefined ? 1 : Math.max(0, numberOf(s, ctx, a.count));
    if (!t || !n) return null;
    return { event: { ...e, extra: [...(e.extra ?? []), { def: tokenDef(t), count: n }] } };
  });

// 615: prevent some or all of the damage. A shield from a resolving spell prevents at most what it has left
// (615.7). The amount prevented is bound as `prevented` for an effect that follows (615.5).
HANDLERS.prevent = (s, ev, ctx, a) =>
  editEvent(s, ctx, (e, rep) => {
    if (e.kind !== "damage") return null;
    if (damageUnpreventable(s, e.source, !!e.combat)) return null; // 615.12 (engine 0.33.0)
    let n = a.amount === undefined || a.amount === "all" ? e.amount : numberOf(s, ctx, a.amount);
    if (rep.shield !== undefined) n = Math.min(n, rep.shield);
    n = Math.max(0, Math.min(n, e.amount));
    if (n > 0) ev.push({ type: "prevented", source: e.source, to: e.to, amount: n });
    const prevented = (rep.prevented ?? 0) + n;
    const left = e.amount - n;
    return { event: left > 0 ? { ...e, amount: left } : null, rep: { prevented, ...(rep.shield !== undefined ? { shield: rep.shield - n } : {}) }, bind: { prevented } };
  });

// 614.1a: "put it into [zone] instead" (Rest in Peace: exile instead of the graveyard).
HANDLERS.moveTo = (s, ev, ctx, a) =>
  editEvent(s, ctx, (e) =>
    e.kind === "move" && !e.created
      ? { event: { ...e, to: a.to, opts: { ...e.opts, bottom: a.position === "bottom", ...(typeof a.link === "string" ? { linkTo: { source: ctx.self, name: a.link } } : {}) }, ...(typeof a.counter === "string" ? { counters: { ...e.counters, [a.counter]: (e.counters[a.counter] ?? 0) + 1 } } : {}) } }
      : null,
  );

// 614.1a, 616.2: the event doesn't happen; these steps happen instead (they are events of their own).
HANDLERS.instead = (s, ev, ctx, a) => editEvent(s, ctx, () => ({ event: null, push: (a.do as Step[]) ?? [] }));

// 701.19, 614.8: regenerate. "The next time [it] would be destroyed this turn, instead remove all damage
// marked on it and its controller taps it. If it's an attacking or blocking creature, remove it from combat."
HANDLERS.regenerate = (s0, ev, ctx, a) => {
  let s = s0;
  for (const id of onField(s, objectsArg(s, ctx, a))) {
    s = addShield(s, ev, {
      controller: ctx.controller,
      source: id,
      sourceCard: obj(s, id).cardId,
      name: `regeneration of ${chars(s, id).name}`,
      replaces: { event: "destroy", object: "$__regen" },
      with: [{ __regenerated: {} }],
      vars: { __regen: [{ o: id }] },
      moved: {},
      uses: 1,
      until: "endOfTurn",
    });
  }
  return { s };
};
HANDLERS.__regenerated = (s0, ev, ctx) =>
  editEvent(s0, ctx, (e) => {
    if (e.kind !== "destroy") return null;
    return { event: null, push: [{ __regen: { object: e.object } }] };
  });
HANDLERS.__regen = (s0, ev, ctx, a) => {
  const o = maybeObj(s0, a.object as ObjectId);
  if (!o || o.zone !== "battlefield") return { s: s0 };
  let s = setObj(s0, { ...o, damage: 0, deathtouchHit: false });
  s = setTapped(s, ev, o.id, true);
  if (s.combat) {
    const c = s.combat;
    s = { ...s, combat: { ...c, attackers: c.attackers.filter((x) => x.id !== o.id), blockers: c.blockers.filter((x) => x.id !== o.id) } };
  }
  ev.push({ type: "regenerated", object: o.id });
  return { s };
};
// 120.6 (engine 0.18.0): "remove all damage from it" (umbra armor).
HANDLERS.removeDamage = (s0, ev, ctx, a) => {
  let s = s0;
  for (const id of onField(s, objectsArg(s, ctx, a))) s = setObj(s, { ...obj(s, id), damage: 0, deathtouchHit: false });
  return { s };
};
for (const name of ["__regenerated", "__regen"]) BLOCK_BY_NAME[name] = { name, group: "structure", rule: "701.19", runs: "now", core: false, fields: {} };

// 614.3, 615.3: a replacement or prevention effect made by a resolving spell or ability: "the next time",
// "prevent the next N damage", "this turn". It keeps the resolution's variables, like a delayed trigger.
HANDLERS.addReplacement = (s, ev, ctx, a) => {
  const src = maybeObj(s, ctx.self) ?? maybeObj(s, ctx.r.object);
  const until: ReplacementInstance["until"] = a.duration === "untilYourNextTurn" ? "yourNextTurn" : a.duration === "forever" ? "never" : "endOfTurn";
  return {
    s: addShield(s, ev, {
      controller: ctx.controller,
      source: ctx.self,
      sourceCard: src?.cardId ?? -1,
      name: src ? chars(s, src.id).name : "an effect",
      replaces: a.replaces,
      with: a.with,
      vars: { ...ctx.r.vars },
      moved: { ...ctx.r.moved },
      ...(a.uses !== undefined ? { uses: numberOf(s, ctx, a.uses) } : {}),
      ...(a.shield !== undefined ? { shield: numberOf(s, ctx, a.shield) } : {}),
      until,
    }),
  };
};

/** engine 0.31.0: the source of the newest `exileFound` rule covering this searching player (Opposition Agent), if any. */
function exileFoundRule(s: GameState, seat: Seat): ObjectId | undefined {
  let best: { id: ObjectId; ts: number } | undefined;
  for (const r of rulesInForce(s)) {
    const who = r.rule.exileFound as string | undefined;
    if (who !== "opponents" || r.controller === seat || s.seats[r.controller]?.lost) continue;
    const ts = maybeObj(s, r.source)?.timestamp ?? 0;
    if (!best || ts > best.ts) best = { id: r.source, ts };
  }
  return best?.id;
}

/** engine 0.27.0: the fewest top cards a `searchTop` rule lets this player search (Infinity when none applies). */
function searchTopLimit(s: GameState, seat: Seat): number {
  let n = Infinity;
  for (const r of rulesInForce(s)) {
    const m = r.rule.searchTop as { players?: string; count?: number } | undefined;
    if (m && ruleCoversSeat(m.players ?? "opponents", r.controller, seat)) n = Math.min(n, m.count ?? 0);
  }
  return n;
}

const ruleCoversSeat = (who: string, controller: Seat, seat: Seat) => who === "each" || (who === "you" ? seat === controller : seat !== controller);

function dividedAmounts(ctx: EvalCtx & { r: Resolution }, to: Json): Map<string, number> {
  const out = new Map<string, number>();
  const id = typeof to === "string" && to.startsWith("$") ? to.slice(1) : "";
  const amounts = ctx.r.divide[id] ?? [];
  // the amounts were stored in the order the targets were chosen; targets that became illegal are gone
  const chosen = (ctx.r as Resolution & { chosen?: Record<string, Ref[]> }).chosen?.[id] ?? valRefs(ctx.vars[id]);
  chosen.forEach((r, i) => out.set(refKey(r), amounts[i] ?? 0));
  return out;
}

// ---------------------------------------------------------------- lasting effects and copies (611, 613, 707)

const effectName = (s: GameState, ctx: { r: Resolution }) => {
  const o = maybeObj(s, ctx.r.object) ?? maybeObj(s, ctx.r.self);
  return o ? chars(s, o.id).name : "an effect";
};

// 611.2: a continuous effect from a resolving spell or ability. As an object enters (a replacement's
// "enters as a copy of", 614.1c) the effect goes with the move and applies from the moment it's there.
HANDLERS.continuous = (s0, ev, ctx, a) => {
  const e = continuousFrom(s0, ctx, a, effectName(s0, ctx));
  const rep = s0.resolving?.replacing?.event;
  if (rep?.kind === "move" && rep.to === "battlefield" && e.objects?.includes(rep.object)) {
    const { objects: _gone, ...rest } = e;
    void _gone;
    return editEvent(s0, ctx, (m) => (m.kind === "move" ? { event: { ...m, opts: { ...m.opts, effects: [...(m.opts.effects ?? []), rest] } } } : null));
  }
  if (e.objects && !e.objects.length) return { s: s0 }; // 611.2c: nothing to affect
  return { s: addEffect(s0, ev, e) };
};

/** A layer 2 effect giving `seat` control of `ids`. */
const controlOf = (s: GameState, ctx: EvalCtx & { r: Resolution }, ids: ObjectId[], seat: Seat, duration: Json | undefined) => ({
  ...continuousFrom(s, ctx, { duration: duration ?? null }, effectName(s, ctx)),
  parts: [{ layer: "2" as const, op: "setController", arg: seat }],
  objects: ids,
});

// "Gain control of": layer 2 (613.1b). 800.4b: nothing changes to the control of a player who has left.
HANDLERS.gainControl = (s0, ev, ctx, a) => {
  const seat = a.player === undefined ? ctx.controller : seatOf(s0, ctx, a.player);
  if (seat === null || s0.seats[seat]?.lost) return { s: s0 };
  const refs = a.select ? selectAll(s0, ctx, a.select) : objectsArg(s0, ctx, a);
  // engine 0.29.0 (110.2, 608.3a): "gain control of target spell" (Commandeer): the spell's controller changes for as
  // long as it is on the stack, so a permanent spell enters under its new controller's control
  let s = s0;
  for (const id of liveIds(s0, refs)) {
    const o = obj(s, id);
    if (o.zone !== "stack" || o.ability || o.controller === seat) continue;
    s = setObj(s, { ...o, controller: seat });
    ev.push({ type: "controlChanged", object: id, from: o.controller, to: seat });
  }
  const ids = onField(s, refs);
  return ids.length ? { s: addEffect(s, ev, controlOf(s, ctx, ids, seat, a.duration)) } : { s };
};

// 701.12a: two permanents' controllers swap. If it can't be done fully (one is gone, or one player controls
// both), nothing happens. `as` binds true when it happened.
HANDLERS.exchangeControl = (s0, ev, ctx, a) => {
  const ids = onField(s0, objectsArg(s0, ctx, { objects: a.objects }));
  const fail = { s: s0, bind: bindAs(a, false) };
  if (ids.length !== 2) return fail;
  const [x, y] = ids;
  const cx = controllerOf(s0, x);
  const cy = controllerOf(s0, y);
  if (cx === cy) return fail;
  const s = addEffect(addEffect(s0, ev, controlOf(s0, ctx, [x], cy, null)), ev, controlOf(s0, ctx, [y], cx, null));
  return { s, bind: bindAs(a, true) };
};

// 707.10: a copy of a spell or ability on the stack (same choices: modes, targets, X), controlled by whoever
// made it; it isn't cast (so "when you cast" doesn't trigger). 707.2 / 111.10: a copy of a permanent is a
// token with the original's copiable values.
HANDLERS.copy = (s0, ev, ctx, a0, answer) => {
  let s = s0;
  const n = a0.count === undefined ? 1 : numberOf(s, ctx, a0.count);
  const controller = seatOf(s, ctx, a0.controller) ?? ctx.controller;
  // 508.4 (engine 0.34.0): token copies entering attacking: the controller chooses the player they attack
  const pick = attackPick(s0, ctx, a0, answer, controller);
  if (typeof pick === "string" || "ask" in pick) return typeof pick === "string" ? pick : { s: s0, ask: pick.ask };
  const a = pick.a;
  const out: ObjectId[] = [];
  const extra: ObjectId[] = [];
  // 707.9: "except ..." (fixed as the copy is made); 608.2h, 707.2: a permanent that already left is copied as it last existed
  const except = a.except === undefined ? undefined : freezeExcept(s, ctx, a.except as JsonObject);
  for (const id of objIds(objectsArg(s, ctx, a))) {
    const gone = maybeObj(s, id) ? undefined : pmapGet(s.lastKnown, id) ?? (s.lastKnownSpells ? pmapGet(s.lastKnownSpells, id) : undefined);
    if (!maybeObj(s, id) && gone?.zone !== "stack") {
      const was = gone;
      if (!was) continue;
      const values = copiableValues({ ...s, objects: pmapSet(s.objects, id, was), zones: { ...s.zones, battlefield: [...s.zones.battlefield, id] } }, id);
      if (!values) continue;
      let made: ObjectId[];
      [s, made] = createTokens(s, ev, controller, was.def, n, !!a.tapped, [{ ...continuousFrom(s, ctx, { duration: null }, effectName(s, ctx)), parts: [{ layer: "1", op: "copyOf", arg: except ? { ...values, except } : values }] }]);
      if (a.attacking !== undefined) s = enterAttacking(s, ctx, made, a.attacking);
      out.push(...made);
      continue;
    }
    // engine 0.29.0 (608.2h, 707.10): a spell that has already left the stack is copied as it last existed there
    // (Jin-Gitaxias's trigger after the spell resolved); the copy goes on the stack all the same
    const o = gone ?? obj(s, id);
    // engine 0.29.0 (614.1a, 707.10c): "if you would copy a spell, copy it twice instead" (Twinning Staff); the
    // extra copies get their own "you may choose new targets"
    let times = n;
    if (o.zone === "stack" && !o.ability) {
      let p: ProposedEvent | null;
      [s, p] = replaceEvent(s, ev, { kind: "copySpell", controller, object: id, count: n });
      times = p && p.kind === "copySpell" ? Math.max(0, p.count) : 0;
    }
    const before = out.length;
    for (let i = 0; i < times; i++) {
      if (o.zone === "stack") {
        const nid = s.nextObjectId;
        const { isCommander: _cmd, ...rest } = o;
        void _cmd;
        const copy: GameObject = { ...rest, id: nid, cardId: o.ability ? o.cardId : s.nextCardId, controller, timestamp: s.nextTimestamp, isCopy: true };
        s = { ...s, nextObjectId: nid + 1, nextCardId: s.nextCardId + 1, nextTimestamp: s.nextTimestamp + 1, objects: pmapSet(s.objects, nid, copy), zones: { ...s.zones, stack: [...s.zones.stack, nid] } };
        ev.push({ type: "copied", original: id, object: nid, controller });
        out.push(nid);
      } else {
        // 707.2: a token copy of a permanent, or of a card in a graveyard or exile ("a copy of target creature card")
        const values = copiableValues(s, id);
        if (!values) continue;
        let made: ObjectId[];
        [s, made] = createTokens(s, ev, controller, o.def, 1, !!a.tapped, [{ ...continuousFrom(s, ctx, { duration: null }, effectName(s, ctx)), parts: [{ layer: "1", op: "copyOf", arg: except ? { ...values, except } : values }] }]);
        if (a.attacking !== undefined) s = enterAttacking(s, ctx, made, a.attacking);
        out.push(...made);
      }
    }
    if (times > n) extra.push(...out.slice(before + n));
  }
  if (!extra.length) return { s, bind: bindAs(a, asRefs(out)) };
  // the effect's own "the copy" names only the copies it asked for; the replacement's extras are asked about apart
  const own = out.filter((x) => !extra.includes(x));
  return { s, bind: { ...bindAs(a, asRefs(own)), __extraCopies: asRefs(extra) }, push: [{ chooseNewTargets: { object: "$__extraCopies" } } as unknown as Step] };
};

// 115.7, 707.10c: "you may choose new targets for the copy" / "change the target of target spell or ability"
// / "change the target of ... to this creature". The number of targets stays the same; each new target must be
// legal for the spell or ability (115.7, its controller's point of view). `change`: a target must change if
// another legal one exists (115.7a). `to`: that object becomes the target if it is legal (115.7c), no question.
// `single`: only a spell or ability with a single target (Untimely Malfunction).
HANDLERS.chooseNewTargets = (s, ev, ctx, a, answer, data) => {
  // engine 0.29.0: every spell or ability in the list gets its own choice, one after another (two copies made at
  // once by Twinning Staff); `data` is [which object, which target spec]
  const ids = liveIds(s, refsOf(s, ctx, a.object)).filter((x) => obj(s, x).zone === "stack");
  if (!ids.length) return { s };
  const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
  const at = answer ? ((data as unknown as number[]) ?? [0, 0]) : [0, -1];
  let s1 = s;
  for (let k = at[0]; k < ids.length; k++) {
    const id = ids[k];
    const o = obj(s1, id);
    const current = o.targets ?? {};
    const total = Object.values(current).reduce((n, r) => n + r.length, 0);
    if (total === 0 || (a.single && total !== 1)) continue;
    const specs = targetSpecs(s1, id).filter((sp) => (current[sp.id] ?? []).length > 0);
    const set = (s2: GameState, key: string, refs: Ref[]): GameState => {
      const now = obj(s2, id);
      for (const r of refs) if ("o" in r && !(current[key] ?? []).some((c) => refKey(c) === refKey(r))) ev.push({ type: "targeted", object: id, target: r.o, seat: now.controller });
      return setObj(s2, { ...now, targets: { ...(now.targets ?? {}), [key]: refs } });
    };
    if (a.to !== undefined) {
      // 115.7c: the new target must be legal, or nothing changes
      const to = refsOf(s1, ctx, a.to)[0];
      const sp = specs[0];
      if (to && sp && sp.legal.some((r) => refKey(r) === refKey(to))) s1 = set(s1, sp.id, [to]);
      continue;
    }
    let from = 0;
    if (answer && k === at[0]) {
      const sp = specs[at[1]];
      if (!("targets" in answer)) return "choose the targets";
      const n = (current[sp.id] ?? []).length;
      const picked = answer.targets;
      const keys = picked.map(refKey);
      if (picked.length !== n || new Set(keys).size !== n) return `choose ${n} target${n === 1 ? "" : "s"} (the number of targets can't change, 115.7)`;
      const allowed = new Set([...sp.legal, ...(current[sp.id] ?? [])].map(refKey));
      if (!keys.every((x) => allowed.has(x))) return "that isn't a legal target";
      s1 = set(s1, sp.id, picked);
      from = at[1] + 1;
    }
    for (let j = from; j < specs.length; j++) {
      const sp = specs[j];
      const now = current[sp.id] ?? [];
      const others = sp.legal.filter((r) => !now.some((c) => refKey(c) === refKey(r)));
      const refs = a.change ? others : [...now, ...others];
      if (a.change && !others.length) continue; // 115.7a: nothing else is legal, so the target stays
      const def: Ref[] = a.change ? others.slice(0, now.length) : now;
      if (def.length < now.length) continue;
      return { s: s1, ask: { decision: decision({ seat, kind: "chooseTargets", prompt: a.prompt ?? `Choose new targets for ${chars(s1, id).name}`, refs, min: now.length, max: now.length, default: { targets: def } }), data: [k, j] as unknown as Val } };
    }
  }
  return { s: s1 };
};

// 114: an emblem in the command zone, with the abilities given; it can't be affected by anything (114.4).
HANDLERS.createEmblem = (s0, ev, ctx, a) => {
  const name = `Emblem (${effectName(s0, ctx)})`;
  const def: CardDef = {
    oracleId: `emblem:${name}`,
    layout: "emblem",
    faces: [{ name, manaCost: null, typeLine: "Emblem", supertypes: [], types: [], subtypes: [], oracleText: "", power: null, toughness: null, loyalty: null, defense: null, colors: [] }],
    script: { schema: LANGUAGE_VERSION, oracleId: `emblem:${name}`, name, faces: [{ abilities: a.abilities as any[] }] },
  };
  const id = s0.nextObjectId;
  const o: GameObject = { id, cardId: s0.nextCardId, def, owner: ctx.controller, controller: ctx.controller, zone: "command", status: freshStatus(), counters: {}, damage: 0, deathtouchHit: false, summoningSick: false, attachedTo: null, timestamp: s0.nextTimestamp, isToken: false };
  ev.push({ type: "emblemCreated", object: id, seat: ctx.controller });
  return { s: { ...s0, nextObjectId: id + 1, nextCardId: s0.nextCardId + 1, nextTimestamp: s0.nextTimestamp + 1, objects: pmapSet(s0.objects, id, o), zones: { ...s0.zones, command: [...s0.zones.command, id] } } };
};

/** A rule change from a resolving spell or ability (613.11), for `uses` times or until its duration ends. */
function ruleEffectFrom(s: GameState, ctx: EvalCtx & { r: Resolution }, rule: JsonObject, duration: Json | undefined, uses?: number): NewEffect {
  return { ...continuousFrom(s, ctx, { duration: duration ?? null }, effectName(s, ctx)), parts: [{ layer: "rule", op: "rule", arg: rule }], ...(uses ? { uses } : {}) };
}

/** 106.4 (engine 0.18.0, 0.36.0 for every addMana form): mana that "lasts until end of turn / combat" is added to the pool and remembered. */
function poolWith(s: GameState, seat: Seat, bundle: ManaType[], lastsSpec: Json | undefined): GameState {
  const lasts: "turn" | "combat" | null = lastsSpec === "endOfTurn" ? "turn" : lastsSpec === "endOfCombat" ? "combat" : null;
  const lasting = lasts ? [...(s.seats[seat].lastingMana ?? []), ...[...new Set(bundle)].map((m) => ({ mana: m, amount: bundle.filter((x) => x === m).length, until: lasts }))] : undefined;
  return setSeat(s, seat, { pool: addToPool(s.seats[seat].pool, bundle), ...(lasting ? { lastingMana: lasting } : {}) });
}

/**
 * 508.4 (engine 0.34.0): "put onto the battlefield attacking" with no player named, from a source that isn't attacking:
 * its controller chooses which opponent the creatures attack (asked only with 2 or more opponents left; planeswalkers
 * and battles aren't offered yet). The answer turns `attacking: true` into that player.
 */
function attackPick(s: GameState, ctx: EvalCtx, a: A, answer: Choice | undefined, controller: Seat): { a: A } | { ask: Ask } | string {
  if (a.attacking !== true || !s.combat) return { a };
  // engine 0.36.0: from an attacking source too, the controller chooses (508.4); the default is the player the
  // source attacks (Najeela with two or more opponents used to copy the source's defender)
  const src = s.combat.attackers.find((x) => x.id === ctx.self)?.target;
  if (src && !("p" in src)) return { a }; // the source attacks a planeswalker or battle: keep that
  const opps = apnap(s).filter((p) => p !== controller && !s.seats[p].lost);
  if (opps.length <= 1) return { a };
  const first = src && "p" in src && opps.includes(src.p) ? src.p : opps[0];
  if (!answer) return { ask: { decision: decision({ seat: controller, kind: "chooseOpponent", prompt: "Choose the player they attack (508.4)", default: { player: first } }), data: opps.map((p) => ({ p })) } };
  if (!("player" in answer) || !opps.includes(answer.player)) return "choose an opponent to attack";
  return { a: { ...a, attacking: `$__atk${answer.player}` } };
}

/**
 * 506.3d, 508.4: creatures put onto the battlefield attacking. They never "attacked" (no attack triggers, no
 * requirements), and only during combat. `attacking: true` attacks what this source attacks, or else the first
 * opponent; a player reference attacks that player; an attacker reference attacks what that creature attacks.
 */
export function enterAttacking(s: GameState, ctx: EvalCtx, ids: ObjectId[], spec: Json): GameState {
  if (!s.combat || !ids.length) return s;
  const attackerTarget = (id: ObjectId) => s.combat!.attackers.find((x) => x.id === id)?.target;
  let target: Ref | undefined;
  if (spec === true) target = attackerTarget(ctx.self);
  else if (typeof spec === "string" && spec.startsWith("$__atk")) target = { p: Number(spec.slice(6)) as Seat };
  else {
    const r = refsOf(s, ctx, spec)[0];
    // engine 0.33.0: an object that isn't an attacker is a planeswalker or battle to attack (ninjutsu's returned
    // creature's target, 702.49c)
    if (r) target = "p" in r ? { p: r.p } : attackerTarget(r.o) ?? (maybeObj(s, r.o)?.zone === "battlefield" && s.combat?.attackers.every((x) => x.id !== r.o) && ["Planeswalker", "Battle"].some((t) => chars(s, r.o).types.includes(t as never)) ? { o: r.o } : undefined);
  }
  const controller = maybeObj(s, ids[0]) ? controllerOf(s, ids[0]) : ctx.controller;
  if (!target) {
    const opp = apnap(s).find((p) => p !== controller && !s.seats[p].lost);
    if (opp === undefined) return s;
    target = { p: opp };
  }
  // 508.4: it can't attack its own controller (a player reference to yourself does nothing)
  if ("p" in target && target.p === controller) return s;
  const fresh = ids.filter((id) => maybeObj(s, id)?.zone === "battlefield").map((id) => ({ id, target: target! }));
  return { ...s, combat: { ...s.combat, attackers: [...s.combat.attackers, ...fresh] } };
}

/**
 * 101.2: "Green spells you control can't be countered" (Allosaurus Shepherd), "Spells you control can't be
 * countered this turn" (Veil of Summer): a rule change `cantBeCountered: <selector>` covers the spells it matches,
 * read from its controller's point of view (a spell's own "can't be countered" is `cantBeCountered: true`).
 */
function uncounterableByRule(s: GameState, id: ObjectId): boolean {
  return rulesInForce(s).some((r) => {
    const sel = r.rule.cantBeCountered;
    if (!sel || typeof sel !== "object" || Array.isArray(sel)) return false;
    return matches(s, { controller: r.controller, self: r.source, vars: r.effect?.vars ?? {}, x: 0, castWith: [] }, { o: id }, sel);
  });
}

// Restrictions from a resolving spell or ability affect the objects found as it resolves (611.2c): "target
// creature can't be blocked this turn" stays with that creature, and ends if it changes zones (400.7).
const FROZEN_RULE_KEYS = ["cantBeSacrificed", "cantAttack", "cantBlock", "cantAttackOrBlock", "cantBeBlocked", "doesntUntap", "blocking", "cantActivate"]; // mustAttack and goaded stay live: Kardur also covers creatures that enter later

// 506.4 (engine 0.20.0): "remove target attacking creature from combat": it stops being an attacking, blocking,
// blocked or unblocked creature; a creature it blocked stays blocked (509.1h), one that blocked it now blocks nothing
HANDLERS.removeFromCombat = (s, ev, ctx, a) => {
  if (!s.combat) return { s };
  const gone = new Set(onField(s, objectsArg(s, ctx, a)));
  if (!gone.size) return { s };
  const c = s.combat;
  const out = (ids: ObjectId[] | null) => (ids ? ids.filter((x) => !gone.has(x)) : ids);
  return {
    s: {
      ...s,
      combat: {
        ...c,
        attackers: c.attackers.filter((x) => !gone.has(x.id)),
        blockers: c.blockers.filter((x) => !gone.has(x.id) && !gone.has(x.attacker)),
        blocked: c.blocked.filter((x) => !gone.has(x)),
        firstStrikers: out(c.firstStrikers),
        toAssign: out(c.toAssign),
        assigned: c.assigned.filter((x) => !gone.has(x.source)),
      },
    },
  };
};

// 701.15a: goaded until the goading player's next turn; 701.15c: goading it again changes nothing
HANDLERS.goad = (s, ev, ctx, a) => {
  const ids = onField(s, objectsArg(s, ctx, a));
  if (!ids.length) return { s };
  return { s: addEffect(s, ev, ruleEffectFrom(s, ctx, { goaded: { ids } }, "untilYourNextTurn")) };
};

// 706.1-706.2 (engine 0.14.0): "roll a d20": a random whole number from 1 to the die's sides, bound as `as`
HANDLERS.rollDie = (s, ev, ctx, a) => {
  const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
  const sides = Math.max(1, numberOf(s, ctx, a.sides ?? 20));
  const [i, rng] = nextInt(s.rng, sides);
  ev.push({ type: "dieRolled", seat, sides, result: i + 1 });
  return { s: { ...s, rng }, bind: bindAs(a, i + 1) };
};

// 701.44a (engine 0.25.0): "[a permanent] explores": its controller reveals the top card of their library. A land card
// goes to their hand; otherwise a +1/+1 counter goes on the permanent and they may put the card into their graveyard.
// 701.44c: a permanent that left the battlefield explores by its last known information (no counter can go on it).
HANDLERS.explore = (s, ev, ctx, a) => {
  const ids = objIds(refsOf(s, ctx, a.object ?? a.objects));
  const push: Step[] = [];
  const bind: Record<string, Val> = {};
  for (const id of ids) {
    const live = maybeObj(s, id);
    const seat = live && live.zone === "battlefield" ? chars(s, id).controller : (pmapGet(s.lastKnown, id)?.controller ?? live?.controller ?? null);
    if (seat === null) continue;
    const card = "__explored" + id;
    const who = "__explorer" + id;
    const me = "__exploring" + id;
    bind[who] = [{ p: seat }];
    bind[me] = [{ o: id }];
    push.push(
      { reveal: { top: 1, player: "$" + who, as: card } } as unknown as Step,
      {
        if: { exists: { is: "$" + card, type: "land" } },
        then: [{ move: { objects: "$" + card, to: "hand" } }],
        else: [
          { addCounters: { on: "$" + me, kind: "+1/+1", amount: 1 } },
          { may: { player: "$" + who, prompt: "Put the revealed card into your graveyard? (explore)", do: [{ move: { objects: "$" + card, to: "graveyard" } }] } },
        ],
      } as unknown as Step,
    );
  }
  return { s, push, bind };
};

// 705 (engine 0.34.0): "flip a coin": a win or a loss, from the game's seeded generator
HANDLERS.flipCoin = (s, ev, ctx, a) => {
  const seat = seatOf(s, ctx, a.player) ?? ctx.controller;
  const [i, rng] = nextInt(s.rng, 2);
  ev.push({ type: "keywordAction", action: "flipCoin", seat, amount: 1, won: i === 1 });
  return { s: { ...s, rng }, bind: bindAs(a, i === 1) };
};

// 608.2d (engine 0.34.0): "choose a card at random": N of the objects, picked by the seeded generator
HANDLERS.chooseRandom = (s, ev, ctx, a) => {
  const pool = a.select !== undefined ? objIds(selectAll(s, ctx, a.select)) : liveIds(s, objectsArg(s, ctx, a));
  const n = Math.min(pool.length, a.count === undefined ? 1 : Math.max(0, numberOf(s, ctx, a.count)));
  const [mixed, rng] = shuffled(pool, s.rng);
  return { s: { ...s, rng }, bind: bindAs(a, asRefs(mixed.slice(0, n))) };
};

// engine 0.25.0: "choose 1, 2, or 3 at random" (Tibalt's Trickery): a number from `from` to `to`, from the game's seeded generator
HANDLERS.randomNumber = (s, ev, ctx, a) => {
  const lo = numberOf(s, ctx, a.from);
  const hi = Math.max(lo, numberOf(s, ctx, a.to));
  const [i, rng] = nextInt(s.rng, hi - lo + 1);
  return { s: { ...s, rng }, bind: bindAs(a, lo + i) };
};

HANDLERS.ruleEffect = (s, ev, ctx, a) => {
  const { duration, live, ...rule0 } = a;
  const rule: JsonObject = { ...rule0 };
  // engine 0.20.0, 611.2c: only characteristic and control changes are locked to the objects found now, so "creatures
  // can't attack this turn" (Orim's Chant) with `live: true` also covers creatures that arrive later this turn
  if (live !== true) for (const k of FROZEN_RULE_KEYS) if (rule[k] !== undefined) rule[k] = { ids: objIds(refsOf(s, ctx, rule[k])) };
  // engine 0.20.0: "target player can't cast spells this turn": a player reference becomes that seat
  if (typeof rule.cantCastSpells === "string" && rule.cantCastSpells.startsWith("$")) {
    const seat = seatOf(s, ctx, rule.cantCastSpells);
    if (seat === undefined || seat === null) return { s };
    rule.cantCastSpells = seat;
  }
  // engine 0.26.0 (508.1d): mustAttack's attackPlayer ("attacks that opponent this turn if able") becomes that seat
  if (typeof rule.attackPlayer === "string") {
    const seat = seatOf(s, ctx, rule.attackPlayer);
    if (seat === undefined || seat === null) return { s };
    rule.attackPlayer = seat;
  }
  return { s: addEffect(s, ev, ruleEffectFrom(s, ctx, rule, duration)) };
};


/** The default answer: the creature type that shows up most among the creature cards this player owns. */
function likelyCreatureType(s: GameState, seat: Seat): string {
  const n = new Map<string, number>();
  for (const z of ["battlefield", "hand", "library", "graveyard", "command"] as const) {
    const ids = z === "battlefield" || z === "command" ? s.zones[z] : s.zones[z][seat] ?? [];
    for (const id of ids) {
      const o = obj(s, id);
      if (o.owner !== seat) continue;
      const f = o.def.faces[0];
      if (!f.types.includes("Creature")) continue;
      for (const t of f.subtypes) if (creatureTypeNamed(t)) n.set(t, (n.get(t) ?? 0) + 1);
    }
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "Human";
}

/**
 * Notes a choice for "the chosen ..." (607.2d). Made as the source enters (614.12, in its replacement), it
 * rides on the move so the new object has it; otherwise the source itself keeps it.
 */
function rememberChoice(s: GameState, ctx: EvalCtx & { r: Resolution }, values: ChosenValues): Out {
  const e = s.resolving?.replacing?.event;
  if (e && e.kind === "move" && e.object === ctx.self) return editEvent(s, ctx, (ev) => (ev.kind === "move" ? { event: { ...ev, opts: { ...ev.opts, chosen: { ...ev.opts.chosen, ...values } } } } : null));
  const o = maybeObj(s, ctx.self);
  return { s: o ? setObj(s, { ...o, chosen: { ...o.chosen, ...values } }) : s };
}

/**
 * 701.21a, 101.4: "Each player sacrifices a creature": in APNAP order each player chooses (a later player sees
 * nothing hidden, but the choices are made in turn), then all are sacrificed at once. `none` binds the players
 * who had nothing to sacrifice ("Each player who can't discards a card").
 */
function sacrificeEach(s: GameState, ev: GameEvent[], ctx: EvalCtx & { r: Resolution }, a: A, answer: Choice | undefined, data: Val | null): Out | string {
  const seats = seatsOf(s, ctx, a.players);
  const candidatesOf = (seat: Seat) => s.zones.battlefield.filter((id) => chars(s, id).controller === seat && !cantBeSacrificed(s, id) && matches(s, { ...ctx, controller: seat }, { o: id }, a.select));
  let picked: ObjectId[] = [];
  let none: Seat[] = [];
  let from = 0;
  if (answer && Array.isArray(data)) {
    const [cur, sofar, cands, empty] = data as Ref[][];
    const seat = (cur[0] as { p: number }).p;
    const { min, max } = chooseCount(s, { ...ctx, controller: seat }, { count: a.count ?? 1 }, cands.length);
    const pick = pickObjects(answer, objIds(cands), min, max);
    if (typeof pick === "string") return pick;
    picked = [...objIds(sofar), ...pick];
    none = (empty ?? []).flatMap((r) => ("p" in r ? [r.p] : []));
    from = seats.indexOf(seat) + 1;
  }
  for (let i = from; i < seats.length; i++) {
    const seat = seats[i];
    const cands = candidatesOf(seat);
    const { min, max } = chooseCount(s, { ...ctx, controller: seat }, { count: a.count ?? 1 }, cands.length);
    if (cands.length === 0) none = [...none, seat];
    if (max === 0) continue; // engine 0.35.0: a count of 0 asks nothing
    if (cands.length <= max) {
      picked = [...picked, ...cands];
      continue;
    }
    return {
      s,
      ask: {
        decision: decision({ seat, kind: "chooseObjects", purpose: "sacrifice", prompt: `Sacrifice ${max}`, candidates: cands, min, max, default: { objects: cands.slice(0, max) } }),
        data: [[{ p: seat }], asRefs(picked), asRefs(cands), none.map((p) => ({ p }))],
      },
    };
  }
  const [s1, moved] = sacrificeAll(s, ev, picked);
  return { s: s1, bind: { ...bindAs(a, asRefs(moved)), ...(typeof a.none === "string" ? { [a.none]: none.map((p) => ({ p })) } : {}) } };
}

// 614.10: "skip your next [step]". The next time that player's step would begin, it doesn't.
HANDLERS.skipStep = (s, ev, ctx, a) => {
  const seat = a.player === undefined ? ctx.controller : seatOf(s, ctx, a.player);
  if (seat === null) return { s };
  return { s: addEffect(s, ev, ruleEffectFrom(s, ctx, { skipStep: a.step, player: seat }, null, 1)) };
};

export function newResolution(p: Omit<Resolution, "todo" | "vars" | "moved" | "waiting"> & { effect: Step[]; vars?: Record<string, Val>; chosen?: Record<string, Ref[]> }): Resolution {
  const { effect, vars, ...rest } = p;
  return { ...rest, todo: effect.map((step) => ({ step })), vars: vars ?? {}, moved: {}, waiting: null };
}

// 708.8 (engine 0.37.0): "turn it face up" by an effect: no cost is paid, and it doesn't enter (it keeps its id).
// 701.40g: a face-down instant or sorcery card stays face down.
HANDLERS.turnFaceUp = (s0, ev, ctx, a) => {
  let s = s0;
  for (const id of onField(s0, objectsArg(s0, ctx, a))) {
    const o = obj(s, id);
    if (!o.status.faceDown) continue;
    const front = o.def.faces[0];
    if (front.types.includes("Instant") || front.types.includes("Sorcery")) continue;
    s = setObj(s, { ...o, status: { ...o.status, faceDown: null } });
    ev.push({ type: "turnedFaceUp", seat: ctx.controller, object: id });
  }
  return { s };
};

// engine 0.37.0 (107.1b): "you may pay any amount of mana" / "you may pay {X}": the player names how much (0 pays
// nothing), then pays that much generic mana; an amount they can't pay is refused and asked again
HANDLERS.payAny = (s0, ev, ctx, a, answer) => {
  const seat = seatOf(s0, ctx, a.player) ?? ctx.controller;
  const max = a.max === undefined ? 99 : Math.max(0, numberOf(s0, ctx, a.max));
  if (!answer) return { s: s0, ask: { decision: decision({ seat, kind: "chooseNumber", purpose: "cost", prompt: `Pay any amount of mana (0 to ${max})`, min: 0, max, default: { number: 0 } }), data: null } };
  if (!("number" in answer) || !Number.isInteger(answer.number) || answer.number < 0 || answer.number > max) return `choose a whole number from 0 to ${max}`;
  if (answer.number === 0) return { s: s0, bind: bindAs(a, 0) };
  const paid = payCostNow(s0, ev, seat, `{${answer.number}}`);
  if (!paid) return `you can't pay {${answer.number}}`;
  return { s: paid, bind: bindAs(a, answer.number) };
};

// 702.62 (engine 0.37.0): "exile it with N time counters on it; if it doesn't have suspend, it gains suspend": the
// card goes to exile (a spell leaves the stack, a card already in exile stays), gets the counters and is marked as
// having suspend, so its upkeep and last-counter triggers work (layers.ts gives a marked exiled card the keyword).
HANDLERS.suspend = (s0, ev, ctx, a) => {
  let s = s0;
  const n = Math.max(0, numberOf(s0, ctx, a.counters));
  const out: ObjectId[] = [];
  for (const id of liveIds(s0, objectsArg(s0, ctx, a))) {
    let nid: ObjectId | null = id;
    const o = obj(s, id);
    if (o.zone === "stack") [s, nid] = leaveStackId(s, ev, id, "exile");
    else if (o.zone !== "exile") [s, nid] = moveObject(s, ev, id, "exile");
    if (nid === null || maybeObj(s, nid)?.zone !== "exile") continue;
    const now = obj(s, nid);
    s = setObj(s, { ...now, marks: [...new Set([...(now.marks ?? []), "suspend"])] });
    if (n > 0) s = putCounters(s, ev, { o: nid }, "time", n, ctx.controller);
    out.push(nid);
  }
  return { s, bind: bindAs(a, asRefs(out)) };
};
