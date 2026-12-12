"use client";

// Autosave: every edit (card counts, categories and My tags: one SavePayload) is queued and sent to the database in order, one call per edit.
// The screen updates immediately (optimistic); if a save fails, the queue stops, keeps the unsaved edits,
// and shows an error with a Retry button, so nothing is silently lost or applied out of order.
import { useCallback, useEffect, useRef, useState } from "react";
import { browserApi } from "@/api/browser";
import { sqlNull, type Json } from "@/api/db";
import type { SavePayload } from "@/core/deck/model";

export type SaveStatus = { state: "saved" | "saving" | "error"; error?: string; pending: number };

/** `local`: a guest deck (V3 try-before-sign-in), kept in the browser by the editor, so nothing is sent.
 *  `onSaved` runs after each edit reaches the database (co-build tells the others then). */
export function useAutosave(deckId: string, local = false, onSaved?: () => void) {
  const api = browserApi();
  const queue = useRef<SavePayload[]>([]);
  const running = useRef(false);
  const failed = useRef(false);
  const [status, setStatus] = useState<SaveStatus>({ state: "saved", pending: 0 });
  const saved = useRef(onSaved);
  saved.current = onSaved;

  const flush = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    failed.current = false;
    while (queue.current.length > 0) {
      setStatus({ state: "saving", pending: queue.current.length });
      const next = queue.current[0];
      const call = (withNotes: boolean) =>
        api.decks.applyChanges({
          p_deck: deckId,
          p_changes: next.rows,
          p_categories: next.categories,
          p_tag_cards: next.tag_cards,
          p_snapshot_name: next.snapshot_name ?? sqlNull,
          p_printings: next.printings,
          // Only Smart Cutter edits carry notes (migration 0034); everything else sends the same call as before.
          ...(withNotes && next.notes ? { p_notes: next.notes } : {}),
        });
      let { error } = await call(true);
      // A database without migration 0034 doesn't know p_notes: save the edit anyway, just without its reasons.
      if (error && next.notes && /p_notes|could not find the function|does not exist/i.test(error.message)) ({ error } = await call(false));
      // Mixed copies (the scanner's later copies in another printing): one update per row, after the rows exist.
      // A split saved but its row call failing can't happen (this runs only after that call succeeded); a retry
      // sends the whole edit again, which is safe since both calls set values rather than add to them.
      for (const sp of error ? [] : (next.splits ?? [])) {
        ({ error } = await api.decks.setSplit(deckId, sp.oracle_id, sp.board, sp.split as unknown as Json[] | null));
        if (error) break;
      }
      if (error) {
        running.current = false;
        failed.current = true;
        setStatus({ state: "error", error: error.message, pending: queue.current.length });
        return;
      }
      queue.current.shift();
      saved.current?.();
    }
    running.current = false;
    setStatus({ state: "saved", pending: 0 });
  }, [deckId, api]);

  const save = useCallback(
    (payload: SavePayload) => {
      if (local) return;
      queue.current.push(payload);
      if (failed.current) {
        // While a save is failing, keep queueing but wait for Retry, so edits stay in order.
        setStatus((s) => ({ ...s, pending: queue.current.length }));
      } else {
        void flush();
      }
    },
    [flush, local],
  );

  // Warn before leaving the page with unsaved edits.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (queue.current.length > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  return { status, save, retry: flush };
}
