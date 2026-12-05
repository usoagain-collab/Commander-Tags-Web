// Continuous effects from resolving spells and abilities (611.2): making them, and ending them when their
// duration runs out (514.2, "until your next turn"), when a player leaves (800.4a), or when they're used up.
// The layer system (layers.ts) reads them from `state.effects`.

import { affectedNow, copiableValues, copyTarget, partsOf } from "./layers";
import { pmapGet } from "./pmap";
import { numberOf, objIds, refsOf, seatOf, seatsOf, type EvalCtx } from "./lang/eval";
import type { Json, JsonObject } from "./lang/script-types";
import type { ContinuousEffect, EffectPart, GameEvent, GameState, ObjectId, Seat } from "./types";

export type NewEffect = Omit<ContinuousEffect, "id" | "timestamp">;

/** Adds an effect with the next timestamp (613.7b). */
export function addEffect(s: GameState, ev: GameEvent[], e: NewEffect): GameState {
  const id = s.nextTimestamp;
  ev.push({ type: "effectCreated", effect: id, source: e.source });
  return { ...s, nextTimestamp: id + 1, effects: [...s.effects, { ...e, id, timestamp: id }] };
}

export function durationOf(d: Json | undefined): ContinuousEffect["until"] {
  if (d === "endOfTurn" || d === "thisTurn") return "endOfTurn";
  // 511.3 (engine 0.33.0): "until end of combat" ends as the end of combat step ends
  if (d === "endOfCombat" || d === "untilEndOfCombat") return "endOfCombat";
  if (d === "untilYourNextTurn" || d === "yourNextTurn") return "yourNextTurn";
  if (d === "untilEndOfYourNextTurn" || d === "endOfYourNextTurn") return "endOfYourNextTurn";
  // 502.3 (engine 0.17.0): "it doesn't untap during its controller's next untap step"
  if (d === "nextUntapStep") return "nextUntapStep";
  // engine 0.20.0: "until your next end step" (Inti): ends as its controller's next end step begins
  if (d === "untilYourNextEndStep" || d === "yourNextEndStep") return "yourNextEndStep";
  return "never";
}

/**
 * A `continuous` step's parts with their values fixed now (611.2d: X and other numbers are worked out once,
 * on resolution; a new controller is a player now; the object to copy is the one chosen now).
 */
export function frozenParts(s: GameState, ctx: EvalCtx, step: JsonObject): EffectPart[] {
  return partsOf(step).map((p): EffectPart => {
    switch (p.op) {
      case "setBasePT":
      case "modifyPT": {
        const [a, b] = Array.isArray(p.arg) ? p.arg : [p.arg, p.arg];
        return { ...p, arg: [a === null || a === undefined ? null : numberOf(s, ctx, a), b === null || b === undefined ? null : numberOf(s, ctx, b)] };
      }
      case "setController":
        return { ...p, arg: seatOf(s, ctx, p.arg === true ? "you" : p.arg) };
      case "copyOf": {
        // 707.2: the copiable values as the effect begins; the copy keeps them if the original changes or leaves.
        const id = objIds(refsOf(s, ctx, copyTarget(p.arg)))[0];
        const values = id === undefined ? null : copiableValues(s, id);
        const except = p.arg && typeof p.arg === "object" && !Array.isArray(p.arg) ? (p.arg.except as JsonObject | undefined) : undefined;
        return { ...p, arg: (values && except ? { ...values, except: freezeExcept(s, ctx, except) } : values) as Json };
      }
      case "gainAbility":
        // "protection from the color of your choice": the chosen color, fixed as the effect begins (611.2c)
        return { ...p, arg: fixChosenColors(ctx, p.arg) };
      default:
        return p;
    }
  });
}

/** 707.9: an "except" with its numbers worked out as the copy effect begins ("half that creature's power"). */
export function freezeExcept(s: GameState, ctx: EvalCtx, x: JsonObject): JsonObject {
  const out: JsonObject = { ...x };
  for (const k of ["power", "toughness"]) if (x[k] !== undefined) out[k] = numberOf(s, ctx, x[k] as Json);
  // engine 0.27.0 (707.9b): "except it has this ability" (Thespian's Stage): "thisAbility" in the list is the text of
  // the resolving ability itself, so a copy of the copy keeps it too
  if (Array.isArray(x.abilities) && x.abilities.includes("thisAbility")) {
    const so = s.resolving ? pmapGet(s.objects, s.resolving.object) : undefined;
    const own = so?.ability ? (so.def.script?.faces[so.ability.face]?.abilities[so.ability.index] as Json | undefined) : undefined;
    out.abilities = x.abilities.flatMap((a) => (a === "thisAbility" ? (own ? [own] : []) : [a]));
  }
  return out;
}

function fixChosenColors(ctx: EvalCtx, arg: Json): Json {
  const one = (a: Json): Json => {
    if (!a || typeof a !== "object" || Array.isArray(a) || typeof a.from !== "string" || !a.from.startsWith("$")) return a;
    const v = ctx.vars[a.from.slice(1)];
    return { ...a, from: typeof v === "string" ? [v] : [] };
  };
  return Array.isArray(arg) ? arg.map(one) : one(arg);
}

/** 611.2b: "for as long as": `whileSource` (the source stays where it is) or `{ untilLeaves: $x }`. */
function whileExistsOf(s: GameState, ctx: EvalCtx, d: Json | undefined): ObjectId | undefined {
  if (d === "whileSource" || d === "whileYouControl") return ctx.self;
  if (d && typeof d === "object" && !Array.isArray(d) && "whileYouControl" in d) return objIds(refsOf(s, ctx, d.whileYouControl))[0] ?? -1;
  if (d && typeof d === "object" && !Array.isArray(d) && "untilLeaves" in d) return objIds(refsOf(s, ctx, d.untilLeaves))[0] ?? -1;
  return undefined;
}

/**
 * Makes the effect of a `continuous` step (611.2). Effects that change objects affect the set of objects
 * they found as they began (611.2c), unless the script says `lockSet: false`. `player:` makes an effect on
 * players (613.10).
 */
export function continuousFrom(s: GameState, ctx: EvalCtx, step: JsonObject, name: string): NewEffect {
  const parts = frozenParts(s, ctx, step);
  const whileExists = whileExistsOf(s, ctx, step.duration);
  const whileControl = step.duration === "whileYouControl" || (!!step.duration && typeof step.duration === "object" && !Array.isArray(step.duration) && "whileYouControl" in step.duration);
  const base: NewEffect = { controller: ctx.controller, source: ctx.self, sourceCard: sourceCardOf(s, ctx.self), name, parts, vars: { ...ctx.vars }, until: durationOf(step.duration), ...(whileExists !== undefined ? { whileExists } : {}), ...(whileControl ? { whileControl: true as const } : {}) };
  if (step.player !== undefined) return { ...base, players: seatsOf(s, ctx, step.player) };
  if (step.lockSet === false) return { ...base, affects: step.affects };
  return { ...base, objects: affectedNow(s, ctx, step.affects) };
}

function sourceCardOf(s: GameState, id: ObjectId): number {
  return pmapGet(s.objects, id)?.cardId ?? -1;
}

function endWhere(s: GameState, ev: GameEvent[], ends: (e: ContinuousEffect) => boolean): GameState {
  if (!s.effects.some(ends)) return s;
  for (const e of s.effects) if (ends(e)) ev.push({ type: "effectEnded", effect: e.id });
  return { ...s, effects: s.effects.filter((e) => !ends(e)) };
}

/**
 * 611.2b (engine 0.34.0): "for as long as you control [it]" effects end once their controller no longer controls that
 * permanent (or it has left the battlefield). Checked as state settles, like state-based actions.
 */
export function controlEffects(s: GameState, ev: GameEvent[], controllerOf: (id: ObjectId) => Seat | null): GameState {
  return endWhere(s, ev, (e) => !!e.whileControl && e.whileExists !== undefined && controllerOf(e.whileExists) !== e.controller);
}

/** 514.2: "until end of turn" and "this turn" effects end in the cleanup step. */
export const endTurnEffects = (s: GameState, ev: GameEvent[]) => endWhere(s, ev, (e) => e.until === "endOfTurn");

/**
 * 502.3 (engine 0.17.0): "during its controller's next untap step" effects end once an untap step of the player who
 * controls every object they're fixed to has passed (gone objects don't hold them).
 */
export function untapStepEffects(s: GameState, ev: GameEvent[], seat: Seat, controllerOf: (id: ObjectId) => Seat | null): GameState {
  const fixed = (e: ContinuousEffect): ObjectId[] => [
    ...(e.objects ?? []),
    ...e.parts.flatMap((p) => (p.layer === "rule" && p.arg && typeof p.arg === "object" ? Object.values(p.arg as Record<string, unknown>).flatMap((v) => (v && typeof v === "object" && Array.isArray((v as { ids?: unknown }).ids) ? ((v as { ids: ObjectId[] }).ids) : [])) : [])),
  ];
  // engine 0.36.0: objects with different controllers (Tangle: "each attacking creature doesn't untap during its
  // controller's next untap step") are each released by their own controller's untap step; the effect ends when
  // none is left
  const released = (id: ObjectId) => { const c = controllerOf(id); return c === null || c === seat; };
  const trim = (e: ContinuousEffect): ContinuousEffect => {
    const keep = (ids: ObjectId[]) => ids.filter((id) => !released(id));
    return {
      ...e,
      ...(e.objects ? { objects: keep(e.objects) } : {}),
      parts: e.parts.map((p) => {
        if (p.layer !== "rule" || !p.arg || typeof p.arg !== "object") return p;
        const arg = Object.fromEntries(Object.entries(p.arg as Record<string, unknown>).map(([k, v]) => [k, v && typeof v === "object" && Array.isArray((v as { ids?: unknown }).ids) ? { ...(v as object), ids: keep((v as { ids: ObjectId[] }).ids) } : v]));
        return { ...p, arg } as typeof p;
      }),
    };
  };
  const partly = s.effects.some((e) => e.until === "nextUntapStep" && fixed(e).some(released) && !fixed(e).every(released));
  const s1 = partly ? { ...s, effects: s.effects.map((e) => (e.until === "nextUntapStep" && fixed(e).some(released) && !fixed(e).every(released) ? trim(e) : e)) } : s;
  return endWhere(s1, ev, (e) => e.until === "nextUntapStep" && fixed(e).every(released));
}

/** engine 0.20.0: "until your next end step" effects end as that player's end step begins (one made during it lasts to the next). */
export const endCombatEffects = (s: GameState, ev: GameEvent[]) => endWhere(s, ev, (e) => e.until === "endOfCombat");
export const endStepEffects = (s: GameState, ev: GameEvent[], seat: Seat) => endWhere(s, ev, (e) => e.until === "yourNextEndStep" && e.controller === seat);

/** "Until your next turn" effects end as that player's next turn begins. */
export function nextTurnEffects(s0: GameState, ev: GameEvent[], seat: Seat): GameState {
  const s = endWhere(s0, ev, (e) => e.until === "yourNextTurn" && e.controller === seat);
  // "until the end of your next turn": from now on it is an "until end of turn" effect
  if (!s.effects.some((e) => e.until === "endOfYourNextTurn" && e.controller === seat)) return s;
  return { ...s, effects: s.effects.map((e) => (e.until === "endOfYourNextTurn" && e.controller === seat ? { ...e, until: "endOfTurn" as const } : e)) };
}

/**
 * 800.4a: when a player leaves, effects that give that player control of objects or players end. (Their
 * "until your next turn" effects last until that turn would have begun, 800.4m; see startTurn.)
 */
export const leaverEffects = (s: GameState, ev: GameEvent[], seat: Seat) =>
  endWhere(s, ev, (e) => e.parts.some((p) => p.op === "setController" && p.arg === seat) || (!!e.players && e.players.every((p) => p === seat)));

/** Effects that no longer touch anything: every object they were fixed to is gone (keeps the list short). */
export function dropDeadEffects(s: GameState): GameState {
  const dead = (e: ContinuousEffect) => !!e.objects && e.objects.every((id) => !pmapGet(s.objects, id)) && !e.parts.some((p) => p.layer === "rule");
  return s.effects.some(dead) ? { ...s, effects: s.effects.filter((e) => !dead(e)) } : s;
}

/** Uses up a rule effect that applies once ("skip your next draw step"). */
export function spendRuleEffect(s: GameState, id: number): GameState {
  return { ...s, effects: s.effects.flatMap((e) => (e.id !== id ? [e] : e.uses !== undefined && e.uses > 1 ? [{ ...e, uses: e.uses - 1 }] : e.uses !== undefined ? [] : [e])) };
}
