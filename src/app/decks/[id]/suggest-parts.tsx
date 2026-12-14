"use client";

// Suggested tab pieces: why lines, style controls and the dismissed list (split from suggest-panel.tsx, refactor M5a).
import { useEffect, useState } from "react";
import { browserApi } from "@/api/browser";
import { prettyTag } from "@/core/tags/pretty";
import { STYLE_LABELS, type PoolCard, type Scored, type SuggestSettings, type SuggestStyle } from "@/core/suggest/score";
import type { BracketNumber } from "@/core/brackets/rules";
import { type PriceSource } from "@/core/deck/store-prices";
import type { Board, CardSummary } from "@/core/deck/model";
import { type ScoreContext } from "@/core/suggest/score";
import { type EvaluateInput } from "@/core/brackets/evaluate";
import { type WordingPlan } from "@/core/search/wording-pairs";
import type { RaisePlan } from "@/core/brackets/raise";
import { TriangleAlert } from "@/components/icons/triangle-alert";

/** The cards marked Not for this deck, each with Bring back (opened from the hidden-cards note). */
export function DismissedList({ ids, pool, onRestore }: { ids: string[]; pool: PoolCard[]; onRestore: (id: string) => void }) {
  const api = browserApi();
  const [names, setNames] = useState<Record<string, string>>({});
  const known: Record<string, string> = { ...Object.fromEntries(pool.map((c) => [c.oracle_id, c.name])), ...names };
  const missing = ids.filter((id) => !known[id]);

  useEffect(() => {
    if (!missing.length) return;
    api.cards.summaries(missing)
      .then((found) => setNames((n) => ({ ...n, ...Object.fromEntries(found.map((c) => [c.oracle_id, c.name])) })))
      .catch(() => undefined);
    // Look names up once per opening; ids missing from our data just show as "Unknown card".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  return (
    <ul className="mb-1.5 mt-1 flex flex-wrap gap-2">
      {ids
        .map((id) => ({ id, name: known[id] ?? "Unknown card" }))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(({ id, name }) => (
          <li key={id} className="flex items-center gap-1 rounded-lg border border-foreground/15 bg-background pl-3">
            <span>{name}</span>
            <button type="button" onClick={() => onRestore(id)} className="min-h-11 rounded-r-lg px-3 text-xs underline opacity-80 hover:opacity-100">
              Bring back
            </button>
          </li>
        ))}
    </ul>
  );
}

export function WhyLines({
  row,
  roleNames,
  above,
  target,
  why,
  sayWhy,
  raises,
  soft = [],
}: {
  row: Scored;
  why: string;
  /** Wording phrase -> why it helps ("Feeds Omo: makes lands enter"). */
  sayWhy: Record<string, string>;
  above: string[];
  target: BracketNumber;
  roleNames: Record<string, string>;
  /** Raise a stat: what this card adds ("Cheap ramp"), and softer warnings for a low target. */
  raises?: { label: string; reason: string } | null;
  soft?: string[];
}) {
  return (
    <>
      {raises && (
        <p className="text-[13px]">
          <span className="font-medium text-accent">Raises {raises.label}</span>
          <span className="block opacity-80">{raises.reason}</span>
        </p>
      )}
      {row.shared.length > 0 && (
        <p className="text-[13px] font-medium text-accent" title={`Fit ${Math.round(row.fit * 100)} of 100. Played ${Math.round(row.pop * 100)} of 100.`}>
          Shares {row.shared.length} of your themes
        </p>
      )}
      {!!row.says?.length && (
        <p className="mt-1 text-[13px]">
          <span className="font-medium text-accent">{sayWhy[row.says[0]] ?? "Says your commander's wording"}</span>
          <span className="block opacity-80">
            Says {row.says.slice(0, 2).map((s, i) => (
              <span key={s}>
                {i > 0 && ", "}“{s}”
              </span>
            ))}
            {row.says.length > 2 && ` +${row.says.length - 2} more`}
          </span>
        </p>
      )}
      {above.map((a) => (
        <p key={a} className="mt-1 rounded bg-amber-400/20 px-1.5 py-0.5 text-[11px] text-amber-800 dark:text-amber-300">
          <TriangleAlert size={12} aria-hidden className="mr-1 inline-block align-[-2px]" />
          Above bracket {target}: {a}
        </p>
      ))}
      {soft.map((a) => (
        <p key={a} className="mt-1 rounded bg-amber-400/20 px-1.5 py-0.5 text-[11px] text-amber-800 dark:text-amber-300">
          <TriangleAlert size={12} aria-hidden className="mr-1 inline-block align-[-2px]" />
          May push past bracket {target}: {a}
        </p>
      ))}
      <div className="mt-1 flex flex-wrap gap-1">
        {row.fills.map((k) => (
          <span key={k} className="rounded-full bg-green-500/15 px-2 py-0.5 text-xs text-green-700 dark:text-green-300">
            Fills {roleNames[k] ?? k}
          </span>
        ))}
        {row.shared.slice(0, 3).map((t) => (
          <span key={t.key} className="rounded-full border border-foreground/20 px-2 py-0.5 text-xs" title="A theme this deck already has">
            {prettyTag(t.label)}
          </span>
        ))}
        {!row.fills.length && !row.shared.length && !row.says?.length && <span className="text-xs opacity-70">{why}</span>}
      </div>
    </>
  );
}

/** Under the Filters box while a filter is on: the syntax, and how many cards Scryfall found. */
export function FilterInfo({ applied, info }: { applied: string; info: { total: number; used: number; warnings: string[] } | null }) {
  return (
    <div className="border-t border-foreground/10 px-3 py-2 text-xs">
      <p>
        <span className="opacity-60">Scryfall filter </span>
        <code className="break-all font-mono">{applied}</code>
        {info &&
          ` · ${info.total.toLocaleString()} ${info.total === 1 ? "card matches" : "cards match"}${
            info.total > info.used ? `, using the ${info.used.toLocaleString()} most played` : ""
          }`}
      </p>
      {info?.warnings.map((w) => (
        <p key={w} className="mt-1 text-amber-700 dark:text-amber-400">
          Scryfall: {w}
        </p>
      ))}
    </div>
  );
}

export const STYLE_HELP: Record<SuggestStyle, string> = {
  best: "Cards that fit your themes, proven ones first.",
  gems: "Cards sharing at least two of your themes that few decks play.",
  budget: "Cards that fit, under your price cap, cheaper ones higher.",
  custom: "Set how much fit, popularity and price count.",
};

export const PRICE_STEPS = [0.5, 1, 2, 3, 5, 10, 15, 20, 30, 50, 100];

export function StyleControls({ settings, onChange }: { settings: SuggestSettings; onChange: (s: SuggestSettings) => void }) {
  const capIndex = PRICE_STEPS.reduce((best, v, i) => (Math.abs(v - settings.priceCap) < Math.abs(PRICE_STEPS[best] - settings.priceCap) ? i : best), 0);
  const w = settings.weights;
  const setW = (patch: Partial<SuggestSettings["weights"]>) => onChange({ ...settings, weights: { ...w, ...patch } });
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Suggestion style">
        {(Object.keys(STYLE_LABELS) as SuggestStyle[]).map((st) => (
          <button
            key={st}
            type="button"
            role="radio"
            aria-checked={settings.style === st}
            title={STYLE_HELP[st]}
            onClick={() => onChange({ ...settings, style: st })}
            className={`min-h-11 rounded-lg border px-3 ${
              settings.style === st ? "border-accent bg-accent font-medium text-accent-ink" : "border-foreground/20 hover:bg-foreground/10"
            }`}
          >
            {STYLE_LABELS[st]}
          </button>
        ))}
      </div>
      <p className="opacity-70">{STYLE_HELP[settings.style]}</p>
      {settings.style === "budget" && (
        <label className="flex max-w-md items-center gap-3">
          <span className="shrink-0">Price cap</span>
          <input
            type="range"
            min={0}
            max={PRICE_STEPS.length - 1}
            value={capIndex}
            onChange={(e) => onChange({ ...settings, priceCap: PRICE_STEPS[Number(e.target.value)] })}
            aria-label="Price cap"
            className="h-8 min-w-0 flex-1 accent-accent"
          />
          <span className="w-14 shrink-0 tabular-nums">${settings.priceCap < 1 ? settings.priceCap.toFixed(2) : settings.priceCap}</span>
        </label>
      )}
      {settings.style === "custom" && (
        <div className="grid max-w-xl gap-1">
          <Slider label="Fit" left="ignore" right="matters most" min={0} max={1} value={w.fit} onChange={(v) => setW({ fit: v })} />
          <Slider label="Popularity" left="less played" right="more played" min={-1} max={1} value={w.pop} onChange={(v) => setW({ pop: v })} />
          <Slider label="Cheap" left="ignore" right="cheaper first" min={0} max={1} value={w.price} onChange={(v) => setW({ price: v })} />
        </div>
      )}
    </div>
  );
}

export function Slider(props: { label: string; left: string; right: string; min: number; max: number; value: number; onChange: (v: number) => void }) {
  return (
    <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3">
      <span>{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={0.05}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        aria-label={`${props.label} weight`}
        className="h-8 accent-accent"
      />
      <span />
      <span className="-mt-1 flex justify-between text-[11px] opacity-60">
        <span>{props.left}</span>
        <span>{props.right}</span>
      </span>
    </label>
  );
}

/** What the suggestions are for: a role, a tag, or the deck overall. */
export type SuggestSource = {
  label: string;
  /** Oracle tag slugs, each with its descendants. Empty with `lands`. */
  slugs: string[];
  lands?: boolean;
  /** Set for a role: only cards that really fill it are kept (Targeted removal leaves out board wipes). */
  roleKey?: string;
  /** Overall Suggest: tag slugs of the roles to find staples for (most-played cards, themes or not). */
  staples?: string[];
  /** Overall Suggest while the deck is under its Lands target: how many lands it's short (v2). */
  landsShort?: number;
  /** Overall Suggest (v2): phrases from the commander's wording and what feeds it, for the Wording matches row. */
  wording?: WordingPlan;
  /** Raise a stat (Dec 6, 2026): picks that add to one "How it plays" part, from the Bracket screen. */
  raise?: RaisePlan;
};

export type Props = {
  source: SuggestSource;
  /** Where prices come from (Settings → Prices). */
  priceSource: PriceSource;
  identity: string[];
  /** Cards in the deck when the panel asked (left out of the pool). */
  deckIds: string[];
  isInDeck: (oracleId: string) => boolean;
  score: Omit<ScoreContext, "dismissed" | "limit">;
  roleNames: Record<string, string>;
  hasCommander: boolean;
  onAdd: (card: CardSummary, board: Board) => void;
  onPreview: (card: CardSummary) => void;
  /** Opens the card sheet on one suggestion; Prev / Next step through `list`. */
  onOpen: (list: CardSummary[], index: number) => void;
  /** Back to the whole-deck picks (✕ on the Showing line). Absent while showing them. */
  onOverall?: () => void;
  /** Switches to the Search tab with a query, and what it is in words. */
  onSearch: (query: string, label: string) => void;
  wish?: { has: (oracleId: string) => boolean; toggle: (oracleId: string) => void };
  /** Phase 4b: change the deck's suggestion style (saved per deck). */
  onSettings: (s: SuggestSettings) => void;
  saveError: string | null;
  /** Phase 4c: cards marked "Not for this deck". */
  dismissed: Set<string>;
  onDismiss: (card: CardSummary) => void;
  onRestore: (oracleId: string) => void;
  /**
   * Phase 5c: cards that would push the deck above its target bracket are hidden unless shown with the toggle.
   * `deck` is the 100-card deck as the bracket check sees it; `deckIds` are its card ids (for combo lookups).
   */
  bracket: { target: BracketNumber; deck: Omit<EvaluateInput, "combos">; deckIds: string[] };
  /** Oracle ids of every card in your collection, once it has loaded and holds anything (for Only cards I own). */
  owned?: string[];
};
