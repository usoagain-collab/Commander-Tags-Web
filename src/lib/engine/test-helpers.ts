// Helpers for the engine's tests (not used by the engine itself).

import { decider } from "./player-control";
import { expect } from "vitest";
import { step } from "./engine";
import { checkInvariants } from "./invariants";
import { createGame, type GameSetup } from "./setup";
import { deepFreeze } from "./freeze";
import { pmapGet } from "./pmap";
import { placeObject as moveObject, setObj, setSeat } from "./state";
import { FOREST as FOREST_CARD } from "./test-cards";
import type { Action, CardDef, Choice, GameEvent, GameState, ObjectId, Seat } from "./types";

/** A game with stacked libraries (deck[0] on top) and seat 0 first. */
export function stacked(decks: CardDef[][], extra: Partial<GameSetup> = {}): GameState {
  return deepFreeze(createGame({ seed: 1, seats: decks.map((deck) => ({ deck })), firstSeat: 0, libraryOrder: "asListed", mulligans: false, ...extra }).state);
}

/** Sends an action that must be accepted; checks invariants and freezes the result. */
export function act(s: GameState, action: Action, seat?: Seat): GameState {
  const who = seat ?? decider(s.pendingDecision!);
  const r = step(s, who, action);
  if (r.error) throw new Error(`refused: ${r.error} (${JSON.stringify(action)})`);
  expect(checkInvariants(r.state)).toEqual([]);
  return deepFreeze(r.state);
}

/** Decisions `pass` answers with their default: no attackers, no blockers, the default damage split, keep. */
const DEFAULTED = new Set(["declareAttackers", "declareBlockers", "assignCombatDamage", "mulligan", "bottomCards", "commanderToCommandZone", "legendRule"]);

/** Passes priority; a cleanup discard is answered with the first cards offered; combat and mulligan questions take their default. */
export function pass(s: GameState): GameState {
  const d = s.pendingDecision;
  if (d?.kind === "chooseObjects") return act(s, { kind: "answer", decision: d.id, choice: { objects: d.candidates!.slice(0, d.min) } });
  if (d && DEFAULTED.has(d.kind)) return act(s, { kind: "answer", decision: d.id, choice: d.default! });
  return act(s, { kind: "pass" });
}

/** Everyone passes until the predicate holds (at most `limit` passes). */
export function passUntil(s0: GameState, done: (s: GameState) => boolean, limit = 500): GameState {
  let s = s0;
  for (let i = 0; i < limit && !done(s); i++) {
    const k = s.pendingDecision?.kind;
    if (k !== "priority" && k !== "chooseObjects" && !DEFAULTED.has(k ?? "")) throw new Error(`expected a priority decision, got ${s.pendingDecision?.kind}`);
    s = pass(s);
  }
  if (!done(s)) throw new Error("passUntil gave up");
  return s;
}

export const atStep = (seat: Seat, stepName: GameState["turn"]["step"]) => (s: GameState) =>
  s.turn.activeSeat === seat && s.turn.step === stepName && s.pendingDecision?.seat === seat;

export function handCard(s: GameState, seat: Seat, name: string): ObjectId {
  const id = s.zones.hand[seat].find((x) => objName(s, x) === name);
  if (id === undefined) throw new Error(`no ${name} in seat ${seat}'s hand`);
  return id;
}

export function byId(s: GameState, id: ObjectId) {
  const o = pmapGet(s.objects, id);
  if (!o) throw new Error(`no object ${id}`);
  return o;
}

export const objName = (s: GameState, id: ObjectId) => byId(s, id).def.faces[0].name;
export const names = (s: GameState, ids: ObjectId[]) => ids.map((id) => objName(s, id));

// ---------------------------------------------------------------- PR 3: tables set up directly

export type TableSeat = { battlefield?: CardDef[]; hand?: CardDef[]; library?: CardDef[]; commanders?: CardDef[]; life?: number; sick?: boolean; commanderAlways?: boolean };

/**
 * A game with cards already in place (battlefield cards have been there since the turn began unless
 * `sick`), at seat 0's first main phase. Libraries hold 10 Forests unless given. No mulligans, no opening hands.
 */
export function table(seats: TableSeat[], extra: Partial<GameSetup> = {}): GameState {
  const forest = FOREST_CARD;
  const decks = seats.map((t) => [...(t.hand ?? []), ...(t.battlefield ?? []), ...(t.library ?? Array<CardDef>(10).fill(forest))]);
  let s = createGame({
    seed: 1,
    seats: seats.map((t, i) => ({ deck: decks[i], commanders: t.commanders, commanderAlways: t.commanderAlways })),
    firstSeat: 0,
    libraryOrder: "asListed",
    mulligans: false,
    table: { startingHand: 0 },
    ...extra,
  }).state;
  const ev: GameEvent[] = [];
  seats.forEach((t, seat) => {
    const ids = s.zones.library[seat].slice().reverse(); // top first
    const nHand = t.hand?.length ?? 0;
    ids.slice(0, nHand).forEach((id) => ([s] = moveObject(s, ev, id, "hand")));
    ids.slice(nHand, nHand + (t.battlefield?.length ?? 0)).forEach((id) => {
      let nid: ObjectId;
      [s, nid] = moveObject(s, ev, id, "battlefield", { controller: seat });
      s = setObj(s, { ...byId(s, nid), summoningSick: !!t.sick });
    });
    if (t.life !== undefined) s = setSeat(s, seat, { life: t.life });
  });
  s = deepFreeze(s);
  return passUntil(s, (x) => x.turn.activeSeat === 0 && x.turn.step === "main1" && x.pendingDecision?.kind === "priority", 50);
}

/** The battlefield object named `name` controlled by `seat`. */
export function onField(s: GameState, name: string, seat: Seat, nth = 0): ObjectId {
  const ids = s.zones.battlefield.filter((id) => objName(s, id) === name && byId(s, id).controller === seat);
  if (ids[nth] === undefined) throw new Error(`no ${name} for seat ${seat} on the battlefield`);
  return ids[nth];
}

/** Everyone passes until the given decision kind is asked. */
export const passTo = (s: GameState, kind: string, limit = 200) => passUntil(s, (x) => x.pendingDecision?.kind === kind, limit);

/** Answers the pending decision (it must be accepted). */
export const answer = (s: GameState, choice: Choice) => act(s, { kind: "answer", decision: s.pendingDecision!.id, choice });

/** Answers the pending decision and expects a refusal; returns the reason. */
export function refusal(s: GameState, choice: Choice): string {
  const r = step(s, decider(s.pendingDecision!), { kind: "answer", decision: s.pendingDecision!.id, choice });
  if (!r.error) throw new Error("expected a refusal");
  expect(r.state).toBe(s);
  return r.error;
}
