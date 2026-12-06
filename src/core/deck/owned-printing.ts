// Use the printings I own (V3): when a card joins a deck with no printing picked, use a printing from your
// collection. A default printing you chose yourself (preferred_printings) still wins, since you picked it on
// purpose. Applies to anything added as a new row: search, quick add, drag and drop, imports, the land base.
// Turned off with Settings › Printings you own (profiles.tag_view.ownedPrintings = false). No migration.
import { exactCopies, isFoilFinish, type Collection, type OwnedRow } from "./collection";
import { shownParts } from "./collection-targets";
import { entryKey, type CardSummary, type Change, type DeckLine, type Plan, type PreferredPrintings, type PrintingChange, type Printings } from "./model";
import type { Splits } from "./splits";
import { foilFor, type ChosenPrinting } from "./printing";

/** On unless switched off. */
export const readOwnedPrintings = (prefs: Record<string, unknown>) => prefs.ownedPrintings !== false;

/**
 * The printing to use from your collection: the known printing you own most copies of (nonfoil first on a tie,
 * then the one added first). Copies with an unknown printing don't count. Null when you own none.
 */
export function ownedPrintingFor(c: Collection, oracleId: string): ChosenPrinting | null {
  // Copies of one printing and finish can sit in several binders (migration 0067): count them together.
  const merged = new Map<string, OwnedRow>();
  for (const r of c.get(oracleId) ?? []) {
    if (!r.printing_id || !r.printing_info || r.quantity <= 0) continue;
    const k = `${r.printing_id}|${r.finish}`;
    const had = merged.get(k);
    merged.set(k, had ? { ...had, quantity: had.quantity + r.quantity, added_at: (had.added_at ?? "") < (r.added_at ?? "") ? had.added_at : r.added_at } : r);
  }
  const rows = [...merged.values()];
  if (!rows.length) return null;
  const best = [...rows].sort(
    (a, b) =>
      b.quantity - a.quantity || Number(isFoilFinish(a.finish)) - Number(isFoilFinish(b.finish)) || (a.added_at ?? "").localeCompare(b.added_at ?? ""),
  )[0];
  const info = best.printing_info!;
  return { ...info, id: best.printing_id!, foil: foilFor(info.finishes, isFoilFinish(best.finish)) };
}

/**
 * Adds the owned printing to each new row in a change that has none yet. Rows that already have a printing (in
 * the deck or in the change itself) and cards with a default printing of your own are left as they are.
 */
export function pinOwnedPrintings(change: Change, printings: Printings, preferred: PreferredPrintings, c: Collection): Change {
  if (c.size === 0) return change;
  const touched = new Set((change.printings ?? []).map((p) => entryKey(p.board, p.oracle_id)));
  const extra: PrintingChange[] = [];
  for (const r of change.rows) {
    const key = entryKey(r.board, r.oracle_id);
    if (r.from !== 0 || r.to <= 0 || printings[key] || touched.has(key) || preferred[r.oracle_id]) continue;
    // A card moving between boards keeps the printing it had (keepPrintings), or none.
    if (change.rows.some((o) => o.oracle_id === r.oracle_id && o.from > 0)) continue;
    const owned = ownedPrintingFor(c, r.oracle_id);
    if (!owned) continue;
    extra.push({ oracle_id: r.oracle_id, board: r.board, from: null, to: owned });
    touched.add(key);
  }
  return extra.length ? { ...change, printings: [...(change.printings ?? []), ...extra] } : change;
}

/**
 * "Use printings I own" (Dec 6, 2026): one edit that switches every deck row to a printing from your collection,
 * when you own copies of the card but none in the printing the row shows now. Rows already showing a printing you
 * own, rows with mixed copies, and cards you don't own stay as they are.
 */
export function planUseOwnedPrintings(lines: DeckLine[], printings: Printings, splits: Splits, cards: Record<string, CardSummary>, c: Collection): Plan {
  const changes: PrintingChange[] = [];
  for (const line of lines) {
    const id = line.card.oracle_id;
    const key = entryKey(line.board, id);
    if (splits[key]?.length) continue;
    const owned = ownedPrintingFor(c, id);
    if (!owned) continue;
    const shown = shownParts(line, splits, cards[id])[0];
    if (shown && exactCopies(c, id, shown.printingId, shown.foil) > 0) continue;
    const from = printings[key] ?? null;
    if (from?.id === owned.id && !!from.foil === !!owned.foil) continue;
    changes.push({ oracle_id: id, board: line.board, from, to: owned });
  }
  if (!changes.length) return { ok: false, reason: "Every card you own already shows a printing from your collection." };
  const n = changes.length;
  return { ok: true, change: { label: `Switched ${n === 1 ? "1 card" : `${n} cards`} to printings you own`, rows: [], printings: changes } };
}
