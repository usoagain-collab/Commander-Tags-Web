"use client";

import { groupByType, type DeckLine } from "@/core/deck/model";
import { isLand } from "@/core/tags/roles";
import { TriangleAlert } from "@/components/icons/triangle-alert";

/**
 * Sticky bar at the bottom: deck size, counts by card type, and today's total price.
 * Counts match the deck's Type groups (Dec 5, 2026 review: "Creature 31" here vs "Creature 30" on the group read as a
 * bug): the commander is its own count, and lands are the Land group plus "+ N MDFC" for modal double-faced cards
 * with a land face, which sit under their front face's type but can be played as lands. Phones show size, lands and
 * price only (one line); the type counts are also in Stats.
 */
export function SummaryBar({ deckLines, size, price, unowned }: { deckLines: DeckLine[]; size: number; price: number; unowned?: number }) {
  const sum = (ls: DeckLine[]) => ls.reduce((n, l) => n + l.quantity, 0);
  const commanders = sum(deckLines.filter((l) => l.board === "commander"));
  const main = deckLines.filter((l) => l.board !== "commander");
  const types = groupByType(main).filter((g) => g.section !== "Land");
  const lands = sum(main.filter((l) => isLand(l.card.type_line)));
  const mdfc = sum(main.filter((l) => l.card.counts_as_land && !isLand(l.card.type_line)));
  return (
    <div
      data-bottom-bar
      className="sticky bottom-0 z-30 -mx-4 mt-8 border-t border-foreground/10 bg-background/95 px-4 py-2 text-sm backdrop-blur sm:-mx-6 sm:px-6"
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className={size === 100 ? "font-semibold text-green-400" : size > 100 ? "font-semibold text-red-400" : "font-semibold"}>
          {size} / 100{size > 100 && <TriangleAlert size={14} aria-label="Over 100" className="ml-1 inline-block align-[-2px]" />}
        </span>
        {commanders > 0 && <span className="hidden opacity-70 sm:inline">Commander {commanders}</span>}
        {types.map((g) => (
          <span key={g.section} className="hidden opacity-70 sm:inline">
            {g.section} {g.count}
          </span>
        ))}
        {lands + mdfc > 0 && (
          <span className="opacity-70" title={mdfc ? `${lands + mdfc} lands: ${mdfc} modal double-faced card(s) listed under their spell side can also be played as lands` : undefined}>
            Land {lands}
            {mdfc > 0 && ` + ${mdfc} MDFC`}
          </span>
        )}
        <span className="ml-auto tabular-nums opacity-70">${price.toFixed(2)}</span>
        {unowned !== undefined && (
          <span className="tabular-nums" title="What the cards you don't own yet would cost (basic lands left out)">
            Still to buy ${unowned.toFixed(2)}
          </span>
        )}
      </div>
    </div>
  );
}
