import { describe, expect, it } from "vitest";
import { isTokenPrint } from "./tokens";

describe("isTokenPrint (deck scanner, Dec 12, 2026)", () => {
  it("knows the Punchcard helper token by layout, set type or type line alone", () => {
    expect(isTokenPrint({ set_type: "token", layout: "double_faced_token", type_line: "Card // Card" })).toBe(true);
    expect(isTokenPrint({ layout: "double_faced_token" })).toBe(true);
    expect(isTokenPrint({ type_line: "Card // Card" })).toBe(true);
    expect(isTokenPrint({ type_line: "Card" })).toBe(true);
  });
  it("catches token and memorabilia sets and token layouts", () => {
    expect(isTokenPrint({ set_type: "memorabilia", layout: "normal", type_line: "Legendary Creature — Human" })).toBe(true);
    expect(isTokenPrint({ set_type: "expansion", layout: "token", type_line: "Token Creature — Soldier" })).toBe(true);
  });
  it("leaves real cards alone", () => {
    expect(isTokenPrint({ set_type: "commander", layout: "normal", type_line: "Artifact" })).toBe(false);
    expect(isTokenPrint({ set_type: "expansion", layout: "modal_dfc", type_line: "Sorcery // Land" })).toBe(false);
    expect(isTokenPrint({ set_type: "expansion", layout: "normal", type_line: "Creature — Cardinal" })).toBe(false);
    expect(isTokenPrint({})).toBe(false);
  });
});
