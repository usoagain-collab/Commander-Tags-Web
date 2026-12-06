"use client";

// Collection tracking (v2, migration 0040): your whole collection by printing, loaded a page at a time (the Data
// API returns at most 1,000 rows per request). Used by the Collection page, owned marks in decks, the unowned
// price, Search's "Only cards I own", the card sheet's buttons and bulk "Mark owned". Changes save directly.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { browserApi } from "@/api/browser";
import { groupRows, rowKey, type OwnedChange, type OwnedRow, type OwnedTarget } from "@/core/deck/collection";
import { deltaChanges } from "@/core/deck/locations";

const PAGE = 1000;
const COLUMNS = "id, oracle_id, printing_id, finish, quantity, printing_info, added_at";
// Binders and boxes (migration 0067) add location_id to the rows and to the unique key.
const LOCATED = `${COLUMNS}, location_id`;
// Trade binders (migration 0072) add for_trade: how many copies of the row are for trade.
const TRADED = `${LOCATED}, for_trade`;
const CONFLICT_OLD = "owner_id,oracle_id,printing_id,finish";
const CONFLICT = `${CONFLICT_OLD},location_id`;

export function useCollection(userId: string | null) {
  const api = browserApi();
  const [rows, setRows] = useState<Map<string, OwnedRow>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  // False until migration 0067 runs: then rows have no location and saves use the old unique key.
  const [located, setLocated] = useState(true);
  // False until migration 0072 runs: no for-trade marks, and saves leave for_trade out.
  const [tradable, setTradable] = useState(true);
  const latest = useRef(rows);
  latest.current = rows;

  useEffect(() => {
    if (!userId) return;
    let live = true;
    (async () => {
      const all = new Map<string, OwnedRow>();
      let columns = TRADED;
      for (let from = 0; ; from += PAGE) {
        let { data, error } = await api.collection.page(columns, from, from + PAGE - 1);
        if (error && columns === TRADED && /for_trade/.test(error.message)) {
          columns = LOCATED;
          ({ data, error } = await api.collection.page(columns, from, from + PAGE - 1));
        }
        if (error && columns === LOCATED && /location_id/.test(error.message)) {
          columns = COLUMNS;
          ({ data, error } = await api.collection.page(columns, from, from + PAGE - 1));
        }
        if (!live) return;
        // Before migration 0040 the table doesn't exist: no marks, nothing breaks.
        if (error || !data) return setError(error?.message ?? "No answer");
        for (const r of data as unknown as OwnedRow[]) all.set(rowKey(r), r);
        if (data.length < PAGE) break;
      }
      if (!live) return;
      setLocated(columns !== COLUMNS);
      setTradable(columns === TRADED);
      setRows(all);
      setLoaded(true);
    })();
    return () => {
      live = false;
    };
  }, [api, userId, version]);

  /**
   * Sets several rows to these quantities (0 deletes), shown at once and saved in batches. On failure the earlier
   * rows come back and the message says why. Returns null when saved. A change without forTrade keeps the row's
   * for-trade copies, cut to the new quantity (the database does the same).
   */
  const setMany = useCallback(
    async (changes: OwnedChange[]) => {
      if (!userId) return "Sign in to track your collection.";
      const before = latest.current;
      const next = new Map(before);
      const upserts: Record<string, unknown>[] = [];
      const deletes: OwnedTarget[] = [];
      const now = new Date().toISOString();
      for (const change of changes) {
        const quantity = change.quantity;
        const target = located ? change.target : { ...change.target, location_id: null };
        const k = rowKey(target);
        const q = Math.max(0, Math.min(9999, Math.round(quantity)));
        const had = next.get(k);
        if (q === 0) {
          if (had) deletes.push(target);
          next.delete(k);
          continue;
        }
        const info = target.printing_info ?? had?.printing_info ?? null;
        const forTrade = Math.max(0, Math.min(q, Math.round(change.forTrade ?? had?.for_trade ?? 0)));
        next.set(k, { ...had, ...target, printing_info: info, quantity: q, added_at: had?.added_at ?? now, ...(tradable ? { for_trade: forTrade } : {}) });
        upserts.push({
          owner_id: userId,
          oracle_id: target.oracle_id,
          printing_id: target.printing_id,
          finish: target.finish,
          quantity: q,
          printing_info: info,
          updated_at: now,
          ...(located ? { location_id: target.location_id ?? null } : {}),
          // Always sent once 0072 has run: a batch upsert fills missing columns with null, and for_trade is not null.
          ...(tradable ? { for_trade: forTrade } : {}),
        });
      }
      setRows(next);
      const fail = (message: string) => {
        setRows(before);
        return `Couldn't update your collection: ${message}`;
      };
      for (let i = 0; i < upserts.length; i += 500) {
        const { error } = await api.collection.upsert(upserts.slice(i, i + 500) as unknown as Parameters<typeof api.collection.upsert>[0], located ? CONFLICT : CONFLICT_OLD);
        if (error) return fail(error.message);
      }
      for (const t of deletes) {
        const { error } = await api.collection.removeRow(t, located);
        if (error) return fail(error.message);
      }
      return null;
    },
    [api, userId, located, tradable],
  );

  /**
   * Adds (or with a negative delta removes) copies of one printing in one finish. Adds go to the target's location
   * (Unsorted when it names none); removals with no location take from Unsorted first, then other binders.
   */
  const add = useCallback(
    (target: OwnedTarget, delta: number) =>
      setMany(deltaChanges([...latest.current.values()], { ...target, location_id: target.location_id ?? null }, delta, delta > 0 ? (target.location_id ?? null) : target.location_id)),
    [setMany],
  );

  /** Clears the whole collection (Import → Replace). */
  const clear = useCallback(async () => {
    if (!userId) return "Sign in to track your collection.";
    const { error } = await api.collection.clear(userId);
    if (error) return `Couldn't clear your collection: ${error.message}`;
    setRows(new Map());
    return null;
  }, [api, userId]);

  const list = useMemo(() => [...rows.values()], [rows]);
  const owned = useMemo(() => groupRows(list), [list]);
  const reload = useCallback(() => setVersion((n) => n + 1), []);
  const rowOf = useCallback((target: Pick<OwnedRow, "oracle_id" | "printing_id" | "finish" | "location_id">) => rows.get(rowKey(target)), [rows]);

  return { rows: list, owned, loaded, error, setMany, add, clear, reload, rowOf, located, tradable, tracking: loaded && rows.size > 0 };
}
