import { describe, expect, it } from "vitest";
import { openSession, current } from "@/lib/engine/session";
import * as TC from "@/lib/engine/test-cards";
import type { CardDef } from "@/lib/engine/types";
import { deckCoverage, isBasicLand } from "./coverage";
import { cardDef, type GameCard } from "./defs";
import { advance, autoPass } from "./driver";
import { newMemo } from "./bot";

const deck = (): CardDef[] => [
  ...Array<CardDef>(17).fill(TC.FOREST),
  ...Array<CardDef>(17).fill(TC.MOUNTAIN),
  ...Array<CardDef>(8).fill(TC.BEARS),
  ...Array<CardDef>(8).fill(TC.HILL_GIANT),
  ...Array<CardDef>(4).fill(TC.COLOSSUS),
];

describe("coverage", () => {
  it("counts copies, covers basics, never rounds up to 100", () => {
    const rows = [
      { oracleId: "a", name: "Sol Ring", quantity: 1, typeLine: "Artifact" },
      { oracleId: "b", name: "Forest", quantity: 30, typeLine: "Basic Land — Forest" },
      { oracleId: "c", name: "Odd Card", quantity: 1, typeLine: "Creature — Elf" },
    ];
    const c = deckCoverage(rows, (id) => id === "a");
    expect(c).toMatchObject({ covered: 31, total: 32, pct: 96 });
    expect(c.missing.map((m) => m.name)).toEqual(["Odd Card"]);
    const big = Array.from({ length: 300 }, (_, i) => ({ oracleId: `x${i}`, name: `C${i}`, quantity: 1, typeLine: "Artifact" }));
    expect(deckCoverage(big, (id) => id !== "x0").pct).toBe(99);
    expect(deckCoverage(big, () => true).pct).toBe(100);
    expect(isBasicLand("Basic Snow Land — Island")).toBe(true);
    expect(isBasicLand("Land — Island")).toBe(false);
  });
});

describe("cardDef", () => {
  const base: GameCard = {
    oracleId: "o1",
    name: "Grizzly Bears",
    layout: "normal",
    image: null,
    script: null,
    faces: [{ name: "Grizzly Bears", mana_cost: "{1}{G}", type_line: "Creature — Bear", oracle_text: "", power: "2", toughness: "2", loyalty: null, defense: null, colors: ["G"] }],
  };
  it("builds printed faces", () => {
    const { def } = cardDef(base);
    expect(def.faces[0]).toMatchObject({ name: "Grizzly Bears", types: ["Creature"], subtypes: ["Bear"], power: "2" });
    expect(def.script).toBeNull();
  });
  it("sets a broken script aside and says so", () => {
    const r = cardDef({ ...base, script: { schema: "nope" } });
    expect(r.def.script).toBeNull();
    expect(r.error).toMatch(/Grizzly Bears/);
  });
});

describe("bots", () => {
  it("four bots finish a game, and a human seat is stopped only for real choices", () => {
    const { session } = openSession({ seed: 7, seats: [0, 1, 2, 3].map(() => ({ deck: deck(), commanders: [TC.LEGEND] })) });
    // Seat 0 is a bot too here: pass a human seat that doesn't exist.
    const memos = { 0: newMemo(1), 1: newMemo(2), 2: newMemo(3), 3: newMemo(4) };
    const r = advance(session, memos, 9, { stopAlways: false }, undefined, 20000);
    expect(r.error).toBeUndefined();
    const end = current(r.session);
    expect(end.over).toBe(true);
    expect(end.turn.number).toBeGreaterThan(4);
  }, 30000);

  it("stops for the human's mulligan, then their main phase", () => {
    const { session } = openSession({ seed: 3, seats: [0, 1].map(() => ({ deck: deck(), commanders: [TC.LEGEND] })) });
    const memos = { 1: newMemo(2) };
    const r = advance(session, memos, 0, { stopAlways: false });
    const s = current(r.session);
    expect(s.pendingDecision?.seat).toBe(0);
    expect(s.pendingDecision?.kind).toBe("mulligan");
    const keep = advance(r.session, r.memos, 0, { stopAlways: false }, { kind: "answer", decision: s.pendingDecision!.id, choice: { yes: false } });
    const t = current(keep.session);
    expect(t.pendingDecision?.seat).toBe(0);
    expect(autoPass(t, 0, { stopAlways: false })).toBe(false);
  });
});

describe("canAfford", () => {
  it("says no to a spell the lands can't pay for", async () => {
    const { canAfford } = await import("./driver");
    const { session } = openSession({ seed: 3, seats: [0, 1].map(() => ({ deck: deck(), commanders: [TC.COLOSSUS] })), mulligans: false });
    const s = current(session);
    const casts = s.pendingDecision?.kind === "priority" ? s.pendingDecision.options.filter((o) => o.kind === "cast") : [];
    // Turn 1, no lands: nothing with a cost is affordable.
    for (const c of casts) expect(canAfford(s, s.pendingDecision!.seat, c)).toBe(false);
  });
});
