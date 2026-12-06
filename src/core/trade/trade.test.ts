import { describe, expect, it } from "vitest";
import {
  cardsValue,
  emptyOffer,
  eventLine,
  offerError,
  offerFromTrade,
  offerItems,
  readMyTrades,
  readTrade,
  readTrader,
  readTraders,
  setLine,
  statusLine,
  tradeError,
  type TradeCard,
} from "./trade";

const card = (oracle_id: string, quantity = 1, extra: Partial<TradeCard> = {}): TradeCard => ({
  oracle_id,
  printing_id: null,
  finish: "nonfoil",
  quantity,
  printing_info: null,
  ...extra,
});

describe("offers", () => {
  it("adds, changes and removes lines, capped at what the giver has", () => {
    let o = setLine(emptyOffer(), "get", card("a"), 3, 2);
    expect(o.get).toEqual([card("a", 2)]);
    o = setLine(o, "get", card("a"), 1, 2);
    expect(o.get).toEqual([card("a", 1)]);
    o = setLine(o, "give", card("b", 1, { finish: "foil" }), 1, 5);
    o = setLine(o, "give", card("b"), 1, 5);
    expect(o.give).toHaveLength(2); // foil and nonfoil are different lines
    o = setLine(o, "get", card("a"), 0, 2);
    expect(o.get).toEqual([]);
    expect(setLine(emptyOffer(), "get", card("a"), 500, 500).get[0].quantity).toBe(99);
  });

  it("turns an offer into database items and back", () => {
    const o = setLine(setLine(emptyOffer(), "give", card("a"), 1, 1), "get", card("b", 1, { printing_id: "p" }), 2, 4);
    expect(offerItems(o)).toEqual([
      { from: "me", oracle_id: "a", printing_id: null, finish: "nonfoil", quantity: 1 },
      { from: "them", oracle_id: "b", printing_id: "p", finish: "nonfoil", quantity: 2 },
    ]);
    const back = offerFromTrade([{ ...card("a"), from_me: true }, { ...card("b", 2, { printing_id: "p" }), from_me: false }]);
    expect(back).toEqual(o);
  });

  it("needs at least one card", () => {
    expect(offerError(emptyOffer())).toMatch(/at least one/);
    expect(offerError(setLine(emptyOffer(), "get", card("a"), 1, 1))).toBeNull();
  });

  it("totals with the printing price in its finish, else the card price", () => {
    const info = { usd: 2, usd_foil: 5 } as unknown as TradeCard["printing_info"];
    const cards = [card("a", 2, { printing_info: info }), card("a", 1, { printing_info: info, finish: "foil" }), card("b", 3)];
    expect(cardsValue(cards, (id) => (id === "b" ? 0.5 : 1))).toBeCloseTo(2 * 2 + 5 + 1.5);
  });
});

describe("readers", () => {
  it("reads a trade page and drops bad rows", () => {
    const t = readTrader({
      user_id: "u",
      name: " ",
      cards: [{ oracle_id: "a", quantity: 2, finish: "foil" }, { quantity: 1 }, { oracle_id: "z", quantity: 0 }],
      wants: [{ oracle_id: "b" }],
    });
    expect(t?.name).toBeNull();
    expect(t?.cards).toEqual([card("a", 2, { finish: "foil" })]);
    expect(t?.wants).toEqual([{ oracle_id: "b", quantity: 1 }]);
    expect(readTrader(null)).toBeNull();
  });

  it("reads lists", () => {
    expect(readTraders([{ user_id: "u", for_trade: "3", they_have: 1 }, {}])).toEqual([
      { user_id: "u", name: null, avatar_url: null, area: null, for_trade: 3, they_have: 1, they_want: 0 },
    ]);
    expect(readMyTrades([{ id: "t", other_id: "o", status: "weird", my_turn: true }])[0]).toMatchObject({ status: "open", my_turn: true });
  });

  it("reads one trade", () => {
    const t = readTrade({
      id: "t",
      status: "accepted",
      other: { user_id: "o", name: "Bob" },
      items: [{ oracle_id: "a", quantity: 1, from_me: true }],
      events: [{ kind: "offer", mine: true }],
    });
    expect(t?.items[0].from_me).toBe(true);
    expect(t?.events[0].kind).toBe("offer");
    expect(readTrade({ id: "t" })).toBeNull();
  });
});

describe("words", () => {
  it("says where a trade stands", () => {
    const base = { status: "open" as const, my_turn: true, i_received: false, they_received: false };
    expect(statusLine(base)).toBe("Your turn to answer");
    expect(statusLine({ ...base, my_turn: false })).toBe("Waiting for their answer");
    expect(statusLine({ ...base, status: "accepted", i_received: true })).toMatch(/Waiting for them/);
    expect(eventLine({ kind: "counter", mine: false, system: false, body: null, at: "" })).toBe("They sent a counter offer");
  });

  it("keeps database messages people can read and hides internal ones", () => {
    expect(tradeError("They have 0 of Sol Ring for trade.", "x")).toBe("They have 0 of Sol Ring for trade.");
    expect(tradeError("function public.propose_trade does not exist", "Trading is not switched on yet.")).toBe("Trading is not switched on yet.");
  });
});
