// Suggest changes (V3, migration 0061): the hook that loads, sends and decides suggestions. Until the migration
// runs, loading fails quietly. The readers and planning live in src/core/deck/suggestions.ts.
import { useCallback, useEffect, useMemo, useState } from "react";
import { browserApi } from "@/api/browser";
import { type SuggestionStatus, type ChangeSuggestion, readSuggestions, cleanSuggestion, suggestionError } from "@/core/deck/suggestions";

export type Suggestions = {
  /** null while loading; false before migration 0061 runs or when not signed in. */
  available: boolean | null;
  list: ChangeSuggestion[];
  open: ChangeSuggestion[];
  send: (adds: string[], cuts: string[], note: string) => Promise<string | null>;
  decide: (id: string, status: Exclude<SuggestionStatus, "open">) => Promise<string | null>;
  withdraw: (id: string) => Promise<string | null>;
};

export function useSuggestions(deckId: string, enabled: boolean): Suggestions {
  const api = browserApi();
  const [available, setAvailable] = useState<boolean | null>(enabled ? null : false);
  const [list, setList] = useState<ChangeSuggestion[]>([]);

  const reload = useCallback(async () => {
    const { data, error } = await api.social.suggestions(deckId);
    if (error) return setAvailable(false);
    setList(readSuggestions(data));
    setAvailable(true);
  }, [api, deckId]);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  const send = useCallback(
    async (adds: string[], cuts: string[], note: string) => {
      const s = cleanSuggestion(adds, cuts, note);
      if (!s) return "Pick at least one card to add or cut.";
      const { error } = await api.social.suggest(deckId, s);
      if (error) return suggestionError(error.message, "Couldn't send your suggestion.");
      await reload();
      return null;
    },
    [api, deckId, reload],
  );

  const decide = useCallback(
    async (id: string, status: Exclude<SuggestionStatus, "open">) => {
      const { data, error } = await api.social.decideSuggestion(id, status);
      if (error || data !== true) return "Couldn't update that suggestion.";
      setList((l) => l.map((s) => (s.id === id ? { ...s, status } : s)));
      return null;
    },
    [api],
  );

  const withdraw = useCallback(
    async (id: string) => {
      const { data, error } = await api.social.withdrawSuggestion(id);
      if (error || data !== true) return "Couldn't withdraw that suggestion.";
      setList((l) => l.filter((s) => s.id !== id));
      return null;
    },
    [api],
  );

  const open = useMemo(() => list.filter((s) => s.status === "open"), [list]);
  return { available, list, open, send, decide, withdraw };
}
