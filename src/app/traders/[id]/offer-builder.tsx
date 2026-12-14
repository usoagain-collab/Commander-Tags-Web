"use client";

// The offer builder on someone's trade page (migration 0073). Tap one of their cards to ask for a copy, tap one
// of yours to give a copy; the offer below shows both sides with prices. Cards on your wish list come first on
// their side, cards on their wish list first on yours.
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/avatar";
import type { TradeCardInfo } from "@/lib/trade/load";
import {
  cardKey,
  cardsValue,
  offerError,
  offerItems,
  setLine,
  traderName,
  TRADE_MESSAGE_MAX,
  type Offer,
  type TradeCard,
  type Trader,
} from "@/core/trade/trade";
import { sendOffer } from "@/app/trades/actions";
import { CardTile, money, SideList, TradeSafety } from "@/app/trades/trade-parts";
import { TraderActions } from "./trader-actions";

type MineFilter = "trade" | "wanted" | "all";
const SHOW = 60;

export function OfferBuilder({
  them,
  mine,
  myForTrade,
  myWants,
  info,
  tradingOn,
  counterOf,
  start,
}: {
  them: Trader;
  mine: TradeCard[];
  myForTrade: TradeCard[];
  myWants: string[];
  info: Record<string, TradeCardInfo>;
  tradingOn: boolean;
  counterOf: string | null;
  start: Offer;
}) {
  const router = useRouter();
  const [offer, setOffer] = useState<Offer>(start);
  const [q, setQ] = useState("");
  const [mineFilter, setMineFilter] = useState<MineFilter>(myForTrade.length ? "trade" : "all");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState({ theirs: SHOW, mine: SHOW });
  const [pending, start2] = useTransition();

  const priceOf = (id: string) => info[id]?.price_usd ?? null;
  const name = traderName(them.name);
  const wantSet = useMemo(() => new Set(myWants), [myWants]);
  const theirWantSet = useMemo(() => new Set(them.wants.map((w) => w.oracle_id)), [them.wants]);
  const forTradeKeys = useMemo(() => new Set(myForTrade.map(cardKey)), [myForTrade]);
  const matches = (c: TradeCard) => !q.trim() || (info[c.oracle_id]?.name ?? "").toLowerCase().includes(q.trim().toLowerCase());
  const byName = (a: TradeCard, b: TradeCard) => (info[a.oracle_id]?.name ?? "").localeCompare(info[b.oracle_id]?.name ?? "");

  const theirs = useMemo(
    () => them.cards.filter(matches).sort((a, b) => Number(wantSet.has(b.oracle_id)) - Number(wantSet.has(a.oracle_id)) || byName(a, b)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [them.cards, q, wantSet, info],
  );
  const myList = useMemo(() => {
    const list = mine.filter(
      (c) => matches(c) && (mineFilter === "all" || (mineFilter === "trade" ? forTradeKeys.has(cardKey(c)) : theirWantSet.has(c.oracle_id))),
    );
    return list.sort((a, b) => Number(theirWantSet.has(b.oracle_id)) - Number(theirWantSet.has(a.oracle_id)) || byName(a, b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, q, mineFilter, forTradeKeys, theirWantSet, info]);

  const theirMax = (c: TradeCard) => them.cards.find((x) => cardKey(x) === cardKey(c))?.quantity ?? 0;
  const myMax = (c: TradeCard) => mine.find((x) => cardKey(x) === cardKey(c))?.quantity ?? 0;
  const pickedIn = (side: keyof Offer, c: TradeCard) => offer[side].find((x) => cardKey(x) === cardKey(c))?.quantity ?? 0;
  const bump = (side: keyof Offer, c: TradeCard, max: number) => {
    const now = pickedIn(side, c);
    setOffer((o) => setLine(o, side, c, now >= max ? 0 : now + 1, max));
  };

  const give = cardsValue(offer.give, priceOf);
  const get = cardsValue(offer.get, priceOf);
  const problem = offerError(offer);

  function send() {
    if (problem) return setError(problem);
    setError(null);
    start2(async () => {
      const r = await sendOffer(them.user_id, offerItems(offer), message, counterOf);
      if (!r.ok) setError(r.error);
      else router.push(`/trades/${r.id}`);
    });
  }

  if (them.me) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <h1 className="display text-3xl">Your trade page</h1>
        <p className="mt-1 text-sm opacity-80">
          This is what other traders see: {them.cards.length} {them.cards.length === 1 ? "card" : "cards"} for trade
          {them.wants.length ? ` and ${them.wants.length} wanted cards from your wish list` : ""}.
        </p>
        <p className="mt-2 text-sm">
          <Link href="/trades#settings" className="underline">
            Trade settings
          </Link>{" "}
          ·{" "}
          <Link href="/collection" className="underline">
            Mark cards for trade in your collection
          </Link>
        </p>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {them.cards.slice(0, 120).map((c) => (
            <CardTile key={cardKey(c)} card={c} info={info[c.oracle_id]} picked={0} onPick={() => {}} disabled />
          ))}
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 pb-28 sm:px-6">
      <header className="flex flex-wrap items-center gap-3">
        <Avatar url={them.avatar_url} name={them.name} size={48} />
        <div className="min-w-0 flex-1">
          <h1 className="display text-2xl">{counterOf ? `Counter offer to ${name}` : `Trade with ${name}`}</h1>
          <p className="text-sm opacity-80">
            {them.area ? `${them.area} · ` : ""}
            {them.cards.length} for trade
          </p>
        </div>
        <TraderActions userId={them.user_id} name={name} blocked={them.blocked_by_me} />
      </header>
      {them.note && <p className="panel mt-3 whitespace-pre-line p-3 text-sm">{them.note}</p>}
      {!tradingOn && (
        <p className="mt-3 rounded-md border border-amber-500/40 p-3 text-sm text-amber-700 dark:text-amber-300">
          Turn on trading on <Link href="/trades#settings" className="underline">your Trades page</Link> before you send an offer, so {name} can see
          your cards too.
        </p>
      )}

      <label className="mt-5 flex max-w-md flex-col text-sm">
        <span className="opacity-80">Find a card</span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Card name"
          className="mt-1 min-h-11 rounded-md border border-foreground/20 bg-background px-3"
        />
      </label>

      <section className="mt-6">
        <h2 className="text-lg font-semibold">{name}&apos;s cards for trade</h2>
        <p className="text-sm opacity-75">Tap a card to ask for a copy. Tap again for more; past what they have, it comes back out.</p>
        {theirs.length === 0 ? (
          <p className="mt-3 text-sm opacity-70">{q ? "No cards match." : "Nothing for trade right now."}</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {theirs.slice(0, more.theirs).map((c) => (
              <CardTile
                key={cardKey(c)}
                card={c}
                info={info[c.oracle_id]}
                picked={pickedIn("get", c)}
                note={wantSet.has(c.oracle_id) ? "On your wish list" : undefined}
                onPick={() => bump("get", c, c.quantity)}
              />
            ))}
          </div>
        )}
        {theirs.length > more.theirs && (
          <button type="button" className="btn mt-3 min-h-11 px-4" onClick={() => setMore((m) => ({ ...m, theirs: m.theirs + SHOW * 2 }))}>
            Show more ({theirs.length - more.theirs})
          </button>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Your cards</h2>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Which of your cards">
          {(
            [
              ["trade", `For trade (${myForTrade.length})`],
              ["wanted", "They want"],
              ["all", "Whole collection"],
            ] as [MineFilter, string][]
          ).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={mineFilter === k} className={`btn min-h-10 px-3 ${mineFilter === k ? "btn-accent" : ""}`} onClick={() => setMineFilter(k)}>
              {label}
            </button>
          ))}
        </div>
        {myList.length === 0 ? (
          <p className="mt-3 text-sm opacity-70">
            {mineFilter === "wanted" ? (them.wants.length ? "You don't have any card on their wish list." : "They don't share a wish list.") : "No cards here."}
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {myList.slice(0, more.mine).map((c) => (
              <CardTile
                key={cardKey(c)}
                card={c}
                info={info[c.oracle_id]}
                picked={pickedIn("give", c)}
                note={theirWantSet.has(c.oracle_id) ? "They want this" : undefined}
                onPick={() => bump("give", c, c.quantity)}
              />
            ))}
          </div>
        )}
        {myList.length > more.mine && (
          <button type="button" className="btn mt-3 min-h-11 px-4" onClick={() => setMore((m) => ({ ...m, mine: m.mine + SHOW * 2 }))}>
            Show more ({myList.length - more.mine})
          </button>
        )}
      </section>

      <section id="offer" className="mt-8 grid gap-3 md:grid-cols-2">
        <SideList
          title="You give"
          cards={offer.give}
          info={info}
          priceOf={priceOf}
          onChange={(c, n) => setOffer((o) => setLine(o, "give", c, n, myMax(c)))}
          max={myMax}
          empty="Tap your cards above to add them."
        />
        <SideList
          title="You get"
          cards={offer.get}
          info={info}
          priceOf={priceOf}
          onChange={(c, n) => setOffer((o) => setLine(o, "get", c, n, theirMax(c)))}
          max={theirMax}
          empty={`Tap ${name}'s cards above to ask for them.`}
        />
      </section>
      <div className="panel mt-3 space-y-3 p-3">
        <label className="flex flex-col text-sm">
          <span className="opacity-80">Message (optional)</span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={TRADE_MESSAGE_MAX}
            rows={3}
            placeholder="Where and when to meet, or how you'll mail it"
            className="mt-1 rounded-md border border-foreground/20 bg-background p-2"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-400">
            {error}
          </p>
        )}
        <TradeSafety />
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 sm:px-6">
          <a href="#offer" className="min-h-11 flex-1 py-2 text-sm">
            Give {offer.give.reduce((s, c) => s + c.quantity, 0)} ({money(give)}) · Get {offer.get.reduce((s, c) => s + c.quantity, 0)} ({money(get)})
            {get - give !== 0 && (
              <span className="opacity-70">
                {" "}
                · {get > give ? "you get" : "you give"} {money(Math.abs(get - give))} more
              </span>
            )}
          </a>
          <button type="button" className="btn btn-accent min-h-11 px-5" disabled={pending || !!problem || !tradingOn} onClick={send}>
            {pending ? "Sending…" : counterOf ? "Send counter offer" : "Send offer"}
          </button>
        </div>
      </div>
    </main>
  );
}
