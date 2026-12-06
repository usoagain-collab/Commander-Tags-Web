"use client";

// Binders and boxes (migration 0067): your locations, created, restyled, reordered and deleted directly (no undo,
// like My tags). Before the migration the read fails and `ready` stays false, so the page shows no binders.
// Trade binders (migration 0072) are locations of kind "trade" with a rule; they hold no copies, so they come back
// apart from the places (`trade`), and `list` stays the places cards can move into. Before 0072, `tradeReady` is false.
import { useCallback, useEffect, useMemo, useState } from "react";
import { browserApi } from "@/api/browser";
import { defaultStyle, readLocations, type CollectionLocation, type LocationKind, type LocationStyle } from "@/core/deck/locations";
import type { TradeRule } from "@/core/deck/trade-rules";

export function useLocations(userId: string | null) {
  const api = browserApi();
  const [all, setAll] = useState<CollectionLocation[]>([]);
  const [ready, setReady] = useState(false);
  const [tradeReady, setTradeReady] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    (async () => {
      let ruled = true;
      let { data, error } = await api.collection.locations(true);
      if (error && /rule/.test(error.message)) {
        ruled = false;
        ({ data, error } = await api.collection.locations(false));
      }
      if (!live || error) return;
      setAll(readLocations(data));
      setReady(true);
      setTradeReady(ruled);
    })();
    return () => {
      live = false;
    };
  }, [api, userId]);

  const list = useMemo(() => all.filter((l) => l.kind !== "trade"), [all]);
  const trade = useMemo(() => all.filter((l) => l.kind === "trade"), [all]);

  const create = useCallback(
    async (name: string, kind: LocationKind, rule?: TradeRule): Promise<CollectionLocation | string> => {
      const style = defaultStyle(kind, all.length);
      const sort = all.reduce((m, l) => Math.max(m, l.sort), 0) + 1;
      const { data, error } = await api.collection.createLocation({ name: name.trim(), kind, style, sort, ...(kind === "trade" ? { rule: rule ?? {} } : {}) }, tradeReady);
      if (error) return /collection_locations_name/.test(error.message) ? "You already have one with that name." : `Couldn't save it: ${error.message}`;
      const made = readLocations([data])[0];
      setAll((l) => [...l, made]);
      return made;
    },
    [all, api, tradeReady],
  );

  /** Saves a new name, kind, style or rule (the style is merged, so one field can change at a time). */
  const update = useCallback(
    async (id: string, patch: { name?: string; kind?: LocationKind; style?: Partial<LocationStyle>; rule?: TradeRule }) => {
      const before = all;
      const cur = all.find((l) => l.id === id);
      if (!cur) return "That binder is gone.";
      const next: CollectionLocation = {
        ...cur,
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.kind ? { kind: patch.kind } : {}),
        ...(patch.rule ? { rule: patch.rule } : {}),
        style: { ...cur.style, ...patch.style },
      };
      setAll((l) => l.map((x) => (x.id === id ? next : x)));
      const { error } = await api.collection.updateLocation(id, { name: next.name, kind: next.kind, style: next.style, ...(patch.rule ? { rule: patch.rule } : {}) });
      if (error) {
        setAll(before);
        return /collection_locations_name/.test(error.message) ? "You already have one with that name." : `Couldn't save that: ${error.message}`;
      }
      return null;
    },
    [all, api],
  );

  /** Moves a location one step earlier (-1) or later (+1) among its own chips (places, or trade binders). */
  const reorder = useCallback(
    async (id: string, step: -1 | 1) => {
      const cur = all.find((l) => l.id === id);
      if (!cur) return null;
      const group = cur.kind === "trade" ? trade : list;
      const i = group.findIndex((l) => l.id === id);
      const j = i + step;
      if (i < 0 || j < 0 || j >= group.length) return null;
      // Swap the two in the full order, then number everything 1, 2, 3… again.
      const order = [...all];
      const x = order.findIndex((l) => l.id === group[i].id);
      const y = order.findIndex((l) => l.id === group[j].id);
      [order[x], order[y]] = [order[y], order[x]];
      const renumbered = order.map((l, k) => ({ ...l, sort: k + 1 }));
      const before = all;
      setAll(renumbered);
      const changed = renumbered.filter((l) => before.find((b) => b.id === l.id)?.sort !== l.sort);
      for (const l of changed) {
        const { error } = await api.collection.updateLocation(l.id, { sort: l.sort });
        if (error) {
          setAll(before);
          return `Couldn't save the order: ${error.message}`;
        }
      }
      return null;
    },
    [all, list, trade, api],
  );

  /** Deletes a location; its copies join Unsorted on the server. Returns how many copies moved, or a message. */
  const remove = useCallback(
    async (id: string): Promise<number | string> => {
      const { data, error } = await api.collection.deleteLocation(id);
      if (error) return `Couldn't delete it: ${error.message}`;
      setAll((l) => l.filter((x) => x.id !== id));
      return (data as number) ?? 0;
    },
    [api],
  );

  return { list, trade, all, ready, tradeReady, create, update, reorder, remove };
}
