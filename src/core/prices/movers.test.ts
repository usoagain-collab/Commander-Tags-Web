import { describe, expect, it } from "vitest";
import { filterMovers, isNewPrinting, shareText, toMover, type MoverRow } from "./movers";

const row = (over: Partial<MoverRow> = {}): MoverRow => ({
  oracle_id: "a",
  name: "Card",
  released_at: "2020-01-01",
  color_identity: ["G"],
  type_line: "Creature",
  price_trend: { d7: 0.5, was7: 2, d30: -0.25, was30: 4 },
  normal: null,
  ...over,
});

describe("toMover", () => {
  it("reads the period's change and works out today's price", () => {
    expect(toMover(row(), 7)).toMatchObject({ was: 2, now: 3, share: 0.5 });
    expect(toMover(row(), 30)).toMatchObject({ was: 4, now: 3, share: -0.25 });
  });
  it("skips a card with no trend for the period", () => {
    expect(toMover(row({ price_trend: { d7: 0.1, was7: 1 } }), 30)).toBeNull();
    expect(toMover(row({ price_trend: null }), 7)).toBeNull();
  });
});

describe("isNewPrinting", () => {
  it("counts the last 60 days and future dates", () => {
    expect(isNewPrinting("2026-11-13", "2026-12-06")).toBe(true);
    expect(isNewPrinting("2027-01-10", "2026-12-06")).toBe(true);
    expect(isNewPrinting("2026-09-01", "2026-12-06")).toBe(false);
    expect(isNewPrinting(null, "2026-12-06")).toBe(false);
  });
});

describe("filterMovers", () => {
  const list = [
    toMover(row({ oracle_id: "new", released_at: "2026-12-01" }), 7)!,
    toMover(row({ oracle_id: "cheap", price_trend: { d7: 1, was7: 1 } }), 7)!,
    toMover(row({ oracle_id: "old" }), 7)!,
  ];
  it("keeps cards at or over the floor at either end", () => {
    expect(filterMovers(list, { minPrice: 2, leaveOutNew: false, today: "2026-12-06", limit: 10 }).map((m) => m.oracleId)).toEqual(["new", "cheap", "old"]);
    expect(filterMovers(list, { minPrice: 2.5, leaveOutNew: false, today: "2026-12-06", limit: 10 }).map((m) => m.oracleId)).toEqual(["new", "old"]);
  });
  it("leaves out new printings when asked, and stops at the limit", () => {
    expect(filterMovers(list, { minPrice: 1, leaveOutNew: true, today: "2026-12-06", limit: 1 }).map((m) => m.oracleId)).toEqual(["cheap"]);
  });
});

it("shareText signs the change", () => {
  expect(shareText(0.424)).toBe("+42%");
  expect(shareText(-0.18)).toBe("−18%");
});
