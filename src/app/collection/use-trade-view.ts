"use client";

// Trade binders on the Collection page (Dec 6, 2026; migration 0072): which rows a trade binder or the For trade
// view shows, the counts on their chips, rarities from Scryfall when a rule asks for them, and marking copies for
// trade. Split from collection-view.tsx to keep it under 500 lines. Rules: src/core/deck/trade-rules.ts.
import { useEffect, useMemo, useState } from "react";
import { rowKey, type OwnedChange, type OwnedRow } from "@/core/deck/collection";
import type { CollectionItem } from "@/core/deck/collection-view";
import type { LocationView } from "@/core/deck/locations";
import type { CardSummary } from "@/core/deck/model";
import type { PriceSource } from "@/core/deck/store-prices";
import { needsRarity, rarityKey, rowsForBinder, tradeChanges, tradeCopies, tradeRows, type RuleContext, type TradeRule } from "@/core/deck/trade-rules";
import { fetchRarities } from "@/core/scryfall/printings";
import type { useCollection } from "@/lib/deck/use-collection";
import type { useLocations } from "@/lib/deck/use-locations";

export function useTradeView({
  collection,
  locations,
  cards,
  priceSource,
  where,
  setMessage,
}: {
  collection: ReturnType<typeof useCollection>;
  locations: ReturnType<typeof useLocations>;
  cards: Record<string, CardSummary>;
  priceSource: PriceSource;
  where: LocationView;
  setMessage: (m: string | null) => void;
}) {
  const enabled = collection.tradable && locations.tradeReady;
  const binders = useMemo(() => (enabled ? locations.trade.map((l) => ({ id: l.id, rule: l.rule! })) : []), [enabled, locations.trade]);
  const tradeLoc = enabled ? (locations.trade.find((l) => l.id === where) ?? null) : null;
  const isTradeView = enabled && (where === "trade" || !!tradeLoc);

  // Rarities only when a rule asks for one: for-trade rows, or every row when a whole-collection rule does.
  const [rarities, setRarities] = useState<Map<string, string>>(new Map());
  const rarityRows = useMemo(() => {
    const asking = binders.filter((b) => needsRarity([b]));
    if (!asking.length) return [];
    return asking.some((b) => b.rule.source === "all") ? collection.rows : tradeRows(collection.rows);
  }, [binders, collection.rows]);
  useEffect(() => {
    const keys = [...new Set(rarityRows.map(rarityKey))].filter((k) => !rarities.has(k));
    if (!keys.length) return;
    let live = true;
    fetchRarities(keys)
      .then((found) => live && setRarities((m) => new Map([...m, ...found])))
      .catch((e: Error) => live && setMessage(`Couldn't load rarities from Scryfall: ${e.message}`));
    return () => {
      live = false;
    };
  }, [rarityRows, rarities, setMessage]);

  const ctx: RuleContext = useMemo(() => ({ priceSource, rarity: (r: OwnedRow) => rarities.get(rarityKey(r)) || undefined }), [priceSource, rarities]);
  const rowsOf = (id: string) => {
    const b = binders.find((x) => x.id === id);
    return b ? rowsForBinder(b, binders, collection.rows, cards, ctx) : [];
  };
  const counts = new Map(binders.map((b) => [b.id, rowsOf(b.id).reduce((n, r) => n + r.quantity, 0)]));
  const total = collection.rows.filter((r) => cards[r.oracle_id]).reduce((n, r) => n + tradeCopies(r), 0);
  /** Copies a rule would take now (the editor shows it while you choose). */
  const countRule = (rule: TradeRule, id = "new") =>
    rowsForBinder({ id, rule }, [...binders.filter((b) => b.id !== id), { id, rule }], collection.rows, cards, ctx).reduce((n, r) => n + r.quantity, 0);

  /** The real rows behind shown ones (trade views cut a row's quantity to its for-trade copies). */
  const real = (rows: OwnedRow[]) => rows.flatMap((r) => collection.rowOf(r) ?? []);
  const save = async (changes: OwnedChange[], done: string) => {
    if (!changes.length) return;
    const failed = await collection.setMany(changes);
    setMessage(failed ?? done);
  };
  /** Marks every copy of these items for trade (on), or none of them. */
  const markItems = (items: CollectionItem[], on: boolean) => {
    const seen = new Set<string>();
    const rows = real(items.flatMap((it) => it.rows)).filter((r) => !seen.has(rowKey(r)) && seen.add(rowKey(r)));
    const copies = rows.reduce((n, r) => n + r.quantity, 0);
    const what = items.length === 1 ? items[0].card.name : `${items.length} cards`;
    return save(tradeChanges(rows, (r) => (on ? r.quantity : 0)), on ? `${what} (${copies} ${copies === 1 ? "copy" : "copies"}) marked for trade.` : `${what} no longer for trade.`);
  };
  /** Sets how many copies of one row are for trade. */
  const setRowTrade = (row: OwnedRow, n: number) => {
    const r = collection.rowOf(row);
    if (r) void save(tradeChanges([r], () => n), "");
  };

  return { enabled, tradeLoc, isTradeView, rowsOf, counts, total, countRule, markItems, setRowTrade, viewRows: (all: OwnedRow[]) => (tradeLoc ? rowsOf(tradeLoc.id) : tradeRows(all)) };
}
