// One person's trade page (migration 0073): their for-trade cards and wants, and the offer builder. With
// ?counter=<trade id> it opens that trade's cards for a counter offer.
import Link from "next/link";
import { notFound } from "next/navigation";
import { serverApi, getCurrentUser } from "@/api/server";
import { readTrade, readTrader, readTradeProfile, offerFromTrade, emptyOffer } from "@/core/trade/trade";
import { cardInfo, myCards } from "@/lib/trade/load";
import { OfferBuilder } from "./offer-builder";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const metadata = { title: "Trade page · Deck Genome", robots: { index: false } };

export default async function TraderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ counter?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const [api, user] = await Promise.all([serverApi(), getCurrentUser()]);
  if (!user) notFound();
  const counterId = sp.counter && UUID.test(sp.counter) ? sp.counter : null;

  const [themRes, meRes, profRes, wishRes, mine, counterRes] = await Promise.all([
    api.trades.trader(id),
    api.trades.trader(user.id),
    api.trades.myProfile(),
    api.wishlist.ids(),
    myCards(api),
    counterId ? api.trades.view(counterId) : Promise.resolve({ data: null, error: null }),
  ]);
  if (themRes.error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8 text-sm opacity-80">
        <p>Trading isn&apos;t switched on yet.</p>
      </main>
    );
  }
  const them = readTrader(themRes.data);
  if (!them) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="display text-2xl">Not trading</h1>
        <p className="mt-2 text-sm opacity-80">This person isn&apos;t trading right now.</p>
        <Link href="/traders" className="btn mt-4 inline-flex min-h-11 items-center px-4">
          See other traders
        </Link>
      </main>
    );
  }
  const counter = readTrade(counterRes.data);
  const useCounter = counter && counter.status === "open" && counter.my_turn && counter.other.user_id === id ? counter : null;
  const meTrader = readTrader(meRes.data);
  const myForTrade = meTrader?.cards ?? [];
  const ids = [...new Set([...them.cards, ...mine, ...(useCounter?.items ?? [])].map((c) => c.oracle_id))];
  const info = await cardInfo(api, ids);
  const myWants = ((wishRes.data ?? []) as { oracle_id: string }[]).map((w) => w.oracle_id);

  return (
    <OfferBuilder
      them={them}
      mine={mine}
      myForTrade={myForTrade}
      myWants={myWants}
      info={info}
      tradingOn={!!readTradeProfile(profRes.data)}
      counterOf={useCounter?.id ?? null}
      start={useCounter ? offerFromTrade(useCounter.items) : emptyOffer()}
    />
  );
}
