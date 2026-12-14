import { describe, expect, it } from "vitest";
import { newGame, mulligan, setPinned, keep, type DeckCard } from "./game";
import { atLeastOne, choose, percent, pinOdds } from "./pin-odds";

describe("pin odds", () => {
  it("counts combinations", () => {
    expect(choose(5, 2)).toBe(10);
    expect(choose(99, 7)).toBeCloseTo(14887031544, -1);
    expect(choose(3, 4)).toBe(0);
  });

  it("finds one copy of a card in 7 of 99 about 7% of the time", () => {
    expect(atLeastOne(99, 1, 7)).toBeCloseTo(7 / 99, 6);
  });

  const library = [
    { oracleId: "sol", land: false, quantity: 1 },
    { oracleId: "sig", land: false, quantity: 1 },
    { oracleId: "forest", land: true, quantity: 37 },
    { oracleId: "other", land: false, quantity: 60 },
  ];

  it("gives each pin's chance, both together, and the keepable share of the rest", () => {
    const one = pinOdds(library, ["sol"]);
    expect(one.cards[0].opening).toBeCloseTo(7 / 99, 6);
    expect(one.cards[0].withMulligan).toBeCloseTo(1 - (92 / 99) ** 2, 6);
    expect(one.allPinned).toBeCloseTo(7 / 99, 6);
    expect(one.keepable).toBeGreaterThan(0.6);
    expect(one.keepable).toBeLessThan(0.8);
    const two = pinOdds(library, ["sol", "sig"]);
    expect(two.allPinned).toBeCloseTo((7 * 6) / (99 * 98), 6);
  });

  it("counts a pinned land toward the land range and ignores cards not in the library", () => {
    const withLand = pinOdds(library, ["forest", "missing"]);
    expect(withLand.cards).toHaveLength(1);
    expect(withLand.keepable).toBeGreaterThan(pinOdds(library, ["sol"]).keepable - 0.1);
  });

  it("formats tiny chances", () => {
    expect(percent(0.001)).toBe("under 1%");
    expect(percent(0.424)).toBe("42%");
  });
});

describe("pinned opening hands", () => {
  const deck: DeckCard[] = [
    { oracleId: "cmd", name: "Commander", image: null, typeLine: "Legendary Creature", quantity: 1, commander: true },
    { oracleId: "sol", name: "Sol Ring", image: null, typeLine: "Artifact", quantity: 1, commander: false },
    { oracleId: "forest", name: "Forest", image: null, typeLine: "Basic Land — Forest", quantity: 40, commander: false },
    { oracleId: "bear", name: "Bear", image: null, typeLine: "Creature", quantity: 58, commander: false },
  ];
  const hasSol = (g: ReturnType<typeof newGame>) => g.zones.hand.some((iid) => g.cards[iid].oracleId === "sol");

  it("puts the pinned card in every deal, mulligans included, and keeps 7 cards", () => {
    let g = setPinned(newGame(deck, 1), ["sol"]);
    expect(g.zones.hand).toHaveLength(7);
    expect(hasSol(g)).toBe(true);
    expect(g.zones.library).toHaveLength(92);
    for (let i = 0; i < 5; i++) {
      g = mulligan(g);
      expect(hasSol(g)).toBe(true);
      expect(g.zones.hand).toHaveLength(7);
    }
    expect(g.mulligans).toBe(5);
  });

  it("starts a new game with the pins and unpins cleanly", () => {
    const g = newGame(deck, 7, true, ["sol"]);
    expect(hasSol(g)).toBe(true);
    const off = setPinned(g, []);
    expect(off.pinned).toBeUndefined();
    expect(off.zones.hand.length + off.zones.library.length).toBe(99);
  });

  it("does nothing once the hand is kept", () => {
    const kept = keep(newGame(deck, 3));
    expect(setPinned(kept, ["sol"])).toBe(kept);
  });
});
