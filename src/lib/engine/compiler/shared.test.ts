import { describe, expect, it } from "vitest";
import { formatShared, sharedReport, signature, type ScriptFile } from "./shared";

const tapped = { kind: "replacement", text: "This enters tapped.", replace: { enterTapped: true } };
const script = (name: string, abilities: unknown[]): ScriptFile => ({ oracleId: name, name, faces: [{ abilities: abilities as never }] });

describe("shared pieces report", () => {
  it("ignores printed text and key order in signatures", () => {
    expect(signature({ b: 1, a: 2, text: "x" })).toBe(signature({ a: 2, b: 1, text: "y" }));
  });

  it("finds an ability written out in 3+ scripts, skipping keywords and plain mana", () => {
    const kw = { kind: "keyword", keyword: "flying" };
    const mana = { kind: "mana", cost: "tap", add: "G", text: "{T}: Add {G}." };
    const finds = sharedReport([script("A", [tapped, kw, mana]), script("B", [tapped, kw, mana]), script("C", [{ ...tapped, text: "Other words." }, kw, mana])], []);
    expect(finds).toHaveLength(1);
    expect(finds[0]).toMatchObject({ kind: "repeatedAbility", cards: ["A", "B", "C"] });
  });

  it("flags built-in tokens defined by hand and repeated tokens", () => {
    const treasure = { kind: "triggered", effect: { createToken: { token: { name: "Treasure", types: ["artifact"] } } } };
    const wolf = { kind: "triggered", effect: { createToken: { token: { name: "Wolf", types: ["creature"], power: 2, toughness: 2 } } } };
    const finds = sharedReport([script("A", [treasure, wolf]), script("B", [wolf])], ["Treasure"]);
    expect(finds.map((f) => [f.kind, f.label])).toEqual([
      ["builtInToken", "Treasure"],
      ["repeatedToken", "Wolf"],
    ]);
    expect(formatShared(finds)).toContain("## Built-in tokens defined by hand (1)");
  });
});
