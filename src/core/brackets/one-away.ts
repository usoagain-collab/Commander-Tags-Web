// Combos one card away (V3, Nov 15, 2026): combos from Commander Spellbook where the deck has every piece but one,
// grouped by the missing card so one pick can finish several combos. Only combos that need nothing else
// (requires = 0); the bracket panel already lists pairs that need an extra generic piece.
// Dec 6, 2026: three-card combos too (table combo_trios, migration 0074), combos two cards away (a three-card combo
// you hold one piece of), and substitutes: other cards that finish the same combo result with the same pieces.
import type { ComboRow } from "./evaluate";

/** A combo of two or three cards, whichever table it came from. */
export type NearCombo = {
  id: string;
  pieces: string[];
  results: string[];
  bracket_tag: string | null;
  requires: number;
  popularity: number | null;
};

/** A combo_trios row as the database returns it. */
export type TrioRow = Omit<NearCombo, "pieces"> & { cards: string[] };

export const fromPair = (c: ComboRow): NearCombo => ({
  id: c.id,
  pieces: [c.card_a, c.card_b],
  results: c.results,
  bracket_tag: c.bracket_tag,
  requires: c.requires,
  popularity: c.popularity,
});

export const fromTrio = ({ cards, ...rest }: TrioRow): NearCombo => ({ ...rest, pieces: cards });

export type OneAway = {
  /** The card the deck is missing. */
  missing: string;
  /** The deck's cards it would combo with (one or two per combo), most popular combo first. */
  combos: { combo: NearCombo; have: string[] }[];
  /** Highest Spellbook popularity among its combos, for sorting. */
  popularity: number;
  /** Other missing cards that make the same result with the same deck cards (Dec 6, 2026), up to 3. */
  substitutes: string[];
};

export type TwoAway = {
  combo: NearCombo;
  /** The deck's card. */
  have: string;
  /** The two cards the deck lacks. */
  missing: [string, string];
};

const usable = (rows: NearCombo[]) => {
  const seen = new Set<string>();
  return rows.filter((c) => {
    if (c.requires !== 0 || seen.has(c.id) || new Set(c.pieces).size !== c.pieces.length) return false;
    seen.add(c.id);
    return true;
  });
};

/** What a combo finishes and with what, so two combos that do the same thing with the same cards compare equal. */
const sameJob = (have: string[], c: NearCombo) => `${[...have].sort().join("+")}|${(c.results[0] ?? "").toLowerCase()}`;

/**
 * Groups combos by the one card the deck lacks. `inDeck` is the 100-card deck (commander, companion, mainboard).
 * Missing cards that fail `allowed` (outside the colors, not legal) are dropped. Most combos first, then most played.
 */
export function combosOneAway(rows: NearCombo[], inDeck: Set<string>, allowed: (oracleId: string) => boolean, limit = 12): OneAway[] {
  const byMissing = new Map<string, OneAway>();
  // Which missing cards do each job, for substitutes.
  const byJob = new Map<string, Set<string>>();
  for (const c of usable(rows)) {
    const lacking = c.pieces.filter((p) => !inDeck.has(p));
    if (lacking.length !== 1) continue; // complete (the bracket's own list) or further away
    const missing = lacking[0];
    if (!allowed(missing)) continue;
    const have = c.pieces.filter((p) => inDeck.has(p));
    const group = byMissing.get(missing) ?? { missing, combos: [], popularity: 0, substitutes: [] };
    group.combos.push({ combo: c, have });
    group.popularity = Math.max(group.popularity, c.popularity ?? 0);
    byMissing.set(missing, group);
    const job = sameJob(have, c);
    byJob.set(job, (byJob.get(job) ?? new Set()).add(missing));
  }
  const groups = [...byMissing.values()];
  for (const g of groups) g.combos.sort((x, y) => (y.combo.popularity ?? 0) - (x.combo.popularity ?? 0));
  const popularity = new Map(groups.map((g) => [g.missing, g.popularity]));
  for (const g of groups) {
    const others = new Set<string>();
    for (const { combo, have } of g.combos) for (const id of byJob.get(sameJob(have, combo)) ?? []) if (id !== g.missing) others.add(id);
    g.substitutes = [...others].sort((a, b) => (popularity.get(b) ?? 0) - (popularity.get(a) ?? 0) || a.localeCompare(b)).slice(0, 3);
  }
  return groups.sort((x, y) => y.combos.length - x.combos.length || y.popularity - x.popularity || x.missing.localeCompare(y.missing)).slice(0, limit);
}

/**
 * Three-card combos the deck holds one piece of, most played first. Both missing cards must pass `allowed`.
 * Each pair of missing cards shows once (its most played combo).
 */
export function combosTwoAway(rows: NearCombo[], inDeck: Set<string>, allowed: (oracleId: string) => boolean, limit = 8): TwoAway[] {
  const out: TwoAway[] = [];
  const pairs = new Set<string>();
  const sorted = usable(rows).sort((x, y) => (y.popularity ?? 0) - (x.popularity ?? 0) || x.id.localeCompare(y.id));
  for (const c of sorted) {
    if (c.pieces.length !== 3) continue;
    const lacking = c.pieces.filter((p) => !inDeck.has(p)).sort();
    if (lacking.length !== 2 || !lacking.every(allowed)) continue;
    const key = lacking.join("+");
    if (pairs.has(key)) continue;
    pairs.add(key);
    out.push({ combo: c, have: c.pieces.find((p) => inDeck.has(p))!, missing: [lacking[0], lacking[1]] });
    if (out.length >= limit) break;
  }
  return out;
}

/** Every card a list of near combos is missing, to load their details. */
export const missingCards = (rows: NearCombo[], inDeck: Set<string>) => [...new Set(rows.flatMap((c) => c.pieces.filter((p) => !inDeck.has(p))))];
