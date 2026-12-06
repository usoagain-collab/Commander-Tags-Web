"use client";

// One trade (migration 0073). Your turn on an open offer: Accept, Counter (opens the offer builder with these
// cards) or Decline. Once accepted: swap the cards, then each taps Received; when both have, the cards move
// between your collections. Either person can cancel until then, and message at any time.
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/avatar";
import type { TradeCardInfo } from "@/lib/trade/load";
import { cardsValue, eventLine, statusLine, traderName, TRADE_MESSAGE_MAX, type Trade, type TradeAction } from "@/core/trade/trade";
import { answerTrade } from "../actions";
import { money, SideList, TradeSafety } from "../trade-parts";
import { TraderActions } from "@/app/traders/[id]/trader-actions";

export function TradeView({ trade, info }: { trade: Trade; info: Record<string, TradeCardInfo> }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const name = traderName(trade.other.name);
  const priceOf = (id: string) => info[id]?.price_usd ?? null;
  const give = trade.items.filter((i) => i.from_me);
  const get = trade.items.filter((i) => !i.from_me);
  const diff = cardsValue(get, priceOf) - cardsValue(give, priceOf);
  const live = trade.status === "open" || trade.status === "accepted";

  const act = (action: TradeAction, confirmText?: string) =>
    start(async () => {
      if (confirmText && !window.confirm(confirmText)) return;
      setError(null);
      const r = await answerTrade(trade.id, action, action === "message" ? message : "");
      if (!r.ok) return setError(r.error);
      if (action === "message") setMessage("");
      router.refresh();
    });

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <p className="text-sm">
        <Link href="/trades" className="underline">
          Trades
        </Link>
      </p>
      <header className="mt-2 flex flex-wrap items-center gap-3">
        <Avatar url={trade.other.avatar_url} name={trade.other.name} size={48} />
        <div className="min-w-0 flex-1">
          <h1 className="display text-2xl">Trade with {name}</h1>
          <p className="text-sm opacity-80">
            {trade.other.area ? `${trade.other.area} · ` : ""}
            {trade.other.trading ? (
              <Link href={`/traders/${trade.other.user_id}`} className="underline">
                Trade page
              </Link>
            ) : (
              "Not trading now"
            )}
          </p>
        </div>
        <TraderActions userId={trade.other.user_id} name={name} blocked={false} tradeId={trade.id} />
      </header>

      <p className={`panel mt-4 p-3 font-medium ${trade.status === "open" && trade.my_turn ? "text-accent" : ""}`} role="status">
        {statusLine(trade)}
      </p>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <SideList title="You give" cards={give} info={info} priceOf={priceOf} empty="Nothing from you." />
        <SideList title={`You get from ${name}`} cards={get} info={info} priceOf={priceOf} empty={`Nothing from ${name}.`} />
      </div>
      {diff !== 0 && (
        <p className="mt-2 text-sm opacity-80">
          By today&apos;s prices you {diff > 0 ? "get" : "give"} {money(Math.abs(diff))} more.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-400">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {trade.status === "open" && trade.my_turn && (
          <>
            <button type="button" className="btn btn-accent min-h-11 px-4" disabled={pending} onClick={() => act("accept")}>
              Accept
            </button>
            <Link href={`/traders/${trade.other.user_id}?counter=${trade.id}`} className="btn inline-flex min-h-11 items-center px-4">
              Counter
            </Link>
            <button type="button" className="btn min-h-11 px-4" disabled={pending} onClick={() => act("decline", `Decline ${name}'s offer?`)}>
              Decline
            </button>
          </>
        )}
        {trade.status === "accepted" && !trade.i_received && (
          <button type="button" className="btn btn-accent min-h-11 px-4" disabled={pending} onClick={() => act("received", `Did ${name}'s cards arrive? Once you both say so, the cards move between your collections.`)}>
            Received
          </button>
        )}
        {live && (
          <button type="button" className="btn min-h-11 px-4" disabled={pending} onClick={() => act("cancel", "Cancel this trade?")}>
            {trade.status === "open" && !trade.my_turn && trade.proposed_by_me ? "Withdraw offer" : "Cancel trade"}
          </button>
        )}
      </div>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Trade log</h2>
        <ol className="mt-3 space-y-2">
          {trade.events.map((e, i) => (
            <li key={i} className={`panel p-3 text-sm ${e.mine ? "ml-6" : e.system ? "" : "mr-6"}`}>
              <span className="flex justify-between gap-2">
                <b>{e.kind === "message" ? (e.mine ? "You" : name) : eventLine(e).replace(/^They/, name)}</b>
                <time className="opacity-60" dateTime={e.at}>
                  {e.at ? new Date(e.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : ""}
                </time>
              </span>
              {e.body && <p className="mt-1 whitespace-pre-line">{e.body}</p>}
            </li>
          ))}
        </ol>
        <div className="mt-3 flex flex-col gap-2">
          <label className="flex flex-col text-sm">
            <span className="opacity-80">Message {name}</span>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={TRADE_MESSAGE_MAX} rows={3} className="mt-1 rounded-md border border-foreground/20 bg-background p-2" />
          </label>
          <button type="button" className="btn min-h-11 self-start px-4" disabled={pending || !message.trim()} onClick={() => act("message")}>
            Send message
          </button>
        </div>
      </section>
      <div className="mt-6">
        <TradeSafety />
      </div>
    </main>
  );
}
