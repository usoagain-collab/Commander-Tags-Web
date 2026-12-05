// Speed (702.179, Start your engines!) and max speed (702.178), engine 0.28.0.
//
// 702.179b: players have no speed until a rule or effect sets it. 702.179a, 704.5aa: a player who controls a
// permanent with start your engines! and has no speed gets speed 1 (a state-based action). 702.179d: a player
// with speed has an inherent triggered ability with no source, controlled by that player: "Whenever one or more
// opponents lose life during your turn, if your speed is less than 4, your speed increases by 1. This ability
// triggers only once each turn." The engine keeps that ability on one object per player in the command zone that
// the player owns and controls, the way the monarch designation is kept (monarch.ts), so it triggers like an
// emblem's (114.4). The object has no other rules meaning. 702.178a: max speed is a static "as long as your speed is
// 4" (scripts write it with the number { speed: "you" }).

import { LANGUAGE_VERSION, type Ability } from "./lang/script-types";
import { pmapSet } from "./pmap";
import { chars, hasKeyword } from "./chars";
import { freshStatus, living, maybeObj, setSeat } from "./state";
import type { CardDef, GameEvent, GameObject, GameState, ObjectId, Seat } from "./types";

export const SPEED_ID = "designation:Speed";
export const MAX_SPEED = 4;

const SPEED_ABILITIES: Ability[] = [
  {
    kind: "triggered",
    when: { event: "lifeChange", change: "loss", player: "opponent", onlyIf: { isTurnOf: "you" } },
    if: { compare: [{ speed: "you" }, "<", MAX_SPEED] },
    limit: "oncePerTurn",
    effect: [{ __speedUp: {} }],
  },
] as unknown as Ability[];

const SPEED_DEF: CardDef = {
  oracleId: SPEED_ID,
  layout: "emblem",
  faces: [{ name: "Speed", manaCost: null, typeLine: "Designation", supertypes: [], types: [], subtypes: [], oracleText: "", power: null, toughness: null, loyalty: null, defense: null, colors: [] }],
  script: { schema: LANGUAGE_VERSION, oracleId: SPEED_ID, name: "Speed", faces: [{ abilities: SPEED_ABILITIES }] },
};

/** 702.179f: a player's speed; 0 when they have none. */
export const speedOf = (s: GameState, seat: Seat): number => s.seats[seat]?.speed ?? 0;

/** Card scripts that print start your engines!, cached per card: the state check only looks closer at those. */
const printsEngines = new WeakMap<CardDef, boolean>();
function mayHaveEngines(def: CardDef): boolean {
  let v = printsEngines.get(def);
  if (v === undefined) {
    v = (def.script?.faces ?? []).some((f) => f.abilities.some((a) => a.kind === "keyword" && a.keyword === "startYourEngines"));
    printsEngines.set(def, v);
  }
  return v;
}

/** Sets a player's speed (702.179c: with no speed, "increase by N" makes it N), adding the inherent trigger's object once. */
export function setSpeed(s0: GameState, ev: GameEvent[], seat: Seat, speed: number): GameState {
  const now = s0.seats[seat]?.speed;
  const to = Math.min(MAX_SPEED, Math.max(1, speed));
  if (now === to || s0.seats[seat]?.lost) return s0;
  let s = setSeat(s0, seat, { speed: to });
  ev.push({ type: "speed", seat, speed: to });
  if (now === undefined) {
    const id: ObjectId = s.nextObjectId;
    const o: GameObject = { id, cardId: s.nextCardId, def: SPEED_DEF, owner: seat, controller: seat, zone: "command", status: freshStatus(), counters: {}, damage: 0, deathtouchHit: false, summoningSick: false, attachedTo: null, timestamp: s.nextTimestamp, isToken: false };
    s = { ...s, nextObjectId: id + 1, nextCardId: s.nextCardId + 1, nextTimestamp: s.nextTimestamp + 1, objects: pmapSet(s.objects, id, o), zones: { ...s.zones, command: [...s.zones.command, id] } };
  }
  return s;
}

/** 702.179d: the inherent trigger resolving: "your speed increases by 1" (never past 4, 702.179e). */
export function increaseSpeed(s: GameState, ev: GameEvent[], seat: Seat, by = 1): GameState {
  const now = s.seats[seat]?.speed;
  return setSpeed(s, ev, seat, now === undefined ? by : now + by);
}

/** 704.5aa: a player who controls a permanent with start your engines! and has no speed gets speed 1. */
export function startEngines(s0: GameState, ev: GameEvent[]): GameState {
  let s = s0;
  for (const id of s.zones.battlefield) {
    const o = maybeObj(s, id);
    if (!o || o.status.phasedOut || !mayHaveEngines(o.def)) continue;
    const seat = chars(s, id).controller;
    if (s.seats[seat]?.speed !== undefined || !living(s).includes(seat)) continue;
    if (hasKeyword(s, id, "startYourEngines")) s = setSpeed(s, ev, seat, 1);
  }
  return s;
}
