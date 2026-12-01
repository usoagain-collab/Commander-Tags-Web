// Card notes (V3): one private line of text per card in your deck. Saved in deck_card_notes (migration 0055),
// which only the owner can read. Until that migration runs, loading fails quietly and the editor shows no note box.
import { useCallback, useEffect, useState } from "react";
import { browserApi } from "@/api/browser";
import { cleanNote } from "@/core/deck/card-notes";

export type CardNotes = {
  /** False until the notes load, and for good when the table isn't there yet or you don't own the deck. */
  available: boolean;
  notes: Record<string, string>;
  /** Saves (or with "", removes) a card's note. Resolves to an error message, or null. */
  save: (oracleId: string, text: string) => Promise<string | null>;
};

export function useCardNotes(deckId: string, owner: boolean): CardNotes {
  const api = browserApi();
  const [available, setAvailable] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!owner) return;
    let live = true;
    api.notes
      .list(deckId)
      .then(({ data, error }) => {
        if (!live || error) return;
        setNotes(Object.fromEntries((data ?? []).map((r) => [r.oracle_id as string, r.note as string])));
        setAvailable(true);
      });
    return () => {
      live = false;
    };
  }, [api, deckId, owner]);

  const save = useCallback(
    async (oracleId: string, text: string) => {
      const note = cleanNote(text);
      const { error } = await api.notes.save(deckId, oracleId, note);
      if (error) return `Couldn't save the note: ${error.message}`;
      setNotes((n) => {
        const next = { ...n };
        if (note) next[oracleId] = note;
        else delete next[oracleId];
        return next;
      });
      return null;
    },
    [api, deckId],
  );

  return { available, notes, save };
}
