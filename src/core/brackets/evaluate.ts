// Bracket estimate (Phase 5a): the lowest bracket the deck's CARDS allow, with every finding that set it.
// Cards can't show intent (1 vs 2, 4 vs 5), so the result is a floor: the deck plays at this bracket or higher. It
// says 5 only when the cards break a bracket 4 rule (more than 6 Game Changers, more than 3 of them fast mana, or mass
// land denial; Dec 14, 2026 update), never for intent (docs/features/brackets.md).
import type { DeckLine } from "@/core/deck/model";
import { BRACKET_RULES, COMBO_TAG_NAMES, FAST_MANA_GAME_CHANGERS, type BracketNumber } from "./rules";

/** A row from combos_within() (migration 0015). */
export type ComboRow = {
  id: string;
  card_a: string;
  card_b: string;
  results: string[];
  bracket_tag: string | null;
  requires: number;
  popularity: number | null;
};

export type Finding = {
  kind: "game-changers" | "fast-mana" | "mass-land-denial" | "extra-turns" | "combo";
  /** The lowest bracket this finding allows. */
  minBracket: BracketNumber;
  /** Plain words for the banner, e.g. "4 Game Changers (up to 3 in bracket 3)". */
  label: string;
  /** Cards involved (oracle ids), for badges. */
  cards: string[];
  combo?: ComboRow;
};

export type BracketEstimate = {
  floor: BracketNumber;
  findings: Finding[];
  /**
   * Two-card combos that also need a generic piece ("a sacrifice outlet", "a creature"). WotC's limit is on two-card
   * combos, so these don't move the floor, but they are listed so nothing Spellbook knows about is hidden.
   */
  alsoNeeds?: ComboRow[];
};

export type EvaluateInput = {
  /** The 100-card deck: commander(s), companion and mainboard. */
  lines: DeckLine[];
  /** Each card's oracle tags. */
  tagsOf: (oracleId: string) => string[];
  /** Tag slugs that mean mass land denial / extra turns, sub-tags included. */
  massLandDenialTags: Set<string>;
  extraTurnTags: Set<string>;
  /** Combos fully inside the deck (combos_within). */
  combos: ComboRow[];
};

const BRACKET_LIST: BracketNumber[] = [1, 2, 3, 4, 5];
/** Lowest bracket whose limit allows `count`. */
const lowestAllowing = (count: number, max: Record<BracketNumber, number>) =>
  BRACKET_LIST.find((b) => count <= max[b]) ?? 5;
/** "(up to 3 in bracket 3)": the limit one bracket below the one a count needs, when that's 3 or more. */
const belowLimit = (min: BracketNumber, max: Record<BracketNumber, number>, what = "") =>
  min >= 4 ? ` (${max[(min - 1) as BracketNumber] === 0 ? "none" : `up to ${max[(min - 1) as BracketNumber]}`}${what} in bracket ${min - 1})` : "";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function estimateBracket(input: EvaluateInput): BracketEstimate {
  const R = BRACKET_RULES;
  const findings: Finding[] = [];
  const copies = (pred: (l: DeckLine) => boolean) => input.lines.filter(pred);
  const has = (l: DeckLine, set: Set<string>) => input.tagsOf(l.card.oracle_id).some((t) => set.has(t));

  const gc = copies((l) => l.card.game_changer);
  if (gc.length) {
    const n = gc.reduce((s, l) => s + l.quantity, 0);
    const min = lowestAllowing(n, R.gameChangersMax);
    findings.push({
      kind: "game-changers",
      minBracket: min,
      label: `${plural(n, "Game Changer")}${belowLimit(min, R.gameChangersMax)}`,
      cards: gc.map((l) => l.card.oracle_id),
    });
  }

  // Fast-mana Game Changers by WotC's category list (Dec 14, 2026): none in bracket 3, up to 3 in bracket 4.
  const fast = copies((l) => FAST_MANA_GAME_CHANGERS.has(l.card.name));
  if (fast.length) {
    const n = fast.reduce((s, l) => s + l.quantity, 0);
    const min = lowestAllowing(n, R.fastManaGameChangersMax);
    findings.push({
      kind: "fast-mana",
      minBracket: min,
      label: `${plural(n, "fast-mana Game Changer")}${belowLimit(min, R.fastManaGameChangersMax)}`,
      cards: fast.map((l) => l.card.oracle_id),
    });
  }

  const mld = copies((l) => has(l, input.massLandDenialTags));
  if (mld.length) {
    findings.push({
      kind: "mass-land-denial",
      minBracket: R.massLandDenialFrom,
      label: `Mass land denial: ${mld.map((l) => l.card.name).join(", ")}`,
      cards: mld.map((l) => l.card.oracle_id),
    });
  }

  const turns = copies((l) => has(l, input.extraTurnTags));
  if (turns.length) {
    const n = turns.reduce((s, l) => s + l.quantity, 0);
    const min = lowestAllowing(n, R.extraTurnsMax);
    findings.push({
      kind: "extra-turns",
      minBracket: min,
      label: `${plural(n, "extra-turn card")}${min >= 4 ? ` (up to ${R.extraTurnsMax[3]} in brackets 1-3)` : ""}`,
      cards: turns.map((l) => l.card.oracle_id),
    });
  }

  const name = new Map(input.lines.map((l) => [l.card.oracle_id, l.card.name]));
  const alsoNeeds: ComboRow[] = [];
  const seen = new Set<string>();
  for (const c of input.combos) {
    if (!name.has(c.card_a) || !name.has(c.card_b) || seen.has(c.id)) continue;
    seen.add(c.id);
    if (c.requires > 0 && !R.comboCountsWithRequirements) {
      alsoNeeds.push(c);
      continue;
    }
    const min = (c.bracket_tag && R.comboBracketByTag[c.bracket_tag]) || R.comboBracketUntagged;
    const rating = c.bracket_tag ? COMBO_TAG_NAMES[c.bracket_tag] ?? c.bracket_tag : "unrated";
    findings.push({
      kind: "combo",
      minBracket: min,
      label: `2-card combo: ${name.get(c.card_a)} + ${name.get(c.card_b)} (${c.results[0] ?? "combo"}; Spellbook: ${rating})`,
      cards: [c.card_a, c.card_b],
      combo: c,
    });
  }

  findings.sort((a, b) => b.minBracket - a.minBracket);
  const floor = Math.min(5, Math.max(1, ...findings.map((f) => f.minBracket))) as BracketNumber;
  return { floor, findings, alsoNeeds };
}

/** What the badge says: "2 or lower" (1 vs 2 is intent), "3", "4+" (4 vs 5 is intent), "5" (breaks a bracket 4 rule). */
export function estimateLabel(floor: BracketNumber) {
  return floor <= 2 ? "2 or lower" : floor >= 5 ? "5" : floor === 4 ? "4+" : "3";
}

/** Findings that push the deck above the target (what the banner lists and the badges mark). */
export const overTarget = (e: BracketEstimate, target: BracketNumber) => e.findings.filter((f) => f.minBracket > target);

const limitWords = (max: number, target: BracketNumber) =>
  `${max === Infinity ? "any number" : max === 0 ? "none" : `up to ${max}`} in bracket ${target}`;

export type BracketSection = {
  kind: "game-changers" | "fast-mana" | "mass-land-denial" | "extra-turns";
  title: string;
  /** What the target bracket allows, in words. */
  limit: string;
  over: boolean;
  /** Oracle ids; empty when the deck has none. */
  cards: string[];
};

/**
 * The card limits for the bracket screen. They always show, so "none" reads as checked rather than forgotten. Fast
 * mana shows only for targets 3 and 4, where it is a limit of its own (1-2 allow no Game Changers at all, 5 anything).
 */
export function bracketSections(e: BracketEstimate, target: BracketNumber): BracketSection[] {
  const R = BRACKET_RULES;
  const section = (kind: BracketSection["kind"], title: string, max: number): BracketSection => {
    const f = e.findings.find((x) => x.kind === kind);
    return { kind, title, limit: limitWords(max, target), over: !!f && f.minBracket > target, cards: f?.cards ?? [] };
  };
  return [
    section("game-changers", "Game Changers", R.gameChangersMax[target]),
    ...(target === 3 || target === 4 ? [section("fast-mana", "Fast-mana Game Changers", R.fastManaGameChangersMax[target])] : []),
    section("mass-land-denial", "Mass land denial", target >= R.massLandDenialFrom ? Infinity : 0),
    section("extra-turns", "Extra turns", R.extraTurnsMax[target]),
  ];
}

/**
 * Phase 5c: what adding one more card would push above the target. Re-runs the estimate with the card added and
 * keeps only the over-target findings that involve it (a deck already over its Game Changer limit doesn't make
 * every other card "above bracket"). Empty = the card is fine for this target.
 */
export function candidateIssues(
  deck: EvaluateInput,
  candidate: { line: DeckLine; tags: string[] },
  target: BracketNumber,
): Finding[] {
  const id = candidate.line.card.oracle_id;
  const est = estimateBracket({
    ...deck,
    lines: [...deck.lines, candidate.line],
    tagsOf: (x) => (x === id ? candidate.tags : deck.tagsOf(x)),
  });
  return overTarget(est, target).filter((f) => f.cards.includes(id));
}
