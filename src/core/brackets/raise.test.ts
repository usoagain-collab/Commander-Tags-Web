import { describe, expect, it } from "vitest";
import type { CardSummary } from "@/core/deck/model";
import { TagTree } from "@/core/tags/tree";
import { canRaise, raisePlan, strongFor, type RaiseCard } from "./raise";

const tree = new TagTree({
  n: 1000,
  art_n: 1000,
  tags: [
    ["ramp", "ramp", 10, []],
    ["mana-rock", "mana rock", 10, [0]],
    ["tutor", "tutor", 10, []],
    ["ritual", "ritual", 10, []],
    ["draw", "draw", 10, []],
    ["removal", "removal", 10, []],
    ["sweeper", "sweeper", 10, []],
    ["protection", "protection", 10, []],
    ["recursion", "recursion", 10, []],
    ["scry", "scry", 10, []],
  ],
} as unknown as ConstructorParameters<typeof TagTree>[0]);

const card = (name: string, mv: number, tags: string[], over: Partial<CardSummary> = {}): RaiseCard =>
  ({ oracle_id: name, name, mana_value: mv, type_line: "Artifact", game_changer: false, edhrec_rank: null, tags, ...over }) as RaiseCard;

describe("raise a stat", () => {
  it("offers every part but Commander", () => {
    expect(canRaise("speed")).toBe(true);
    expect(canRaise("commander")).toBe(false);
    expect(raisePlan("commander", tree)).toBeNull();
  });

  it("Speed wants fast mana, rituals and cheap ramp, not slow ramp", () => {
    const plan = raisePlan("speed", tree)!;
    expect(plan.slugs).toEqual(expect.arrayContaining(["ramp", "mana-rock", "ritual"]));
    expect(plan.reason(card("Mana Crypt", 0, ["mana-rock"]))).toMatch(/Fast mana/);
    expect(plan.reason(card("Arcane Signet", 2, ["mana-rock"]))).toMatch(/Cheap ramp/);
    expect(plan.reason(card("Dark Ritual", 1, ["ritual"], { type_line: "Instant" }))).toMatch(/Ritual/);
    expect(plan.reason(card("Darksteel Ingot", 3, ["mana-rock"]))).toBeNull();
  });

  it("Consistency tells draw engines from one-shot draw", () => {
    const plan = raisePlan("consistency", tree)!;
    expect(plan.reason(card("Rhystic Study", 3, ["draw"], { type_line: "Enchantment" }))).toMatch(/engine/);
    expect(plan.reason(card("Night's Whisper", 2, ["draw"], { type_line: "Sorcery" }))).toBe("Card draw");
    expect(plan.reason(card("Preordain", 1, ["scry"], { type_line: "Sorcery" }))).toBe("Card selection");
  });

  it("Interaction marks free and cheap removal", () => {
    const plan = raisePlan("interaction", tree)!;
    expect(plan.reason(card("Deadly Rollick", 4, ["removal"], { type_line: "Instant" }))).toBe("Free interaction");
    expect(plan.reason(card("Swords to Plowshares", 1, ["removal"], { type_line: "Instant", instant_speed: true }))).toBe(
      "Cheap removal or counterspell at instant speed",
    );
    expect(plan.reason(card("Wrath of God", 4, ["sweeper"], { type_line: "Sorcery" }))).toBe("Board wipe");
  });

  it("Card quality asks for the deck's themes and keeps widely played cards", () => {
    const plan = raisePlan("quality", tree, ["tokens", "tokens"])!;
    expect(plan.slugs).toEqual(["tokens"]);
    expect(plan.reason(card("Staple", 2, [], { edhrec_rank: 40 }))).toMatch(/most played/);
    expect(plan.reason(card("Obscure", 2, [], { edhrec_rank: 9000 }))).toBeNull();
  });

  it("warns on cards strong for a low target; at 4 only the Game Changer count, never at 5", () => {
    const crypt = card("Mana Crypt", 0, ["mana-rock"], { game_changer: true });
    expect(strongFor(crypt, 3, 1, false)).toEqual(["Fast mana", "Game Changer (2 of 3)"]);
    // Over the limit is candidateIssues' job, not a soft warning.
    expect(strongFor(crypt, 3, 3, false)).toEqual(["Fast mana"]);
    expect(strongFor(crypt, 4, 0, false)).toEqual(["Game Changer (1 of 6)"]);
    expect(strongFor(crypt, 4, 6, false)).toEqual([]);
    expect(strongFor(crypt, 5, 0, false)).toEqual([]);
    expect(strongFor(card("Sol Ring", 1, ["mana-rock"]), 2, 0, false)).toEqual([]);
    expect(strongFor(card("Vampiric Tutor", 1, ["tutor"]), 2, 0, true)).toEqual(["Cheap tutor"]);
  });
});
