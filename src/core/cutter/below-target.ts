// The editor's "Remove anyway?" check (Smart Cutter, v2): which roles a manual removal would put below target.
// Kept apart from the keep scores so the deck page can ask it without loading the whole Cutter (refactor M5a).
import type { ResolvedRole } from "@/core/tags/roles";
import type { CutterCard } from "./archetype";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** How many copies fill each role. */
export function roleCountsOf(cards: CutterCard[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const c of cards) for (const k of c.roles) counts[k] = (counts[k] ?? 0) + c.quantity;
  return counts;
}

export type BelowTarget = { key: string; name: string; from: number; to: number; target: number };

/**
 * Roles a manual removal would put below target (Lands left out), for the editor's warning.
 * `removing`: oracle_id -> copies removed from the deck.
 */
export function belowTargetWarning(cards: CutterCard[], roles: ResolvedRole[], removing: Record<string, number>): BelowTarget[] {
  const counts = roleCountsOf(cards);
  const lost: Record<string, number> = {};
  for (const c of cards) {
    const n = Math.min(c.quantity, removing[c.card.oracle_id] ?? 0);
    if (!n || c.commander) continue;
    for (const k of c.roles) lost[k] = (lost[k] ?? 0) + n;
  }
  return roles
    .filter((r) => !r.land && lost[r.key])
    .map((r) => ({ key: r.key, name: r.name, from: counts[r.key] ?? 0, to: (counts[r.key] ?? 0) - lost[r.key], target: r.target }))
    .filter((r) => r.to < r.target);
}

/** "Board wipes would drop to 2 / 3" lines for the warning. */
export const belowTargetText = (rows: BelowTarget[]) =>
  rows.map((r) => `${r.name} would drop to ${r.to} / ${r.target}${r.from < r.target ? ` (already under, ${plural(r.from, "card")} now)` : ""}`);
