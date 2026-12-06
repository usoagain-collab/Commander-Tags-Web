// Traders (migration 0073): everyone who turned trading on and listed their page, best matches first: cards on
// your wish list they have for trade, and your for-trade cards on their wish list.
import Link from "next/link";
import { serverApi } from "@/api/server";
import { Avatar } from "@/components/avatar";
import { readTradeProfile, readTraders, traderName } from "@/core/trade/trade";

export const metadata = { title: "Traders · Deck Genome", robots: { index: false } };

export default async function TradersPage() {
  const api = await serverApi();
  const [{ data, error }, { data: prof }] = await Promise.all([api.trades.traders(), api.trades.myProfile()]);
  const traders = readTraders(data);
  const on = !!readTradeProfile(prof);

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <p className="text-sm">
        <Link href="/trades" className="underline">
          Trades
        </Link>
      </p>
      <h1 className="display mt-1 text-3xl">Traders</h1>
      <p className="mt-1 text-sm opacity-80">People with cards for trade. The ones with cards you want come first.</p>
      {error ? (
        <p className="mt-6 text-sm opacity-80">Trading isn&apos;t switched on yet.</p>
      ) : (
        <>
          {!on && (
            <p className="panel mt-4 p-3 text-sm">
              <Link href="/trades#settings" className="underline">
                Turn on trading
              </Link>{" "}
              to list your own page and see who wants your cards.
            </p>
          )}
          {traders.length === 0 ? (
            <p className="mt-6 text-sm opacity-80">Nobody has cards for trade yet. Be the first: mark cards for trade in your collection.</p>
          ) : (
            <ul className="mt-6 space-y-3">
              {traders.map((t) => (
                <li key={t.user_id}>
                  <Link href={`/traders/${t.user_id}`} className="panel flex min-h-16 items-center gap-3 p-3 hover:opacity-90">
                    <Avatar url={t.avatar_url} name={t.name} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{traderName(t.name)}</span>
                      <span className="block text-sm opacity-75">
                        {t.area ? `${t.area} · ` : ""}
                        {t.for_trade} {t.for_trade === 1 ? "card" : "cards"} for trade
                      </span>
                    </span>
                    <span className="text-right text-sm">
                      {t.they_have > 0 && <span className="block text-accent">{t.they_have} you want</span>}
                      {t.they_want > 0 && <span className="block opacity-80">wants {t.they_want} of yours</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  );
}
