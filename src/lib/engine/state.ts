// Small copy-on-write helpers. Each returns a new state that shares every unchanged part with the old one.
// Events are pushed onto the `ev` list the caller passes in (the list is the caller's, the state is not).

import { isRoom } from "./cards";
import { chars, rulesInForce } from "./chars";
import { emptyPool } from "./mana";
import { pmapDelete, pmapEmpty, pmapGet, pmapSet } from "./pmap";
import type { GameEvent, GameObject, GameState, ManaType, MoveOptions, ObjectId, PlayerState, Seat, ZoneName } from "./types";

export type { MoveOptions } from "./types";

export function obj(s: GameState, id: ObjectId): GameObject {
  const o = pmapGet(s.objects, id);
  if (!o) throw new Error(`no object ${id}`);
  return o;
}

export function maybeObj(s: GameState, id: ObjectId): GameObject | undefined {
  return pmapGet(s.objects, id);
}

/**
 * 702.95 (engine 0.30.0): the creature a soulbond creature is paired with: both on the battlefield and each naming the
 * other (a new object after a zone change names nothing, 400.7). Control and creature-ness are kept in step by
 * `rulesCleanup` in the engine's state checks (702.95e).
 */
export function pairedOf(s: GameState, id: ObjectId): ObjectId | null {
  const o = pmapGet(s.objects, id);
  if (o?.pairedWith === undefined || o.zone !== "battlefield") return null;
  const m = pmapGet(s.objects, o.pairedWith);
  return m && m.zone === "battlefield" && m.pairedWith === id ? m.id : null;
}

export function setObj(s: GameState, o: GameObject): GameState {
  return { ...s, objects: pmapSet(s.objects, o.id, o) };
}

export function setSeat(s: GameState, seat: Seat, patch: Partial<PlayerState>): GameState {
  return { ...s, seats: { ...s.seats, [seat]: { ...s.seats[seat], ...patch } } };
}

export function living(s: GameState): Seat[] {
  return s.seatOrder.filter((seat) => !s.seats[seat].lost);
}

/** The next living seat after `seat` in turn order. */
export function nextLiving(s: GameState, seat: Seat): Seat {
  const order = s.seatOrder;
  const start = order.indexOf(seat);
  for (let i = 1; i <= order.length; i++) {
    const next = order[(start + i) % order.length];
    if (!s.seats[next].lost) return next;
  }
  return seat;
}

/** The list that holds a zone's objects for a given seat (seat is ignored for shared zones). */
export function zoneList(s: GameState, zone: ZoneName, seat: Seat): ObjectId[] {
  const z = s.zones;
  switch (zone) {
    case "library":
    case "hand":
    case "graveyard":
      return z[zone][seat];
    default:
      return z[zone];
  }
}

function withZoneList(s: GameState, zone: ZoneName, seat: Seat, list: ObjectId[]): GameState {
  switch (zone) {
    case "library":
    case "hand":
    case "graveyard":
      return { ...s, zones: { ...s.zones, [zone]: { ...s.zones[zone], [seat]: list } } };
    default:
      return { ...s, zones: { ...s.zones, [zone]: list } };
  }
}

/**
 * 707.12 (engine 0.29.0): "cast a copy of [a card]": the copy is made in the zone the card is in, owned and
 * controlled by the player who will cast it (108.3), and cast at once. A copy left anywhere but the stack or the
 * battlefield ceases to exist (704.5e).
 */
export function makeCardCopy(s: GameState, id: ObjectId, seat: Seat): [GameState, ObjectId] {
  const o = obj(s, id);
  const nid = s.nextObjectId;
  const copy: GameObject = { id: nid, cardId: s.nextCardId, def: o.def, owner: seat, controller: seat, zone: o.zone, status: freshStatus(0), counters: {}, damage: 0, deathtouchHit: false, summoningSick: false, attachedTo: null, timestamp: s.nextTimestamp, isCopy: true };
  const s1: GameState = { ...s, nextObjectId: nid + 1, nextCardId: s.nextCardId + 1, nextTimestamp: s.nextTimestamp + 1, objects: pmapSet(s.objects, nid, copy) };
  return [withZoneList(s1, o.zone, seat, [...zoneList(s1, o.zone, seat), nid]), nid];
}

/** Which seat's copy of a zone an object lives in (owner's library, hand, graveyard; 400.3). */
function zoneSeat(o: GameObject): Seat {
  return o.owner;
}

/**
 * The words a script's `castWith` condition can check (601.2b-f): how it was cast and what was paid. Kicker,
 * and (engine 0.16.0) offspring (702.175a) and gift ("the gift was promised", 702.174k).
 */
export function castWords(info: { via?: string; kicked?: boolean; kicks?: number; squads?: number; offspring?: boolean; bargained?: boolean; boughtBack?: boolean; gift?: Seat | null; fromZone?: string; mainPhase?: boolean; sorceryTime?: boolean } | undefined, copy = false): string[] {
  const out: string[] = [];
  if (info?.via) out.push(info.via);
  // engine 0.17.0: where the spell was cast from, read by the castFrom condition (a copy wasn't cast, 707.10)
  if (info?.fromZone && !copy) out.push(`from:${info.fromZone}`);
  // 505.1 (engine 0.17.0): castWith "mainPhase": cast during its caster's main phase (a copy wasn't cast)
  if (info?.mainPhase && !copy) out.push("mainPhase");
  // engine 0.30.0: castWith "sorceryTime": cast when a sorcery could have been cast (307.5, Necromancy)
  if (info?.sorceryTime && !copy) out.push("sorceryTime");
  if (info?.kicked || (info?.kicks ?? 0) > 0) out.push("kicker", "kicked");
  // 702.33c (engine 0.18.0): multikicker: kicked that many times
  if (info?.kicks) out.push(`kicks:${info.kicks}`);
  if (info?.squads) out.push(`squads:${info.squads}`); // 702.157a (engine 0.35.0)
  if (info?.offspring) out.push("offspring");
  // 702.166b (engine 0.25.0): "if this spell was bargained"
  if (info?.bargained) out.push("bargained");
  if (info?.boughtBack) out.push("buyback"); // 702.27 (engine 0.33.0)
  if (info?.gift !== undefined && info.gift !== null) out.push("gift");
  return out;
}

export function freshStatus(upFace = 0): GameObject["status"] {
  return { tapped: false, flipped: false, faceDown: null, phasedOut: false, upFace, transformed: false };
}

/**
 * Puts an object into another zone with no replacement effects (tests and setup use it directly; the game
 * moves things with `moveObject` in replace.ts, which applies replacement effects first, 614).
 * Rule 400.7: it becomes a new object with a new id; the card behind it keeps its cardId. Leaving the
 * battlefield or stack stores its last known characteristics (LKI).
 */
export function placeObject(s0: GameState, ev: GameEvent[], id: ObjectId, to: ZoneName, opts: MoveOptions = {}): [GameState, ObjectId] {
  let s = s0;
  const o = obj(s, id);
  // Last known information (113.7a, 608.2h): kept for every object that changes zones, until the turn ends.
  s = { ...s, lki: pmapSet(s.lki, id, chars(s, id)) };
  // 603.10a: a permanent as it last existed on the battlefield, for abilities that look back in time.
  if (o.zone === "battlefield") s = { ...s, lastKnown: pmapSet(s.lastKnown, id, o) };
  // engine 0.29.0: a spell as it last existed on the stack (608.2h), for copying it once it has left
  else if (o.zone === "stack" && !o.ability) s = { ...s, lastKnownSpells: pmapSet(s.lastKnownSpells ?? pmapEmpty(), id, o) };
  const fromSeat = zoneSeat(o);
  s = withZoneList(s, o.zone, fromSeat, zoneList(s, o.zone, fromSeat).filter((x) => x !== id));
  if (o.status.phasedOut) s = { ...s, zones: { ...s.zones, phased: (s.zones.phased ?? []).filter((x) => x !== id) } };
  s = { ...s, objects: pmapDelete(s.objects, id) };

  const newId = s.nextObjectId;
  const upFace = opts.upFace ?? 0;
  const moved: GameObject = {
    id: newId,
    cardId: o.cardId,
    def: o.def,
    owner: o.owner,
    controller: to === "battlefield" || to === "stack" ? opts.controller ?? o.controller : o.owner,
    zone: to,
    // 712.11a: put onto the battlefield transformed: back face up
    status: { ...freshStatus(upFace), tapped: to === "battlefield" && !!opts.tapped, faceDown: !opts.faceDown ? null : opts.faceDown === true ? "other" : opts.faceDown, transformed: upFace === 1 && o.def.layout === "transform" },
    counters: {},
    damage: 0,
    deathtouchHit: false,
    summoningSick: to === "battlefield",
    attachedTo: null,
    timestamp: s.nextTimestamp,
    ...(opts.castInfo ? { castInfo: opts.castInfo } : to === "battlefield" && o.castInfo ? { castInfo: o.castInfo } : {}),
    ...(o.isCommander ? { isCommander: true } : {}),
    // 707.10f, 608.3f: a copy of a permanent spell becomes a token as it resolves.
    ...(o.isToken || (o.isCopy && to === "battlefield") ? { isToken: true } : {}),
    // 707.12 (engine 0.29.0): a copy of a card that is cast stays a copy on the stack (so it ceases to exist after)
    ...(o.isCopy && to === "stack" ? { isCopy: true } : {}),
    ...(opts.onAdventure ? { onAdventure: true } : {}),
    ...(opts.chosen && to === "battlefield" ? { chosen: opts.chosen } : {}),
    // 709.5d (engine 0.31.0): the half of a Room that was cast is unlocked as the permanent enters
    ...(to === "battlefield" && o.zone === "stack" && o.castInfo && isRoom(o.def) ? { unlocked: [o.castInfo.face] } : {}),
    // 723.3c (engine 0.31.0): a prepare spell's copy being cast stays tied to its permanent until it becomes cast
    ...(o.preparedFrom !== undefined && to === "stack" ? { preparedFrom: o.preparedFrom } : {}),
    ...(opts.keep ?? {}),
    // 712.4 (engine 0.36.0): a melded permanent stays melded on the battlefield; leaving it, it is its first card again
    ...(o.meldedFrom && to === "battlefield" ? { meldedFrom: o.meldedFrom } : {}),
    ...(o.meldedFrom && to !== "battlefield" ? { def: o.meldedFrom[0].def, cardId: o.meldedFrom[0].cardId } : {}),
  };
  s = { ...s, nextObjectId: newId + 1, nextTimestamp: s.nextTimestamp + 1, objects: pmapSet(s.objects, newId, moved) };

  // 306.5b: a planeswalker enters with its printed loyalty in loyalty counters.
  if (to === "battlefield" && !opts.noLoyalty) {
    const loyalty = chars(s, newId).loyalty;
    if (loyalty !== null && chars(s, newId).types.includes("Planeswalker")) s = setObj(s, { ...moved, counters: { loyalty } });
  }

  const toSeat = zoneSeat(moved);
  const list = zoneList(s, to, toSeat);
  // 401.7 (engine 0.26.0): Nth from the top; a library with fewer than N - 1 cards gets it on the bottom
  const at = opts.fromTop !== undefined && to === "library" ? Math.max(0, list.length - (opts.fromTop - 1)) : opts.bottom ? 0 : list.length;
  s = withZoneList(s, to, toSeat, [...list.slice(0, at), newId, ...list.slice(at)]);
  ev.push({ type: "zoneChange", card: moved.cardId, oldId: id, newId, from: o.zone, to, owner: o.owner });
  // 712.4a, 701.42c (engine 0.36.0): the other card of a melded permanent goes to the same zone (its owner's)
  if (o.meldedFrom && to !== "battlefield") {
    for (const part of o.meldedFrom.slice(1)) {
      const pid = s.nextObjectId;
      const other: GameObject = { ...moved, id: pid, cardId: part.cardId, def: part.def, owner: part.owner, controller: part.owner, timestamp: s.nextTimestamp };
      s = { ...s, nextObjectId: pid + 1, nextTimestamp: s.nextTimestamp + 1, objects: pmapSet(s.objects, pid, other) };
      const seat2 = zoneSeat(other);
      s = withZoneList(s, to, seat2, [...zoneList(s, to, seat2), pid]);
      ev.push({ type: "zoneChange", card: part.cardId, oldId: id, newId: pid, from: o.zone, to, owner: part.owner });
    }
  }
  // 709.5h (engine 0.31.0): entering with a door unlocked is unlocking it ("When you unlock this door" triggers)
  if (moved.unlocked?.length) for (const door of moved.unlocked) ev.push({ type: "unlocked", object: newId, door, seat: moved.controller });
  return [s, newId];
}

/**
 * 122.1c (engine 0.34.0): "If a permanent with a shield counter on it would be dealt damage or destroyed, instead
 * remove a shield counter from it." Returns the state with one shield counter removed, or null when it has none.
 */
export function spendShield(s: GameState, ev: GameEvent[], id: ObjectId): GameState | null {
  const o = maybeObj(s, id);
  const n = o?.zone === "battlefield" ? o.counters.shield ?? 0 : 0;
  if (!o || n <= 0) return null;
  const counters = Object.fromEntries(Object.entries({ ...o.counters, shield: n - 1 }).filter(([k, x]) => k !== "shield" || x > 0)) as typeof o.counters;
  ev.push({ type: "counters", object: id, kind: "shield", amount: -1, total: n - 1 });
  return setObj(s, { ...o, counters });
}

export function setTapped(s: GameState, ev: GameEvent[], id: ObjectId, tapped: boolean): GameState {
  const o = obj(s, id);
  if (o.status.tapped === tapped) return s;
  // 122.1d (engine 0.21.0): a permanent with a stun counter that would become untapped loses a stun counter instead
  const stun = o.counters.stun ?? 0;
  if (!tapped && o.zone === "battlefield" && stun > 0) {
    const counters = Object.fromEntries(Object.entries({ ...o.counters, stun: stun - 1 }).filter(([k, n]) => k !== "stun" || n > 0)) as typeof o.counters;
    ev.push({ type: "counters", object: id, kind: "stun", amount: -1, total: stun - 1 });
    return setObj(s, { ...o, counters });
  }
  ev.push({ type: tapped ? "tap" : "untap", object: id });
  return setObj(s, { ...o, status: { ...o.status, tapped } });
}

export function emptyPools(s0: GameState, ev: GameEvent[], ending?: { turn: boolean; combat: boolean }): GameState {
  let s = s0;
  for (const seat of s.seatOrder) {
    const pool = s.seats[seat].pool;
    if (Object.values(pool).some((n) => n > 0) || s.seats[seat].restrictedMana?.length) {
      // engine 0.18.0 (106.4): mana that lasts, and "you don't lose unspent red mana as steps and phases end" (Ashling)
      const lasting = (s.seats[seat].lastingMana ?? []).filter((l) => !(l.until === "turn" ? ending?.turn : ending?.combat || ending?.turn));
      const keepAll = keptManaTypes(s, seat);
      const kept = emptyPool();
      const left: typeof lasting = [];
      for (const t of Object.keys(pool) as ManaType[]) {
        if (keepAll.includes(t)) kept[t] = pool[t];
        let room = pool[t] - kept[t];
        for (const l of lasting) {
          if (l.mana !== t || room <= 0) continue;
          const n = Math.min(room, l.amount);
          room -= n;
          kept[t] += n;
          left.push({ ...l, amount: n });
        }
      }
      const changed = (Object.keys(pool) as ManaType[]).some((t) => kept[t] !== pool[t]) || !!s.seats[seat].restrictedMana?.length;
      s = setSeat(s, seat, { pool: kept, ...(s.seats[seat].restrictedMana ? { restrictedMana: [] } : {}), ...(s.seats[seat].lastingMana ? { lastingMana: left } : {}) });
      if (s.seats[seat].manaOrigins?.length) s = setSeat(s, seat, { manaOrigins: [] }); // engine 0.30.0
      if (changed) ev.push({ type: "manaEmptied", seat });
    } else if (s.seats[seat].lastingMana?.length) s = setSeat(s, seat, { lastingMana: [] });
  }
  return s;
}

/** Mana types a rule effect keeps in this player's pool as steps and phases end (`keepMana`, engine 0.18.0). */
function keptManaTypes(s: GameState, seat: Seat): ManaType[] {
  const out: ManaType[] = [];
  for (const r of rulesInForce(s)) {
    const k = r.rule.keepMana as { players?: string; mana?: string[] } | undefined;
    const who = k?.players ?? "you";
    if (!k || !(who === "each" || (who === "you" ? seat === r.controller : seat !== r.controller))) continue;
    for (const m of k.mana ?? ["W", "U", "B", "R", "G", "C"]) if (!out.includes(m as ManaType)) out.push(m as ManaType);
  }
  return out;
}

/** Creates a card object in a player's hand from outside the game (a companion, 116.2g). */
export function createInHand(s0: GameState, def: GameObject["def"], owner: Seat): [GameState, ObjectId] {
  const id = s0.nextObjectId;
  const o: GameObject = {
    id,
    cardId: s0.nextCardId,
    def,
    owner,
    controller: owner,
    zone: "hand",
    status: freshStatus(),
    counters: {},
    damage: 0,
    deathtouchHit: false,
    summoningSick: false,
    attachedTo: null,
    timestamp: s0.nextTimestamp,
  };
  const s: GameState = {
    ...s0,
    nextObjectId: id + 1,
    nextCardId: s0.nextCardId + 1,
    nextTimestamp: s0.nextTimestamp + 1,
    objects: pmapSet(s0.objects, id, o),
    zones: { ...s0.zones, hand: { ...s0.zones.hand, [owner]: [...s0.zones.hand[owner], id] } },
  };
  return [s, id];
}

/** Creates a new object directly on the battlefield (tokens, 111.1). */
export function createObject(s0: GameState, ev: GameEvent[], def: GameObject["def"], owner: Seat, opts: { tapped?: boolean; token?: boolean } = {}): [GameState, ObjectId] {
  const id = s0.nextObjectId;
  const o: GameObject = {
    id,
    cardId: s0.nextCardId,
    def,
    owner,
    controller: owner,
    zone: "battlefield",
    status: { ...freshStatus(), tapped: !!opts.tapped },
    counters: {},
    damage: 0,
    deathtouchHit: false,
    summoningSick: true,
    attachedTo: null,
    timestamp: s0.nextTimestamp,
    ...(opts.token ? { isToken: true } : {}),
  };
  const s: GameState = {
    ...s0,
    nextObjectId: id + 1,
    nextCardId: s0.nextCardId + 1,
    nextTimestamp: s0.nextTimestamp + 1,
    objects: pmapSet(s0.objects, id, o),
    zones: { ...s0.zones, battlefield: [...s0.zones.battlefield, id] },
  };
  if (opts.token) ev.push({ type: "tokenCreated", object: id, name: def.faces[0].name });
  return [s, id];
}

/** Removes an object from the game entirely (a token off the battlefield, an ability leaving the stack). */
export function ceaseToExist(s: GameState, ev: GameEvent[], id: ObjectId): GameState {
  const o = obj(s, id);
  const seat = zoneSeat(o);
  let s1 = withZoneList(s, o.zone, seat, zoneList(s, o.zone, seat).filter((x) => x !== id));
  if (o.status.phasedOut) s1 = { ...s1, zones: { ...s1.zones, phased: (s1.zones.phased ?? []).filter((x) => x !== id) } };
  ev.push({ type: "ceased", object: id });
  // engine 0.37.0 (113.7a): an ability that left the stack is remembered, so "that ability's source" still reads
  if (o.ability) s1 = { ...s1, lastKnownSpells: pmapSet(s1.lastKnownSpells ?? pmapEmpty(), id, o) };
  return { ...s1, objects: pmapDelete(s1.objects, id) };
}

export function nextDecisionId(s: GameState): [GameState, number] {
  return [{ ...s, nextDecisionId: s.nextDecisionId + 1 }, s.nextDecisionId];
}
