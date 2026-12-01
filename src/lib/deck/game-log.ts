// Game log (V3, migration 0058): games recorded for one of your decks. Until the migration runs, loading fails
// quietly and the Game log panel says it isn't switched on yet.
import { useCallback, useEffect, useState } from "react";
import { browserApi } from "@/api/browser";
import { type DeckGame, type NewGame, cleanGame, localToday } from "@/core/deck/game-log";

export type GameLog = {
  available: boolean | null;
  games: DeckGame[];
  log: (g: NewGame) => Promise<string | null>;
  remove: (id: string) => Promise<string | null>;
};

/** Loads and writes the deck's games. `onFlops` hears which cards flopped, to count them as playtest flags. */
export function useGameLog(deckId: string, owner: boolean, onFlops: (ids: string[]) => void): GameLog {
  const api = browserApi();
  const [available, setAvailable] = useState<boolean | null>(owner ? null : false);
  const [games, setGames] = useState<DeckGame[]>([]);

  useEffect(() => {
    if (!owner) return;
    let live = true;
    api.games
      .list(deckId)
      .then(({ data, error }) => {
        if (!live) return;
        if (error) return setAvailable(false);
        setGames((data ?? []) as DeckGame[]);
        setAvailable(true);
      });
    return () => {
      live = false;
    };
  }, [api, deckId, owner]);

  const log = useCallback(
    async (raw: NewGame) => {
      const g = cleanGame(raw, localToday());
      const { data, error } = await api.games.add(deckId, g);
      if (error) return `Couldn't save the game: ${error.message}`;
      setGames((list) => [{ id: data.id as string, ...g }, ...list].sort((a, b) => b.played_on.localeCompare(a.played_on)));
      if (g.flops.length) onFlops(g.flops);
      return null;
    },
    [api, deckId, onFlops],
  );

  const remove = useCallback(
    async (id: string) => {
      const { error } = await api.games.remove(id);
      if (error) return `Couldn't delete the game: ${error.message}`;
      setGames((list) => list.filter((g) => g.id !== id));
      return null;
    },
    [api],
  );

  return { available, games, log, remove };
}
