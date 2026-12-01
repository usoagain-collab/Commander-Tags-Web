import { describe, expect, it } from "vitest";
import type { CardSummary, DeckLine } from "@/core/deck/model";
import { bracketSections, candidateIssues, estimateBracket, estimateLabel, overTarget, type BracketEstimate, type ComboRow } from "./evaluate";

const line = (name: string, extra: Partial<CardSummary> = {}, quantity = 1): DeckLine => ({
  board: "main",
  quantity,
  card: {
    oracle_id: name,
    name,
    mana_cost: null,
    mana_value: 2,
    type_line: "Sorcery",
    color_identity: [],
    image_normal: null,
    image_art_crop: null,
    price_usd: null,
    edhrec_rank: null,
    commander_legal: true,
    game_changer: false,
    max_copies: 1,
    can_be_commander: false,
    layout: "normal",
    counts_as_land: false,
    ...extra,
  },
});
const gc = (name: string) => line(name, { game_changer: true });
const tags: Record<string, string[]> = { Armageddon: ["mass-land-denial"], "Time Warp": ["extra-turn"], "Temporal Manipulation": ["extra-turn"], "Walk the Aeons": ["extra-turn"] };
const combo = (a: string, b: string, tag: string | null, requires = 0): ComboRow => ({
  id: `${a}-${b}`,
  card_a: a,
  card_b: b,
  results: ["Win the game"],
  bracket_tag: tag,
  requires,
  popularity: 100,
});
const run = (lines: DeckLine[], combos: ComboRow[] = []) =>
  estimateBracket({
    lines,
    tagsOf: (id) => tags[id] ?? [],
    massLandDenialTags: new Set(["mass-land-denial"]),
    extraTurnTags: new Set(["extra-turn"]),
    combos,
  });

describe("estimateBracket", () => {
  it("a plain deck fits brackets 1-2", () => {
    const e = run([line("Cultivate"), line("Forest", {}, 30)]);
    expect(e.floor).toBe(1);
    expect(estimateLabel(e.floor)).toBe("2 or lower");
  });

  it("Game Changers: 1-3 means bracket 3, 4+ means bracket 4", () => {
    expect(run([gc("Rhystic Study")]).floor).toBe(3);
    expect(run([gc("A"), gc("B"), gc("C")]).floor).toBe(3);
    const e = run([gc("A"), gc("B"), gc("C"), gc("D")]);
    expect(e.floor).toBe(4);
    expect(e.findings[0].label).toBe("4 Game Changers (up to 3 in bracket 3)");
  });

  it("any mass land denial means bracket 4", () => {
    const e = run([line("Armageddon")]);
    expect(e.floor).toBe(4);
    expect(e.findings[0].kind).toBe("mass-land-denial");
  });

  it("extra turns: none in 1, up to 2 in 2-3, 3+ means 4", () => {
    expect(run([line("Time Warp")]).floor).toBe(2);
    expect(run([line("Time Warp"), line("Temporal Manipulation")]).floor).toBe(2);
    expect(run([line("Time Warp"), line("Temporal Manipulation"), line("Walk the Aeons")]).floor).toBe(4);
  });

  it("two-card combos follow Spellbook's rating", () => {
    const deck = [line("Thassa's Oracle"), line("Demonic Consultation"), line("Felidar Guardian"), line("Restoration Angel")];
    expect(run(deck, [combo("Thassa's Oracle", "Demonic Consultation", "R")]).floor).toBe(4);
    expect(run(deck, [combo("Felidar Guardian", "Restoration Angel", "S")]).floor).toBe(3);
    expect(run(deck, [combo("Felidar Guardian", "Restoration Angel", "O")]).floor).toBe(2);
    const casual = run(deck, [combo("Felidar Guardian", "Restoration Angel", "E")]);
    expect(casual.floor).toBe(1); // listed, but doesn't raise the bracket
    expect(casual.findings[0].label).toContain("Felidar Guardian + Restoration Angel");
    expect(run(deck, [combo("Felidar Guardian", "Restoration Angel", null)]).floor).toBe(3); // unrated
  });

  it("skips combos needing a generic piece, and combos not fully in the deck", () => {
    const deck = [line("Gravecrawler"), line("Phyrexian Altar")];
    expect(run(deck, [combo("Gravecrawler", "Phyrexian Altar", "R", 1)]).findings).toEqual([]);
    expect(run(deck, [combo("Gravecrawler", "Not in deck", "R")]).findings).toEqual([]);
  });

  it("lists combos needing a generic piece separately, without raising the floor", () => {
    const deck = [line("Gravecrawler"), line("Phyrexian Altar")];
    const e = run(deck, [combo("Gravecrawler", "Phyrexian Altar", "R", 1), combo("Gravecrawler", "Not in deck", "R", 1)]);
    expect(e.floor).toBe(1);
    expect(e.alsoNeeds!.map((c) => c.id)).toEqual(["Gravecrawler-Phyrexian Altar"]);
  });

  it("lists what crosses the target, highest first", () => {
    const e = run([gc("Rhystic Study"), line("Armageddon"), line("Time Warp")]);
    expect(e.floor).toBe(4);
    expect(overTarget(e, 3).map((f) => f.kind)).toEqual(["mass-land-denial"]);
    expect(overTarget(e, 2).map((f) => f.kind)).toEqual(["mass-land-denial", "game-changers"]);
    expect(estimateLabel(4)).toBe("4+");
  });
});

describe("candidateIssues (5c)", () => {
  const deckInput = (lines: DeckLine[], combos: ComboRow[] = []) => ({
    lines,
    tagsOf: (id: string) => tags[id] ?? [],
    massLandDenialTags: new Set(["mass-land-denial"]),
    extraTurnTags: new Set(["extra-turn"]),
    combos,
  });

  it("flags a fourth Game Changer at target 3, not a third", () => {
    const two = deckInput([gc("A"), gc("B")]);
    expect(candidateIssues(two, { line: gc("C"), tags: [] }, 3)).toEqual([]);
    const three = deckInput([gc("A"), gc("B"), gc("C")]);
    expect(candidateIssues(three, { line: gc("D"), tags: [] }, 3).map((f) => f.kind)).toEqual(["game-changers"]);
  });

  it("flags land denial and a third extra turn, using the candidate's own tags", () => {
    const deck = deckInput([line("Time Warp"), line("Temporal Manipulation")]);
    expect(candidateIssues(deck, { line: line("Ravages of War"), tags: ["mass-land-denial"] }, 3)[0].kind).toBe("mass-land-denial");
    expect(candidateIssues(deck, { line: line("Nexus of Fate"), tags: ["extra-turn"] }, 3)[0].kind).toBe("extra-turns");
    expect(candidateIssues(deck, { line: line("Cultivate"), tags: [] }, 3)).toEqual([]);
  });

  it("flags a card that completes a combo above the target", () => {
    const deck = deckInput([line("Thassa's Oracle")], [combo("Thassa's Oracle", "Demonic Consultation", "R")]);
    expect(candidateIssues(deck, { line: line("Demonic Consultation"), tags: [] }, 3)[0].kind).toBe("combo");
    expect(candidateIssues(deck, { line: line("Demonic Consultation"), tags: [] }, 4)).toEqual([]);
  });

  it("doesn't blame a harmless card when the deck is already over", () => {
    const deck = deckInput([gc("A"), gc("B"), gc("C"), gc("D")]);
    expect(candidateIssues(deck, { line: line("Cultivate"), tags: [] }, 3)).toEqual([]);
  });
});

describe("bracketSections", () => {
  const estimate = (findings: BracketEstimate["findings"]): BracketEstimate => ({ floor: 1, findings });

  it("always lists all three limits, with what the target allows", () => {
    const s = bracketSections(estimate([]), 3);
    expect(s.map((x) => x.limit)).toEqual(["up to 3 in bracket 3", "none in bracket 3", "up to 2 in bracket 3"]);
    expect(s.every((x) => !x.over && x.cards.length === 0)).toBe(true);
  });

  it("marks a section over the target and carries its cards", () => {
    const f = { kind: "game-changers" as const, minBracket: 4 as const, label: "", cards: ["a", "b", "c", "d"] };
    expect(bracketSections(estimate([f]), 3)[0]).toMatchObject({ over: true, cards: ["a", "b", "c", "d"] });
    expect(bracketSections(estimate([f]), 4)[0]).toMatchObject({ over: false, limit: "any number in bracket 4" });
  });
});
