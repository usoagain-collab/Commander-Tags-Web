"use client";

// Market movers (v2, Dec 6, 2026): biggest price gainers and losers over 7 or 30 days, cheapest TCGplayer price
// (MTGJSON, nightly). Each card is one tap target that opens it on Scryfall. Filters are remembered on this browser.
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ManaSymbol } from "@/components/mana-cost";
import { filterMovers, MIN_PRICES, NEW_PRINTING_DAYS, shareText, type Mover, type MoverDays, type MoverDirection, type MoverLists } from "@/core/prices/movers";

const KEY = "market:filters";
const SHOWN = 60;
const COLOR_ORDER = "WUBRG";

type Filters = { days: MoverDays; dir: MoverDirection; minPrice: number; leaveOutNew: boolean };
const DEFAULTS: Filters = { days: 7, dir: "up", minPrice: 1, leaveOutNew: true };

export function MarketView({ lists, failed }: { lists: MoverLists; failed: boolean }) {
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  const [f, setF] = useState<Filters>(DEFAULTS);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Filters> | null;
      if (saved) setF((old) => ({ ...old, ...saved }));
    } catch {}
  }, []);
  function update(next: Partial<Filters>) {
    setF((old) => {
      const merged = { ...old, ...next };
      try {
        localStorage.setItem(KEY, JSON.stringify(merged));
      } catch {}
      return merged;
    });
  }
  const today = new Date().toISOString().slice(0, 10);
  const shown = filterMovers(lists[`${f.dir}${f.days}`] ?? [], { minPrice: f.minPrice, leaveOutNew: f.leaveOutNew, today, limit: SHOWN });

  return (
    <main className="mx-auto max-w-[1600px] px-4 py-8 sm:px-6">
      <p className="eyebrow">Explore</p>
      <h1 className="display text-3xl sm:text-4xl">Market movers</h1>
      <p className="mt-1 max-w-2xl opacity-85">The cards whose cheapest paper price rose or fell the most. Prices update once a night.</p>

      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <Segmented
          label="Direction"
          value={f.dir}
          options={[
            ["up", "Gainers"],
            ["down", "Losers"],
          ]}
          onChange={(dir) => update({ dir })}
        />
        <Segmented
          label="Period"
          value={String(f.days)}
          options={[
            ["7", "7 days"],
            ["30", "30 days"],
          ]}
          onChange={(d) => update({ days: Number(d) as MoverDays })}
        />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          At least
          <select value={f.minPrice} onChange={(e) => update({ minPrice: Number(e.target.value) })} className="min-h-11 rounded-md border border-line bg-panel px-2">
            {MIN_PRICES.map((p) => (
              <option key={p} value={p}>
                ${p}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm" title={`Cards printed or reprinted in the last ${NEW_PRINTING_DAYS} days`}>
          <input type="checkbox" checked={f.leaveOutNew} onChange={(e) => update({ leaveOutNew: e.target.checked })} className="h-5 w-5 accent-accent" />
          Leave out new printings
        </label>
      </div>

      {failed && (
        <div role="alert" className="panel mt-5 flex flex-wrap items-center gap-3 p-4">
          <p className="flex-1">Prices are taking longer than usual to load. It usually works on a second try.</p>
          <button type="button" className="btn btn-accent min-h-11" disabled={retrying} onClick={() => startRetry(() => router.refresh())}>
            {retrying ? "Loading…" : "Try again"}
          </button>
        </div>
      )}
      {!failed && shown.length === 0 && <p className="mt-6 opacity-70">No card moved enough with these filters.</p>}

      <ol className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
        {shown.map((m, i) => (
          <li key={m.oracleId}>
            <MoverTile mover={m} rank={i + 1} />
          </li>
        ))}
      </ol>

      <p className="mt-10 text-xs opacity-60">
        Price history from{" "}
        <a href="https://mtgjson.com" className="underline" target="_blank" rel="noreferrer">
          MTGJSON
        </a>{" "}
        (TCGplayer price of the cheapest printing). Card images from Scryfall. Not financial advice.
      </p>
    </main>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-md border border-line bg-panel p-0.5">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`min-h-10 rounded px-4 text-sm font-medium ${value === v ? "bg-accent text-accent-ink" : "opacity-80 hover:bg-foreground/5"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function MoverTile({ mover: m, rank }: { mover: Mover; rank: number }) {
  const up = m.share > 0;
  const colors = [...m.identity].sort((a, b) => COLOR_ORDER.indexOf(a) - COLOR_ORDER.indexOf(b));
  return (
    <a
      href={`https://scryfall.com/search?q=${encodeURIComponent(`!"${m.name}"`)}`}
      target="_blank"
      rel="noreferrer"
      className="panel group block overflow-hidden transition hover:border-accent/60"
      title={`${m.name}: $${m.was.toFixed(2)} to $${m.now.toFixed(2)}`}
    >
      <span className="relative block aspect-[488/680] bg-foreground/10">
        {m.image && <img src={m.image} alt={m.name} loading="lazy" className="h-full w-full object-cover" />}
        <span className="absolute left-1.5 top-1.5 rounded bg-black/80 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-white">#{rank}</span>
      </span>
      <span className="block p-2.5">
        <span className="block truncate text-sm font-semibold">{m.name}</span>
        <span className="mt-1 flex items-baseline justify-between gap-2 tabular-nums">
          <span className={`text-lg font-semibold ${up ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}`}>{shareText(m.share)}</span>
          <span className="text-sm">${m.now.toFixed(2)}</span>
        </span>
        <span className="mt-0.5 flex items-center justify-between gap-2 text-xs opacity-70">
          <span className="tabular-nums">was ${m.was.toFixed(2)}</span>
          <span className="flex items-center gap-0.5">{colors.length ? colors.map((c) => <ManaSymbol key={c} symbol={c} size={13} />) : <ManaSymbol symbol="C" size={13} />}</span>
        </span>
      </span>
    </a>
  );
}
