"use client";

// Everything about a deck that saves on its own, outside undo (refactor M5a): the deck image, changed mana values,
// the Plays line, playtest flags, mixed copies, and the per-deck settings hooks (roles, bracket, Suggest, Cutter),
// plus your account's collection, wish list, default printings and the deck's My tags.
import { useCallback, useMemo, useState } from "react";
import { browserApi } from "@/api/browser";
import type { Json } from "@/api/db";
import { effectivePrintings, entryKey, type Board } from "@/core/deck/model";
import { withManaValue, type ManaValues } from "@/core/deck/mana-values";
import { NO_PLAYS, playsToSave, type Plays } from "@/core/tags/plays";
import type { SplitPart } from "@/core/deck/splits";
import { pinOwnedPrintings, readOwnedPrintings } from "@/core/deck/owned-printing";
import { priceCards, pricePrintings, readPriceSource } from "@/core/deck/store-prices";
import { priceSplits } from "@/core/deck/deck-totals";
import { useGameLog } from "@/lib/deck/game-log";
import { useSuggestions } from "@/lib/deck/suggestions";
import { useWishlist } from "@/lib/deck/use-wishlist";
import { useCardNotes } from "@/lib/deck/card-notes";
import { useCollection } from "@/lib/deck/use-collection";
import { usePreferredPrintings } from "@/lib/deck/use-preferred-printings";
import { useBracketTarget, useCombosWithin } from "@/lib/brackets/use-bracket";
import { useMyTags } from "@/lib/tags/use-my-tags";
import { useRoleSettings } from "@/lib/tags/use-role-settings";
import { useSuggestSettings } from "@/lib/suggest/use-suggest-settings";
import { useDismissed } from "@/lib/suggest/use-dismissed";
import { useCutterPrefs, useCutterState } from "@/lib/cutter/use-cutter";
import type { DeckStore } from "./store";
import type { EditorUi } from "./ui";
import type { EditorProps } from "./types";

export function useEditorSettings(props: EditorProps, store: DeckStore, ui: EditorUi) {
  const { deck, readOnly, userId, guest = false, cobuilder = false } = props;
  // Owner-only parts (settings, sharing, notes, history, Smart Cutter, game log) are locked for a co-builder too.
  const ownerOnly = readOnly || cobuilder;
  const { setNotice, state, dispatch } = store;
  const { entries, cards, printings } = state;

  // Underperformer flags from the playtester (6d); cleared from the card sheet.
  const [flags, setFlags] = useState<Record<string, number>>(props.playtestFlags);
  const [coverId, setCoverId] = useState(deck.cover_oracle_id ?? null);
  const chooseCover = async (oracleId: string | null) => {
    const before = coverId;
    setCoverId(oracleId);
    const { error } = await browserApi().decks.update(deck.id, { cover_oracle_id: oracleId });
    if (error) {
      setCoverId(before);
      setNotice(`Couldn't change the deck image: ${error.message}`);
    }
  };
  // Change mana cost (v2): saved directly to decks.mana_values, like the deck image.
  const [manaValues, setManaValues] = useState<ManaValues>(deck.mana_values ?? {});
  const setManaValue = async (oracleId: string, value: number | null, own: number) => {
    const before = manaValues;
    const next = withManaValue(manaValues, oracleId, value, own);
    setManaValues(next);
    const { error } = await browserApi().decks.update(deck.id, { mana_values: next });
    if (error) {
      setManaValues(before);
      setNotice(`Couldn't change the mana value: ${error.message}`);
    }
  };
  // The Plays line (v2): saved directly to decks.plays, like the deck image. Picked tags steer Suggest and the Cutter.
  const [plays, setPlaysState] = useState<Plays>(deck.plays ?? NO_PLAYS);
  const savePlays = async (next: Plays) => {
    const before = plays;
    setPlaysState(next);
    const { error } = await browserApi().decks.update(deck.id, { plays: playsToSave(next) });
    if (error) {
      setPlaysState(before);
      setNotice(`Couldn't save what this deck plays: ${error.message}`);
    }
  };
  // Game log (V3): a game's flopped cards count as playtest flags, one each, like a flag from the playtester.
  const flagFlops = useCallback(
    async (ids: string[]) => {
      for (const id of ids) {
        const { data, error } = await browserApi().decks.flag(deck.id, id);
        if (error) return setNotice(`Couldn't count a flopped card as a flag: ${error.message}`);
        setFlags((f) => ({ ...f, [id]: typeof data === "number" ? data : (f[id] ?? 0) + 1 }));
      }
    },
    [deck.id, setNotice],
  );
  const gameLog = useGameLog(deck.id, !ownerOnly && !!userId, flagFlops);
  const clearFlags = async (oracleId: string) => {
    setFlags((f) => {
      const next = { ...f };
      delete next[oracleId];
      return next;
    });
    const { error } = await browserApi().decks.clearFlag(deck.id, oracleId);
    if (error) setNotice(`Couldn't clear the flag: ${error.message}`);
  };

  // Suggest changes (V3, migration 0061): the owner's inbox, or a visitor's own suggestions on a shared deck.
  const suggestions = useSuggestions(deck.id, !guest && !!userId && !cobuilder && (!readOnly || ui.visibility !== "private"));
  const wishlist = useWishlist(userId);
  const cardNotes = useCardNotes(deck.id, !ownerOnly && !!userId);
  const collection = useCollection(userId);
  // Suggest from my collection: every card you own, by oracle id (undefined while there's nothing to track).
  const ownedIds = useMemo(() => (collection.tracking ? [...collection.owned.keys()] : undefined), [collection.tracking, collection.owned]);
  // Mixed copies (v2): kept in the deck store (the scanner's adds change them as undo steps, Dec 12, 2026); a change
  // made by hand in the card sheet is saved straight to the row (deck_cards.printing_split), not through Ctrl+Z.
  const { splits } = state;
  const saveSplit = async (board: Board, oracleId: string, parts: SplitPart[]) => {
    const key = entryKey(board, oracleId);
    const before = splits[key] ?? null;
    const set = (to: SplitPart[] | null) => {
      const next = { ...store.nowRef.current.splits };
      if (to?.length) next[key] = to;
      else delete next[key];
      store.nowRef.current = { ...store.nowRef.current, splits: next };
      dispatch({ type: "setSplit", key, parts: to });
    };
    set(parts);
    const { error } = await browserApi().decks.setSplit(deck.id, oracleId, board, parts.length ? (parts as unknown as Json[]) : null);
    if (error) {
      set(before);
      setNotice(`Couldn't save the printings: ${error.message}`);
    }
  };

  // What each row shows: its own pick, else your default. Edits and undo work on the picks alone.
  const { preferred, setDefault } = usePreferredPrintings(props.initialPreferred);
  const shownPrintings = useMemo(() => effectivePrintings(entries, printings, preferred), [entries, printings, preferred]);
  const ownedFirst = !readOnly && collection.loaded && readOwnedPrintings(props.savedTagView);
  store.pinOwned.current = (change) => (ownedFirst ? pinOwnedPrintings(change, printings, preferred, collection.owned) : change);
  // Prices from your chosen store (v2, Settings → Prices). Everything priced below reads these; edits keep the
  // printings' own prices, so nothing priced here is ever saved.
  const priceSource = readPriceSource(ui.prefs);
  const pricedCards = useMemo(() => priceCards(cards, priceSource), [cards, priceSource]);
  const pricedPrintings = useMemo(() => pricePrintings(shownPrintings, priceSource), [shownPrintings, priceSource]);
  const pricedSplits = useMemo(() => priceSplits(splits, priceSource), [splits, priceSource]);

  // Bracket targeting (Phase 5b). Combos are checked on the 100-card deck (commander, companion, mainboard).
  const bracket = useBracketTarget(deck.id, props.targetBracket, ownerOnly);
  const deckCardIds = Object.keys(entries).filter((k) => !k.startsWith("maybe|")).map((k) => k.split("|")[1]);
  const combos = useCombosWithin(deckCardIds, props.initialCombos);

  // My tags (step 3f).
  const myTags = useMyTags(deck.id, !ownerOnly && !!userId, (loaded) => dispatch({ type: "loadTagCards", tagCards: loaded }));
  // Roles: the standard ones with this deck's targets, plus its custom roles (Phase 3c).
  const roleSettings = useRoleSettings(deck.id, props.roleTargets, props.customRoles, ownerOnly);
  const [defaults, setDefaults] = useState(props.profileDefaults);
  const suggestStyle = useSuggestSettings(deck.id, props.suggestSettings, ownerOnly);
  const dismissed = useDismissed(deck.id, props.dismissedSuggestions, ownerOnly);
  // Smart Cutter (v2).
  const cutter = useCutterState(deck.id, props.cutterState, ownerOnly);
  const cutterSettings = useCutterPrefs(ownerOnly ? null : userId, props.cutterPrefs);
  const locked = new Set(cutter.state.locks);

  return {
    ownerOnly,
    flags,
    clearFlags,
    coverId,
    chooseCover,
    manaValues,
    setManaValue,
    plays,
    savePlays,
    gameLog,
    suggestions,
    wishlist,
    cardNotes,
    collection,
    ownedIds,
    splits,
    saveSplit,
    preferred,
    setDefault,
    shownPrintings,
    priceSource,
    pricedCards,
    pricedPrintings,
    pricedSplits,
    bracket,
    deckCardIds,
    combos,
    myTags,
    roleSettings,
    defaults,
    setDefaults,
    suggestStyle,
    dismissed,
    cutter,
    cutterSettings,
    locked,
  };
}

export type EditorSettings = ReturnType<typeof useEditorSettings>;
