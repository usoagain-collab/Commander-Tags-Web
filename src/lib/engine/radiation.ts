// Rad counters (729), engine 0.35.0.
//
// 729.1: rad counters are counters a player can have. Their inherent triggered ability has no source and is controlled
// by the active player: "At the beginning of each player's precombat main phase, if that player has one or more rad
// counters, that player mills a number of cards equal to the number of rad counters they have. For each nonland card
// milled this way, that player loses 1 life and removes one rad counter from themselves." The engine keeps it as one
// object in the command zone (like the monarch, monarch.ts), made the first time a player gets a rad counter; the
// trigger acts on the active player whoever controls the object.

import { LANGUAGE_VERSION, type Ability } from "./lang/script-types";
import { pmapSet } from "./pmap";
import { freshStatus, maybeObj } from "./state";
import type { CardDef, GameObject, GameState, ObjectId, Seat } from "./types";

export const RADIATION_ID = "designation:Radiation";

const ACTIVE = { select: { kind: "player", player: "active" } };
const RAD = { counters: { on: ACTIVE, kind: "rad" } };

const RADIATION_ABILITIES: Ability[] = [
  {
    kind: "triggered",
    when: { event: "beginStep", step: "main1", nth: 1, player: "any" },
    if: { compare: [RAD, ">=", 1] },
    effect: [
      { mill: { player: "active", amount: RAD, as: "__rad" } },
      { loseLife: { player: "active", amount: { count: { is: "$__rad", not: { type: "land" } } } } },
      { removeCounters: { on: ACTIVE, kind: "rad", amount: { count: { is: "$__rad", not: { type: "land" } } } } },
    ],
  },
] as unknown as Ability[];

const RADIATION_DEF: CardDef = {
  oracleId: RADIATION_ID,
  layout: "emblem",
  faces: [{ name: "Radiation", manaCost: null, typeLine: "Designation", supertypes: [], types: [], subtypes: [], oracleText: "", power: null, toughness: null, loyalty: null, defense: null, colors: [] }],
  script: { schema: LANGUAGE_VERSION, oracleId: RADIATION_ID, name: "Radiation", faces: [{ abilities: RADIATION_ABILITIES }] },
};

/** 729.1: makes the rad counters' trigger exist once any player has a rad counter. */
export function ensureRadiation(s0: GameState, seat: Seat): GameState {
  for (const id of s0.zones.command) if (maybeObj(s0, id)?.def.oracleId === RADIATION_ID) return s0;
  const id: ObjectId = s0.nextObjectId;
  const o: GameObject = { id, cardId: s0.nextCardId, def: RADIATION_DEF, owner: seat, controller: seat, zone: "command", status: freshStatus(), counters: {}, damage: 0, deathtouchHit: false, summoningSick: false, attachedTo: null, timestamp: s0.nextTimestamp, isToken: false };
  return { ...s0, nextObjectId: id + 1, nextCardId: s0.nextCardId + 1, nextTimestamp: s0.nextTimestamp + 1, objects: pmapSet(s0.objects, id, o), zones: { ...s0.zones, command: [...s0.zones.command, id] } };
}
