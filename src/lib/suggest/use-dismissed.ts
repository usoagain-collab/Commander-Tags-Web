"use client";

// Suggestions dismissed for this deck ("Not for this deck"), saved to decks.dismissed_suggestions (migration
// 0014) a moment after each change. "Show dismissed" in the Suggest panel brings cards back.
import { useCallback, useEffect, useRef, useState } from "react";
import { browserApi } from "@/api/browser";

export function useDismissed(deckId: string, initial: string[], readOnly: boolean) {
  const api = browserApi();
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set(initial));
  const [saveError, setSaveError] = useState<string | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (readOnly) return;
    const timer = setTimeout(async () => {
      const { error } = await api.decks.update(deckId, { dismissed_suggestions: [...dismissed] });
      setSaveError(error ? `Couldn't save dismissed cards: ${error.message}` : null);
    }, 300);
    return () => clearTimeout(timer);
  }, [dismissed, deckId, readOnly, api]);

  const dismiss = useCallback((id: string) => setDismissed((d) => new Set(d).add(id)), []);
  const restore = useCallback(
    (id: string) =>
      setDismissed((d) => {
        const next = new Set(d);
        next.delete(id);
        return next;
      }),
    [],
  );
  return { dismissed, dismiss, restore, saveError };
}
