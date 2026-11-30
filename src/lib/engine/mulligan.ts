// The London mulligan (103.5), with the first mulligan free in multiplayer games (103.5c).
//
// The starting player declares first, then each other player in turn order. Everyone who chose to take a
// mulligan then does it at the same time: shuffles their hand into their library, draws a new hand, and
// puts one card on the bottom for each mulligan that counts. Players who kept are done; the rest declare
// again, until nobody takes a mulligan. A player can't take another mulligan once their hand would be
// zero cards.

import { RULES } from "./rules-refs";
import { shuffled } from "./rng";
import { nextDecisionId } from "./state";
import { drawCard, moveObject } from "./replace";
import { faceKeyword } from "./lang/abilities";
import { pmapGet } from "./pmap";
import type { Choice, Decision, GameEvent, GameState, MulliganState, Seat } from "./types";

type Then = (s: GameState) => GameState;

/** Cards that go on the bottom for this many mulligans taken (103.5, 103.5c). */
export function bottomCount(m: MulliganState, seat: Seat): number {
  const n = m.taken[seat] ?? 0;
  return Math.max(0, m.freeFirst ? n - 1 : n);
}

function inTurnOrder(s: GameState): Seat[] {
  const first = s.gameMemory.firstSeat;
  const order = s.seatOrder;
  const i = order.indexOf(first);
  return [...order.slice(i), ...order.slice(0, i)].filter((p) => !s.seats[p].lost);
}

export function startMulligans(s: GameState, ev: GameEvent[], then: Then): GameState {
  const freeFirst = s.table.freeMulligan ?? s.seatOrder.length > 2;
  const m: MulliganState = { taken: {}, kept: [], toDeclare: inTurnOrder(s), going: [], toBottom: [], freeFirst };
  return next({ ...s, mulligan: m }, ev, then);
}

function ask(s0: GameState, d: Omit<Decision, "id">): GameState {
  const [s, id] = nextDecisionId(s0);
  return { ...s, pendingDecision: { ...d, id } };
}

/** Asks the next question, or does the simultaneous part of the mulligan, or ends it. */
function next(s0: GameState, ev: GameEvent[], then: Then): GameState {
  let s = s0;
  for (let guard = 0; guard < 1000; guard++) {
    const m = s.mulligan!;
    const live = (p: Seat) => !s.seats[p].lost;
    const toBottom = m.toBottom.filter(live);
    if (toBottom.length) {
      const seat = toBottom[0];
      const n = Math.min(bottomCount(m, seat), s.zones.hand[seat].length);
      if (n === 0) {
        s = { ...s, mulligan: { ...m, toBottom: toBottom.slice(1) } };
        continue;
      }
      return ask(s, {
        seat,
        kind: "bottomCards",
        prompt: `Put ${n} card${n === 1 ? "" : "s"} on the bottom of your library (the first one chosen goes on the bottom first)`,
        options: [],
        candidates: s.zones.hand[seat].slice(),
        min: n,
        max: n,
        ordered: true,
        default: { objects: s.zones.hand[seat].slice(0, n) },
        hiddenFromOthers: true,
      });
    }
    const toDeclare = m.toDeclare.filter(live);
    if (toDeclare.length) {
      const seat = toDeclare[0];
      const handLeft = s.table.startingHand - bottomCount(m, seat);
      if (handLeft <= 0) {
        // 103.5: no more mulligans once the hand would be zero cards.
        s = keep(s, ev, seat);
        continue;
      }
      return ask(s, {
        seat,
        kind: "mulligan",
        prompt: (m.taken[seat] ?? 0) === 0 ? "Keep this hand, or take a mulligan?" : "Keep this hand, or take another mulligan?",
        options: [],
        default: { yes: false },
        hiddenFromOthers: false,
      });
    }
    const going = m.going.filter(live);
    if (going.length) {
      s = takeMulligans(s, ev, going);
      continue;
    }
    // 103.5: nobody took a mulligan this round; every hand is an opening hand.
    // 103.6, 103.6a: then the starting player, and each other player in turn order, may put cards that say so onto the battlefield.
    // engine 0.28.0 (103.6a): "If you do, exile a card from your hand" (Gemstone Caverns), once per such card
    const owing = (m.openingExile ?? []).filter(live);
    if (owing.length) {
      const seat = owing[0];
      s = { ...s, mulligan: { ...m, openingExile: owing.slice(1) } };
      if (!s.zones.hand[seat].length) continue;
      return ask(s, {
        seat,
        kind: "chooseObjects",
        purpose: "openingHandExile",
        prompt: "Exile a card from your hand (103.6a)",
        options: [],
        candidates: s.zones.hand[seat].slice(),
        min: 1,
        max: 1,
        default: { objects: [s.zones.hand[seat][0]] },
        hiddenFromOthers: true,
      });
    }
    const opening = (m.openingHand ?? inTurnOrder(s)).filter(live);
    if (opening.length) {
      const seat = opening[0];
      // engine 0.28.0: notStarting: "if ... you're not the starting player" (Gemstone Caverns)
      const starting = inTurnOrder(s)[0] === seat;
      const cards = s.zones.hand[seat].filter((id) => {
        const k = faceKeyword(pmapGet(s.objects, id)!, 0, "beginOnBattlefield");
        return !!k && !(k.notStarting === true && starting);
      });
      s = { ...s, mulligan: { ...m, openingHand: opening.slice(1) } };
      if (!cards.length) continue;
      return ask(s, {
        seat,
        kind: "chooseObjects",
        purpose: "openingHand",
        prompt: "Begin the game with any of these cards on the battlefield? (103.6a)",
        options: [],
        candidates: cards,
        min: 0,
        max: cards.length,
        default: { objects: [] },
        hiddenFromOthers: true,
      });
    }
    return then({ ...s, mulligan: null });
  }
  throw new Error(`mulligans didn't finish (${RULES.loopGuard})`);
}

function keep(s: GameState, ev: GameEvent[], seat: Seat): GameState {
  const m = s.mulligan!;
  ev.push({ type: "keep", seat, cards: s.zones.hand[seat].length });
  return { ...s, mulligan: { ...m, kept: [...m.kept, seat], toDeclare: m.toDeclare.filter((p) => p !== seat) } };
}

/** Everyone who declared a mulligan takes it at once (103.5): hand into library, shuffle, draw a new hand. */
function takeMulligans(s0: GameState, ev: GameEvent[], seats: Seat[]): GameState {
  let s = s0;
  const m = s.mulligan!;
  const taken = { ...m.taken };
  for (const seat of seats) {
    for (const id of s.zones.hand[seat].slice()) [s] = moveObject(s, ev, id, "library");
    const [order, rng] = shuffled(s.zones.library[seat], s.rng);
    s = { ...s, rng, zones: { ...s.zones, library: { ...s.zones.library, [seat]: order } } };
    ev.push({ type: "shuffle", seat });
    for (let i = 0; i < s.table.startingHand; i++) s = drawCard(s, ev, seat);
    taken[seat] = (taken[seat] ?? 0) + 1;
    ev.push({ type: "mulligan", seat, count: taken[seat] });
  }
  // Opening hands are dealt, not drawn for 704.5b.
  for (const seat of seats) if (s.seats[seat].drewFromEmpty) s = { ...s, seats: { ...s.seats, [seat]: { ...s.seats[seat], drewFromEmpty: false } } };
  return { ...s, mulligan: { ...m, taken, going: [], toBottom: seats.slice(), toDeclare: seats.slice() } };
}

/** Takes an answer to a mulligan question. A string is a refusal. */
export function answerMulligan(s0: GameState, ev: GameEvent[], d: Decision, choice: Choice, then: Then): GameState | string {
  let s: GameState = { ...s0, pendingDecision: null };
  const m = s.mulligan!;
  if (d.kind === "mulligan") {
    if (!("yes" in choice)) return "answer yes (take a mulligan) or no (keep)";
    if (!choice.yes) s = keep(s, ev, d.seat);
    else s = { ...s, mulligan: { ...m, going: [...m.going, d.seat], toDeclare: m.toDeclare.filter((p) => p !== d.seat) } };
    return next(s, ev, then);
  }
  if (d.kind === "bottomCards") {
    if (!("objects" in choice)) return "choose the cards to put on the bottom";
    const picked = choice.objects;
    if (new Set(picked).size !== picked.length) return "a card was chosen twice";
    if (picked.length !== d.min) return `choose exactly ${d.min}`;
    if (!picked.every((id) => s.zones.hand[d.seat].includes(id))) return "you can only put cards from your hand on the bottom";
    for (const id of picked) [s] = moveObject(s, ev, id, "library", { bottom: true });
    s = { ...s, mulligan: { ...m, toBottom: m.toBottom.filter((p) => p !== d.seat) } };
    return next(s, ev, then);
  }
  if (d.kind === "chooseObjects" && d.purpose === "openingHand") {
    if (!("objects" in choice)) return "choose the cards to begin the game with on the battlefield";
    const picked = choice.objects;
    if (new Set(picked).size !== picked.length) return "a card was chosen twice";
    if (!picked.every((id) => (d.candidates ?? []).includes(id) && s.zones.hand[d.seat].includes(id))) return "only cards from your opening hand that allow it (103.6a)";
    const owe: Seat[] = [];
    for (const id of picked) {
      // engine 0.28.0: "with a luck counter on it" (counters) and "If you do, exile a card from your hand" (exileFromHand)
      const k = faceKeyword(pmapGet(s.objects, id)!, 0, "beginOnBattlefield");
      const counters = (k?.counters as Record<string, number> | undefined) ?? undefined;
      [s] = moveObject(s, ev, id, "battlefield", counters ? { counters } : {});
      for (let i = 0; i < ((k?.exileFromHand as number | undefined) ?? 0); i++) owe.push(d.seat);
    }
    if (owe.length) s = { ...s, mulligan: { ...s.mulligan!, openingExile: [...(s.mulligan!.openingExile ?? []), ...owe] } };
    return next(s, ev, then);
  }
  if (d.kind === "chooseObjects" && d.purpose === "openingHandExile") {
    if (!("objects" in choice) || choice.objects.length !== 1) return "choose one card from your hand to exile";
    const [id] = choice.objects;
    if (!s.zones.hand[d.seat].includes(id)) return "only a card from your hand";
    [s] = moveObject(s, ev, id, "exile");
    return next(s, ev, then);
  }
  return "not a mulligan question";
}

/** After a player left mid-mulligan: carry on with whoever is next. */
export function resumeMulligans(s: GameState, ev: GameEvent[], then: Then): GameState {
  return next(s, ev, then);
}
