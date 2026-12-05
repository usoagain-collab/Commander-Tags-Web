// Manual cards (engine-design.md section 8, PR 5).
//
// A card with no script still has its printed facts: it can be cast, paid for, put on the stack, countered.
// What its words do is done by hand. When an unscripted spell with rules text resolves (or an ability a
// player put on the stack by hand), its controller gets a `manualResolve` decision: they make the changes
// with the tools below, then answer `{ done: true }`.
//
// Each tool is a `manual` action. It's allowed at solo, private and Loose tables (never strict), for the
// seat that is deciding: at priority, while resolving a manual card, or (mana and tapping only) while paying
// for a spell. At priority, state-based actions and triggers run after it and the seat gets priority again;
// while resolving, they wait until the card is done (state-based actions aren't checked mid-resolution).
//
// Do manual changes fire triggers and replacement effects? Yes (David, Nov 27, 2026): a creature moved from
// the battlefield to a graveyard by hand dies, so Blood Artist sees it, and Rest in Peace exiles it instead.
// The "Don't apply card effects" box (`suppressTriggers`) turns both off for that change. State-based
// actions run either way.

import { face } from "./cards";
import { chars } from "./chars";
import { addEffect } from "./effects";
import { MANA_TYPES } from "./mana";
import { pmapSet } from "./pmap";
import { createTokens, drawCard, gainLife, moveObject, putCounters } from "./replace";
import { shuffled } from "./rng";
import { ceaseToExist, createObject, freshStatus, maybeObj, nextDecisionId, obj, placeObject, setObj, setSeat, setTapped } from "./state";
import { ignoreForTriggers } from "./triggers";
import { canRefer } from "./views";
import type { CardDef, Decision, GameEvent, GameObject, GameState, ManualEdit, ObjectId, Seat, ZoneName } from "./types";

const ZONES: ZoneName[] = ["library", "hand", "graveyard", "battlefield", "exile", "command"];
const MAX_COUNT = 99;

/**
 * Does this stack object resolve by hand? An ability put there by hand, or a card with no script and rules
 * text (a spell: instead of its effect; a permanent: right after it enters, for its "enters" words).
 */
export function resolvesByHand(o: GameObject): boolean {
  if (o.ability) return !!o.ability.manual;
  if (o.def.script !== null) return false;
  if (o.status.faceDown) return false; // 708.2a: a face-down spell or permanent has no text
  return (o.def.faces[o.castInfo?.face ?? o.status.upFace]?.oracleText ?? "").trim() !== "";
}

/** Starts resolving a manual card: its controller makes the changes, then says done. */
export function beginManualResolve(s0: GameState, ev: GameEvent[], top: ObjectId): GameState {
  const o = obj(s0, top);
  const controller = chars(s0, top).controller;
  const [s, id] = nextDecisionId(s0);
  // The ability's source may have left since (it still resolves, 113.7a); its card's name is the ability's text's.
  const name = o.ability ? `the ability of ${maybeObj(s0, o.ability.source) ? chars(s0, o.ability.source).name : o.def.faces[o.ability.face]?.name ?? "a card"}` : chars(s0, top).name;
  const prompt = o.zone === "battlefield" ? `${name} entered: do what its words say as it enters, then press Done` : `Resolve ${name} by hand: make its changes, then press Done`;
  ev.push({ type: "manualResolve", object: top, seat: controller });
  const decision: Decision = {
    id,
    seat: controller,
    kind: "manualResolve",
    prompt,
    source: top,
    options: [],
    default: { done: true },
    hiddenFromOthers: false,
  };
  return { ...s, manualResolving: { object: top, controller }, pendingDecision: decision };
}

/** Why this seat can't make a manual change now, or null. */
export function manualRefusal(s: GameState, seat: Seat, edit: ManualEdit): string | null {
  if (s.table.mode === "strict") return "this table plays 100% by the rules: no changes by hand";
  const d = s.pendingDecision;
  if (!d || d.seat !== seat) return "only the player who is deciding can make changes by hand";
  const paying = !!s.casting && d.kind === "payCost";
  if (d.kind !== "priority" && d.kind !== "manualResolve" && !paying) return "changes by hand are made while you have priority or while resolving a card by hand";
  if (paying && edit.op !== "mana" && edit.op !== "tap") return "while paying for a spell, only mana and tapping can be changed by hand";
  if (edit.op === "ability" && d.kind !== "priority") return "put an ability on the stack while you have priority";
  return editRefusal(s, seat, edit);
}

const count = (n: number | undefined) => (n === undefined ? 1 : n);

function editRefusal(s: GameState, seat: Seat, e: ManualEdit): string | null {
  const see = (id: unknown) => typeof id === "number" && canRefer(s, seat, id);
  const nobody = "no card you can see has that id";
  const isSeat = (x: unknown) => typeof x === "number" && !!s.seats[x] && !s.seats[x].lost;
  // The spell being cast, or one resolving by its script. A manual card resolving by hand may move itself (Finale exiles itself).
  const busy = (id: ObjectId) => s.casting?.object === id || s.resolving?.object === id;
  switch (e.op) {
    case "move": {
      if (!see(e.object)) return nobody;
      if (!ZONES.includes(e.to)) return "move it to the library, hand, graveyard, battlefield, exile or command zone";
      const o = obj(s, e.object);
      if (o.ability) return "an ability isn't a card: remove it instead";
      if (o.zone === "stack" && busy(e.object)) return "that spell is being cast or resolved";
      if (e.controller !== undefined && !isSeat(e.controller)) return "no such player";
      return null;
    }
    case "draw":
    case "mill":
      if (!Number.isInteger(count(e.count)) || count(e.count) < 1 || count(e.count) > MAX_COUNT) return `a count from 1 to ${MAX_COUNT}`;
      if (e.op === "mill" && e.seat !== undefined && !isSeat(e.seat)) return "no such player";
      return null;
    case "shuffle":
    case "search":
      return e.seat !== undefined && !isSeat(e.seat) ? "no such player" : null;
    case "reveal": {
      if (!see(e.object)) return nobody;
      const o = obj(s, e.object);
      if (o.owner !== seat || (o.zone !== "hand" && o.zone !== "library")) return "reveal a card from your own hand or library";
      return null;
    }
    case "tap":
      if (!see(e.object) || obj(s, e.object).zone !== "battlefield") return "tap or untap a permanent";
      return typeof e.tapped === "boolean" ? null : "tapped is true or false";
    case "counters": {
      if (typeof e.counter !== "string" || !e.counter.trim() || e.counter.length > 40) return "name the kind of counter";
      if (!Number.isInteger(e.amount) || e.amount === 0 || Math.abs(e.amount) > MAX_COUNT) return `an amount from 1 to ${MAX_COUNT}, or minus that`;
      if (!e.on || typeof e.on !== "object") return "counters go on a permanent or a player";
      if ("p" in e.on) return isSeat(e.on.p) ? null : "no such player";
      if (!see(e.on.o) || obj(s, e.on.o).zone !== "battlefield") return "counters go on a permanent or a player";
      return null;
    }
    case "life":
      if (!isSeat(e.seat)) return "no such player";
      return Number.isInteger(e.amount) && e.amount !== 0 && Math.abs(e.amount) <= 9999 ? null : "a whole number of life, not 0";
    case "mana":
      if (!MANA_TYPES.includes(e.mana)) return "mana is W, U, B, R, G or C";
      return Number.isInteger(e.amount) && e.amount !== 0 && Math.abs(e.amount) <= MAX_COUNT ? null : `an amount from 1 to ${MAX_COUNT}, or minus that`;
    case "token":
      if (typeof e.name !== "string" || !e.name.trim() || e.name.length > 60) return "name the token";
      if (typeof e.typeLine !== "string" || !e.typeLine.trim() || e.typeLine.length > 80) return "give the token a type line";
      return Number.isInteger(count(e.count)) && count(e.count) >= 1 && count(e.count) <= MAX_COUNT ? null : `a count from 1 to ${MAX_COUNT}`;
    case "attach":
      if (!see(e.object) || obj(s, e.object).zone !== "battlefield") return "attach a permanent";
      if (e.to !== null && (!see(e.to) || obj(s, e.to).zone !== "battlefield" || e.to === e.object)) return "attach it to another permanent, or to nothing";
      return null;
    case "control":
      if (!see(e.object) || obj(s, e.object).zone !== "battlefield") return "control changes for permanents";
      return isSeat(e.to) ? null : "no such player";
    case "pt":
      if (!see(e.object) || obj(s, e.object).zone !== "battlefield") return "power and toughness change for permanents";
      if (![e.power, e.toughness].every((n) => Number.isInteger(n) && Math.abs(n) <= 999)) return "power and toughness are whole numbers";
      return e.mode === "set" || e.mode === "add" ? null : "mode is set or add";
    case "faceUp": {
      if (!see(e.object)) return nobody;
      const o = obj(s, e.object);
      if (!o.status.faceDown) return "that card is face up";
      return (o.zone === "battlefield" ? chars(s, o.id).controller : o.owner) === seat ? null : "only its controller can turn it face up";
    }
    case "transform": {
      if (!see(e.object) || obj(s, e.object).zone !== "battlefield") return "transform a permanent";
      return obj(s, e.object).def.faces.length >= 2 ? null : "that card has one face";
    }
    case "ability": {
      if (!see(e.object)) return nobody;
      const o = obj(s, e.object);
      if (o.ability) return "an ability's ability? Pick the card it came from";
      if (o.def.script !== null) return "that card plays by its script; use its abilities";
      const mine = o.zone === "battlefield" || o.zone === "stack" ? chars(s, o.id).controller === seat : o.owner === seat;
      if (!mine) return "put abilities of your own cards on the stack";
      return e.text === undefined || (typeof e.text === "string" && e.text.length <= 200) ? null : "keep the ability's words to 200 characters";
    }
    case "remove": {
      if (!see(e.object)) return nobody;
      const o = obj(s, e.object);
      if (busy(e.object)) return "that is being cast or resolved";
      return o.ability || o.isToken || o.isCopy ? null : "only abilities, tokens and copies can be removed from the game";
    }
    default:
      return "not a tool there is";
  }
}

/**
 * Makes a manual change (already checked). With `effects` false, nothing it does triggers or is replaced.
 * Returns the state; the caller runs state-based actions as fits the decision being answered.
 */
export function applyManual(s0: GameState, ev0: GameEvent[], seat: Seat, e: ManualEdit, effects: boolean): GameState {
  const ev: GameEvent[] = effects ? ev0 : [];
  const object = "object" in e ? e.object : undefined;
  ev.push({ type: "manual", seat, op: e.op, ...(object !== undefined && maybeObj(s0, object) ? { object } : {}), effects });
  const s = run(s0, ev, seat, e, effects);
  if (!effects) {
    ignoreForTriggers(ev);
    ev0.push(...ev);
  }
  return s;
}

function run(s0: GameState, ev: GameEvent[], seat: Seat, e: ManualEdit, effects: boolean): GameState {
  let s = s0;
  switch (e.op) {
    case "move": {
      const o = obj(s, e.object);
      const opts = { controller: e.controller ?? seat, bottom: !!e.bottom, tapped: !!e.tapped, faceDown: !!e.faceDown };
      if (o.zone === e.to && e.to !== "library") return s; // nothing to move (a library move puts it on top or bottom)
      return (effects ? moveObject : placeObject)(s, ev, e.object, e.to, opts)[0];
    }
    case "draw":
      for (let i = 0; i < count(e.count); i++) {
        if (effects) s = drawCard(s, ev, seat);
        else s = rawDraw(s, ev, seat);
      }
      return s;
    case "mill": {
      const who = e.seat ?? seat;
      for (let i = 0; i < count(e.count); i++) {
        const lib = s.zones.library[who];
        if (!lib.length) break;
        [s] = (effects ? moveObject : placeObject)(s, ev, lib[lib.length - 1], "graveyard");
      }
      return s;
    }
    case "shuffle": {
      const who = e.seat ?? seat;
      const [order, rng] = shuffled(s.zones.library[who], s.rng);
      ev.push({ type: "shuffle", seat: who });
      return { ...s, rng, zones: { ...s.zones, library: { ...s.zones.library, [who]: order } } };
    }
    case "search": {
      const who = e.seat ?? seat;
      ev.push({ type: "look", seat, objects: s.zones.library[who].slice() });
      ev.push({ type: "searched", seat, library: who, found: 0 });
      return s;
    }
    case "reveal":
      ev.push({ type: "reveal", seat, objects: [e.object] });
      return s;
    case "tap":
      return setTapped(s, ev, e.object, e.tapped);
    case "counters": {
      if (e.amount > 0) {
        if (effects) return putCounters(s, ev, e.on, e.counter, e.amount);
        return rawCounters(s, ev, e.on, e.counter, e.amount);
      }
      return rawCounters(s, ev, e.on, e.counter, e.amount);
    }
    case "life": {
      if (e.amount > 0 && effects) return gainLife(s, ev, e.seat, e.amount);
      ev.push(e.amount > 0 ? { type: "lifeGain", seat: e.seat, amount: e.amount } : { type: "lifeLoss", seat: e.seat, amount: -e.amount });
      return setSeat(s, e.seat, { life: s.seats[e.seat].life + e.amount });
    }
    case "mana": {
      const pool = s.seats[seat].pool;
      const amount = Math.max(-pool[e.mana], e.amount);
      if (amount > 0) ev.push({ type: "manaAdded", seat, mana: e.mana, amount });
      else if (amount < 0) ev.push({ type: "manaSpent", seat, mana: { [e.mana]: -amount } });
      return setSeat(s, seat, { pool: { ...pool, [e.mana]: pool[e.mana] + amount } });
    }
    case "token": {
      const def: CardDef = {
        oracleId: `manual-token:${e.name}`,
        layout: "token",
        faces: [face({ name: e.name, typeLine: e.typeLine, power: e.power ?? null, toughness: e.toughness ?? null, colors: e.colors ?? [] })],
        script: null,
      };
      if (effects) return createTokens(s, ev, seat, def, count(e.count), !!e.tapped)[0];
      for (let i = 0; i < count(e.count); i++) [s] = createObject(s, ev, def, seat, { tapped: !!e.tapped, token: true });
      return s;
    }
    case "attach":
      ev.push({ type: "attached", object: e.object, to: e.to });
      return setObj(s, { ...obj(s, e.object), attachedTo: e.to });
    case "control": {
      const o = obj(s, e.object);
      // A layer 2 effect from the player making the change: it ends if they leave the game (800.4a).
      return addEffect(s, ev, { controller: seat, source: o.id, sourceCard: o.cardId, name: "a change by hand", parts: [{ layer: "2", op: "setController", arg: e.to }], objects: [o.id], vars: {}, until: "never" });
    }
    case "pt": {
      // Layer 7b (set, for "*" and "enters as an X/X") or 7c (add, a pump), for as long as it stays, or this turn.
      const o = obj(s, e.object);
      const part = e.mode === "set" ? { layer: "7b" as const, op: "setBasePT", arg: [e.power, e.toughness] } : { layer: "7c" as const, op: "modifyPT", arg: [e.power, e.toughness] };
      return addEffect(s, ev, { controller: seat, source: o.id, sourceCard: o.cardId, name: "a change by hand", parts: [part], objects: [o.id], vars: {}, until: e.endOfTurn ? "endOfTurn" : "never" });
    }
    case "faceUp": {
      const o = obj(s, e.object);
      ev.push({ type: "reveal", seat, objects: [o.id] });
      return setObj(s, { ...o, status: { ...o.status, faceDown: null } });
    }
    case "transform": {
      const o = obj(s, e.object);
      const upFace = o.status.upFace === 0 ? 1 : 0;
      ev.push({ type: "transformed", object: o.id, face: upFace });
      return setObj(s, { ...o, status: { ...o.status, upFace, transformed: upFace === 1 } });
    }
    case "ability": {
      const src = obj(s, e.object);
      const id = s.nextObjectId;
      const ability: GameObject = {
        id,
        cardId: src.cardId,
        def: src.def,
        owner: seat,
        controller: seat,
        zone: "stack",
        status: freshStatus(src.status.upFace),
        counters: {},
        damage: 0,
        deathtouchHit: false,
        summoningSick: false,
        attachedTo: null,
        timestamp: s.nextTimestamp,
        ability: { source: src.id, sourceCard: src.cardId, face: src.status.upFace, index: -1, manual: e.text?.trim() || "an ability, done by hand" },
      };
      ev.push({ type: "activate", seat, object: id, source: src.id });
      return {
        ...s,
        nextObjectId: id + 1,
        nextTimestamp: s.nextTimestamp + 1,
        objects: pmapSet(s.objects, id, ability),
        zones: { ...s.zones, stack: [...s.zones.stack, id] },
      };
    }
    case "remove":
      return ceaseToExist(s, ev, e.object);
  }
}

/** Draws without replacement effects (121.2; an empty library still loses the game, 704.5b). */
function rawDraw(s: GameState, ev: GameEvent[], seat: Seat): GameState {
  const lib = s.zones.library[seat];
  if (!lib.length) return setSeat(s, seat, { drewFromEmpty: true });
  const [s1, id] = placeObject(s, ev, lib[lib.length - 1], "hand");
  ev.push({ type: "draw", seat, card: obj(s1, id).cardId, object: id });
  return s1;
}

function rawCounters(s: GameState, ev: GameEvent[], on: { o: ObjectId } | { p: Seat }, kind: string, amount: number): GameState {
  if ("p" in on) {
    if (kind !== "poison") {
      ev.push({ type: "counters", object: null, seat: on.p, kind, amount });
      return s;
    }
    const n = Math.max(-s.seats[on.p].poison, amount);
    ev.push({ type: "counters", object: null, seat: on.p, kind, amount: n });
    return setSeat(s, on.p, { poison: s.seats[on.p].poison + n });
  }
  const o = obj(s, on.o);
  const n = Math.max(-(o.counters[kind] ?? 0), amount);
  if (n === 0) return s;
  const counters = { ...o.counters, [kind]: (o.counters[kind] ?? 0) + n };
  if (counters[kind] === 0) delete counters[kind];
  ev.push({ type: "counters", object: o.id, kind, amount: n });
  return setObj(s, { ...o, counters });
}
