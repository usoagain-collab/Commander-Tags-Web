// Trades (migration 0073): your trades, newest activity first, and your trade settings. Trading is opt-in: turn
// it on to get a trade page; listed pages show on Traders.
import Link from "next/link";
import { serverApi, getCurrentUser } from "@/api/server";
import { Avatar } from "@/components/avatar";
import { readMyTrades, readTradeProfile, statusLine, traderName } from "@/core/trade/trade";
import { TradeSettings } from "./trade-settings";
import { TradeSafety } from "./trade-parts";

export const metadata = { title: "Trades · Deck Genome", robots: { index: false } };

export default async function TradesPage() {
  const [api, user] = await Promise.all([serverApi(), getCurrentUser()]);
  const [{ data, error }, { data: prof }, { data: blocks }] = await Promise.all([api.trades.mine(), api.trades.myProfile(), api.trades.blocks()]);
  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8 text-sm opacity-80">
        <p>Trading isn&apos;t switched on yet.</p>
      </main>
    );
  }
  const trades = readMyTrades(data);
  const profile = readTradeProfile(prof);
  const open = trades.filter((t) => t.status === "open" || t.status === "accepted");
  const closed = trades.filter((t) => t.status !== "open" && t.status !== "accepted");
  const blocked = (Array.isArray(blocks) ? blocks : []) as { user_id: string; name: string | null }[];

  const row = (t: (typeof trades)[number]) => (
    <li key={t.id}>
      <Link href={`/trades/${t.id}`} className="panel flex min-h-16 items-center gap-3 p-3 hover:opacity-90">
        <Avatar url={t.other_avatar} name={t.other_name} size={36} />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">
            {traderName(t.other_name)}
            {t.unread && <span className="ml-2 inline-block h-2 w-2 rounded-full bg-accent align-middle" aria-label="New" />}
          </span>
          <span className="block text-sm opacity-75">
            Give {t.give} · Get {t.get} · {statusLine({ status: t.status, my_turn: t.my_turn, i_received: t.i_received, they_received: false })}
          </span>
        </span>
      </Link>
    </li>
  );

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="display text-3xl">Trades</h1>
      <p className="mt-1 text-sm opacity-80">Swap cards with other players. Agree here, meet up or mail the cards, and your collections update when you both say they arrived.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/traders" className="btn btn-accent inline-flex min-h-11 items-center px-4">
          Find traders
        </Link>
        {profile && user && (
          <Link href={`/traders/${user.id}`} className="btn inline-flex min-h-11 items-center px-4">
            Your trade page
          </Link>
        )}
        <Link href="/collection" className="btn inline-flex min-h-11 items-center px-4">
          Mark cards for trade
        </Link>
      </div>

      <h2 className="mt-8 text-lg font-semibold">Open</h2>
      {open.length === 0 ? <p className="mt-2 text-sm opacity-70">No open trades.</p> : <ul className="mt-3 space-y-3">{open.map(row)}</ul>}
      {closed.length > 0 && (
        <details className="mt-6">
          <summary className="min-h-11 cursor-pointer py-2 text-lg font-semibold">Past trades ({closed.length})</summary>
          <ul className="mt-3 space-y-3">{closed.map(row)}</ul>
        </details>
      )}

      <TradeSettings profile={profile} blocked={blocked} />
      <div className="mt-6">
        <TradeSafety />
      </div>
    </main>
  );
}
