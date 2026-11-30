// The monarch (726) and energy (107.14), engine 0.25.0.
//
// 726.1: the monarch is a designation a player can have; there is none until an effect makes a player the monarch.
// 726.2: two inherent triggered abilities go with it, controlled by the player who was the monarch when they
// triggered: "At the beginning of the monarch's end step, that player draws a card" and "Whenever a creature deals
// combat damage to the monarch, its controller becomes the monarch." The engine keeps the designation as one object
// in the command zone that the monarch owns and controls, so those abilities trigger like an emblem's (114.4); it has
// no other rules meaning. 726.3: only one player is the monarch at a time. 726.4: a monarch who leaves the game
// passes it to the active player (or the next player in turn order).

import { LANGUAGE_VERSION, type Ability } from "./lang/script-types";
import { pmapSet } from "./pmap";
import { freshStatus, living, maybeObj, setObj, setSeat } from "./state";
import type { CardDef, GameEvent, GameObject, GameState, ObjectId, Seat } from "./types";

export const MONARCH_ID = "designation:The Monarch";

const MONARCH_ABILITIES: Ability[] = [
  // 726.2: "At the beginning of the monarch's end step, that player draws a card."
  { kind: "triggered", when: { event: "beginStep", step: "end", player: "you" }, effect: [{ draw: 1 }] },
  // 726.2: "Whenever a creature deals combat damage to the monarch, its controller becomes the monarch."
  {
    kind: "triggered",
    when: { event: "damage", combat: true, source: { type: "creature" }, to: { kind: "player", player: "you" }, as: { source: "hit" } },
    effect: [{ becomeMonarch: { player: { controllerOf: "$hit" } } }],
  },
] as unknown as Ability[];

const MONARCH_DEF: CardDef = {
  oracleId: MONARCH_ID,
  layout: "emblem",
  faces: [{ name: "The Monarch", manaCost: null, typeLine: "Designation", supertypes: [], types: [], subtypes: [], oracleText: "", power: null, toughness: null, loyalty: null, defense: null, colors: [] }],
  script: { schema: LANGUAGE_VERSION, oracleId: MONARCH_ID, name: "The Monarch", faces: [{ abilities: MONARCH_ABILITIES }] },
};

/** The object that stands for the monarch designation, if a player is the monarch. */
export function monarchObject(s: GameState): GameObject | undefined {
  for (const id of s.zones.command) {
    const o = maybeObj(s, id);
    if (o?.def.oracleId === MONARCH_ID) return o;
  }
  return undefined;
}

/** 726.1: the player who is the monarch, or null when there is none. */
export const monarchOf = (s: GameState): Seat | null => monarchObject(s)?.controller ?? null;

/** 726.3: `seat` becomes the monarch; the current monarch stops being it. Nothing happens if they already are. */
export function becomeMonarch(s0: GameState, ev: GameEvent[], seat: Seat): GameState {
  if (s0.seats[seat]?.lost) return s0;
  const cur = monarchObject(s0);
  if (cur?.controller === seat) return s0;
  ev.push({ type: "becameMonarch", seat });
  if (cur) return setObj(s0, { ...cur, owner: seat, controller: seat });
  const id: ObjectId = s0.nextObjectId;
  const o: GameObject = { id, cardId: s0.nextCardId, def: MONARCH_DEF, owner: seat, controller: seat, zone: "command", status: freshStatus(), counters: {}, damage: 0, deathtouchHit: false, summoningSick: false, attachedTo: null, timestamp: s0.nextTimestamp, isToken: false };
  return { ...s0, nextObjectId: id + 1, nextCardId: s0.nextCardId + 1, nextTimestamp: s0.nextTimestamp + 1, objects: pmapSet(s0.objects, id, o), zones: { ...s0.zones, command: [...s0.zones.command, id] } };
}

/**
 * 726.4: as the monarch leaves the game, the active player becomes the monarch; if the active player is the one
 * leaving, the next player in turn order who is still in the game does. With nobody left, there is no monarch.
 */
export function passMonarchFrom(s: GameState, ev: GameEvent[], leaving: Seat): GameState {
  const cur = monarchObject(s);
  if (!cur || cur.controller !== leaving) return s;
  const order = s.seatOrder;
  const start = order.indexOf(s.turn.activeSeat);
  const next = order.map((_, i) => order[(start + i) % order.length]).find((p) => p !== leaving && !s.seats[p].lost && living(s).includes(p));
  if (next === undefined) return { ...s, zones: { ...s.zones, command: s.zones.command.filter((id) => id !== cur.id) } };
  ev.push({ type: "becameMonarch", seat: next });
  return setObj(s, { ...cur, owner: next, controller: next });
}

// ---------------------------------------------------------------- energy (107.14)

/** 107.14, 122.1: how many energy counters a player has. */
export const energyOf = (s: GameState, seat: Seat): number => s.seats[seat]?.counters?.energy ?? 0;

/** 107.14: "To pay {E}, a player removes one energy counter from themselves." */
export function payEnergy(s: GameState, ev: GameEvent[], seat: Seat, n: number): GameState {
  if (n <= 0) return s;
  const have = energyOf(s, seat);
  const counters = { ...(s.seats[seat].counters ?? {}) };
  if (have - n > 0) counters.energy = have - n;
  else delete counters.energy;
  ev.push({ type: "counters", object: null, seat, kind: "energy", amount: -n, total: Math.max(0, have - n) });
  return setSeat(s, seat, { counters });
}
