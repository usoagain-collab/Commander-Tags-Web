// The Ring tempts you (701.54), engine 0.23.0.
//
// 701.54a: as the Ring tempts you, you choose a creature you control; it becomes your Ring-bearer until another creature
// becomes your Ring-bearer or another player gains control of it. 701.54b: you choose one each time if you control a
// creature, the same one again included. 701.54c: "whenever the Ring tempts you" triggers even if you chose none.
// The first time, you get the emblem "The Ring"; each time adds the next of its four abilities (701.54a, the Ring's
// text). Its abilities are gated by a level (like a Class, 717.2a), so the emblem's level is how often it has tempted you.

import { chars } from "./chars";
import { LANGUAGE_VERSION, type Ability } from "./lang/script-types";
import { pmapSet } from "./pmap";
import { freshStatus, maybeObj, setSeat } from "./state";
import type { CardDef, GameEvent, GameObject, GameState, ObjectId, Seat } from "./types";

const BEARER = { ringBearer: true, controller: "you" };

/** The Ring's four abilities, in the order the Ring gains them (the emblem's text). */
export const RING_ABILITIES: Ability[] = [
  // 1: "Your Ring-bearer is legendary and can't be blocked by creatures with greater power."
  {
    kind: "static",
    level: 1,
    effects: [
      { continuous: { affects: { select: BEARER }, do: { addSupertypes: ["Legendary"] } } },
      { ruleEffect: { cantBeBlocked: { select: BEARER }, exceptBy: { power: { "<=": { power: "$attacker" } } } } },
    ],
  },
  // 2: "Whenever your Ring-bearer attacks, draw a card, then discard a card."
  { kind: "triggered", level: 2, when: { event: "attacks", object: BEARER }, effect: [{ draw: 1 }, { discard: 1 }] },
  // 3: "Whenever your Ring-bearer becomes blocked by a creature, that creature's controller sacrifices it at end of combat."
  {
    kind: "triggered",
    level: 3,
    when: { event: "blocks", object: { type: "creature" }, attacker: BEARER, as: { object: "ringBlocker" } },
    effect: [{ delayed: { when: { event: "beginStep", step: "endCombat" }, effect: [{ sacrifice: "$ringBlocker" }] } }],
  },
  // 4: "Whenever your Ring-bearer deals combat damage to a player, each opponent loses 3 life."
  { kind: "triggered", level: 4, when: { event: "damage", combat: true, source: BEARER, to: { kind: "player" } }, effect: [{ loseLife: { amount: 3, players: "opponents" } }] },
] as unknown as Ability[];

const RING_DEF: CardDef = {
  oracleId: "emblem:The Ring",
  layout: "emblem",
  faces: [{ name: "The Ring", manaCost: null, typeLine: "Emblem", supertypes: [], types: [], subtypes: [], oracleText: "", power: null, toughness: null, loyalty: null, defense: null, colors: [] }],
  script: { schema: LANGUAGE_VERSION, oracleId: "emblem:The Ring", name: "The Ring", faces: [{ abilities: RING_ABILITIES }] },
};

/** The creatures `seat` could choose as their Ring-bearer. */
export const bearerCandidates = (s: GameState, seat: Seat): ObjectId[] => s.zones.battlefield.filter((id) => chars(s, id).controller === seat && chars(s, id).types.includes("Creature"));

/** 701.54a: the Ring tempts `seat`, who chose `bearer` (null: they control no creature). */
export function ringTempts(s0: GameState, ev: GameEvent[], seat: Seat, bearer: ObjectId | null): GameState {
  let s = s0;
  const was = s.seats[seat].ring;
  let emblem = was?.emblem;
  if (emblem === undefined || !maybeObj(s, emblem)) {
    // 114.1, 701.54a: "you get an emblem named The Ring" the first time
    const id = s.nextObjectId;
    const o: GameObject = { id, cardId: s.nextCardId, def: RING_DEF, owner: seat, controller: seat, zone: "command", status: freshStatus(), counters: {}, damage: 0, deathtouchHit: false, summoningSick: false, attachedTo: null, timestamp: s.nextTimestamp, isToken: false };
    ev.push({ type: "emblemCreated", object: id, seat });
    s = { ...s, nextObjectId: id + 1, nextCardId: s.nextCardId + 1, nextTimestamp: s.nextTimestamp + 1, objects: pmapSet(s.objects, id, o), zones: { ...s.zones, command: [...s.zones.command, id] } };
    emblem = id;
  }
  const level = (was?.level ?? 0) + 1;
  const e = maybeObj(s, emblem)!;
  s = { ...s, objects: pmapSet(s.objects, emblem, { ...e, classLevel: Math.min(level, 4) }) };
  s = setSeat(s, seat, { ring: { level, bearer: bearer ?? was?.bearer ?? null, emblem } });
  ev.push({ type: "ringTempts", seat, bearer });
  return s;
}
