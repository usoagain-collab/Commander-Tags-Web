// Auto-pay with mana abilities that cost mana (Signets, filter lands) and ones that do something else (pain lands).
import { describe, expect, it } from "vitest";
import { emptyPool, parseCost, paymentsFrom, planAutoPay, type ManaSource } from "./mana";

const land = (object: number, ...colors: ("W" | "U" | "B" | "R" | "G" | "C")[]): ManaSource => ({ object, options: colors.map((c) => ({ ability: 0, bundle: [c] })) });

describe("planAutoPay", () => {
  it("uses a Signet when lands alone can't pay: Forest + Azorius Signet pays {W}{U}", () => {
    const signet: ManaSource = { object: 2, options: [{ ability: 0, bundle: ["W", "U"], cost: "{1}" }] };
    const plan = planAutoPay(emptyPool(), parseCost("{W}{U}"), [land(1, "G"), signet]);
    expect(plan).toEqual([
      { object: 1, ability: 0, bundle: ["G"] },
      { object: 2, ability: 0, bundle: ["W", "U"], paid: { ...emptyPool(), G: 1 } },
    ]);
  });

  it("doesn't touch a Signet when lands can pay", () => {
    const signet: ManaSource = { object: 2, options: [{ ability: 0, bundle: ["W", "U"], cost: "{1}" }] };
    expect(planAutoPay(emptyPool(), parseCost("{1}"), [land(1, "G"), signet])).toEqual([{ object: 1, ability: 0, bundle: ["G"] }]);
  });

  it("chains two Signets off one land: three mana", () => {
    const a: ManaSource = { object: 2, options: [{ ability: 0, bundle: ["W", "U"], cost: "{1}" }] };
    const b: ManaSource = { object: 3, options: [{ ability: 0, bundle: ["B", "R"], cost: "{1}" }] };
    const plan = planAutoPay(emptyPool(), parseCost("{3}"), [land(1, "G"), a, b]);
    expect(plan?.map((p) => p.object)).toEqual([1, 2, 3]);
  });

  it("can't pay a Signet's own cost with the Signet's mana", () => {
    const signet: ManaSource = { object: 2, options: [{ ability: 0, bundle: ["W", "U"], cost: "{1}" }] };
    expect(planAutoPay(emptyPool(), parseCost("{W}"), [signet])).toBeNull();
  });

  it("taps a pain land's painless {C} first, and its painful color only when needed", () => {
    const pain: ManaSource = { object: 1, options: [{ ability: 0, bundle: ["C"] }, { ability: 1, bundle: ["W"], effect: true }, { ability: 2, bundle: ["U"], effect: true }] };
    expect(planAutoPay(emptyPool(), parseCost("{1}"), [pain])).toEqual([{ object: 1, ability: 0, bundle: ["C"] }]);
    expect(planAutoPay(emptyPool(), parseCost("{U}"), [pain])).toEqual([{ object: 1, ability: 2, bundle: ["U"] }]);
  });
});

describe("paymentsFrom", () => {
  it("lists each different pool left after paying", () => {
    const pool = { ...emptyPool(), G: 1, W: 1 };
    expect(paymentsFrom(pool, parseCost("{1}")).length).toBe(2);
    expect(paymentsFrom(pool, parseCost("{G/W}")).length).toBe(2);
    expect(paymentsFrom(pool, parseCost("{U}"))).toEqual([]);
  });
});
