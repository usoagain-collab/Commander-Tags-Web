// Server helpers for the trade pages (migration 0073): card details for a set of cards, and your own collection
// summed per card, printing and finish (the cards you can offer).
import "server-only";
import type { Api } from "@/api";
import type { CardSummary } from "@/core/deck/model";
import { cardKey, type TradeCard } from "@/core/trade/trade";
import type { PrintingInfo } from "@/core/deck/collection";

/** The fields a trade screen shows, keyed by oracle id. */
export type TradeCardInfo = Pick<CardSummary, "oracle_id" | "name" | "type_line" | "image_normal" | "price_usd">;

export async function cardInfo(api: Api, oracleIds: string[]): Promise<Record<string, TradeCardInfo>> {
  if (!oracleIds.length) return {};
  const rows = await api.cards.summaries(oracleIds).catch(() => [] as CardSummary[]);
  return Object.fromEntries(rows.map((c) => [c.oracle_id, { oracle_id: c.oracle_id, name: c.name, type_line: c.type_line, image_normal: c.image_normal, price_usd: c.price_usd }]));
}

const PAGE = 1000;
const MAX_ROWS = 20000;

/** Your collection, one entry per card, printing and finish across binders. */
export async function myCards(api: Api): Promise<TradeCard[]> {
  const sums = new Map<string, TradeCard>();
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await api.collection.page("oracle_id, printing_id, finish, quantity, printing_info", from, from + PAGE - 1);
    if (error || !data) break;
    const rows = data as unknown as { oracle_id: string; printing_id: string | null; finish: TradeCard["finish"]; quantity: number; printing_info: PrintingInfo | null }[];
    for (const r of rows) {
      const k = cardKey(r);
      const had = sums.get(k);
      if (had) had.quantity += r.quantity;
      else sums.set(k, { oracle_id: r.oracle_id, printing_id: r.printing_id, finish: r.finish, quantity: r.quantity, printing_info: r.printing_info });
    }
    if (rows.length < PAGE) break;
  }
  return [...sums.values()];
}
