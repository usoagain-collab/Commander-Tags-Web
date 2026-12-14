"use client";

// Card sheet pieces: other decks, action buttons, mana value, mixed printings and collection (split from card-sheet.tsx, refactor M5a).
import { MAX_MANA_VALUE } from "@/core/deck/mana-values";
import type { SplitPart } from "@/core/deck/splits";
import { useEffect, useState } from "react";
import { browserApi } from "@/api/browser";
import { addCardToDeck } from "@/lib/deck/add-to-deck";
import { type CardSummary, type DeckLine } from "@/core/deck/model";
import { printingImage, type ChosenPrinting } from "@/core/deck/printing";
import { PrintingPicker } from "./printing-picker";
import { type Props } from "./card-sheet";
import { Check } from "@/components/icons/check";

/** "Add to another deck…": lists the user's other decks; picking one adds the card to its mainboard. */
export function OtherDecks({ deckId, line, onDone }: { deckId: string; line: DeckLine; onDone: () => void }) {
  const api = browserApi();
  const [decks, setDecks] = useState<{ id: string; name: string }[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const {
        data: { user },
      } = await api.auth.user();
      const { data } = await api.decks.mine(user?.id ?? "", deckId);
      setDecks((data ?? []) as { id: string; name: string }[]);
    })();
  }, [api, deckId]);

  const [board, setBoard] = useState<"main" | "maybe">("main");

  async function add(target: { id: string; name: string }) {
    setStatus(`Adding to ${target.name}…`);
    const r = await addCardToDeck(api, target.id, line.card, board);
    setStatus(r.ok ? `Added ${line.card.name} to ${target.name}${board === "maybe" ? "'s maybeboard" : ""}.` : r.reason);
  }

  return (
    <div className="rounded-lg border border-foreground/15 p-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-medium">Add {line.card.name} to…</p>
        <button onClick={onDone} className="min-h-9 px-2 text-sm opacity-70">
          Back
        </button>
      </div>
      <div role="radiogroup" aria-label="Which board" className="mb-2 flex gap-2">
        {(["main", "maybe"] as const).map((b) => (
          <button
            key={b}
            type="button"
            role="radio"
            aria-checked={board === b}
            onClick={() => setBoard(b)}
            className={`min-h-10 flex-1 rounded-md border px-3 text-sm ${board === b ? "border-accent text-accent" : "border-foreground/20"}`}
          >
            {b === "main" ? "Mainboard" : "Maybeboard"}
          </button>
        ))}
      </div>
      {decks === null ? (
        <p className="text-sm opacity-60">Loading your decks…</p>
      ) : decks.length === 0 ? (
        <p className="text-sm opacity-60">You don&apos;t have any other decks yet.</p>
      ) : (
        <ul className="max-h-56 space-y-1 overflow-auto">
          {decks.map((d) => (
            <li key={d.id}>
              <button
                onClick={() => add(d)}
                className="min-h-11 w-full rounded-md px-3 text-left text-sm hover:bg-foreground/10"
              >
                {d.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {status && (
        <p aria-live="polite" className="mt-2 text-sm opacity-80">
          {status}
        </p>
      )}
    </div>
  );
}

export function ActionButton({
  onClick,
  danger,
  primary,
  label,
  children,
}: {
  onClick: () => void;
  danger?: boolean;
  /** The one main action. */
  primary?: boolean;
  label?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`min-h-12 rounded-xl border px-3 text-sm font-medium ${
        danger
          ? "border-red-400/40 bg-red-500/5 text-red-400 hover:bg-red-600/10"
          : primary
            ? "btn-accent border-transparent"
            : "border-line bg-foreground/[0.03] hover:bg-foreground/10"
      }`}
    >
      {children}
    </button>
  );
}

export function SheetButton({ onClick, label, children }: { onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line px-4 text-sm hover:bg-foreground/5"
    >
      {children}
    </button>
  );
}

/** "Counts as mana value N for stats": for X spells and cards you always cast for less (v2). */
export function ManaValueControl({ own, counted, onChange, readOnly }: { own: number; counted: number | null; onChange: (v: number | null) => void; readOnly: boolean }) {
  const value = counted ?? own;
  if (readOnly) return counted !== null ? <p className="mt-1 text-sm">Counts as mana value {counted} in this deck&apos;s stats (printed {own}).</p> : null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
      <span className="opacity-85" title="For X spells and cards you usually cast for less: the curve, average and mana value groups use this number">
        Mana value for stats
      </span>
      <button type="button" aria-label="Lower the counted mana value" disabled={value <= 0} onClick={() => onChange(value - 1)} className="min-h-9 min-w-9 rounded-md border border-foreground/20">
        −
      </button>
      <span className={`w-6 text-center font-semibold tabular-nums ${counted !== null ? "text-accent" : ""}`}>{value}</span>
      <button type="button" aria-label="Raise the counted mana value" disabled={value >= MAX_MANA_VALUE} onClick={() => onChange(value + 1)} className="min-h-9 min-w-9 rounded-md border border-foreground/20">
        +
      </button>
      {counted !== null ? (
        <button type="button" onClick={() => onChange(null)} className="min-h-9 px-1 text-[13px] underline opacity-80">
          Back to {own}
        </button>
      ) : (
        <span className="text-[13px] opacity-60">printed</span>
      )}
    </div>
  );
}

/**
 * Mixed printings (v2): give some copies of this card other printings or foil. Copies not listed use the card's
 * own printing. Saved directly to the row (not Ctrl+Z).
 */
export function MixedPrintings({
  card,
  quantity,
  base,
  parts,
  onChange,
  myDefault,
  onSetDefault,
  onDone,
}: {
  card: CardSummary;
  quantity: number;
  base: ChosenPrinting | null;
  parts: SplitPart[];
  onChange: (parts: SplitPart[]) => void;
  myDefault: ChosenPrinting | null;
  onSetDefault: (to: ChosenPrinting | null) => void;
  onDone: () => void;
}) {
  const [adding, setAdding] = useState(parts.length === 0);
  const used = parts.reduce((s, p) => s + p.quantity, 0);
  const rest = Math.max(0, quantity - used);
  const set = (i: number, q: number) => onChange(q <= 0 ? parts.filter((_, j) => j !== i) : parts.map((p, j) => (j === i ? { ...p, quantity: q } : p)));
  const label = (p: ChosenPrinting | null) => (p ? `${p.set_name} (${p.set.toUpperCase()}) #${p.number}${p.foil ? " · Foil" : ""}` : "Default printing");
  return (
    <div className="space-y-2 rounded-lg border border-foreground/15 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Mixed printings</h3>
        <button type="button" onClick={onDone} className="btn min-h-9">
          Done
        </button>
      </div>
      <p className="opacity-80">Give some of your {quantity} copies other printings or foil. The rest use {label(base)}.</p>
      <ul className="divide-y divide-foreground/10">
        {parts.map((p, i) => (
          <li key={`${p.printing.id}-${p.printing.foil}`} className="flex min-h-11 items-center gap-2">
            <img src={printingImage(p.printing.id)} alt="" className="h-12 rounded" />
            <span className="min-w-0 flex-1 truncate">{label(p.printing)}</span>
            <button type="button" aria-label="One copy fewer" onClick={() => set(i, p.quantity - 1)} className="min-h-9 min-w-9 rounded-md border border-foreground/20">
              −
            </button>
            <span className="w-5 text-center tabular-nums">{p.quantity}</span>
            <button type="button" aria-label="One copy more" disabled={rest === 0} onClick={() => set(i, p.quantity + 1)} className="min-h-9 min-w-9 rounded-md border border-foreground/20">
              +
            </button>
          </li>
        ))}
        <li className="flex min-h-11 items-center gap-2 opacity-80">
          <span className="min-w-0 flex-1 truncate">{label(base)}</span>
          <span className="w-5 text-center tabular-nums">{rest}</span>
        </li>
      </ul>
      {rest > 0 && !adding && (
        <button type="button" onClick={() => setAdding(true)} className="min-h-10 w-full rounded-md border border-dashed border-foreground/25">
          + Add another printing
        </button>
      )}
      {adding && rest > 0 && (
        <PrintingPicker
          card={card}
          printing={null}
          pickedHere={false}
          myDefault={myDefault}
          onSetDefault={onSetDefault}
          onPick={(to) => {
            if (!to) return;
            const at = parts.findIndex((p) => p.printing.id === to.id && p.printing.foil === to.foil);
            onChange(at >= 0 ? parts.map((p, j) => (j === at ? { ...p, quantity: p.quantity + 1 } : p)) : [...parts, { printing: to, quantity: 1 }]);
            setAdding(false);
          }}
          onDone={() => setAdding(false)}
        />
      )}
    </div>
  );
}

/** The card sheet's collection box: add the printing shown, change its count, and see your other printings. */
export function CollectionControl({ card, exact, total, shownLabel, others, onAdd }: { card: CardSummary } & NonNullable<Props["collection"]>) {
  if (total === 0)
    return (
      <button type="button" onClick={() => onAdd(1)} className="mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-md border border-foreground/20 px-3 text-sm font-medium hover:bg-foreground/10">
        ＋ Add to my collection
      </button>
    );
  const tone = exact > 0 ? "text-green-700 dark:text-green-300" : "text-orange-700 dark:text-orange-300";
  return (
    <div className="mt-1 rounded-md border border-foreground/15 p-2 text-sm">
      <p className={`font-medium ${tone}`}><Check size={14} aria-hidden className="mr-1 inline-block align-[-2px]" />In your collection{exact > 0 ? "" : ", in another printing"}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className="min-w-0 opacity-85">{shownLabel}</span>
        <button type="button" aria-label="One fewer of this printing" disabled={exact <= 0} onClick={() => onAdd(-1)} className="min-h-10 min-w-10 rounded-md border border-foreground/20 disabled:opacity-40">
          −
        </button>
        <span className="w-6 text-center font-semibold tabular-nums">{exact}</span>
        <button type="button" aria-label="One more of this printing" onClick={() => onAdd(1)} className="min-h-10 min-w-10 rounded-md border border-foreground/20">
          +
        </button>
      </div>
      {others.length > 0 && (
        <p className="mt-1 text-xs opacity-80">
          Also: {others.map((o) => `${o.quantity} × ${o.label}`).join(" · ")}
        </p>
      )}
      <a href={`/collection?q=${encodeURIComponent(card.name)}`} className="mt-1 inline-flex min-h-9 items-center text-xs text-accent hover:underline">
        Open in Collection ›
      </a>
    </div>
  );
}
