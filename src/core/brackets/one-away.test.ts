import { describe, expect, it } from "vitest";
import type { ComboRow } from "./evaluate";
import { combosOneAway, combosTwoAway, fromPair, fromTrio, missingCards, type NearCombo } from "./one-away";

const combo = (id: string, card_a: string, card_b: string, popularity: number | null = 10, requires = 0, results = ["Infinite mana"]): NearCombo =>
  fromPair({ id, card_a, card_b, results, bracket_tag: "S", requires, popularity } satisfies ComboRow);
const trio = (id: string, cards: string[], popularity = 10, results = ["Infinite damage"]): NearCombo =>
  fromTrio({ id, cards, results, bracket_tag: "P", requires: 0, popularity });

describe("combosOneAway", () => {
  const deck = new Set(["altar", "gravecrawler", "oracle"]);
  const any = () => true;

  it("lists combos where the deck has every piece but one, grouped by the missing card", () => {
    const groups = combosOneAway(
      [combo("1", "altar", "pit", 50), combo("2", "gravecrawler", "pit", 90), combo("3", "consult", "oracle", 70), combo("4", "altar", "gravecrawler")],
      deck,
      any,
    );
    expect(groups.map((g) => g.missing)).toEqual(["pit", "consult"]); // pit finishes two combos, so it comes first
    expect(groups[0].combos.map((c) => c.have)).toEqual([["gravecrawler"], ["altar"]]); // most played combo first
    expect(groups[0].popularity).toBe(90);
  });

  it("skips combos that need an extra piece, missing cards that aren't allowed, repeats and pairs with neither card", () => {
    const groups = combosOneAway(
      [combo("1", "altar", "pit", 5, 1), combo("2", "oracle", "red-card"), combo("3", "nobody", "else"), combo("5", "consult", "oracle"), combo("5", "consult", "oracle")],
      deck,
      (id) => id !== "red-card",
    );
    expect(groups).toEqual([{ missing: "consult", combos: [{ combo: combo("5", "consult", "oracle"), have: ["oracle"] }], popularity: 10, substitutes: [] }]);
  });

  it("keeps the most useful few", () => {
    const rows = Array.from({ length: 20 }, (_, i) => combo(String(i), "altar", `card${String(i).padStart(2, "0")}`, i));
    expect(combosOneAway(rows, deck, any, 3).map((g) => g.missing)).toEqual(["card19", "card18", "card17"]);
  });

  it("counts a three-card combo with two pieces in the deck", () => {
    const groups = combosOneAway([trio("t1", ["altar", "oracle", "bowl"])], deck, any);
    expect(groups[0]).toMatchObject({ missing: "bowl", combos: [{ have: ["altar", "oracle"] }] });
  });

  it("names substitutes: other cards that do the same job with the same deck cards", () => {
    const rows = [
      combo("1", "gravecrawler", "pit", 90, 0, ["Infinite death triggers"]),
      combo("2", "gravecrawler", "carrion", 40, 0, ["Infinite death triggers"]),
      combo("3", "gravecrawler", "ashnod", 60, 0, ["Infinite death triggers"]),
      combo("4", "gravecrawler", "other", 99, 0, ["Infinite mana"]),
      combo("5", "oracle", "carrion", 99, 0, ["Infinite death triggers"]),
    ];
    const groups = combosOneAway(rows, deck, any);
    const pit = groups.find((g) => g.missing === "pit")!;
    expect(pit.substitutes).toEqual(["carrion", "ashnod"]); // carrion's best combo is more played; "other" does another job
    expect(groups.find((g) => g.missing === "other")!.substitutes).toEqual([]);
  });
});

describe("combosTwoAway", () => {
  const deck = new Set(["altar"]);
  it("lists three-card combos with one piece in the deck, most played first, each missing pair once", () => {
    const out = combosTwoAway(
      [trio("a", ["altar", "x", "y"], 5), trio("b", ["altar", "y", "x"], 50), trio("c", ["altar", "z", "w"], 20), trio("d", ["q", "r", "s"], 99), combo("e", "altar", "pit", 99)],
      deck,
      () => true,
    );
    expect(out.map((t) => t.combo.id)).toEqual(["b", "c"]);
    expect(out[0]).toMatchObject({ have: "altar", missing: ["x", "y"] });
  });
  it("needs both missing cards allowed", () => {
    expect(combosTwoAway([trio("a", ["altar", "x", "red"])], deck, (id) => id !== "red")).toEqual([]);
  });
});

it("missingCards lists what near combos lack", () => {
  expect(missingCards([trio("a", ["altar", "x", "y"]), combo("b", "altar", "x")], new Set(["altar"]))).toEqual(["x", "y"]);
});
