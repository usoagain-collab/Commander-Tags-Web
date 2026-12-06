import { unstable_cache } from "next/cache";
import { anonApi } from "@/api/anon";
import { toMover, type Mover, type MoverDays, type MoverDirection, type MoverLists, type MoverRow } from "@/core/prices/movers";
import { MarketView } from "./market-view";

export const metadata = {
  title: "Market movers · Deck Genome",
  description: "The Magic cards whose prices rose or fell the most this week and this month.",
};

// Enough of each list that the filters (price floor, new printings) still leave a full page.
const PER_LIST = 200;
// The database floor: under a dollar, a 10 cent change reads as +100%.
const MIN_WAS = 1;

const LISTS: [MoverDirection, MoverDays][] = [
  ["up", 7],
  ["down", 7],
  ["up", 30],
  ["down", 30],
];

// Prices change once a night, so the four lists are read signed out and kept for an hour across visitors.
const loadMovers = unstable_cache(
  async (): Promise<MoverLists> => {
    const api = anonApi();
    const results = await Promise.all(LISTS.map(([dir, days]) => api.cards.movers(days, dir, MIN_WAS, PER_LIST)));
    const failed = results.find((r) => r.error);
    if (failed?.error) throw failed.error;
    const lists = {} as MoverLists;
    LISTS.forEach(([dir, days], i) => {
      const rows = (results[i].data ?? []) as unknown as MoverRow[];
      lists[`${dir}${days}`] = rows.map((r) => toMover(r, days)).filter((m): m is Mover => !!m && (dir === "up" ? m.share > 0 : m.share < 0));
    });
    return lists;
  },
  ["market-movers"],
  { revalidate: 3600, tags: ["prices"] },
);

// Built once and rebuilt at most hourly, served from Vercel's edge like Precons.
export const revalidate = 3600;

export default async function MarketPage() {
  try {
    return <MarketView lists={await loadMovers()} failed={false} />;
  } catch (e) {
    console.error("market movers failed", e);
    // A rebuild that fails keeps serving the last good page; only the very first build shows Try again.
    if (process.env.NEXT_PHASE !== "phase-production-build") throw e;
    return <MarketView lists={{ up7: [], down7: [], up30: [], down30: [] }} failed />;
  }
}
