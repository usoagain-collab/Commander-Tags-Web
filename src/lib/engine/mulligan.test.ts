// London mulligan (103.5) with the free first mulligan in multiplayer (103.5c).

import { describe, expect, it } from "vitest";
import { step } from "./engine";
import { answer, byId, refusal, stacked } from "./test-helpers";
import { mixedDeck } from "./test-cards";
import type { GameState } from "./types";

const deck = () => mixedDeck(40);
const card = (s: GameState, id: number) => byId(s, id).cardId;
const hands = (s: GameState) => s.seatOrder.map((p) => s.zones.hand[p].length);
const start = (seats: number, extra = {}) => stacked(Array.from({ length: seats }, deck), { mulligans: true, ...extra });

describe("mulligans (103.5)", () => {
  it("multiplayer: players declare in turn order, take them together, and the first one is free (103.5c)", () => {
    let s = start(4);
    expect(hands(s)).toEqual([7, 7, 7, 7]);
    expect(s.pendingDecision).toMatchObject({ kind: "mulligan", seat: 0 });
    s = answer(s, { yes: true });
    expect(s.pendingDecision).toMatchObject({ kind: "mulligan", seat: 1 });
    s = answer(s, { yes: true });
    s = answer(s, { yes: false }); // seat 2 keeps
    expect(s.pendingDecision).toMatchObject({ kind: "mulligan", seat: 3 });
    s = answer(s, { yes: false });
    // Seats 0 and 1 took their free mulligan: new hands of 7, nothing on the bottom, and they declare again.
    expect(hands(s)).toEqual([7, 7, 7, 7]);
    expect(s.pendingDecision).toMatchObject({ kind: "mulligan", seat: 0 });
    s = answer(s, { yes: true });
    s = answer(s, { yes: false }); // seat 1 keeps 7
    // Seat 0's second mulligan counts: draw 7, put 1 on the bottom.
    expect(s.pendingDecision).toMatchObject({ kind: "bottomCards", seat: 0, min: 1, max: 1 });
    const bottom = card(s, s.zones.hand[0][2]);
    const chosen = s.zones.hand[0][2];
    s = answer(s, { objects: [chosen] });
    expect(card(s, s.zones.library[0][0])).toBe(bottom); // index 0 is the bottom
    expect(s.pendingDecision).toMatchObject({ kind: "mulligan", seat: 0 });
    s = answer(s, { yes: false });
    expect(hands(s)).toEqual([6, 7, 7, 7]);
    expect(s.mulligan).toBeNull();
    expect(s.pendingDecision).toMatchObject({ kind: "priority", seat: 0 });
    expect(s.turn).toMatchObject({ number: 1, activeSeat: 0 });
  });

  it("two players: the first mulligan isn't free", () => {
    let s = start(2);
    s = answer(s, { yes: true });
    s = answer(s, { yes: false });
    expect(s.pendingDecision).toMatchObject({ kind: "bottomCards", seat: 0, min: 1 });
    s = answer(s, { objects: s.zones.hand[0].slice(0, 1) });
    s = answer(s, { yes: false });
    expect(hands(s)).toEqual([6, 7]);
  });

  it("the table can turn the free mulligan off or on", () => {
    let s = start(3, { table: { freeMulligan: false } });
    s = answer(answer(answer(s, { yes: true }), { yes: false }), { yes: false });
    expect(s.pendingDecision).toMatchObject({ kind: "bottomCards", min: 1 });
    s = start(2, { table: { freeMulligan: true } });
    s = answer(answer(s, { yes: true }), { yes: false });
    expect(s.pendingDecision).toMatchObject({ kind: "mulligan", seat: 0 });
  });

  it("several cards go on the bottom in the order chosen, and wrong answers are refused", () => {
    let s = start(2);
    for (let i = 0; i < 3; i++) {
      s = answer(s, { yes: true });
      if (i === 0) s = answer(s, { yes: false }); // seat 1 keeps at once
      if (s.pendingDecision!.kind === "bottomCards") {
        const n = s.pendingDecision!.min!;
        s = answer(s, { objects: s.zones.hand[0].slice(0, n) });
      }
    }
    expect(s.pendingDecision).toMatchObject({ kind: "mulligan", seat: 0 });
    s = answer(s, { yes: true });
    expect(s.pendingDecision).toMatchObject({ kind: "bottomCards", min: 4 });
    const h = s.zones.hand[0];
    expect(refusal(s, { objects: h.slice(0, 3) })).toMatch(/exactly 4/);
    expect(refusal(s, { objects: [h[0], h[0], h[1], h[2]] })).toMatch(/twice/);
    expect(refusal(s, { objects: [h[0], h[1], h[2], s.zones.library[0][0]] })).toMatch(/from your hand/);
    const ids = [h[3], h[1], h[0], h[2]].map((id) => card(s, id));
    s = answer(s, { objects: [h[3], h[1], h[0], h[2]] });
    const lib = s.zones.library[0].map((id) => card(s, id));
    // The first one chosen went to the bottom first, so the last one chosen is now the bottom card.
    expect(lib.slice(0, 4)).toEqual(ids.slice().reverse()); // index 0 is the bottom
    s = answer(s, { yes: false });
    expect(hands(s)).toEqual([3, 7]);
  });

  it("no more mulligans once the opening hand would be zero cards", () => {
    let s = start(2, { table: { startingHand: 2 } });
    s = answer(s, { yes: true });
    s = answer(s, { yes: false });
    s = answer(s, { objects: s.zones.hand[0].slice(0, 1) });
    s = answer(s, { yes: true }); // second mulligan: both cards go to the bottom
    s = answer(s, { objects: s.zones.hand[0].slice(0, 2) });
    // Not asked again: the hand is zero cards and it is kept.
    expect(s.mulligan).toBeNull();
    expect(hands(s)).toEqual([0, 2]);
  });

  it("a player who concedes during mulligans is skipped", () => {
    let s = start(3);
    s = answer(s, { yes: true });
    const r = s.pendingDecision!;
    expect(r).toMatchObject({ seat: 1 });
    s = step(s, 1, { kind: "concede" }).state;
    expect(s.seats[1].lost).toBe(true);
    expect(s.pendingDecision).toMatchObject({ kind: "mulligan", seat: 2 });
    s = answer(s, { yes: false });
    expect(s.pendingDecision).toMatchObject({ kind: "mulligan", seat: 0 }); // seat 0 took its free one; declares again
    s = answer(s, { yes: false });
    expect(s.mulligan).toBeNull();
    expect(s.pendingDecision).toMatchObject({ kind: "priority", seat: 0 });
  });
});
