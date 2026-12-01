// Deck descriptions, comments and likes (V3, migration 0059): the hook that loads and writes them through deck_social()
// and its sibling functions. The cleaners and readers live in src/core/deck/deck-social.ts.
import { useCallback, useEffect, useState } from "react";
import { browserApi } from "@/api/browser";
import { type DeckSocialData, cleanDescription, cleanComment, readSocial, cleanHelpNote, friendlyError } from "@/core/deck/deck-social";

export type DeckSocial = {
  /** null while loading; false before migration 0059 runs (description still works for the owner). */
  available: boolean | null;
  data: DeckSocialData;
  saveDescription: (text: string) => Promise<string | null>;
  setCommentsOpen: (open: boolean) => Promise<string | null>;
  /** Ask for feedback (opens comments too) or stop asking. */
  setHelp: (on: boolean, note: string) => Promise<string | null>;
  toggleLike: () => Promise<string | null>;
  addComment: (text: string) => Promise<string | null>;
  removeComment: (id: string) => Promise<string | null>;
};

const EMPTY: DeckSocialData = { description: null, comments_open: true, likes: 0, liked: false, comments: [], help: null };

export function useDeckSocial(deckId: string, owner: boolean, enabled: boolean): DeckSocial {
  const api = browserApi();
  const [available, setAvailable] = useState<boolean | null>(enabled ? null : false);
  const [data, setData] = useState<DeckSocialData>(EMPTY);

  const reload = useCallback(async () => {
    const { data: raw, error } = await api.social.load(deckId);
    if (!error) {
      setData(readSocial(raw) ?? EMPTY);
      setAvailable(true);
      return;
    }
    setAvailable(false);
    // Before the migration: the owner still sees and edits the description.
    if (owner) {
      const { data: row } = await api.decks.description(deckId);
      setData({ ...EMPTY, description: cleanDescription(row?.description as string | null | undefined) });
    }
  }, [api, deckId, owner]);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  const saveDescription = useCallback(
    async (text: string) => {
      const description = cleanDescription(text);
      const { error } = await api.decks.update(deckId, { description });
      if (error) return `Couldn't save the description: ${error.message}`;
      setData((d) => ({ ...d, description }));
      return null;
    },
    [api, deckId],
  );

  const setCommentsOpen = useCallback(
    async (open: boolean) => {
      const { error } = await api.decks.update(deckId, { comments_open: open });
      if (error) return `Couldn't change comments: ${error.message}`;
      setData((d) => ({ ...d, comments_open: open }));
      return null;
    },
    [api, deckId],
  );

  const setHelp = useCallback(
    async (on: boolean, raw: string) => {
      const note = on ? cleanHelpNote(raw) : null;
      const change = on ? { needs_help: true, help_note: note, comments_open: true } : { needs_help: false, help_note: null };
      const { error } = await api.decks.update(deckId, change);
      if (error) return `Couldn't save: ${error.message}`;
      setData((d) => ({ ...d, help: { on, note }, comments_open: on ? true : d.comments_open }));
      return null;
    },
    [api, deckId],
  );

  const toggleLike = useCallback(async () => {
    const on = !data.liked;
    setData((d) => ({ ...d, liked: on, likes: Math.max(0, d.likes + (on ? 1 : -1)) }));
    const { data: count, error } = await api.social.like(deckId, on);
    if (error) {
      setData((d) => ({ ...d, liked: !on, likes: Math.max(0, d.likes + (on ? -1 : 1)) }));
      return friendlyError(error.message, "Couldn't save your like.");
    }
    setData((d) => ({ ...d, likes: Math.max(0, Number(count) || 0) }));
    return null;
  }, [api, deckId, data.liked]);

  const addComment = useCallback(
    async (text: string) => {
      const body = cleanComment(text);
      if (!body) return "Write something first.";
      const { error } = await api.social.addComment(deckId, body);
      if (error) return friendlyError(error.message, "Couldn't post your comment.");
      await reload();
      return null;
    },
    [api, deckId, reload],
  );

  const removeComment = useCallback(
    async (id: string) => {
      const { data: gone, error } = await api.social.deleteComment(id);
      if (error || gone !== true) return "Couldn't delete that comment.";
      setData((d) => ({ ...d, comments: d.comments.filter((c) => c.id !== id) }));
      return null;
    },
    [api],
  );

  return { available, data, saveDescription, setCommentsOpen, setHelp, toggleLike, addComment, removeComment };
}
