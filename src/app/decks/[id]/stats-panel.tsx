"use client";

import { useCallback, useMemo, useState } from "react";

// Deck stats (step 3i), on the same full-screen glass as Bracket: every number and bar is a button that lists its
// cards beside the charts (a sheet from the bottom on narrow screens). Plain CSS bars, no chart library.
import type { DeckLine } from "@/core/deck/model";
import type { PriceSource } from "@/core/deck/store-prices";
import { PriceHistory } from "./price-history";
import { colorBalance } from "@/core/deck/stats";
import { useDeckTokens } from "@/lib/deck/tokens";
import { GlassOverlay } from "./glass-overlay";
import { landAdvice, rampRisk, tappedLands } from "@/core/deck/mana-checkup";
import { deckHealth } from "@/core/deck/health";
import { useLandText } from "@/lib/deck/use-land-text";
import { DeckHealth, ManaCheckup, CommanderOnCurve, OpeningHands } from "./stats-checks";
import { type Selection, type Select, type Shared } from "./stats-shared";
import { Overview, Curve, Roles, Colors, Types, CreatureTypes, Prices, Tokens } from "./stats-sections";

export function StatsPanel({
  lines,
  identity,
  roles,
  roleCounts,
  roleKeysOf,
  paused,
  onOpenCard,
  onClose,
  history,
  onSetLandTarget,
}: {
  /** Sets this deck's Lands target (the mana base checkup's button); absent on decks you can't edit. */
  onSetLandTarget?: (n: number) => void;
  /** The deck's price line (v2): needs the deck, your price source and today's total. */
  history?: { deckId: string; source: PriceSource; total: number };
  lines: DeckLine[];
  identity: Set<string> | null;
  roles: { key: string; name: string; target: number }[];
  roleCounts: Record<string, number>;
  roleKeysOf: (l: DeckLine) => string[];
  /** A card is open on top, so Esc belongs to it. */
  paused: boolean;
  onOpenCard: (l: DeckLine) => void;
  onClose: () => void;
}) {
  const tokens = useDeckTokens(lines.map((l) => l.card.oracle_id));
  const nameOf = (id: string) => lines.find((l) => l.card.oracle_id === id)?.card.name ?? "a card";
  const [selection, setSelection] = useState<Selection | null>(null);
  const clear = useCallback(() => setSelection(null), []);
  // Clicking the selected bar again closes its list.
  const onSelect: Select = (s) => setSelection((cur) => (cur?.key === s.key && !s.another ? null : s));
  const shared: Shared = { lines, selected: selection?.key ?? null, onSelect };
  const landIds = useMemo(() => lines.filter((l) => l.card.counts_as_land).map((l) => l.card.oracle_id), [lines]);
  const landText = useLandText(landIds);
  const isRamp = useCallback((l: DeckLine) => roleKeysOf(l).includes("ramp"), [roleKeysOf]);
  const isHelper = useCallback((l: DeckLine) => roleKeysOf(l).some((k) => k === "ramp" || k === "draw"), [roleKeysOf]);
  const checks = useMemo(() => {
    const advice = landAdvice(lines, isHelper);
    const tapped = landText ? tappedLands(lines, (id) => landText.get(id)) : null;
    const risk = rampRisk(lines, isRamp);
    const health = deckHealth({
      roles: roles.filter((r) => r.key !== "lands").map((r) => ({ name: r.name, target: r.target, count: roleCounts[r.key] ?? 0 })),
      lands: advice.lands,
      recommendedLands: advice.recommended,
      average: advice.average,
      colors: colorBalance(lines, identity).rows,
      tapped: tapped ? tapped.always.reduce((n, l) => n + l.quantity, 0) : null,
    });
    return { advice, tapped, risk, health };
  }, [lines, isHelper, landText, isRamp, roles, roleCounts, identity]);
  const landTarget = roles.find((r) => r.key === "lands")?.target;

  return (
    <GlassOverlay label="Stats" paused={paused} onClose={onClose} onEscape={selection ? clear : undefined}>
      <div className="mx-auto max-w-7xl text-sm">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h2 className="display text-3xl">Stats</h2>
            <p className="mt-1 text-base opacity-80">Click any number or bar to see its cards.</p>
          </div>
          <button type="button" autoFocus onClick={onClose} className="btn shrink-0">
            Close
          </button>
        </div>

        {lines.length === 0 ? (
          <p className="opacity-70">Add some cards to see stats.</p>
        ) : (
          <div className={`items-start gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] ${selection ? "pb-[58vh] lg:pb-0" : ""}`}>
            <div className="min-w-0 space-y-6">
              <Overview {...shared} />
              <div className="grid gap-4 md:grid-cols-2">
                <DeckHealth {...shared} health={checks.health} />
                <ManaCheckup {...shared} checks={checks} isRamp={isRamp} isHelper={isHelper} landTarget={landTarget} onSetLandTarget={onSetLandTarget} />
                <Curve {...shared} />
                <OpeningHands {...shared} isRamp={isRamp} />
                <CommanderOnCurve {...shared} isRamp={isRamp} />
                <Roles {...shared} roles={roles} counts={roleCounts} roleKeysOf={roleKeysOf} />
                <Colors {...shared} identity={identity} />
                <Types {...shared} />
                <CreatureTypes {...shared} />
                <Prices {...shared} />
                {history && <PriceHistory deckId={history.deckId} source={history.source} total={history.total} />}
              </div>
              <Tokens {...shared} tokens={tokens} nameOf={nameOf} />
            </div>
            <CardList selection={selection} lines={lines} onOpenCard={onOpenCard} onClear={clear} />
          </div>
        )}
      </div>
    </GlassOverlay>
  );
}

/** The cards behind the current selection. Sticks beside the charts; on narrow screens, a sheet from the bottom. */
function CardList({
  selection,
  lines,
  onOpenCard,
  onClear,
}: {
  selection: Selection | null;
  lines: DeckLine[];
  onOpenCard: (l: DeckLine) => void;
  onClear: () => void;
}) {
  const place = "lg:sticky lg:top-0 lg:mt-0 lg:max-h-[calc(100vh-4rem)] lg:overflow-y-auto";
  if (!selection) {
    return <aside className={`panel hidden p-4 opacity-70 lg:block ${place}`}>Pick a bar and its cards show up here. Click a card to open it.</aside>;
  }
  const items = selection.list(lines);
  const copies = items.reduce((n, i) => n + (i.copies ?? i.line.quantity), 0);
  return (
    <aside
      aria-label={selection.title}
      className={`fixed inset-x-0 bottom-0 z-10 max-h-[55vh] overflow-y-auto rounded-t-2xl border-t border-foreground/20 bg-background p-4 shadow-2xl lg:static lg:rounded-xl lg:border lg:shadow-none ${place}`}
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="display text-xl">
            {selection.title} <span className="tabular-nums opacity-70">({copies})</span>
          </h3>
          {selection.note && <p className="mt-0.5 opacity-75">{selection.note}</p>}
        </div>
        <button type="button" onClick={onClear} className="btn shrink-0">
          Clear
        </button>
      </div>
      {selection.another && (
        <button type="button" onClick={selection.another} className="btn mb-3 w-full">
          Show another hand
        </button>
      )}
      {items.length === 0 ? (
        <p className="opacity-70">No cards here.</p>
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-2">
          {items.map((i, n) => {
            const count = i.copies ?? i.line.quantity;
            return (
              <li key={`${i.line.card.oracle_id}-${n}`}>
                <button type="button" onClick={() => onOpenCard(i.line)} title={`Open ${i.line.card.name}`} className="card-lift relative block w-full rounded-[5%/3.6%]">
                  {i.line.card.image_normal ? (
                    <img src={i.line.card.image_normal} alt={i.line.card.name} loading="lazy" width={244} height={340} className="w-full rounded-[5%/3.6%]" />
                  ) : (
                    <span className="flex aspect-[63/88] items-center justify-center rounded-lg border border-foreground/20 p-2 text-center text-xs">{i.line.card.name}</span>
                  )}
                  {count > 1 && <span className="absolute right-1 top-1 rounded bg-black/80 px-1.5 text-xs font-semibold text-white">×{count}</span>}
                </button>
                {i.detail && <p className="mt-0.5 text-center text-xs tabular-nums opacity-80">{i.detail}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
