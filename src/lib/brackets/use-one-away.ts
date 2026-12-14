"use client";

// Loads the combos for "Combos one card away" (V3) and "Combos two cards away" (Dec 6, 2026). The combos tables are
// readable by anyone (migrations 0015 and 0074), so the browser asks for combos touching the deck's cards, then
// loads the missing cards' details to check colors. Until migration 0074 runs, the three-card ask fails quietly and
// only two-card combos show.
import { useEffect, useMemo, useState } from "react";
import { browserApi } from "@/api/browser";
import type { CardSummary } from "@/core/deck/model";
import type { ComboRow } from "@/core/brackets/evaluate";
import { combosOneAway, combosTwoAway, fromPair, fromTrio, missingCards, type OneAway, type TrioRow, type TwoAway } from "@/core/brackets/one-away";

type NearState = { groups: OneAway[]; twoAway: TwoAway[]; cards: Map<string, CardSummary>; error: string | null; loading: boolean };

export function useCombosOneAway(ids: string[], identity: Set<string> | null, enabled: boolean) {
  const api = browserApi();
  const key = useMemo(() => [...new Set(ids)].sort().join(","), [ids]);
  const colors = identity ? [...identity].sort().join("") : null;
  const [state, setState] = useState<NearState>({ groups: [], twoAway: [], cards: new Map(), error: null, loading: false });

  useEffect(() => {
    if (!enabled || !key) return;
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    const timer = setTimeout(async () => {
      try {
        const deck = key.split(",");
        // Ids go in the address, so ask in batches of 100 (fetch-summaries.ts), once per side of the pair.
        const batches: string[][] = [];
        for (let i = 0; i < deck.length; i += 100) batches.push(deck.slice(i, i + 100));
        const asks = batches.flatMap((b) => (["card_a", "card_b"] as const).map((side) => api.combos.touching(side, b)));
        const [results, trioResult] = await Promise.all([Promise.all(asks), api.combos.triosTouching(deck)]);
        const failed = results.find((r) => r.error);
        if (failed?.error) throw new Error(failed.error.message);
        const pairs = results.flatMap((r) => ((r.data ?? []) as ComboRow[]).map(fromPair));
        const inDeck = new Set(deck);
        const allTrios = trioResult.error ? [] : ((trioResult.data ?? []) as unknown as TrioRow[]).map(fromTrio);
        // Every trio one card away, but only the most played 150 two cards away: each needs two cards looked up.
        const held = (t: { pieces: string[] }) => t.pieces.filter((p) => inDeck.has(p)).length;
        const trios = [...allTrios.filter((t) => held(t) >= 2), ...allTrios.filter((t) => held(t) === 1).slice(0, 150)];
        const rows = [...pairs, ...trios];
        const cards = new Map((await api.cards.summaries(missingCards(rows, inDeck))).map((c) => [c.oracle_id, c]));
        const allowed = (id: string) => {
          const c = cards.get(id);
          if (!c || !c.commander_legal) return false;
          return colors === null || c.color_identity.every((x) => colors.includes(x));
        };
        if (live) setState({ groups: combosOneAway(rows, inDeck, allowed), twoAway: combosTwoAway(trios, inDeck, allowed), cards, error: null, loading: false });
      } catch (e) {
        if (live) setState((s) => ({ ...s, loading: false, error: `Couldn't look for near combos: ${e instanceof Error ? e.message : String(e)}` }));
      }
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, colors, enabled, api]);

  return state;
}
