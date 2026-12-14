import { describe, expect, it } from "vitest";
import type { OwnedRow, PrintingInfo } from "./collection";
import type { CardSummary } from "./model";
import { describeRule, emptyRule, matchesRule, parseSets, rarityKey, readTradeRule, rowsForBinder, tradeChanges, tradeRows, type RuleContext, type TradeRule } from "./trade-rules";
import { readLocations } from "./locations";

const SOL = "11111111-1111-1111-1111-111111111111";
const BOLT = "22222222-2222-2222-2222-222222222222";
const P1 = "33333333-3333-3333-3333-333333333333";
const card = (oracle_id: string, over: Partial<CardSummary>) =>
  ({ oracle_id, name: "Card", type_line: "Artifact", color_identity: [], mana_value: 1, price_usd: 1, game_changer: false, ...over }) as CardSummary;
const cards: Record<string, CardSummary> = {
  [SOL]: card(SOL, { name: "Sol Ring", type_line: "Artifact", color_identity: [], mana_value: 1, price_usd: 2, game_changer: true }),
  [BOLT]: card(BOLT, { name: "Lightning Bolt", type_line: "Instant", color_identity: ["R"], mana_value: 1, price_usd: 1 }),
};
const info = (set: string, usd: number): PrintingInfo => ({ set, set_name: set, number: "1", illustration_id: null, finishes: ["nonfoil", "foil"], usd, usd_foil: usd * 3, usd_etched: null });
const row = (over: Partial<OwnedRow>): OwnedRow => ({ oracle_id: SOL, printing_id: null, finish: "nonfoil", quantity: 1, printing_info: null, location_id: null, ...over });
const ctx = (rarities: Record<string, string> = {}): RuleContext => ({ priceSource: "tcgplayer", rarity: (r) => rarities[rarityKey(r)] });
const rule = (over: Partial<TradeRule>): TradeRule => ({ ...emptyRule(), ...over });

describe("readTradeRule", () => {
  it("drops unknown values and keeps good ones", () => {
    const r = readTradeRule({ colors: ["U", "X", "U"], colorMode: "nope", priceMin: -3, priceMax: 20, sets: ["MH3", "bad set!"], rarities: ["rare", "epic"], source: "all", rest: "yes" });
    expect(r.colors).toEqual(["U"]);
    expect(r.colorMode).toBe("any");
    expect(r.priceMin).toBeNull();
    expect(r.priceMax).toBe(20);
    expect(r.sets).toEqual(["mh3"]);
    expect(r.rarities).toEqual(["rare"]);
    expect(r.source).toBe("all");
    expect(r.rest).toBe(false);
  });
  it("reads set codes from typed text", () => {
    expect(parseSets("MH3, ltr  cmm;x")).toEqual(["mh3", "ltr", "cmm"]);
  });
});

describe("matchesRule", () => {
  const sol = row({ oracle_id: SOL, printing_id: P1, printing_info: info("cmm", 2) });
  const bolt = row({ oracle_id: BOLT, finish: "foil", printing_id: "p-bolt", printing_info: info("2xm", 1) });
  const m = (r: TradeRule, x: OwnedRow, c = ctx()) => matchesRule(r, x, cards[x.oracle_id], c);
  it("checks color identity in every mode", () => {
    expect(m(rule({ colorMode: "colorless" }), sol)).toBe(true);
    expect(m(rule({ colorMode: "colorless" }), bolt)).toBe(false);
    expect(m(rule({ colorMode: "within", colors: ["R", "G"] }), sol)).toBe(true);
    expect(m(rule({ colorMode: "within", colors: ["R", "G"] }), bolt)).toBe(true);
    expect(m(rule({ colorMode: "exactly", colors: ["R", "G"] }), bolt)).toBe(false);
    expect(m(rule({ colorMode: "exactly", colors: ["R"] }), bolt)).toBe(true);
    expect(m(rule({ colorMode: "including", colors: ["R"] }), sol)).toBe(false);
    expect(m(rule({ colorMode: "multicolor" }), bolt)).toBe(false);
  });
  it("prices one copy in its own printing and finish", () => {
    expect(m(rule({ priceMin: 2.5 }), bolt)).toBe(true); // foil: 3 dollars
    expect(m(rule({ priceMax: 2.5 }), bolt)).toBe(false);
    expect(m(rule({ priceMin: 1, priceMax: 2 }), sol)).toBe(true);
  });
  it("matches sets, rarity, type, mana value, finish, name and Game Changers", () => {
    expect(m(rule({ sets: ["cmm"] }), sol)).toBe(true);
    expect(m(rule({ sets: ["cmm"] }), row({ oracle_id: SOL }))).toBe(false);
    expect(m(rule({ rarities: ["uncommon"] }), sol, ctx({ [P1]: "uncommon" }))).toBe(true);
    expect(m(rule({ rarities: ["rare"] }), sol, ctx({ [P1]: "uncommon" }))).toBe(false);
    expect(m(rule({ rarities: ["rare"] }), sol)).toBe(false);
    expect(m(rule({ types: ["Instant", "Sorcery"] }), bolt)).toBe(true);
    expect(m(rule({ types: ["Creature"] }), bolt)).toBe(false);
    expect(m(rule({ mvMin: 2 }), bolt)).toBe(false);
    expect(m(rule({ finish: "foil" }), bolt)).toBe(true);
    expect(m(rule({ finish: "nonfoil" }), bolt)).toBe(false);
    expect(m(rule({ name: "bolt" }), bolt)).toBe(true);
    expect(m(rule({ gameChanger: true }), sol)).toBe(true);
    expect(m(rule({ gameChanger: true }), bolt)).toBe(false);
  });
});

describe("trade binders", () => {
  const rows = [
    row({ oracle_id: SOL, quantity: 3, for_trade: 2, location_id: "box" }),
    row({ oracle_id: BOLT, quantity: 4, for_trade: 0 }),
    row({ oracle_id: BOLT, quantity: 1, for_trade: 1, finish: "foil", location_id: "box" }),
  ];
  const red = { id: "red", rule: rule({ colorMode: "including", colors: ["R"] }) };
  const rest = { id: "rest", rule: rule({ rest: true }) };
  const smart = { id: "smart", rule: rule({ source: "all", types: ["Instant"] }) };
  const all = [red, rest, smart];
  it("shows only copies for trade, cut to their count", () => {
    expect(tradeRows(rows).map((r) => r.quantity)).toEqual([2, 1]);
    expect(rowsForBinder(red, all, rows, cards, ctx()).map((r) => [r.oracle_id, r.quantity])).toEqual([[BOLT, 1]]);
  });
  it("a catch-all binder takes what no other trade binder does", () => {
    expect(rowsForBinder(rest, all, rows, cards, ctx()).map((r) => [r.oracle_id, r.quantity])).toEqual([[SOL, 2]]);
  });
  it("a whole-collection binder shows every copy that matches", () => {
    expect(rowsForBinder(smart, all, rows, cards, ctx()).reduce((n, r) => n + r.quantity, 0)).toBe(5);
  });
  it("leaves out cards whose details have not loaded", () => {
    expect(rowsForBinder(red, all, rows, {}, ctx())).toEqual([]);
  });
  it("marks copies, kept between 0 and the row size", () => {
    expect(tradeChanges(rows, (r) => r.quantity + 5).map((c) => c.forTrade)).toEqual([3, 4, 1]);
    expect(tradeChanges(rows, () => 0).every((c) => c.forTrade === 0 && c.quantity > 0)).toBe(true);
  });
  it("says what a rule takes", () => {
    expect(describeRule(rule({ colorMode: "within", colors: ["U", "B"], priceMin: 5, rarities: ["rare", "mythic"] }))).toBe("Fits in UB · $5+ · Rare, Mythic");
    expect(describeRule(rule({}))).toBe("Every card");
    expect(describeRule(rule({ rest: true }))).toMatch(/no other trade binder/);
  });
  it("reads trade binders from location rows with their rule", () => {
    const [l] = readLocations([{ id: "t", name: "Trades", kind: "trade", style: {}, sort: 1, rule: { priceMin: 10 } }]);
    expect(l.kind).toBe("trade");
    expect(l.rule?.priceMin).toBe(10);
    expect(l.style.layout).toBe("pages");
  });
});
