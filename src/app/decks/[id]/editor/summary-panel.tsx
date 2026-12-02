"use client";

// The summary bar under the deck and, while selecting, the bulk bar (refactor M5a). The bulk bar loads only when
// you start selecting.
import dynamic from "next/dynamic";
import { entryKey } from "@/core/deck/model";
import { unownedPrice } from "@/core/deck/collection";
import { totalPriceWithSplits } from "@/core/deck/splits";
import { SummaryBar } from "../summary-bar";
import { useEditor } from "./context";

const BulkBar = dynamic(() => import("../bulk-bar").then((m) => m.BulkBar), { ssr: false });

/** The deck's total price, using your price source and printings. */
export function useDeckPrice() {
  const { state, pricedCards, pricedPrintings, pricedSplits } = useEditor();
  return totalPriceWithSplits(state.entries, pricedCards, pricedPrintings, pricedSplits);
}

export function SummaryPanel() {
  const ed = useEditor();
  const price = useDeckPrice();
  return (
    <SummaryBar
      deckLines={[...ed.commanders, ...ed.mainLines]}
      size={ed.size}
      price={price}
      unowned={ed.collection.tracking ? unownedPrice(ed.collection.owned, ed.deckLines) : undefined}
    />
  );
}

export function SelectionBar() {
  const ed = useEditor();
  const { selectedLines, selectable, setSelected } = ed;
  if (!ed.selecting || ed.readOnly) return null;
  return (
    <>
      {/* Room so the bar never covers the last cards. */}
      <div aria-hidden className="h-40" />
      <BulkBar
        count={selectedLines.length}
        total={selectable.length}
        tags={ed.userId ? ed.myTags.tags : []}
        canSetCopies={selectedLines.some((l) => l.card.max_copies > 1)}
        onMove={ed.bulkMove}
        onTag={ed.bulkTag}
        onCopies={ed.bulkCopies}
        onRemove={ed.bulkRemove}
        onMarkOwned={ed.userId ? ed.bulkMarkOwned : undefined}
        onSelectAll={() => setSelected(new Set(selectable.map((o) => entryKey(o.board, o.card.oracle_id))))}
        onClear={() => setSelected(new Set())}
        onDone={ed.stopSelecting}
      />
    </>
  );
}
