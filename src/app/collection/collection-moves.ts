"use client";

// Collection page: moving cards between binders by select mode, the right-click menu and drags (split from
// collection-view.tsx, refactor M5a).
import { useCallback, useRef, useState } from "react";
import { type CollectionItem } from "@/core/deck/collection-view";
import type { CardSummary } from "@/core/deck/model";
import { useCollection } from "@/lib/deck/use-collection";
import { locationName, movableCopies, planMoveCounts, takeCopies } from "@/core/deck/locations";
import { useLocations } from "@/lib/deck/use-locations";
import { MOVE_TYPE } from "./move-ui";
import { type CardBind } from "./collection-parts";

type Collection = ReturnType<typeof useCollection>;
type Locations = ReturnType<typeof useLocations>;

export function useCollectionMoves({
  collection,
  locations,
  itemsOf,
  setMessage,
  setOpen,
  canMove = true,
}: {
  /** False in trade views: those show for-trade copies, not where copies sit, so cards don't move from there. */
  canMove?: boolean;
  collection: Collection;
  locations: Locations;
  itemsOf: (keys: string[]) => CollectionItem[];
  setMessage: (m: string | null) => void;
  setOpen: (card: CardSummary) => void;
}) {
  // Moving cards between binders: select mode, the right-click menu and drags.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; keys: string[] } | null>(null);
  const [dragging, setDragging] = useState(0);
  const dragKeys = useRef<string[]>([]);
  const [moveAfterNew, setMoveAfterNew] = useState<string[] | null>(null);
  const [asking, setAsking] = useState<{ keys: string[]; to: string | null } | null>(null);
  const endSelect = useCallback(() => {
    setSelecting(false);
    setSelected(new Set());
  }, []);
  const closeMenu = useCallback(() => setMenu(null), []);
  const selectedItems = itemsOf([...selected]);


  /** Moves the cards; any card with more than one copy to move asks how many first (all by default). */
  const moveKeys = async (keys: string[], to: string | null) => {
    const list = itemsOf(keys);
    setMenu(null);
    if (!list.some((it) => movableCopies(it.rows, to) > 0)) return setMessage(`${list.length === 1 ? "It's" : "They're"} already in ${locationName(locations.list, to)}.`);
    if (list.some((it) => movableCopies(it.rows, to) > 1)) return setAsking({ keys, to });
    await commitMove(keys, to, {});
  };
  const commitMove = async (keys: string[], to: string | null, counts: Record<string, number>) => {
    const list = itemsOf(keys);
    const moves = list.flatMap((it) => takeCopies(it.rows, to, counts[it.key] ?? movableCopies(it.rows, to)));
    const moved = moves.reduce((n, m) => n + m.n, 0);
    const cardsMoved = new Set(moves.map((m) => m.from.oracle_id + m.from.printing_id + m.from.finish)).size;
    const plan = planMoveCounts(collection.rows, moves, to);
    if (!plan.length) return;
    const failed = await collection.setMany(plan);
    if (failed) return setMessage(failed);
    setSelected(new Set());
    setMessage(`Moved ${list.length === 1 ? list[0].card.name : `${cardsMoved} ${cardsMoved === 1 ? "card" : "cards"}`} (${moved} ${moved === 1 ? "copy" : "copies"}) to ${locationName(locations.list, to)}.`);
  };
  const keysFor = (it: CollectionItem) => (selected.has(it.key) ? [...selected] : [it.key]);
  const toggle = (key: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const bind = (it: CollectionItem): CardBind => ({
    onClick: (e) => {
      if (selecting || e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setSelecting(true);
        toggle(it.key);
        return;
      }
      setOpen(it.card);
    },
    onContextMenu: (e) => {
      if (!locations.ready || !canMove) return;
      e.preventDefault();
      setMenu({ x: e.clientX, y: e.clientY, keys: keysFor(it) });
    },
    draggable: canMove && locations.ready && locations.list.length > 0,
    onDragStart: (e) => {
      const keys = keysFor(it);
      dragKeys.current = keys;
      e.dataTransfer.setData(MOVE_TYPE, String(keys.length));
      e.dataTransfer.effectAllowed = "move";
      setDragging(keys.length);
    },
    onDragEnd: () => setDragging(0),
    ...(selecting ? { "aria-pressed": selected.has(it.key) } : {}),
  });
  const dropOn = (to: string | null) => {
    setDragging(0);
    void moveKeys(dragKeys.current, to);
  };

  return { selecting, setSelecting, selected, setSelected, menu, setMenu, dragging, moveAfterNew, setMoveAfterNew, asking, setAsking, endSelect, closeMenu, selectedItems, moveKeys, commitMove, bind, dropOn };
}
