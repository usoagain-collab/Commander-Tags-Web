// Similar decks (V3): loads public decks that share this deck's commander. Ranking lives in src/core/deck/similar.ts.
import type { Api } from "@/api";
import type { CompareRow } from "@/core/deck/compare";
import { SIMILAR_SCAN, type SimilarCandidate } from "@/core/deck/similar";

const DECKS_PER_READ = 8; // about 800 card rows, under the API's 1000-row page

/** The public decks led by any of these commanders (this deck left out), with their cards. */
export async function loadSimilarCandidates(api: Api, deckId: string, commanderIds: string[]): Promise<SimilarCandidate[]> {
  if (!commanderIds.length) return [];
  const { data, error } = await api.browse.publicDecksLedBy(commanderIds, deckId, SIMILAR_SCAN);
  if (error) throw new Error(error.message);
  type Row = { id: string; name: string; updated_at: string; precon: unknown };
  const decks = [...new Map(((data ?? []) as Row[]).map((d) => [d.id, d])).values()];

  const rows = new Map<string, CompareRow[]>();
  const reads = [];
  for (let i = 0; i < decks.length; i += DECKS_PER_READ) {
    const ids = decks.slice(i, i + DECKS_PER_READ).map((d) => d.id);
    reads.push(api.browse.cardsOf(ids, ["commander", "companion", "main"]));
  }
  for (const { data: cr, error: ce } of await Promise.all(reads)) {
    if (ce) throw new Error(ce.message);
    for (const r of (cr ?? []) as (CompareRow & { deck_id: string })[]) {
      const list = rows.get(r.deck_id) ?? [];
      list.push({ oracle_id: r.oracle_id, board: r.board, quantity: r.quantity });
      rows.set(r.deck_id, list);
    }
  }
  return decks.map((d) => ({ id: d.id, name: d.name, precon: d.precon != null, updated_at: d.updated_at, rows: rows.get(d.id) ?? [] }));
}
