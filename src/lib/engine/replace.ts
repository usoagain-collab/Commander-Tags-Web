// Replacement and prevention effects (614-616).
//
// Every event that replacement effects can change goes through `replaceEvent` before it happens: moving an
// object to another zone (and entering the battlefield), destroying, drawing, damage, gaining life, putting
// counters on, and creating tokens. The function finds every effect that applies, lets the affected player
// choose one when several do (616.1, self-replacement effects first, 614.15), applies it, and repeats with
// the effects that now apply (616.1f), each effect at most once (614.5). What's left happens; an event
// replaced by nothing never happens (614.6).
//
// Effects come from three places: replacement abilities printed on objects (a permanent's apply while it's
// on the battlefield; "As this enters" and other abilities about the object itself apply as it moves,
// 614.12), shields made by resolving spells and abilities (`state.replacements`: regeneration, "prevent the
// next 3 damage", 614.3), and the Commander rule 903.9b.
//
// Asking in the middle of an event. A question here can come up anywhere: in a state-based action, in
// combat damage, while a land is played. Rather than stop halfway, the engine throws `NeedChoice` back to
// `step`, which keeps the state from before the action and asks. The answer replays the whole action from
// that state with the answers so far (`withAnswers`). Everything is deterministic, so the replay reaches the
// same question and takes the answer, then carries on. A decision on this tape is still a normal decision
// in the log, so replays and rewinds work as before.
/* eslint-disable @typescript-eslint/no-explicit-any -- scripts are checked by validate.ts before they get here */

import { becomePrepared } from "./prepare";
import { chars, rulesInForce } from "./chars";
import { addEffect } from "./effects";
import { printedAbilities } from "./lang/abilities";
import { tokenFits } from "./lang/tokens";
import { matches, test, zoneIn, type EvalCtx } from "./lang/eval";
import { execute } from "./lang/run";
import type { Ability, Json, JsonObject, Step } from "./lang/script-types";
import { ensureRadiation } from "./radiation";
import { castWords, createObject, freshStatus, maybeObj, obj, placeObject, setObj, setSeat, spendShield } from "./state";
import { sagaChapters } from "./saga";
import { printedFace } from "./cards";
import { cantBeSacrificed, lifeLocked, ruleCovers } from "./restrictions";
import type {
  CardDef,
  Choice,
  Decision,
  GameEvent,
  GameObject,
  GameState,
  MoveOptions,
  ObjectId,
  ProposedEvent,
  Ref,
  ReplacementInstance,
  Resolution,
  Seat,
  Task,
  Val,
  ZoneName,
} from "./types";

// ---------------------------------------------------------------- the answer tape

/** Thrown when a replacement effect needs an answer the tape doesn't have yet. `step` catches it and asks. */
export class NeedChoice {
  constructor(readonly decision: Omit<Decision, "id">) {}
}

/**
 * engine 0.32.0: a question asked in the middle of an action that isn't a replacement effect (a battle's protector
 * chosen as it enters, 310.9a; or by a state-based action, 704.5x-y). Same tape: the default outside `step`.
 */
export function askOnTape(d: Omit<Decision, "id">, check: (c: Choice) => string | null): Choice {
  return takeAnswer(d, check);
}

/** Thrown when the newest answer on the tape isn't a legal answer. `step` refuses the action. */
export class BadAnswer {
  constructor(readonly message: string) {}
}

type Tape = { answers: Choice[]; used: number };
let tape: Tape | null = null;
let dry = 0;

/** Runs `f` with these answers for the replacement questions it reaches, in order. */
export function withAnswers<T>(answers: Choice[], f: () => T): T {
  const prev = tape;
  tape = { answers, used: 0 };
  try {
    return f();
  } finally {
    tape = prev;
  }
}

/** Runs a look-ahead (a state computed only to compare): questions take their default and nothing is asked. */
export function dryRun<T>(f: () => T): T {
  dry++;
  try {
    return f();
  } finally {
    dry--;
  }
}

/**
 * The answer to a replacement question. Outside `step` (setting up a game, test tools) and in a look-ahead,
 * the default. `check` returns why an answer isn't legal, or null.
 */
function takeAnswer(d: Omit<Decision, "id">, check: (c: Choice) => string | null): Choice {
  if (!tape || dry > 0) return d.default!;
  if (tape.used < tape.answers.length) {
    const c = tape.answers[tape.used++];
    const why = check(c);
    if (why) throw new BadAnswer(why);
    return c;
  }
  throw new NeedChoice(d);
}

// ---------------------------------------------------------------- finding the effects that apply

type Candidate = {
  key: string; // 614.5: each effect gets one chance at an event and the events that replace it
  name: string;
  source: ObjectId | null;
  controller: Seat;
  vars: Record<string, Val>;
  moved: Record<number, number>;
  with: Json;
  /** 616.1a-e: 0 self-replacement, 2 copy as it enters, 4 any other. The lowest present must be chosen first. */
  rank: number;
  /** Two effects with the same `same` give the same result in either order, so no one is asked. */
  same: string;
  /** "May" effects: who decides (903.9b: the commander's owner). */
  optional?: Seat;
  builtin?: "commander";
  instance?: ReplacementInstance;
};

const hasReplacement = new WeakMap<CardDef, boolean>();
function mayReplace(def: CardDef): boolean {
  let v = hasReplacement.get(def);
  if (v === undefined) {
    v = (def.script?.faces ?? []).some((f) => f.abilities.some((a) => a.kind === "replacement" || keywordReplacement(a) !== null));
    hasReplacement.set(def, v);
  }
  return v;
}

/** The object an event is about, if any. */
function subjectOf(p: ProposedEvent): ObjectId | null {
  return p.kind === "move" || p.kind === "destroy" ? p.object : null;
}

/** 616.1: who chooses: the affected object's controller (its owner if it has none), or the affected player. */
function affected(s: GameState, p: ProposedEvent): Seat {
  const holder = (id: ObjectId) => {
    const o = obj(s, id);
    return o.zone === "battlefield" || o.zone === "stack" ? chars(s, id).controller : o.owner;
  };
  switch (p.kind) {
    case "move":
    case "destroy":
      return holder(p.object);
    case "draw":
    case "gainLife":
    case "loseLife":
    case "mill":
      return p.seat;
    case "tokens":
    case "copySpell":
      return p.controller;
    case "proliferate":
      return p.seat;
    case "damage":
      return "p" in p.to ? p.to.p : maybeObj(s, p.to.o) ? holder(p.to.o) : p.source;
    case "counters":
      return "p" in p.on ? p.on.p : maybeObj(s, p.on.o) ? holder(p.on.o) : 0;
  }
}

const isRel = (v: unknown) => v === "you" || v === "opponent" || v === "notYou" || v === "any" || v === "each";

function playerIs(ctx: EvalCtx, seat: Seat, rel: Json | undefined): boolean {
  if (rel === undefined || rel === "any" || rel === "each") return true;
  if (rel === "you") return seat === ctx.controller;
  if (rel === "opponent" || rel === "notYou") return seat !== ctx.controller;
  return false;
}

function objectIs(s: GameState, ctx: EvalCtx, id: ObjectId, spec: Json | undefined): boolean {
  if (spec === undefined) return true;
  if (spec === "self" || spec === "it") return id === ctx.self;
  if (typeof spec === "string" && spec.startsWith("$")) {
    const v = ctx.vars[spec.slice(1)];
    return Array.isArray(v) && (v as Ref[]).some((r) => "o" in r && (r.o === id || ctx.moved?.[r.o] === id));
  }
  if (typeof spec === "object" && !Array.isArray(spec)) return !!maybeObj(s, id) && matches(s, ctx, { o: id }, spec);
  return false;
}

function refIs(s: GameState, ctx: EvalCtx, r: Ref, spec: Json | undefined): boolean {
  if (spec === undefined) return true;
  if (typeof spec === "string" && spec.startsWith("$")) {
    const v = ctx.vars[spec.slice(1)];
    if (!Array.isArray(v)) return false;
    return "p" in r ? (v as Ref[]).some((x) => "p" in x && x.p === r.p) : objectIs(s, ctx, r.o, spec);
  }
  if ("p" in r) {
    if (isRel(spec)) return playerIs(ctx, r.p, spec);
    if (typeof spec !== "object" || spec === null || Array.isArray(spec)) return false;
    // { player: "opponent" } alone, or a full selector ("an opponent or a permanent an opponent controls")
    return Object.keys(spec).length === 1 && "player" in spec ? playerIs(ctx, r.p, spec.player) : matches(s, ctx, r, spec);
  }
  if (isRel(spec)) return false;
  return objectIs(s, ctx, r.o, spec);
}

/** Whether an event fits a replacement's event pattern; the values its `as:` can bind, or null. */
function matchEvent(s: GameState, ctx: EvalCtx, w: Record<string, any>, p: ProposedEvent): Record<string, Val> | null {
  switch (w.event) {
    case "zoneChange": {
      if (p.kind !== "move" || p.created) return null;
      const o = obj(s, p.object);
      // engine 0.33.0: from may be a list, owner (whose card it is) and notTo are read, as on triggers
      if (w.from !== undefined && !zoneIn(o.zone, w.from)) return null;
      if (w.to !== undefined && w.to !== p.to) return null;
      if (w.notTo !== undefined && w.notTo === p.to) return null;
      if (w.owner !== undefined && !playerIs(ctx, o.owner, w.owner)) return null;
      if (!objectIs(s, ctx, p.object, w.object)) return null;
      return { object: [{ o: p.object }], player: [{ p: o.owner }] };
    }
    case "dies": {
      if (p.kind !== "move" || p.created || p.to !== "graveyard") return null;
      const o = obj(s, p.object);
      if (o.zone !== "battlefield") return null;
      const typed = typeof w.object === "object" && w.object !== null && "type" in w.object;
      if (!typed && w.object !== "self" && !chars(s, p.object).types.includes("Creature")) return null;
      if (!objectIs(s, ctx, p.object, w.object)) return null;
      return { object: [{ o: p.object }], player: [{ p: chars(s, p.object).controller }] };
    }
    case "enters": {
      if (p.kind !== "move" || p.to !== "battlefield") return null;
      const o = obj(s, p.object);
      const controller = p.created ? o.controller : p.opts.controller ?? o.controller;
      // 614.12: the object is checked as it would exist on the battlefield ("permanents enter tapped")
      const there = o.zone === "battlefield" ? s : onBattlefield(s, asEntering(o, p));
      if (!objectIs(there, ctx, p.object, w.object)) return null;
      if (w.controller !== undefined && !playerIs(ctx, controller, w.controller)) return null;
      return { object: [{ o: p.object }], player: [{ p: controller }] };
    }
    case "destroy": {
      if (p.kind !== "destroy" || !objectIs(s, ctx, p.object, w.object)) return null;
      return { object: [{ o: p.object }], player: [{ p: chars(s, p.object).controller }] };
    }
    case "draw": {
      if (p.kind !== "draw" || !playerIs(ctx, p.seat, w.player)) return null;
      // engine 0.20.0: "except the first one [they] draw in each of [their] draw steps"
      if (w.exceptFirstInDrawStep === true && isFirstDrawStepDraw(s, p.seat)) return null;
      return { player: [{ p: p.seat }] };
    }
    case "damage": {
      if (p.kind !== "damage") return null;
      if (w.combat !== undefined && !!p.combat !== w.combat) return null;
      if (w.source !== undefined && !objectIs(s, ctx, p.source, w.source)) return null;
      if (w.to !== undefined && !refIs(s, ctx, p.to, w.to)) return null;
      return { source: [{ o: p.source }], target: [p.to], amount: p.amount };
    }
    case "lifeChange": {
      // engine 0.22.0: change "loss" replaces losing life (Bloodletter of Aclazotz); without it only gaining life
      if (p.kind !== "loseLife" && p.kind !== "gainLife") return null;
      if (p.kind === "loseLife" ? w.change !== "loss" : w.change === "loss") return null;
      if (!playerIs(ctx, p.seat, w.player)) return null;
      return { player: [{ p: p.seat }], amount: p.amount };
    }
    case "putCounters": {
      if (p.kind !== "counters") return null;
      if (w.kind !== undefined && w.kind !== p.counter) return null;
      if (!refIs(s, ctx, p.on, w.on)) return null;
      // engine 0.26.0: by: who puts the counters ("if an opponent would put one or more counters", Vorinclex)
      if (w.by !== undefined && !playerIs(ctx, p.by, w.by)) return null;
      return { object: [p.on], amount: p.amount, player: [{ p: p.by }] };
    }
    case "mill": {
      // engine 0.27.0 (701.17a): "If an opponent would mill one or more cards" (The Water Crystal)
      if (p.kind !== "mill" || p.amount <= 0 || !playerIs(ctx, p.seat, w.player)) return null;
      return { player: [{ p: p.seat }], amount: p.amount };
    }
    case "copySpell": {
      // engine 0.29.0 (707.10): "If you would copy a spell one or more times" (Twinning Staff)
      if (p.kind !== "copySpell" || p.count <= 0 || !playerIs(ctx, p.controller, w.controller)) return null;
      if (w.object !== undefined && !objectIs(s, ctx, p.object, w.object)) return null;
      return { object: [{ o: p.object }], player: [{ p: p.controller }], amount: p.count };
    }
    case "proliferate": {
      // engine 0.30.0 (701.34, 614.1a): "If you would proliferate, proliferate twice instead" (Tekuthal)
      if (p.kind !== "proliferate" || p.count <= 0 || !playerIs(ctx, p.seat, w.player)) return null;
      return { player: [{ p: p.seat }], amount: p.count };
    }
    case "createTokens": {
      if (p.kind !== "tokens" || !playerIs(ctx, p.controller, w.controller)) return null;
      // engine 0.16.0: token: { type, subtype } limits it to those tokens ("if you would create one or more Treasure tokens")
      const n = tokenGroups(p).filter((g) => tokenFits(g.def, w.token)).reduce((t, g) => t + g.count, 0);
      if (!n) return null;
      return { player: [{ p: p.controller }], amount: n };
    }
    default:
      return null;
  }
}

/** engine 0.16.0: every group of tokens a token event makes (the token itself, then any a replacement added). */
export function tokenGroups(p: Extract<ProposedEvent, { kind: "tokens" }>): { def: CardDef; count: number }[] {
  return [{ def: p.def, count: p.count }, ...(p.extra ?? [])];
}

/** The values the pattern's `as:` asks for, under the names it gives them. */
function bindings(w: JsonObject, hit: Record<string, Val>): Record<string, Val> {
  const out: Record<string, Val> = {};
  for (const [field, name] of Object.entries((w.as ?? {}) as Record<string, string>)) if (hit[field] !== undefined) out[name] = hit[field];
  return out;
}

const rankOf = (w: Json, self: boolean) => (self ? 0 : JSON.stringify(w ?? null).includes('"copyOf"') ? 2 : 4);

/** A look-ahead state with `o` on the battlefield, so layer effects from other permanents reach it (614.12). */
function onBattlefield(s: GameState, o: GameObject): GameState {
  const t = setObj(s, o);
  return t.zones.battlefield.includes(o.id) ? t : { ...t, zones: { ...t.zones, battlefield: [...t.zones.battlefield, o.id] } };
}

/** An object as it would be on the battlefield (614.12: its own "as this enters" abilities apply as it moves). */
function asEntering(o: GameObject, p: Extract<ProposedEvent, { kind: "move" }>): GameObject {
  const faceDown = !p.opts.faceDown ? null : p.opts.faceDown === true ? "other" : p.opts.faceDown; // 708.3 (engine 0.23.0)
  return { ...o, zone: "battlefield", status: { ...freshStatus(p.opts.upFace ?? 0), faceDown }, controller: p.opts.controller ?? o.controller };
}

/**
 * 702.52a: "Dredge N" means "As long as you have at least N cards in your library, if you would draw a card,
 * you may mill N cards instead. If you do, return this card from your graveyard to your hand." (702.52b)
 */
function dredgeReplacement(n: number): Ability {
  return {
    kind: "replacement",
    zone: "graveyard",
    replaces: { event: "draw", player: "you" },
    if: { compare: [{ librarySize: "you" }, ">=", n] },
    optional: true,
    with: { instead: [{ mill: n }, { move: { object: "self", to: "hand" } }] },
  };
}

/**
 * 702.89a: umbra armor: "If enchanted creature would be destroyed, instead remove all damage from it and
 * destroy this Aura." Not regeneration, so "can't be regenerated" doesn't stop it.
 */
const UMBRA_ARMOR: Ability = {
  kind: "replacement",
  replaces: { event: "destroy", object: { is: { attachedTo: "self" } } },
  with: { instead: [{ removeDamage: { object: { attachedTo: "self" } } }, { destroy: "self" }] },
};

/** Keywords that are replacement effects (engine 0.18.0), written as the replacement ability they stand for. */
function keywordReplacement(a: Ability): Ability | null {
  if (a.kind !== "keyword") return null;
  if (a.keyword === "dredge") return dredgeReplacement(Number(a.amount));
  if (a.keyword === "umbraArmor") return UMBRA_ARMOR;
  // 702.43a (engine 0.21.0): modular N: "This permanent enters with N +1/+1 counters on it"
  if (a.keyword === "modular") return { kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: { enterWithCounters: { kind: "+1/+1", amount: a.amount as Json } } };
  if (a.keyword === "riot") return RIOT;
  // 702.82a (engine 0.35.0): devour N: "As this object enters, you may sacrifice any number of creatures. This permanent
  // enters with N +1/+1 counters on it for each creature sacrificed this way." (`select` narrows: "Devour artifact")
  if (a.keyword === "devour")
    return {
      kind: "replacement",
      self: true,
      replaces: { event: "enters", object: "self" },
      with: [
        { sacrifice: { select: { type: "creature", ...((a.select as JsonObject | undefined) ?? {}) }, count: { min: 0 }, as: "__devoured" } },
        { enterWithCounters: { kind: "+1/+1", amount: { times: [a.amount as Json, { count: "$__devoured" }] } } },
      ],
    } as unknown as Ability;
  // 702.44a (engine 0.35.0): sunburst: "This permanent enters with a +1/+1 counter on it for each color of mana spent to
  // cast it if it's a creature, or a charge counter for each if it isn't" (`kind` is filled in from the face, below)
  if (a.keyword === "sunburst") return { kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: { enterWithCounters: { kind: a.counter === "charge" ? "charge" : "+1/+1", amount: { manaSpent: { of: "self", colors: true } } } } } as unknown as Ability;
  // 702.176a (engine 0.25.0): impending N: "If you chose to pay this permanent's impending cost, it enters with N time counters on it"
  if (a.keyword === "impending") return { kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, if: { castWith: "impending" }, with: { enterWithCounters: { kind: "time", amount: a.amount as Json } } };
  return null;
}

/**
 * 702.136a (engine 0.21.0): riot: "You may have this permanent enter with an additional +1/+1 counter on it. If you
 * don't, it gains haste." Each instance works separately (702.136b). The haste lasts as long as the permanent does.
 */
const RIOT: Ability = {
  kind: "replacement",
  self: true,
  replaces: { event: "enters", object: "self" },
  with: [
    { may: { prompt: "Riot: enter with an additional +1/+1 counter? (No: it gains haste)", do: [{ enterWithCounters: { kind: "+1/+1", amount: 1 } }], as: "__riotCounter" } },
    { if: { not: "$__riotCounter" }, then: [{ continuous: { layer: "6", affects: "self", do: { gainAbility: [{ keyword: "haste" }] } } }] },
  ],
};

/** Does this card give other objects a keyword that is a replacement effect (riot), so entering objects must be read with layers? */
const grantsReplacement = new WeakMap<CardDef, boolean>();
function grantsReplacementKeyword(def: CardDef): boolean {
  let v = grantsReplacement.get(def);
  if (v === undefined) {
    v = /"keyword":"(riot|modular|dredge|umbraArmor|devour|sunburst)"/.test(JSON.stringify(def.script ?? {}).replace(/\s/g, ""));
    grantsReplacement.set(def, v);
  }
  return v;
}

/** engine 0.28.0: a script that gives permanents a replacement ability (Caduceus: "Prevent all damage that would be dealt to this creature"). */
const grantsAbility = new WeakMap<CardDef, boolean>();
function grantsReplacementAbility(def: CardDef): boolean {
  let v = grantsAbility.get(def);
  if (v === undefined) {
    v = /"gainAbility":[^]*"kind":"replacement"/.test(JSON.stringify(def.script ?? {}));
    grantsAbility.set(def, v);
  }
  return v;
}

/** engine 0.33.0: the state before the batch of simultaneous events being applied now (innermost last). */
const simultaneous: GameState[] = [];

/** Runs `f` as one batch of simultaneous events starting from `s0` (see candidates). */
export function simultaneously<T>(s0: GameState, f: () => T): T {
  simultaneous.push(s0);
  try {
    return f();
  } finally {
    simultaneous.pop();
  }
}

function candidates(s: GameState, p: ProposedEvent): Candidate[] {
  const out: Candidate[] = [];
  const subject = subjectOf(p);
  const entering = p.kind === "move" && p.to === "battlefield" && !p.created;

  // engine 0.21.0: a keyword granted to the entering object (Rhythm of the Wild's riot) counts as it enters (614.12)
  const granted = entering && s.zones.battlefield.some((id) => grantsReplacementKeyword(obj(s, id).def));
  // engine 0.28.0 (613.1f): a replacement ability granted by a layer 6 effect works like a printed one
  let grantedAbility: boolean | undefined;
  const anyGranted = () => (grantedAbility ??= s.zones.battlefield.some((id) => grantsReplacementAbility(obj(s, id).def)));
  const consider = (o: GameObject, zone: ZoneName, asItEnters: boolean, cs: GameState = s) => {
    if (!mayReplace(o.def) && !(asItEnters && granted) && !((asItEnters || zone === "battlefield") && anyGranted())) return;
    // On the battlefield, the abilities it has after layers (Humility can take a replacement away); elsewhere, printed.
    // As it enters (614.12), the abilities it will have there, after other permanents' effects (Blood Moon, Humility).
    const list = asItEnters
      ? chars(onBattlefield(s, o), o.id).abilities
      : zone === "battlefield" && maybeObj(cs, o.id)
        ? chars(cs, o.id).abilities
        : printedAbilities(o);
    for (const inst of list) {
      const { ability: printed, face, index } = inst;
      const granted = "printed" in inst && inst.printed === false;
      // 702.44a (engine 0.35.0): a sunburst permanent that isn't a creature gets charge counters
      const sun = printed.kind === "keyword" && printed.keyword === "sunburst" && !chars(onBattlefield(s, o), o.id).types.includes("Creature") ? ({ ...printed, counter: "charge" } as Ability) : printed;
      const a = keywordReplacement(sun) ?? sun;
      if (a.kind !== "replacement") continue;
      const w = a.replaces as JsonObject;
      const selfPattern = w.object === "self";
      if (asItEnters) {
        if (!selfPattern || (w.event !== "enters" && !(w.event === "zoneChange" && w.to === "battlefield"))) continue;
      } else {
        const az = (a.zone as ZoneName | undefined) ?? "battlefield";
        // An object on its way to the battlefield is checked as it will be there (below), not as it is now.
        if (entering && o.id === subject && o.zone !== "battlefield") continue;
        if (zone !== az && !(selfPattern && o.id === subject)) continue;
      }
      const controller = zone === "battlefield" || zone === "stack" ? (asItEnters ? o.controller : chars(cs, o.id).controller) : o.owner;
      // engine 0.25.0: a spell entering from the stack reads how it was cast ("if its impending cost was paid", 702.176a)
      const ctx: EvalCtx = { controller, self: o.id, vars: {}, x: 0, castWith: asItEnters && maybeObj(s, o.id)?.zone === "stack" ? castWords(o.castInfo, !!o.isCopy) : [], moved: {} };
      const hit = matchEvent(s, ctx, w, p);
      if (!hit) continue;
      const vars = bindings(w, hit);
      if (a.if !== undefined && !test(s, { ...ctx, vars }, a.if)) continue;
      out.push({
        key: granted ? `p${o.cardId}:${(inst as unknown as { key: string }).key}` : `p${o.cardId}:${face}:${index}`,
        name: o.def.faces[face]?.name ?? o.def.faces[0].name,
        source: o.id,
        controller,
        vars,
        moved: {},
        with: a.with,
        rank: rankOf(a.with, a.self === true),
        same: granted ? `${JSON.stringify(printed)}:${(inst as unknown as { key: string }).key}` : `${o.def.oracleId}:${face}:${index}`,
        // engine 0.18.0: "you may" replacements (dredge, 702.52a): the effect's controller chooses as it would apply
        ...(a.optional === true ? { optional: controller } : {}),
      });
    }
  };

  for (const id of s.zones.battlefield) consider(obj(s, id), "battlefield", false);
  // engine 0.33.0 (614.12-style look-back, Kalitas and Liesa rulings): in a batch of simultaneous events (destroy all,
  // state-based deaths, sacrifices), a permanent that already left in the same batch still replaces the others
  const look = simultaneous[simultaneous.length - 1];
  if (look && look !== s) for (const id of look.zones.battlefield) if (!maybeObj(s, id) && maybeObj(look, id)) consider(obj(look, id), "battlefield", false, look);
  const z = s.zones;
  const other: [ZoneName, ObjectId[]][] = [
    ["stack", z.stack],
    ["command", z.command],
    ["exile", z.exile],
    ...s.seatOrder.flatMap((seat): [ZoneName, ObjectId[]][] => [
      ["graveyard", z.graveyard[seat] ?? []],
      ["hand", z.hand[seat] ?? []],
      ["library", z.library[seat] ?? []],
    ]),
  ];
  for (const [zone, ids] of other) for (const id of ids) consider(obj(s, id), zone, false);
  if (entering) consider(asEntering(obj(s, subject!), p), "battlefield", true);

  for (const r of s.replacements) {
    // 701.19c: "can't be regenerated" means regeneration shields don't apply to this destruction.
    if (p.kind === "destroy" && p.noRegenerate && JSON.stringify(r.with).includes("\"__regenerated\"")) continue;
    const ctx: EvalCtx = { controller: r.controller, self: r.source, vars: r.vars, x: 0, castWith: [], moved: r.moved };
    const hit = matchEvent(s, ctx, r.replaces as Record<string, any>, p);
    if (!hit) continue;
    out.push({
      key: `r${r.id}`,
      name: r.name,
      source: r.source,
      controller: r.controller,
      vars: { ...r.vars, ...bindings(r.replaces, hit) },
      moved: r.moved,
      with: r.with,
      rank: rankOf(r.with, false),
      same: `r${JSON.stringify([r.replaces, r.with, r.uses ?? null, r.shield ?? null])}`,
      instance: r,
    });
  }

  // 903.9b: a commander that would go to its owner's hand or library may go to the command zone instead.
  if (p.kind === "move" && (p.to === "hand" || p.to === "library")) {
    const o = obj(s, p.object);
    if (o.isCommander) {
      out.push({ key: "903.9b", name: `${o.def.faces[0].name} to the command zone (903.9b)`, source: null, controller: o.owner, vars: {}, moved: {}, with: null, rank: 4, same: "903.9b", optional: o.owner, builtin: "commander" });
    }
  }
  return out;
}

// ---------------------------------------------------------------- applying them

/** Effects applied to the event being changed right now, so the events that replace it skip them (614.5). */
let applying: Set<string>[] = [];

/**
 * 614-616: applies replacement and prevention effects to an event about to happen. Returns the event as it
 * will happen, or null when it was replaced by nothing.
 */
export function replaceEvent(s0: GameState, ev: GameEvent[], p0: ProposedEvent): [GameState, ProposedEvent | null] {
  let s = s0;
  let p: ProposedEvent | null = p0;
  const applied = new Set<string>(applying.length ? applying[applying.length - 1] : []);
  for (let guard = 0; guard < 100 && p; guard++) {
    const now: ProposedEvent = p;
    const found = candidates(s, now).filter((c) => !applied.has(c.key));
    if (!found.length) break;
    const rank = Math.min(...found.map((c) => c.rank));
    const pool = found.filter((c) => c.rank === rank);
    let c = pool[0];
    // engine 0.21.0: "enters tapped" and "enters with counters" give the same result in either order (modular on a
    // land that enters tapped), so no one is asked
    if (pool.length > 1 && new Set(pool.map((x) => x.same)).size > 1 && !pool.every((x) => commutes(x.with))) {
      const seat = affected(s, now);
      const choice = takeAnswer(
        {
          seat,
          kind: "orderReplacements",
          prompt: `Choose which effect applies first (616.1): ${pool.map((x) => x.name).join(", ")}`,
          options: [],
          replacements: pool.map((x) => ({ name: x.name, source: x.source })),
          default: { replacement: 0 },
          hiddenFromOthers: false,
        },
        (ch) => ("replacement" in ch && Number.isInteger(ch.replacement) && ch.replacement >= 0 && ch.replacement < pool.length ? null : `choose one of the ${pool.length} effects (0 to ${pool.length - 1})`),
      );
      c = pool[(choice as { replacement: number }).replacement];
    }
    applied.add(c.key);
    const always = c.builtin === "commander" && s.seats[c.optional ?? -1]?.commanderAlways;
    if (c.optional !== undefined && !always) {
      const commander = c.builtin === "commander";
      const yes = takeAnswer(
        {
          seat: c.optional,
          kind: commander ? "commanderToCommandZone" : "yesNo",
          ...(commander ? {} : { purpose: "may" as const }),
          prompt: commander ? `Put ${c.name.replace(/ to the command zone.*/, "")} into the command zone instead? (903.9b)` : `Apply ${c.name}?`,
          options: [],
          ...(commander && subjectOf(now) !== null ? { source: subjectOf(now)!, candidates: [subjectOf(now)!] } : {}),
          default: { yes: true },
          hiddenFromOthers: false,
        },
        (ch) => ("yes" in ch ? null : "answer yes or no"),
      ) as { yes: boolean; always?: boolean };
      if (!yes.yes) continue;
      // "Always": this player stops being asked, from now on (903.9a too)
      if (commander && yes.always) {
        s = setSeat(s, c.optional, { commanderAlways: true });
        ev.push({ type: "preferenceSet", seat: c.optional, commanderAlways: true });
      }
    }
    ev.push({ type: "replaced", event: now.kind, by: c.name, source: c.source });
    if (c.builtin === "commander" && now.kind === "move") {
      p = { ...now, to: "command", opts: { ...now.opts, bottom: false } };
      continue;
    }
    applying = [...applying, applied];
    try {
      [s, p] = runWith(s, ev, c, now);
    } finally {
      applying = applying.slice(0, -1);
    }
  }
  return [s, p];
}

/** A replacement that only makes an object enter tapped or with counters commutes with any other such one. */
function commutes(w: Json): boolean {
  return !!w && typeof w === "object" && !Array.isArray(w) && Object.keys(w).every((k) => k === "enterTapped" || k === "enterWithCounters");
}

/** The steps of a replacement's `with`: a list, or an object of modifiers ({ enterTapped: true }). */
function withSteps(w: Json): Step[] {
  if (Array.isArray(w)) return w as Step[];
  if (w && typeof w === "object") return Object.entries(w).map(([k, v]) => ({ [k]: v }));
  return [];
}

/** Runs one effect's steps against the event. Questions go to the tape; nothing waits. */
function runWith(s0: GameState, ev: GameEvent[], c: Candidate, p: ProposedEvent): [GameState, ProposedEvent | null] {
  const outer = s0.resolving;
  const self = c.source ?? -1;
  // 107.3m: a permanent spell's X (and how it was cast) still counts for its own "enters with" replacement.
  const moving = p.kind === "move" ? maybeObj(s0, p.object) : undefined;
  const info = moving?.zone === "stack" && moving.id === self ? moving.castInfo : undefined;
  const r0: Resolution = {
    object: self,
    controller: c.controller,
    self,
    todo: withSteps(c.with).map((step): Task => ({ step })),
    vars: c.vars,
    castWith: castWords(info, !!moving?.isCopy),
    x: info?.x ?? 0,
    divide: {},
    moved: { ...c.moved },
    waiting: null,
    replacing: { event: p, ...(c.instance?.shield !== undefined ? { shield: c.instance.shield } : {}), prevented: 0 },
  };
  let s: GameState = { ...s0, resolving: r0 };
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
    if (typeof out === "string") throw new Error(`replacement step refused: ${out}`);
    if (out.ask) {
      const answer = takeAnswer(out.ask.decision, () => null);
      const again = execute(s, local, task.step, answer, out.ask.data);
      if (typeof again === "string") throw new BadAnswer(again);
      out = again;
    }
    ev.push(...local);
    // the steps ended the game (Laboratory Maniac's "you win the game instead")
    if (out.s.over || !out.s.resolving) return [{ ...out.s, resolving: out.s.over ? null : outer }, null];
    let next = out.s.resolving;
    const moved = { ...next.moved };
    for (const e of local) if (e.type === "zoneChange") moved[e.oldId] = e.newId;
    next = { ...next, moved };
    if (out.bind) next = { ...next, vars: { ...next.vars, ...out.bind } };
    if (out.push?.length) next = { ...next, todo: [...out.push.map((st): Task => ({ step: st })), ...next.todo] };
    s = { ...out.s, resolving: next };
  }
  const rep = s.resolving!.replacing!;
  s = { ...s, resolving: outer };
  // A shield from a resolving spell or ability is used up (614.8, 615.7, 615.8).
  const inst = c.instance;
  if (inst) {
    const uses = inst.uses === undefined ? undefined : inst.uses - 1;
    const shield = rep.shield;
    const gone = uses === 0 || shield === 0;
    s = { ...s, replacements: gone ? s.replacements.filter((x) => x.id !== inst.id) : s.replacements.map((x) => (x.id === inst.id ? { ...x, ...(uses !== undefined ? { uses } : {}), ...(shield !== undefined ? { shield } : {}) } : x)) };
  }
  return [s, rep.event];
}

// ---------------------------------------------------------------- the events

/**
 * Moves an object to another zone, after replacement effects (614). Returns the new object's id, or the
 * old id if the move was replaced by nothing. Moves to the stack (casting) aren't replaced.
 */
export function moveObject(s0: GameState, ev: GameEvent[], id: ObjectId, to: ZoneName, opts: MoveOptions = {}): [GameState, ObjectId] {
  if (to === "stack") return placeObject(s0, ev, id, to, opts);
  // 111.8 (engine 0.33.0): a token that has left the battlefield can't move to another zone or come back
  const tok = maybeObj(s0, id);
  if (tok?.isToken && tok.zone !== "battlefield" && tok.zone !== "stack") return [s0, id];
  const { counters: withCounters, ...rest } = opts;
  // 122.1h (engine 0.35.0): "If a permanent with a finality counter on it would be put into a graveyard from the
  // battlefield, exile it instead."
  const final = to === "graveyard" && tok?.zone === "battlefield" && (tok.counters.finality ?? 0) > 0 ? "exile" : to;
  const [s, p] = replaceEvent(s0, ev, { kind: "move", object: id, to: final, opts: rest, counters: { ...(withCounters ?? {}) } });
  if (!p || p.kind !== "move" || !maybeObj(s, id)) return [s, id];
  const entering = p.to === "battlefield";
  const { linkTo, ...placeOpts } = p.opts;
  const placed = placeObject(s, ev, id, p.to, entering ? { ...placeOpts, noLoyalty: true } : placeOpts);
  const nid = placed[1];
  let s1 = placed[0];
  // 607.2a (engine 0.22.0): "exile it instead" by an effect that remembers what it exiled (Valgavoth)
  const keeper = linkTo ? maybeObj(s1, linkTo.source) : undefined;
  if (linkTo && keeper && maybeObj(s1, nid)) s1 = setObj(s1, { ...keeper, linked: { ...(keeper.linked ?? {}), [linkTo.name]: [...(keeper.linked?.[linkTo.name] ?? []), nid] } });
  // engine 0.15.0: a card put into another zone "with a counter on it" (moveTo's counter: Dauthi Voidwalker's void counters)
  if (!entering) {
    for (const [kind, n] of Object.entries(p.counters)) if (n > 0 && maybeObj(s1, nid)) s1 = putCounters(s1, ev, { o: nid }, kind, n);
    return [s1, nid];
  }
  // 614.1c: effects it enters with ("as a copy of"), fixed to the new object.
  for (const e of p.opts.effects ?? []) s1 = addEffect(s1, ev, { ...e, objects: [nid] });
  // 310.9a, 310.12a (engine 0.32.0): as a battle enters, its controller chooses its protector
  if (maybeObj(s1, nid) && chars(s1, nid).types.includes("Battle")) s1 = chooseProtector(s1, ev, nid);
  // 723.3a (engine 0.35.0): "This creature enters prepared"
  if (maybeObj(s1, nid) && chars(s1, nid).keywords.some((k) => k.keyword === "entersPrepared")) s1 = becomePrepared(s1, ev, nid);
  return [enterWithCounters(s1, ev, nid, p.counters), nid];
}

/** Counters a permanent enters with (614.1c), and a planeswalker's loyalty (306.5b): each is a "put counters" event (122.6). */
function enterWithCounters(s0: GameState, ev: GameEvent[], id: ObjectId, counters: Record<string, number>): GameState {
  let s = s0;
  const all = { ...counters };
  const c = chars(s, id);
  if (c.types.includes("Planeswalker") && c.loyalty !== null) all.loyalty = (all.loyalty ?? 0) + c.loyalty;
  // 702.150a (engine 0.26.0): compleated: two fewer loyalty counters for each Phyrexian symbol its caster paid with life
  const paidLife = obj(s, id).castInfo?.phyrexianPaid ?? 0;
  if (paidLife && (all.loyalty ?? 0) > 0 && c.keywords.some((k) => k.keyword === "compleated")) all.loyalty = Math.max(0, all.loyalty - 2 * paidLife);
  // 310.4b (engine 0.32.0): a battle enters with defense counters equal to its printed defense (a replacement effect, 614.1c)
  if (c.types.includes("Battle")) {
    const d = printedFace(obj(s, id)).defense;
    const n = d === null ? 0 : parseInt(d, 10);
    if (Number.isFinite(n) && n > 0) all.defense = (all.defense ?? 0) + n;
  }
  // 715.3a (714.3a): as a Saga with chapter abilities enters, its controller puts a lore counter on it.
  if (sagaChapters(s, id).length) all.lore = (all.lore ?? 0) + 1;
  for (const [kind, n] of Object.entries(all)) s = putCounters(s, ev, { o: id }, kind, n);
  return s;
}

/**
 * 310.9a, 310.12a (engine 0.32.0): the players who may protect this battle: for a Siege, its controller's opponents
 * still in the game; for a battle with no battle type, only its controller.
 */
export function protectorChoices(s: GameState, id: ObjectId): Seat[] {
  const c = chars(s, id);
  if (c.subtypes.includes("Siege")) return s.seatOrder.filter((p) => p !== c.controller && !s.seats[p].lost);
  return s.seats[c.controller].lost ? [] : [c.controller];
}

/**
 * Its controller chooses a protector among the players allowed (asked only when there is more than one). With none,
 * it has no protector, and the state-based action 704.5x puts it into its owner's graveyard.
 */
export function chooseProtector(s: GameState, ev: GameEvent[], id: ObjectId): GameState {
  const choices = protectorChoices(s, id);
  const o = obj(s, id);
  const controller = chars(s, id).controller;
  let p: Seat | undefined = choices[0];
  if (choices.length > 1) {
    const answer = takeAnswer(
      { seat: controller, kind: "chooseOpponent", purpose: "protector", prompt: `Choose the player who protects ${chars(s, id).name} (310.9a)`, options: [], source: id, refs: choices.map((x) => ({ p: x })), default: { player: choices[0] }, hiddenFromOthers: false },
      (ch) => ("player" in ch && choices.includes(ch.player) ? null : `choose one of players ${choices.join(", ")} to protect it (310.12a: an opponent for a Siege)`),
    ) as { player: Seat };
    p = answer.player;
  }
  if (p === undefined) {
    const { protector: _gone, ...rest } = o;
    void _gone;
    return setObj(s, rest);
  }
  ev.push({ type: "protector", object: id, seat: p });
  return setObj(s, { ...o, protector: p });
}

/** 701.8: destroys a permanent (after replacement effects such as regeneration, 614.8). Returns its new id, or null. */
/**
 * 701.9 (engine 0.34.0): a player discards a card. 702.35a: a card with madness is discarded by exiling it instead,
 * and its own triggered ability (zone exile) then lets its owner cast it for its madness cost.
 */
export function discardObject(s: GameState, ev: GameEvent[], seat: Seat, id: ObjectId): [GameState, ObjectId] {
  const mad = chars(s, id).keywords.some((k) => k.keyword === "madness");
  const [s1, nid] = moveObject(s, ev, id, mad ? "exile" : "graveyard");
  ev.push({ type: "discard", seat, object: nid });
  return [s1, nid];
}

export function destroyObject(s0: GameState, ev: GameEvent[], id: ObjectId, noRegenerate = false): [GameState, ObjectId | null] {
  const [s, p] = replaceEvent(s0, ev, noRegenerate ? { kind: "destroy", object: id, noRegenerate } : { kind: "destroy", object: id });
  if (!p || !maybeObj(s, id) || obj(s, id).zone !== "battlefield") return [s, null];
  const shielded = spendShield(s, ev, id); // 122.1c (engine 0.34.0)
  if (shielded) return [shielded, null];
  return moveObject(s, ev, id, "graveyard");
}

/**
 * 701.21a: a permanent's controller sacrifices it: it moves to its owner's graveyard (replacement effects
 * can send it elsewhere, but it was still sacrificed). The `sacrificed` event follows the move, so
 * "whenever you sacrifice a Treasure" triggers look back at it as it last was (603.10a).
 */
export function sacrificeObject(s0: GameState, ev: GameEvent[], id: ObjectId): [GameState, ObjectId] {
  const o = maybeObj(s0, id);
  if (!o || o.zone !== "battlefield") return [s0, id];
  // engine 0.24.0 (701.21a): a permanent that can't be sacrificed stays (Alexios)
  if (cantBeSacrificed(s0, id)) return [s0, id];
  const seat = chars(s0, id).controller;
  const [s, newId] = moveObject(s0, ev, id, "graveyard");
  if (newId !== id || !maybeObj(s, id)) ev.push({ type: "sacrificed", seat, oldId: id, newId });
  return [s, newId];
}

/** 121.1: a player draws a card (after replacement effects, which apply even with an empty library, 614.11). */
/** 504.1 (engine 0.20.0): would this player's next draw be the first one they draw in their own draw step? */
export function isFirstDrawStepDraw(s: GameState, seat: Seat): boolean {
  return s.turn.step === "draw" && s.turn.activeSeat === seat && !s.turnMemory.drawStepDraws;
}

export function drawCard(s0: GameState, ev: GameEvent[], seat: Seat): GameState {
  // engine 0.20.0, 101.2: "Each opponent can't draw more than one card each turn" (Narset): maxDraws { players, count }.
  // A draw that can't happen doesn't, and there is nothing for a replacement effect to replace.
  const drawnSoFar = s0.turnMemory.cardsDrawn?.[seat] ?? 0;
  if (rulesInForce(s0).some((r) => typeof r.rule.maxDraws === "object" && r.rule.maxDraws !== null && ruleCovers((r.rule.maxDraws as JsonObject).players, r.controller, seat) && drawnSoFar >= Number((r.rule.maxDraws as JsonObject).count ?? 1))) return s0;
  const [s1, p] = replaceEvent(s0, ev, { kind: "draw", seat });
  if (!p || s1.seats[seat].lost) return s1;
  const lib = s1.zones.library[seat];
  if (lib.length === 0) return setSeat(s1, seat, { drewFromEmpty: true }); // 704.5b at the next check
  const top = lib[lib.length - 1];
  const card = obj(s1, top).cardId;
  const [s, newId] = moveObject(s1, ev, top, "hand");
  if (maybeObj(s, newId)?.zone !== "hand") return s;
  // 121.2: count the draw, so "your second card each turn" can be matched
  const drawn = s.turnMemory.cardsDrawn ?? {};
  const nth = (drawn[seat] ?? 0) + 1;
  // engine 0.20.0 (504.1): the first card the active player draws in their draw step
  const inDrawStep = s.turn.step === "draw" && s.turn.activeSeat === seat;
  const first = inDrawStep && !s.turnMemory.drawStepDraws;
  ev.push({ type: "draw", seat, card, object: newId, nth, ...(first ? { firstInDrawStep: true as const } : {}) });
  return { ...s, turnMemory: { ...s.turnMemory, cardsDrawn: { ...drawn, [seat]: nth }, ...(inDrawStep ? { drawStepDraws: (s.turnMemory.drawStepDraws ?? 0) + 1 } : {}) } };
}

/** 119.3: a player gains life (after replacement effects). */
export function gainLife(s0: GameState, ev: GameEvent[], seat: Seat, amount: number): GameState {
  if (amount <= 0 || s0.seats[seat]?.lost || lifeLocked(s0, seat, "gain")) return s0;
  const [s, p] = replaceEvent(s0, ev, { kind: "gainLife", seat, amount });
  if (!p || p.kind !== "gainLife" || p.amount <= 0 || s.seats[p.seat]?.lost) return s;
  ev.push({ type: "lifeGain", seat: p.seat, amount: p.amount });
  return setSeat(s, p.seat, { life: s.seats[p.seat].life + p.amount });
}

/**
 * 119.3, 120.3a (engine 0.22.0): how much life a player loses after replacement effects ("they lose twice that much
 * life instead"). The caller changes the life total, so damage can still apply its own rules (a life floor).
 */
export function lifeLossAfterReplacement(s0: GameState, ev: GameEvent[], seat: Seat, amount: number): [GameState, number] {
  if (amount <= 0) return [s0, 0];
  const [s, p] = replaceEvent(s0, ev, { kind: "loseLife", seat, amount });
  if (!p || p.kind !== "loseLife") return [s, 0];
  return [s, Math.max(0, p.amount)];
}

/** 701.17a, 614.1a (engine 0.27.0): how many cards a player mills after replacement effects. */
export function millAfterReplacement(s0: GameState, ev: GameEvent[], seat: Seat, amount: number): [GameState, number] {
  if (amount <= 0) return [s0, 0];
  const [s, p] = replaceEvent(s0, ev, { kind: "mill", seat, amount });
  if (!p || p.kind !== "mill") return [s, 0];
  return [s, Math.max(0, p.amount)];
}

/** 122.1: puts counters on a permanent or a player (after replacement effects, 614.16). */
/**
 * Puts counters on an object or a player. `by` is the player who puts them (engine 0.26.0: All Will Be One, Vorinclex):
 * the controller of the spell or ability that does it; without one, the object's controller (a permanent entering
 * with counters: the player it enters under) or the player getting them.
 */
export function putCounters(s0: GameState, ev: GameEvent[], on: Ref, kind: string, amount: number, by?: Seat): GameState {
  if (amount <= 0) return s0;
  // engine 0.15.0: a card in exile can have counters too (122.1; void counters, suspend's time counters)
  const counterZone = (z: string | undefined) => z === "battlefield" || z === "exile";
  if ("o" in on && !counterZone(maybeObj(s0, on.o)?.zone)) return s0;
  const putter = by ?? ("p" in on ? on.p : maybeObj(s0, on.o) ? chars(s0, on.o).controller : 0);
  const [s, p] = replaceEvent(s0, ev, { kind: "counters", on, counter: kind, amount, by: putter });
  if (!p || p.kind !== "counters" || p.amount <= 0) return s;
  const n = p.amount;
  if ("p" in on) {
    const seat = s.seats[on.p];
    const s1r = kind === "poison" ? setSeat(s, on.p, { poison: seat.poison + n }) : setSeat(s, on.p, { counters: { ...(seat.counters ?? {}), [kind]: (seat.counters?.[kind] ?? 0) + n } });
    // 729.1 (engine 0.35.0): rad counters bring their inherent trigger into the game
    const s1 = kind === "rad" ? ensureRadiation(s1r, on.p) : s1r;
    ev.push({ type: "counters", object: null, seat: on.p, kind, amount: n, by: p.by });
    return s1;
  }
  const o = maybeObj(s, on.o);
  if (!o || !counterZone(o.zone)) return s;
  ev.push({ type: "counters", object: o.id, kind, amount: n, total: (o.counters[kind] ?? 0) + n, by: p.by });
  return setObj(s, { ...o, counters: { ...o.counters, [kind]: (o.counters[kind] ?? 0) + n } });
}

/** 111.2, 701.7: creates tokens (after replacement effects on the creating, 614.16, then on each one entering, 616.1g). */
export function createTokens(s0: GameState, ev: GameEvent[], seat: Seat, def: CardDef, count: number, tapped: boolean, effects: NonNullable<MoveOptions["effects"]> = []): [GameState, ObjectId[]] {
  if (count <= 0) return [s0, []];
  const [s1, p] = replaceEvent(s0, ev, { kind: "tokens", controller: seat, count, tapped, name: def.faces[0].name, def });
  let s = s1;
  if (!p || p.kind !== "tokens") return [s, []];
  const out: ObjectId[] = [];
  // engine 0.16.0: a replacement may have swapped the token (Divine Visitation) or added others (Chatterfang)
  const groups = [{ def: p.def, count: p.count, same: p.def === def }, ...(p.extra ?? []).map((g) => ({ ...g, same: false }))];
  for (const g of groups) {
    for (let i = 0; i < g.count; i++) {
      let id: ObjectId;
      [s, id] = createObject(s, ev, g.def, p.controller, { tapped: p.tapped, token: true });
      if (g.same) for (const e of effects) s = addEffect(s, ev, { ...e, objects: [id] }); // a token that's a copy (707.2) is one from the start
      let e: ProposedEvent | null;
      [s, e] = replaceEvent(s, ev, { kind: "move", object: id, to: "battlefield", opts: { tapped: p.tapped }, counters: {}, created: true });
      if (e?.kind === "move" && maybeObj(s, id)) {
        const o = obj(s, id);
        if (!!e.opts.tapped !== o.status.tapped) s = setObj(s, { ...o, status: { ...o.status, tapped: !!e.opts.tapped } });
        if (e.opts.chosen) s = setObj(s, { ...obj(s, id), chosen: e.opts.chosen });
        s = enterWithCounters(s, ev, id, e.counters);
      }
      out.push(id);
    }
  }
  return [s, out];
}

// ---------------------------------------------------------------- shields from spells and abilities (614.3)

/** Adds a replacement effect made by a resolving spell or ability. */
export function addShield(s: GameState, ev: GameEvent[], r: Omit<ReplacementInstance, "id">): GameState {
  ev.push({ type: "replacementCreated", seat: r.controller, source: r.source });
  return { ...s, nextTimestamp: s.nextTimestamp + 1, replacements: [...s.replacements, { ...r, id: s.nextTimestamp }] };
}

/** 514.2: "this turn" effects end in the cleanup step. */
export function endTurnShields(s: GameState): GameState {
  return s.replacements.some((r) => r.until === "endOfTurn") ? { ...s, replacements: s.replacements.filter((r) => r.until !== "endOfTurn") } : s;
}

/** "Until your next turn" effects end as that player's turn begins (611.2b). */
export function nextTurnShields(s: GameState, seat: Seat): GameState {
  const ends = (r: ReplacementInstance) => r.until === "yourNextTurn" && r.controller === seat;
  return s.replacements.some(ends) ? { ...s, replacements: s.replacements.filter((r) => !ends(r)) } : s;
}
