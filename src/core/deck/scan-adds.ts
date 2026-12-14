// The deck scanner's adds and takebacks (Dec 12, 2026, from a real scan of the Avengers precon). Every copy keeps the
// printing it was scanned as: the first copy pins the row's printing, a later copy in another printing goes into the
// row's mixed copies (deck_cards.printing_split), in the same Change, so Ctrl+Z still undoes one scan. A takeback is
// always one copy less on the deck as it is now (never a count remembered from before), and it takes that copy out
// of the right printing. The editor keeps `DeckNow` current after every edit, before the screen redraws, because
// the scanner adds and swaps from async code.
import {
  applyCategories,
  applyChange,
  applyPrintings,
  applySplits,
  entryKey,
  planAdd,
  planSetQuantity,
  qty,
  type Board,
  type CardSummary,
  type Categories,
  type Change,
  type Entries,
  type Plan,
  type Printings,
} from "./model";
import type { ChosenPrinting } from "./printing";
import type { SplitPart, Splits } from "./splits";

/** The deck as of the last edit made, whether or not the screen has drawn it yet. */
export type DeckNow = { entries: Entries; categories: Categories; printings: Printings; splits: Splits };

/** `now` after a change (or its undo). */
export function applyToNow(now: DeckNow, change: Change, direction: "forward" | "back" = "forward"): DeckNow {
  return {
    entries: applyChange(now.entries, change, direction),
    categories: applyCategories(now.categories, change, direction),
    printings: applyPrintings(now.printings, change, direction),
    splits: applySplits(now.splits, change, direction),
  };
}

const samePrinting = (a: ChosenPrinting | undefined | null, b: ChosenPrinting) => !!a && a.id === b.id && !!a.foil === !!b.foil;

/** A row's split, trimmed to its copies (a stale split can name more copies than the row has). */
function currentSplit(now: DeckNow, board: Board, oracleId: string): SplitPart[] {
  let left = qty(now.entries, board, oracleId);
  const out: SplitPart[] = [];
  for (const p of now.splits[entryKey(board, oracleId)] ?? []) {
    if (left <= 0) break;
    const q = Math.min(p.quantity, left);
    out.push({ printing: p.printing, quantity: q });
    left -= q;
  }
  return out;
}

/** One scanned copy in. A new row takes the scanned printing as its own; a copy in another printing than the row's goes into the split. */
export function planScanAdd(now: DeckNow, card: CardSummary, board: Board, printing: ChosenPrinting | undefined): Plan {
  const plan = planAdd(now.entries, card, board);
  if (!plan.ok || !printing) return plan;
  const key = entryKey(board, card.oracle_id);
  if (!now.entries[key]) {
    return { ok: true, change: { ...plan.change, printings: [{ oracle_id: card.oracle_id, board, from: now.printings[key] ?? null, to: printing }] } };
  }
  if (samePrinting(now.printings[key], printing)) return plan;
  const from = currentSplit(now, board, card.oracle_id);
  const at = from.findIndex((p) => samePrinting(p.printing, printing));
  const to = at >= 0 ? from.map((p, i) => (i === at ? { ...p, quantity: p.quantity + 1 } : p)) : [...from, { printing, quantity: 1 }];
  const before = now.splits[key]?.length ? now.splits[key] : null;
  return { ok: true, change: { ...plan.change, splits: [{ oracle_id: card.oracle_id, board, from: before, to }] } };
}

/**
 * Takes one scanned copy back out: one copy less than the deck has now. A copy in the row's own printing comes off
 * the row; a copy in a split printing comes off its split part. The last copy takes the split with it.
 */
export function planScanUndo(now: DeckNow, card: CardSummary, board: Board, printing: ChosenPrinting | undefined): Plan {
  const key = entryKey(board, card.oracle_id);
  const cur = qty(now.entries, board, card.oracle_id);
  if (!cur) return { ok: false, reason: `${card.name} is no longer in the deck.` };
  const plan = planSetQuantity(now.entries, card, board, cur - 1);
  if (!plan.ok) return plan;
  const from = currentSplit(now, board, card.oracle_id);
  const before = now.splits[key]?.length ? now.splits[key] : null;
  if (cur - 1 === 0) return before ? { ok: true, change: { ...plan.change, splits: [{ oracle_id: card.oracle_id, board, from: before, to: null }] } } : plan;
  const inSplit = from.reduce((n, p) => n + p.quantity, 0);
  const baseCopies = cur - inSplit;
  // the copy is in the row's own printing (or there's no printing to go by): the row loses one, the split stays
  if (!printing || (samePrinting(now.printings[key], printing) && baseCopies > 0)) return plan;
  const at = from.findIndex((p) => samePrinting(p.printing, printing));
  if (at < 0) {
    // not in the split either (changed by hand since): one copy less, and the split still fits the row
    if (baseCopies > 0 || !before) return plan;
    const to = trimLast(from);
    return { ok: true, change: { ...plan.change, splits: [{ oracle_id: card.oracle_id, board, from: before, to: to.length ? to : null }] } };
  }
  const to = from.flatMap((p, i) => (i !== at ? [p] : p.quantity > 1 ? [{ ...p, quantity: p.quantity - 1 }] : []));
  return { ok: true, change: { ...plan.change, splits: [{ oracle_id: card.oracle_id, board, from: before, to: to.length ? to : null }] } };
}

function trimLast(parts: SplitPart[]): SplitPart[] {
  const last = parts.at(-1);
  if (!last) return parts;
  return last.quantity > 1 ? [...parts.slice(0, -1), { ...last, quantity: last.quantity - 1 }] : parts.slice(0, -1);
}
