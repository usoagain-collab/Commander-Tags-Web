"use client";

// Scan cards straight into this deck (Nov 30, 2026). The camera view is the shared CardScanner; this panel picks the
// board (Mainboard, Maybeboard, Commander while the deck has room for one) and can also put each scanned copy in the
// collection's Unsorted pile. Each scanned card is its own edit, so Ctrl+Z and the list's Undo both take it back.

import { useState } from "react";
import { CardScanner, type AddHow, type ScannedPrinting, type ScanOutcome } from "@/components/card-scanner";
import { browserApi } from "@/api/browser";
import { resolveDrop } from "@/lib/drop/resolve";
import { foilFor, type ChosenPrinting } from "@/core/deck/printing";
import type { Board, CardSummary } from "@/core/deck/model";

const COLLECTION_KEY = "scanner:deck-collection";

export function DeckScanPanel({
  deckName,
  canAddCommander,
  alsoCollection: startWithCollection,
  onAdd,
  onAddToCollection,
  onClose,
}: {
  deckName: string;
  canAddCommander: boolean;
  /** Start with "Also add to my collection" on (a deck made from the Collection page's Scan). */
  alsoCollection?: boolean;
  onAdd: (card: CardSummary, board: Board, printing: ChosenPrinting | undefined) => ScanOutcome;
  /** Adds one copy to the collection's Unsorted pile, with how to take it back. Absent when signed out. */
  onAddToCollection?: (card: CardSummary, printing: ChosenPrinting | undefined) => Promise<{ error: string } | { undo: () => Promise<string | null> }>;
  onClose: () => void;
}) {
  const api = browserApi();
  const [board, setBoard] = useState<Board>("main");
  const [collection, setCollection] = useState(() => {
    if (startWithCollection) return true;
    try {
      return localStorage.getItem(COLLECTION_KEY) === "1";
    } catch {
      return false;
    }
  });
  const shownBoard: Board = board === "commander" && !canAddCommander ? "main" : board;

  const add = async (p: ScannedPrinting, foil: boolean, how?: AddHow): Promise<ScanOutcome> => {
    const r = await resolveDrop({ scryfallId: p.id }, api);
    if (!r.ok) return { ok: false, reason: r.reason };
    // Tokens (Dec 12, 2026: a Punchcard token came in with no card under the camera) only go in when tapped.
    if (r.token && how?.auto) return { ok: false, reason: `${r.card.name} is a token, so it wasn't added. Tap it below if you meant it.`, unsure: true };
    const printing = r.printing ? { ...r.printing, foil: foilFor(r.printing.finishes, foil) } : undefined;
    const out = onAdd(r.card, shownBoard, printing);
    if (!out.ok) return out;
    if (shownBoard === "commander") setBoard("main");
    if (collection && onAddToCollection) {
      const owned = await onAddToCollection(r.card, printing);
      if ("error" in owned) return { ...out, label: `${out.label} (not added to your collection: ${owned.error})` };
      const undoDeck = out.undo;
      return {
        ...out,
        label: `${out.label}, and to your collection`,
        undo: async () => (await undoDeck?.()) ?? (await owned.undo()),
      };
    }
    return out;
  };

  const choices: { board: Board; label: string }[] = [
    { board: "main", label: "Mainboard" },
    { board: "maybe", label: "Maybeboard" },
    ...(canAddCommander ? [{ board: "commander" as Board, label: "Commander" }] : []),
  ];

  return (
    <CardScanner
      title={`Scanning into ${deckName}`}
      onAdd={add}
      onClose={onClose}
      controls={
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="opacity-75">Add to</span>
          {choices.map((c) => (
            <button key={c.board} type="button" aria-pressed={shownBoard === c.board} className={`btn min-h-11 ${shownBoard === c.board ? "btn-accent" : ""}`} onClick={() => setBoard(c.board)}>
              {c.label}
            </button>
          ))}
          {onAddToCollection && (
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={collection}
                onChange={(e) => {
                  setCollection(e.target.checked);
                  try {
                    localStorage.setItem(COLLECTION_KEY, e.target.checked ? "1" : "0");
                  } catch {
                    // per-device convenience only
                  }
                }}
              />
              Also add to my collection
            </label>
          )}
        </div>
      }
    />
  );
}
