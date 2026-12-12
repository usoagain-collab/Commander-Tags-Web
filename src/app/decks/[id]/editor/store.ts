"use client";

// The deck store (refactor M5a): the deck's rows, undo and redo, and saving, in one place. Every edit goes
// through `run` (a planned edit) or `commit` (a ready Change), so the screen, the undo stack and the save queue
// always agree. Panels never change the deck any other way.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  applyCategories,
  applyChange,
  applyPrintings,
  applySplits,
  applyTagCards,
  dropTagFromChanges,
  keepCategories,
  keepPrintings,
  keepSplits,
  toSavePayload,
  type CardSummary,
  type Categories,
  type Change,
  type Entries,
  type Plan,
  type Printings,
  type TagCards,
} from "@/core/deck/model";
import type { Splits } from "@/core/deck/splits";
import { applyToNow, type DeckNow } from "@/core/deck/scan-adds";
import { GUEST_KEY, guestSnapshot } from "@/core/deck/guest-deck";
import { useAutosave } from "@/lib/deck/use-autosave";
import { useCobuild } from "@/lib/deck/use-cobuild";
import { useCobuildLive } from "@/lib/deck/use-cobuild-live";

export type DeckState = {
  entries: Entries;
  categories: Categories; // manual category per row (step 3f)
  printings: Printings; // chosen printing and foil per row
  splits: Splits; // mixed copies per row (deck_cards.printing_split)
  tagCards: TagCards; // My tags per card (step 3f)
  cards: Record<string, CardSummary>;
  past: Change[]; // undo stack
  future: Change[]; // redo stack
};

type Action =
  | { type: "apply"; change: Change; cards?: CardSummary[] }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "loadTagCards"; tagCards: TagCards }
  | { type: "dropTag"; tagId: string }
  /** Mixed copies set by hand in the card sheet: saved straight away, not an undo step. */
  | { type: "setSplit"; key: string; parts: Splits[string] | null }
  /** Co-build: the deck as saved after someone else's edit. Undo and redo start over, since they would replay
   *  your old edits on top of theirs. */
  | { type: "remote"; entries: Entries; categories: Categories; printings: Printings; splits: Splits; cards: Record<string, CardSummary> };

const HISTORY_LIMIT = 200;

function reducer(state: DeckState, action: Action): DeckState {
  switch (action.type) {
    case "apply":
      return {
        entries: applyChange(state.entries, action.change),
        categories: applyCategories(state.categories, action.change),
        printings: applyPrintings(state.printings, action.change),
        splits: applySplits(state.splits, action.change),
        tagCards: applyTagCards(state.tagCards, action.change),
        cards: action.cards
          ? { ...state.cards, ...Object.fromEntries(action.cards.map((c) => [c.oracle_id, c])) }
          : state.cards,
        past: [...state.past, action.change].slice(-HISTORY_LIMIT),
        future: [], // a new edit clears redo, like any editor
      };
    case "undo": {
      const change = state.past.at(-1);
      if (!change) return state;
      return {
        ...state,
        entries: applyChange(state.entries, change, "back"),
        categories: applyCategories(state.categories, change, "back"),
        printings: applyPrintings(state.printings, change, "back"),
        splits: applySplits(state.splits, change, "back"),
        tagCards: applyTagCards(state.tagCards, change, "back"),
        past: state.past.slice(0, -1),
        future: [...state.future, change],
      };
    }
    case "redo": {
      const change = state.future.at(-1);
      if (!change) return state;
      return {
        ...state,
        entries: applyChange(state.entries, change),
        categories: applyCategories(state.categories, change),
        printings: applyPrintings(state.printings, change),
        splits: applySplits(state.splits, change),
        tagCards: applyTagCards(state.tagCards, change),
        past: [...state.past, change],
        future: state.future.slice(0, -1),
      };
    }
    case "loadTagCards":
      return { ...state, tagCards: action.tagCards };
    case "remote":
      return {
        ...state,
        entries: action.entries,
        categories: action.categories,
        printings: action.printings,
        splits: action.splits,
        cards: { ...state.cards, ...action.cards },
        past: [],
        future: [],
      };
    case "setSplit": {
      const splits = { ...state.splits };
      if (action.parts?.length) splits[action.key] = action.parts;
      else delete splits[action.key];
      return { ...state, splits };
    }
    case "dropTag": {
      // A deleted tag comes off every card, and undo/redo must not try to put it back.
      const tagCards: TagCards = {};
      for (const [id, tags] of Object.entries(state.tagCards)) {
        const keep = tags.filter((t) => t !== action.tagId);
        if (keep.length) tagCards[id] = keep;
      }
      return { ...state, tagCards, past: dropTagFromChanges(state.past, action.tagId), future: dropTagFromChanges(state.future, action.tagId) };
    }
  }
}

/** The toast line under quick add, and the flash on a card just added. */
function useNotices() {
  const [notice, setNotice] = useState<string | null>(null);
  // The toast offers Undo only for messages that confirm the edit just made.
  const [noticeUndo, setNoticeUndo] = useState(false);
  const say = useCallback((msg: string, canUndo = false) => {
    setNotice(msg);
    setNoticeUndo(canUndo);
    window.setTimeout(() => setNotice((m) => (m === msg ? null : m)), 5000);
  }, []);
  const [fresh, setFresh] = useState<string | null>(null);
  const flash = useCallback((id: string) => {
    setFresh(id);
    window.setTimeout(() => setFresh((f) => (f === id ? null : f)), 1600);
  }, []);
  return { notice, setNotice, noticeUndo, say, fresh, flash };
}

export type StoreInput = {
  deckId: string;
  deckName: string;
  initialEntries: Entries;
  initialCategories: Categories;
  initialPrintings: Printings;
  initialSplits: Splits;
  initialCards: Record<string, CardSummary>;
  readOnly: boolean;
  cobuilder: boolean;
  guest: boolean;
  userId: string | null;
};

export function useDeckStore(p: StoreInput) {
  const [state, dispatch] = useReducer(reducer, {
    entries: p.initialEntries,
    categories: p.initialCategories,
    printings: p.initialPrintings,
    splits: p.initialSplits,
    tagCards: {},
    cards: p.initialCards,
    past: [],
    future: [],
  });
  const notices = useNotices();
  const { say } = notices;

  // Co-build live updates (V3): while more than one person builds this deck, each save pings the others, and a
  // ping from someone else fetches the deck again once your own edits have saved.
  const router = useRouter();
  const cobuildInfo = useCobuild(p.deckId, !p.readOnly && !p.guest && !!p.userId && !p.cobuilder);
  const shared = p.cobuilder || !!cobuildInfo.info?.code || (cobuildInfo.info?.builders.length ?? 0) > 0;
  const wantFresh = useRef(false);
  const fetching = useRef<{ mark: number; at: number } | null>(null);
  const [freshTick, setFreshTick] = useState(0);
  const live = useCobuildLive(p.deckId, shared, () => {
    wantFresh.current = true;
    setFreshTick((t) => t + 1);
  });
  const { status, save, retry } = useAutosave(p.deckId, p.guest, shared ? live.ping : undefined);
  const editMark = state.past.length + state.future.length * 10000;
  useEffect(() => {
    if (!wantFresh.current || status.state !== "saved") return;
    // One fetch at a time; a fetch that never came back stops blocking after 15 seconds.
    if (fetching.current && Date.now() - fetching.current.at < 15000) return;
    wantFresh.current = false;
    fetching.current = { mark: editMark, at: Date.now() };
    router.refresh();
  }, [freshTick, status.state, editMark, router]);
  useEffect(() => {
    // The fresh page arrived. Use it only if you made no edit meanwhile; otherwise fetch again once that saves.
    const started = fetching.current;
    if (!started) return;
    fetching.current = null;
    if (status.state === "saved" && started.mark === editMark) {
      dispatch({ type: "remote", entries: p.initialEntries, categories: p.initialCategories, printings: p.initialPrintings, splits: p.initialSplits, cards: p.initialCards });
    } else {
      wantFresh.current = true;
      setFreshTick((t) => t + 1);
    }
    // Runs only when the page's fresh props arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.initialEntries]);

  // The deck as of the last edit, kept current at once (the screen's state only catches up on the next draw).
  // Async callers (the scanner) plan from it, so two quick edits never both start from the same old count.
  const { entries, categories, printings, splits, cards } = state;
  const nowRef = useRef<DeckNow>({ entries, categories, printings, splits });
  const drawn = useRef(state);
  if (drawn.current !== state) {
    // a new draw: the reducer has applied every edit made so far, so it is the latest deck
    drawn.current = state;
    nowRef.current = { entries, categories, printings, splits };
  }

  // Use the printings I own (V3): set by the editor once the collection and your default printings are known.
  const pinOwned = useRef<(change: Change) => Change>((c) => c);
  /** A planned or built change, made ready to apply: categories, printings and mixed copies carried through moves
   *  and removals, owned printings pinned. */
  const prepare = useCallback((change: Change, pin = true) => {
    const now = nowRef.current;
    const kept = keepSplits(keepPrintings(keepCategories(change, now.categories), now.printings), now.splits);
    return pin ? pinOwned.current(kept) : kept;
  }, []);
  /** Apply a ready change: update the screen, remember it for undo, queue it for saving. */
  const commit = useCallback(
    (change: Change, cards?: CardSummary[]) => {
      nowRef.current = applyToNow(nowRef.current, change);
      dispatch({ type: "apply", change, cards });
      save(toSavePayload(change));
    },
    [save],
  );
  /** Run a planned edit. Says why when it can't be done; returns whether it was. */
  const run = useCallback(
    (plan: Plan, card?: CardSummary | CardSummary[]): boolean => {
      if (!plan.ok) {
        if (plan.reason !== "No change.") say(plan.reason);
        return false;
      }
      commit(prepare(plan.change), Array.isArray(card) ? card : card ? [card] : undefined);
      return true;
    },
    [commit, prepare, say],
  );

  const undo = useCallback(() => {
    const change = state.past.at(-1);
    if (!change) return;
    nowRef.current = applyToNow(nowRef.current, change, "back");
    dispatch({ type: "undo" });
    save(toSavePayload(change, "back"));
    say(`Undid: ${change.label}`);
  }, [state.past, save, say]);

  const redo = useCallback(() => {
    const change = state.future.at(-1);
    if (!change) return;
    nowRef.current = applyToNow(nowRef.current, change);
    dispatch({ type: "redo" });
    save(toSavePayload(change));
    say(`Redid: ${change.label}`);
  }, [state.future, save, say]);

  // A guest deck is kept in this browser after every edit, until signing in moves it into an account.
  useEffect(() => {
    if (!p.guest) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(GUEST_KEY, JSON.stringify(guestSnapshot(p.deckName, entries, categories, printings, cards)));
      } catch {}
    }, 300);
    return () => clearTimeout(t);
  }, [p.guest, p.deckName, entries, categories, printings, cards]);

  // Async callers (the scanner) read the latest deck (nowRef) and `run` through these.
  const runRef = useRef(run);
  runRef.current = run;

  return {
    state,
    dispatch,
    status,
    retry,
    run,
    commit,
    prepare,
    undo,
    redo,
    pinOwned,
    nowRef,
    runRef,
    cobuildInfo,
    ...notices,
  };
}

export type DeckStore = ReturnType<typeof useDeckStore>;
