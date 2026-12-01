"use client";

// Your default printing of each card. Saved straight away rather than through Ctrl+Z: it reaches every deck of
// yours, so it doesn't belong in one deck's undo history.
import { useCallback, useState } from "react";
import { browserApi } from "@/api/browser";
import type { Json } from "@/api/db";
import type { PreferredPrintings } from "@/core/deck/model";
import type { ChosenPrinting } from "@/core/deck/printing";

export function usePreferredPrintings(initial: PreferredPrintings) {
  const api = browserApi();
  const [preferred, setPreferred] = useState(initial);

  /** Sets a card's default, or (null) clears it. Returns a problem to show, or null. */
  const setDefault = useCallback(
    async (oracleId: string, printing: ChosenPrinting | null) => {
      const before = preferred;
      const next = { ...preferred };
      if (printing) next[oracleId] = { ...printing, foil: false };
      else delete next[oracleId];
      setPreferred(next);
      let failed;
      if (printing) {
        const info: Partial<ChosenPrinting> = { ...printing };
        delete info.id;
        delete info.foil;
        ({ error: failed } = await api.cards.setPreferredPrinting(oracleId, { id: printing.id, info: info as NonNullable<Json> }));
      } else {
        ({ error: failed } = await api.cards.setPreferredPrinting(oracleId, null));
      }
      if (failed) {
        setPreferred(before);
        return `Couldn't save your default: ${failed.message}`;
      }
      return null;
    },
    [preferred, api],
  );

  return { preferred, setDefault };
}
