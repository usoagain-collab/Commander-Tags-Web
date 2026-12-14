"use client";

// Pieces the trade screens share (migration 0073): a card tile where the whole card is the tap target (David: no
// small buttons on top of card images), and one side of a trade as a list with copies and value.
import type { TradeCardInfo } from "@/lib/trade/load";
import { printingImage } from "@/core/deck/printing";
import { cardKey, cardsValue, type TradeCard } from "@/core/trade/trade";

export const money = (v: number) => `$${v.toFixed(2)}`;

const FINISH: Record<TradeCard["finish"], string> = { nonfoil: "", foil: "Foil", etched: "Etched" };

export function printingLabel(c: TradeCard) {
  const info = c.printing_info;
  const set = info?.set ? `${info.set.toUpperCase()}${info.number ? ` #${info.number}` : ""}` : "Any printing";
  return [set, FINISH[c.finish]].filter(Boolean).join(" · ");
}

function imageOf(c: TradeCard, info: TradeCardInfo | undefined) {
  return c.printing_id ? printingImage(c.printing_id, "normal", "front", c.printing_info?.image_v) : (info?.image_normal ?? null);
}

/** A card you can tap to add one copy. `picked` shows how many are in the offer; `note` sits under the name. */
export function CardTile({
  card,
  info,
  picked,
  note,
  onPick,
  disabled,
}: {
  card: TradeCard;
  info: TradeCardInfo | undefined;
  picked: number;
  note?: string;
  onPick: () => void;
  disabled?: boolean;
}) {
  const img = imageOf(card, info);
  const name = info?.name ?? "Card";
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled}
      aria-label={`Add ${name} (${printingLabel(card)}), ${card.quantity} available${picked ? `, ${picked} in the offer` : ""}`}
      className={`group relative flex flex-col overflow-hidden rounded-lg border text-left transition disabled:opacity-50 ${
        picked ? "border-accent ring-2 ring-accent/50" : "border-line hover:border-foreground/40"
      }`}
    >
      {img ? (
        <img src={img} alt="" loading="lazy" className="aspect-[488/680] w-full bg-panel-raised object-cover" />
      ) : (
        <span className="flex aspect-[488/680] w-full items-center justify-center bg-panel-raised p-2 text-center text-sm">{name}</span>
      )}
      <span className="flex items-start justify-between gap-1 px-2 py-1.5 text-xs">
        <span className="min-w-0">
          <span className="block truncate font-medium">{name}</span>
          <span className="block truncate opacity-70">{printingLabel(card)}</span>
          {note && <span className="block truncate text-accent">{note}</span>}
        </span>
        <span className="shrink-0 opacity-80">
          {picked ? <b className="text-accent">{picked}</b> : null}
          {picked ? "/" : "×"}
          {card.quantity}
        </span>
      </span>
    </button>
  );
}

/** One side of a trade: name, printing, copies and value. With `onChange`, each line gets − and +. */
export function SideList({
  title,
  cards,
  info,
  priceOf,
  onChange,
  max,
  empty,
}: {
  title: string;
  cards: TradeCard[];
  info: Record<string, TradeCardInfo>;
  priceOf: (oracleId: string) => number | null;
  onChange?: (card: TradeCard, quantity: number) => void;
  max?: (card: TradeCard) => number;
  empty: string;
}) {
  const total = cardsValue(cards, priceOf);
  const copies = cards.reduce((s, c) => s + c.quantity, 0);
  return (
    <section className="panel p-3">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        <span className="text-sm opacity-80">
          {copies} {copies === 1 ? "card" : "cards"} · {money(total)}
        </span>
      </header>
      {cards.length === 0 ? (
        <p className="mt-2 text-sm opacity-70">{empty}</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {cards.map((c) => {
            const name = info[c.oracle_id]?.name ?? "Card";
            const unit = cardsValue([{ ...c, quantity: 1 }], priceOf);
            return (
              <li key={cardKey(c)} className="flex items-center gap-2 py-1.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{name}</span>
                  <span className="block truncate text-xs opacity-70">
                    {printingLabel(c)} · {money(unit)} each
                  </span>
                </span>
                {onChange ? (
                  <span className="flex items-center gap-1">
                    <button type="button" className="btn min-h-10 min-w-10 px-2" aria-label={`One less ${name}`} onClick={() => onChange(c, c.quantity - 1)}>
                      −
                    </button>
                    <span className="w-6 text-center tabular-nums">{c.quantity}</span>
                    <button
                      type="button"
                      className="btn min-h-10 min-w-10 px-2"
                      aria-label={`One more ${name}`}
                      disabled={max ? c.quantity >= max(c) : false}
                      onClick={() => onChange(c, c.quantity + 1)}
                    >
                      +
                    </button>
                  </span>
                ) : (
                  <span className="tabular-nums">×{c.quantity}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The safety line every trade screen carries. */
export function TradeSafety() {
  return (
    <p className="text-xs opacity-70">
      Deck Genome never handles money or shipping. Meet somewhere public or mail with tracking, and only trade with people you trust.
    </p>
  );
}
