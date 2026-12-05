"use client";

// Loads this deck's My tags and edits the tags themselves (create, rename, recolor, rescope, delete).
// Putting a tag on or off a card is NOT done here: that's part of a deck edit (undoable, saved by autosave).
import { useCallback, useEffect, useState } from "react";
import { browserApi } from "@/api/browser";
import type { TagCards } from "@/core/deck/model";
import { nameProblem, nextColor, readMyTags, sortMyTags, type MyTag, type MyTagColor, type MyTagScope } from "@/core/tags/my-tags";

export type MyTagPatch = { name?: string; color?: MyTagColor; scope?: MyTagScope };

export function useMyTags(deckId: string, enabled: boolean, onCards: (cards: TagCards) => void) {
  const api = browserApi();
  const [tags, setTags] = useState<MyTag[]>([]);
  const [loaded, setLoaded] = useState(!enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    (async () => {
      const { data, error } = await api.myTags.forDeck(deckId);
      if (!live) return;
      if (error) {
        setError(`Couldn't load your tags: ${error.message}`);
        return;
      }
      const r = readMyTags(data);
      setTags(r.tags);
      onCards(r.cards);
      setLoaded(true);
    })();
    return () => {
      live = false;
    };
    // onCards is a dispatch wrapper; loading once per deck is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckId, enabled, api]);

  const friendly = (message: string) =>
    /duplicate|unique/i.test(message) ? "You already have a tag with that name." : `Couldn't save: ${message}`;

  /** Creates a tag. Returns the new tag, or a message saying why not. */
  const create = useCallback(
    async (name: string, scope: MyTagScope): Promise<MyTag | string> => {
      const problem = nameProblem(name, tags);
      if (problem) return problem;
      const { data, error } = await api.myTags.create({ name: name.trim(), color: nextColor(tags), deck_id: scope === "deck" ? deckId : null });
      if (error) return friendly(error.message);
      const tag = data as MyTag;
      setTags((ts) => sortMyTags([...ts, tag]));
      return tag;
    },
    [api, tags, deckId],
  );

  /** Renames, recolors or rescopes a tag. Returns an error message, or null when saved. */
  const update = useCallback(
    async (id: string, patch: MyTagPatch): Promise<string | null> => {
      if (patch.name !== undefined) {
        const problem = nameProblem(patch.name, tags, id);
        if (problem) return problem;
      }
      const row: { name?: string; color?: string; deck_id?: string | null } = {};
      if (patch.name !== undefined) row.name = patch.name.trim();
      if (patch.color) row.color = patch.color;
      if (patch.scope) row.deck_id = patch.scope === "deck" ? deckId : null;
      const { error } = await api.myTags.update(id, row);
      if (error) return friendly(error.message);
      setTags((ts) =>
        sortMyTags(
          ts.map((t) =>
            t.id === id
              ? {
                  ...t,
                  ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
                  ...(patch.color ? { color: patch.color } : {}),
                  ...(patch.scope ? { deck_id: patch.scope === "deck" ? deckId : null } : {}),
                }
              : t,
          ),
        ),
      );
      return null;
    },
    [api, tags, deckId],
  );

  /** Deletes a tag and its uses on every card. Returns an error message, or null when done. */
  const remove = useCallback(
    async (id: string): Promise<string | null> => {
      const { error } = await api.myTags.remove(id);
      if (error) return `Couldn't delete: ${error.message}`;
      setTags((ts) => ts.filter((t) => t.id !== id));
      return null;
    },
    [api],
  );

  return { tags, loaded, error, create, update, remove };
}
