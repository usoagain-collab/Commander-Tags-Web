"use client";

// Collection page pieces: toolbar, headings, tiles, stacks, text rows and the import box (split from collection-view.tsx, refactor M5a).
import { useState } from "react";
import {
  COLLECTION_FILTER_LABELS,
  COLLECTION_GROUP_LABELS,
  COLLECTION_SORT_LABELS,
  type CollectionFilter,
  type CollectionItem,
  type CollectionPrefs,
  type CollectionSection,
} from "@/core/deck/collection-view";
import { type LocationLayout } from "@/core/deck/locations";
import { type DragEvent, type MouseEvent } from "react";
import { Check } from "@/components/icons/check";
import { SquareCheck } from "@/components/icons/square-check";
import { Gem } from "@/components/icons/gem";
import { X } from "@/components/icons/x";
import { ArrowLeftRight } from "@/components/icons/arrow-left-right";

export function Toolbar({
  prefs,
  setPrefs,
  layout,
  layouts,
  setLayout,
  filter,
  setFilter,
  query,
  setQuery,
  selecting,
  onSelect,
  extra,
}: {
  /** More controls at the end of the row (the card size slider). */
  extra?: React.ReactNode;
  selecting: boolean;
  onSelect: () => void;
  prefs: CollectionPrefs;
  setPrefs: (p: Partial<CollectionPrefs>) => void;
  layout: LocationLayout;
  /** The collection's three views, or inside a binder also Binder pages. */
  layouts: Partial<Record<LocationLayout, string>>;
  setLayout: (l: LocationLayout) => void;
  filter: CollectionFilter;
  setFilter: (f: CollectionFilter) => void;
  query: string;
  setQuery: (q: string) => void;
}) {
  const select = "min-h-11 rounded-md border border-foreground/20 bg-background px-2 text-sm";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Find a card or set…"
        aria-label="Find a card or set in your collection"
        className="min-h-11 w-full rounded-md border border-foreground/20 bg-transparent px-3 sm:w-64"
      />
      <div role="group" aria-label="View" className="flex overflow-hidden rounded-md border border-foreground/20">
        {(Object.keys(layouts) as LocationLayout[]).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={layout === v}
            onClick={() => setLayout(v)}
            className={`min-h-11 px-3 text-sm ${layout === v ? "bg-accent/20 font-medium text-accent" : "hover:bg-foreground/10"}`}
          >
            {layouts[v]}
          </button>
        ))}
      </div>
      {layout !== "pages" && (
        <label className="flex items-center gap-1 text-sm">
          Group
          <select value={prefs.group} onChange={(e) => setPrefs({ group: e.target.value as CollectionPrefs["group"] })} className={select}>
            {Object.entries(COLLECTION_GROUP_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex items-center gap-1 text-sm">
        Sort
        <select value={prefs.sort} onChange={(e) => setPrefs({ sort: e.target.value as CollectionPrefs["sort"] })} className={select}>
          {Object.entries(COLLECTION_SORT_LABELS).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1 text-sm">
        Show
        <select value={filter} onChange={(e) => setFilter(e.target.value as CollectionFilter)} className={select}>
          {Object.entries(COLLECTION_FILTER_LABELS).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        aria-pressed={prefs.perCard}
        onClick={() => setPrefs({ perCard: !prefs.perCard })}
        title="Show each printing on its own, or one tile per card"
        className={`min-h-11 rounded-md border px-3 text-sm ${prefs.perCard ? "border-accent text-accent" : "border-foreground/20"}`}
      >
        {prefs.perCard ? "One per card" : "Each printing"}
      </button>
      <button
        type="button"
        aria-pressed={selecting}
        onClick={onSelect}
        title="Pick several cards, then move them to a binder or box. Ctrl or Cmd-click a card does the same."
        className={`min-h-11 rounded-md border px-3 text-sm ${selecting ? "border-sky-400 bg-sky-400/15 text-sky-700 dark:text-sky-300" : "border-foreground/20 hover:bg-foreground/10"}`}
      >
        {selecting ? <Check size={15} aria-hidden className="mr-1.5 inline-block align-[-2px]" /> : <SquareCheck size={15} aria-hidden className="mr-1.5 inline-block align-[-2px]" />}
        {selecting ? "Selecting" : "Select"}
      </button>
      {extra}
    </div>
  );
}

export function Heading({ section, show }: { section: CollectionSection; show: boolean }) {
  if (!show) return null;
  return (
    <h2 className="mb-2 flex items-baseline gap-2 font-medium">
      {section.title}
      <span className="text-sm opacity-60">{section.count}</span>
    </h2>
  );
}

/** Quantity and printing as labels on the card; the whole card is the tap target. */
export function Badges({ item, selected }: { item: CollectionItem; selected?: boolean }) {
  return (
    <>
      {selected && (
        <>
          <span className="pointer-events-none absolute inset-0 rounded-[4.75%/3.5%] ring-4 ring-inset ring-sky-400" />
          <span aria-hidden className="pointer-events-none absolute bottom-[8%] right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-sky-500 text-sm font-bold text-white shadow">
            ✓
          </span>
        </>
      )}
      {item.quantity > 1 && <span className="pointer-events-none absolute right-1.5 top-[7%] rounded bg-black/80 px-1.5 py-0.5 text-xs font-semibold text-white">×{item.quantity}</span>}
      {item.rows.some((r) => (r.for_trade ?? 0) > 0) && (
        <span title="For trade" className="pointer-events-none absolute bottom-[8%] left-1.5 flex items-center gap-0.5 rounded bg-black/80 px-1.5 py-0.5 text-xs font-semibold text-white">
          <ArrowLeftRight size={12} aria-hidden />
          {item.rows.reduce((n, r) => n + Math.min(r.quantity, r.for_trade ?? 0), 0)}
        </span>
      )}
      {!item.rows.some((r) => r.printing_id) && (
        <span title="Printing unknown" className="pointer-events-none absolute left-1.5 top-[7%] rounded bg-orange-600 px-1.5 py-0.5 text-xs font-semibold text-white">
          ?
        </span>
      )}
    </>
  );
}

export function Tile({ item, bind, selected }: { item: CollectionItem; bind: CardBind; selected: boolean }) {
  return (
    <button type="button" {...bind} title={`${item.card.name} · ${item.label}`} className="block w-full rounded-lg text-left hover:brightness-110">
      <span className={`relative block ${item.foil ? "foil-sheen" : ""}`}>
        <img src={item.image ?? undefined} alt={item.card.name} loading="lazy" draggable={false} width={244} height={340} className="block w-full rounded-[4.75%/3.5%]" />
        <Badges item={item} selected={selected} />
      </span>
      <span className="mt-1 flex items-baseline justify-between gap-1 text-xs">
        <span className="truncate opacity-80">{item.label}</span>
        <span className="shrink-0 tabular-nums opacity-80">{money(item.unitPrice)}</span>
      </span>
    </button>
  );
}

/** One card in a binder pocket: the whole pocket opens it. */
export function Pocket({ item, bind, selected }: { item: CollectionItem; bind: CardBind; selected: boolean }) {
  return (
    <button type="button" {...bind} title={`${item.card.name} · ${item.label}`} className={`relative block h-full w-full rounded-[5%/3.6%] hover:brightness-110 ${item.foil ? "foil-sheen" : ""}`}>
      <img src={item.image ?? undefined} alt={item.card.name} loading="lazy" draggable={false} width={244} height={340} className="block h-full w-full rounded-[4.75%/3.5%] object-cover" />
      <Badges item={item} selected={selected} />
    </button>
  );
}

export function Stack({ items, bind, selected }: { items: CollectionItem[]; bind: (it: CollectionItem) => CardBind; selected: Set<string> }) {
  return (
    <ul className="flex flex-col pb-2">
      {items.map((it, i) => (
        <li key={it.key} style={{ marginTop: i === 0 ? 0 : "-124%" }} className="relative">
          <button type="button" {...bind(it)} title={`${it.card.name} · ${it.label}`} className={`relative block w-full rounded-[5%/3.6%] hover:brightness-125 ${it.foil ? "foil-sheen" : ""}`}>
            <img src={it.image ?? undefined} alt={it.card.name} loading="lazy" draggable={false} width={244} height={340} className="block w-full rounded-[4.75%/3.5%]" />
            <Badges item={it} selected={selected.has(it.key)} />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function TextRow({ item, bind, selected, onQuantity }: { item: CollectionItem; bind: CardBind; selected: boolean; onQuantity: (q: number) => void }) {
  const single = item.rows.length === 1;
  return (
    <li className={`flex min-h-12 items-center gap-2 px-3 py-1 text-sm ${selected ? "bg-sky-400/15 shadow-[inset_4px_0_0_#38bdf8]" : ""}`}>
      <button type="button" {...bind} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left hover:text-accent">
        {selected && (
          <span aria-hidden className="text-sky-500">
            <Check size={14} strokeWidth={3} />
          </span>
        )}
        <span className="min-w-0 truncate font-medium">{item.card.name}</span>
        <span className={`shrink-0 text-xs ${item.rows.some((r) => r.printing_id) ? "opacity-70" : "text-orange-700 dark:text-orange-300"}`}>{item.label}</span>
      </button>
      {single && item.rows[0].finish !== "nonfoil" && <Gem size={12} aria-label="Foil" className="hidden shrink-0 text-accent sm:inline" />}
      <span className="hidden w-16 text-right tabular-nums opacity-80 sm:inline">{money(item.unitPrice)}</span>
      {single ? (
        <span className="flex items-center gap-1">
          <button type="button" aria-label={`One fewer ${item.card.name}`} onClick={() => onQuantity(item.quantity - 1)} className="min-h-10 min-w-10 rounded-md border border-foreground/20">
            −
          </button>
          <span className="w-8 text-center tabular-nums">{item.quantity}</span>
          <button type="button" aria-label={`One more ${item.card.name}`} onClick={() => onQuantity(item.quantity + 1)} className="min-h-10 min-w-10 rounded-md border border-foreground/20">
            +
          </button>
        </span>
      ) : (
        <span className="w-24 text-right tabular-nums">×{item.quantity}</span>
      )}
    </li>
  );
}

export function ImportPanel({ open, onClose, onImport }: { open: boolean; onClose?: () => void; onImport: (text: string, mode: "add" | "replace") => Promise<string | null> }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"add" | "replace">("add");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  if (!open) return result ? <p className="mt-2 text-sm opacity-85">{result}</p> : null;
  return (
    <section aria-label="Import a collection" className="panel mt-5 p-4">
      <div className="flex items-start justify-between gap-3">
        <h2 className="display text-xl">Import cards</h2>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close import" className="btn min-h-10 min-w-10">
            <X size={16} />
          </button>
        )}
      </div>
      <p className="mt-1 text-sm opacity-80">
        Paste or open a collection export from Moxfield, Archidekt or ManaBox (CSV), or a list like “4 Lightning Bolt” or “1 Sol Ring (CMR) 472 *F*”. Set codes, collector numbers and Scryfall IDs keep each printing.
      </p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} aria-label="Collection export" className="mt-2 w-full rounded-md border border-foreground/20 bg-transparent p-2 font-mono text-xs" />
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <label className="btn min-h-10 cursor-pointer">
          Open a file…
          <input type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" onChange={async (e) => setText(await (e.target.files?.[0]?.text() ?? Promise.resolve("")))} />
        </label>
        <label className="flex min-h-10 items-center gap-1">
          <input type="radio" name="mode" checked={mode === "add"} onChange={() => setMode("add")} className="accent-accent" /> Add to my collection
        </label>
        <label className="flex min-h-10 items-center gap-1">
          <input type="radio" name="mode" checked={mode === "replace"} onChange={() => setMode("replace")} className="accent-accent" /> Replace it
        </label>
        <button
          type="button"
          disabled={busy || !text.trim()}
          onClick={async () => {
            setBusy(true);
            const r = await onImport(text, mode);
            setBusy(false);
            if (r) setResult(r);
            if (r?.startsWith("Imported")) {
              setText("");
              onClose?.();
            }
          }}
          className="btn btn-accent min-h-10 px-4 disabled:opacity-50"
        >
          {busy ? "Importing…" : "Import"}
        </button>
      </div>
      {result && <p className="mt-2 text-sm opacity-85">{result}</p>}
    </section>
  );
}

export const money = (n: number) => `$${n.toFixed(n >= 100 ? 0 : 2)}`;

/** What every card button on the page carries: tap/click, right-click menu, drag, selected state. */
export type CardBind = {
  onClick: (e: MouseEvent) => void;
  onContextMenu: (e: MouseEvent) => void;
  draggable: boolean;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
  /** The card preview panel (M5b) shows the card under the mouse. */
  onMouseEnter?: () => void;
  "aria-pressed"?: boolean;
};
