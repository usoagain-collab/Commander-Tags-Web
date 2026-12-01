// Playtester alpha (Dec 1, 2026): how much of a deck plays automatically in the rules engine.
// A card is covered when the card compiler wrote a script for it (engine-cards/<xx>/<oracle id>.json), or it
// is a basic land, which the engine plays by rule (305.6) with no script. Counted by copies, commander included.

export type CoverageRow = { oracleId: string; name: string; quantity: number; typeLine: string };
export type Coverage = { covered: number; total: number; pct: number; missing: { oracleId: string; name: string; quantity: number }[] };

export const isBasicLand = (typeLine: string): boolean => /\bBasic\b/.test(typeLine) && /\bLand\b/.test(typeLine);

export function deckCoverage(rows: CoverageRow[], scripted: (oracleId: string) => boolean): Coverage {
  let covered = 0;
  let total = 0;
  const missing: Coverage["missing"] = [];
  for (const r of rows) {
    total += r.quantity;
    if (scripted(r.oracleId) || isBasicLand(r.typeLine)) covered += r.quantity;
    else missing.push({ oracleId: r.oracleId, name: r.name, quantity: r.quantity });
  }
  missing.sort((a, b) => a.name.localeCompare(b.name));
  // Never round up to 100: 99.6% is not "everything plays".
  const pct = total === 0 ? 0 : covered === total ? 100 : Math.min(99, Math.floor((covered * 100) / total));
  return { covered, total, pct, missing };
}
