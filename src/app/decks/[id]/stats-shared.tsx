"use client";

// Stats screen: shared pieces (selection, section frame, bar rows) used by every section (split from stats-panel.tsx, refactor M5a).
import type { DeckLine } from "@/core/deck/model";
import { type Color } from "@/core/deck/stats";

export const COLOR_BAR: Record<Color, string> = {
  W: "bg-amber-200 dark:bg-amber-100",
  U: "bg-blue-500",
  B: "bg-neutral-700 dark:bg-neutral-400",
  R: "bg-red-500",
  G: "bg-green-600",
};

export const COLOR_BAR_LIGHT: Record<Color, string> = {
  W: "bg-amber-200/50 dark:bg-amber-100/40",
  U: "bg-blue-500/40",
  B: "bg-neutral-700/40 dark:bg-neutral-400/40",
  R: "bg-red-500/40",
  G: "bg-green-600/40",
};

export const usd = (n: number) => `$${n.toFixed(2)}`;

export const byName = (a: DeckLine, b: DeckLine) => a.card.name.localeCompare(b.card.name);

export const byPrice = (a: DeckLine, b: DeckLine) => Number(b.card.price_usd ?? 0) - Number(a.card.price_usd ?? 0);

export const priceOf = (l: DeckLine) => (l.card.price_usd == null ? undefined : usd(Number(l.card.price_usd)));

export const pct = (x: number) => `${Math.round(x * 100)}%`;

export type Listed = { line: DeckLine; detail?: string; copies?: number };

/** What the user clicked. `list` runs against the current cards, so a card removed in the sheet leaves the list. */
export type Selection = {
  key: string;
  title: string;
  note?: string;
  list: (all: DeckLine[]) => Listed[];
  another?: () => void;
};

/** A selection that is simply every card matching a test. */
export const matching = (
  key: string,
  title: string,
  test: (l: DeckLine) => boolean,
  opts: { note?: string; sort?: (a: DeckLine, b: DeckLine) => number; detail?: (l: DeckLine) => string | undefined } = {},
): Selection => ({
  key,
  title,
  note: opts.note,
  list: (all) =>
    all
      .filter(test)
      .sort(opts.sort ?? byName)
      .map((line) => ({ line, detail: opts.detail?.(line) })),
});

export type Select = (s: Selection) => void;

export type Shared = { lines: DeckLine[]; selected: string | null; onSelect: Select };

export function Section({ title, note, children, className = "" }: { title: string; note?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel min-w-0 p-4 ${className}`}>
      <h3 className="display text-xl">{title}</h3>
      {note && <p className="mb-3 mt-0.5 opacity-70">{note}</p>}
      {!note && <div className="mb-3" />}
      {children}
    </section>
  );
}

export const pressable = (on: boolean) => `rounded transition-colors hover:bg-foreground/10 disabled:pointer-events-none ${on ? "bg-accent/20 outline outline-2 outline-accent" : ""}`;

/** A full-width row that lists its cards when clicked: label, bar, number. */
export function BarRow({
  label,
  share,
  value,
  barClass,
  barColor,
  on,
  disabled,
  onClick,
}: {
  label: string;
  share: number;
  value: string;
  barClass?: string;
  barColor?: string;
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} onClick={onClick} className={`flex min-h-9 w-full items-center gap-2 px-1 text-left ${pressable(on)}`}>
      <span className="w-28 shrink-0 truncate" title={label}>
        {label}
      </span>
      <span className="h-3.5 flex-1 overflow-hidden rounded bg-foreground/10">
        <span className={`block h-full rounded ${barClass ?? ""}`} style={{ width: `${Math.min(100, share * 100)}%`, background: barColor }} />
      </span>
      <span className="w-20 shrink-0 text-right text-xs tabular-nums opacity-80">{value}</span>
    </button>
  );
}
