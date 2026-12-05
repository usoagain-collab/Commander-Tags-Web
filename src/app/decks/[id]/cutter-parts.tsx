"use client";

// Smart Cutter: the cutting-room floor, archetype bar and cut tiles (split from cutter-panel.tsx, refactor M5a).
import { useState } from "react";
import { archetypeLabel, type DetectedArchetype } from "@/core/cutter/archetype";
import { cutReason } from "@/core/cutter/explain";
import { type CardScore } from "@/core/cutter/score";
import { type CutterState } from "@/core/cutter/state";
import { type SwapPick } from "@/core/cutter/swaps";
import type { CardSummary, DeckLine } from "@/core/deck/model";
import type { PoolCard } from "@/core/suggest/score";
import { type ComboRow, type EvaluateInput, type Finding } from "@/core/brackets/evaluate";
import type { BracketNumber } from "@/core/brackets/rules";
import { type CutterCard } from "@/core/cutter/archetype";
import { type CutterPrefs } from "@/core/cutter/state";
import { type ResolvedRole } from "@/core/tags/roles";
import type { TagKey, ThemeTag } from "@/core/tags/themes";
import type { TagTree } from "@/core/tags/tree";
import { ArrowLeftRight } from "@/components/icons/arrow-left-right";
import { ChevronDown } from "@/components/icons/chevron-down";
import { ChevronRight } from "@/components/icons/chevron-right";
import { TriangleAlert } from "@/components/icons/triangle-alert";

export type CutItem = { card: CardSummary; quantity: number; reason: string };

export type AddItem = { card: CardSummary; reason: string };

export type FloorCut = { oracle_id: string; quantity: number; reason: string };

export type FloorAdd = { card: PoolCard; reason: string; replaces: string[] };

export type Floor = { cuts: FloorCut[]; adds: FloorAdd[] };

export const EMPTY: Floor = { cuts: [], adds: [] };

export const floorKey = (deckId: string) => `cutter:${deckId}`;

export function readFloor(deckId: string): Floor {
  try {
    const raw = sessionStorage.getItem(floorKey(deckId));
    const f = raw ? (JSON.parse(raw) as Floor) : EMPTY;
    return Array.isArray(f.cuts) && Array.isArray(f.adds) ? f : EMPTY;
  } catch {
    return EMPTY;
  }
}

export function writeFloor(deckId: string, f: Floor) {
  try {
    if (!f.cuts.length && !f.adds.length) sessionStorage.removeItem(floorKey(deckId));
    else sessionStorage.setItem(floorKey(deckId), JSON.stringify(f));
  } catch {
    // Private windows can refuse storage; the floor then lasts until the page closes.
  }
}

export const pctText = (n: number) => `${Math.round(n * 100)}`;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function protectLabel(s: CardScore) {
  const p = s.protect!;
  return p.kind === "lock" ? "locked" : p.kind === "combo" ? "combo piece" : p.kind === "below-target" ? "holds a role" : p.kind === "no-tags" ? "no tags yet" : p.kind === "dismissed" ? "not a cut" : "";
}

// ---------- archetype ----------

export function ArchetypeBar(props: {
  chosen: DetectedArchetype;
  label: string;
  ranked: DetectedArchetype[];
  state: CutterState;
  askToPick: boolean;
  pickList: boolean;
  onPickList: (on: boolean) => void;
  onAnswer: (a: CutterState["archetype"]) => void;
}) {
  const { chosen, state } = props;
  const key = chosen.archetype.key;
  const settled = state.archetype.status !== "auto" && state.archetype.key === key;
  const why = chosen.evidence[0] ? ` (${chosen.evidence[0].count} ${chosen.evidence[0].label})` : "";
  const list = (
    <select
      className="min-h-11 rounded-lg border border-foreground/20 bg-background px-2"
      value=""
      aria-label="Pick an archetype"
      onChange={(e) => {
        props.onAnswer({ key: e.target.value, status: "picked", rejected: state.archetype.rejected });
        props.onPickList(false);
      }}
    >
      <option value="" disabled>
        Pick an archetype…
      </option>
      {[...props.ranked].sort((a, b) => a.archetype.name.localeCompare(b.archetype.name)).map((d) => (
        <option key={d.archetype.key} value={d.archetype.key}>
          {archetypeLabel(d)}
        </option>
      ))}
    </select>
  );
  return (
    <section className="panel flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
      {settled ? (
        <>
          <span>
            Archetype: <strong>{props.label}</strong>
          </span>
          <button type="button" className="min-h-11 text-accent underline" onClick={() => props.onAnswer({ key: null, status: "auto", rejected: [] })}>
            Change
          </button>
        </>
      ) : props.askToPick && !props.pickList ? (
        <>
          <span>
            Next guess: <strong>{props.label}</strong>. Pick an archetype from the list, or keep seeing suggestions?
          </span>
          <button type="button" className="btn min-h-11" onClick={() => props.onPickList(true)}>
            Pick from the list
          </button>
          <button type="button" className="btn min-h-11" onClick={() => props.onAnswer({ key, status: "confirmed", rejected: state.archetype.rejected })}>
            Yes, {props.label}
          </button>
          <button type="button" className="btn min-h-11" onClick={() => props.onAnswer({ ...state.archetype, rejected: [...state.archetype.rejected, key] })}>
            Keep suggesting
          </button>
        </>
      ) : props.pickList ? (
        <>
          {list}
          <button type="button" className="btn min-h-11" onClick={() => props.onPickList(false)}>
            Cancel
          </button>
        </>
      ) : (
        <>
          <span title="Used for the expected mana curve">
            Detected: <strong>{props.label}</strong>
            <span className="opacity-70">{why}</span>. Is this your archetype?
          </span>
          <button type="button" className="btn min-h-11" onClick={() => props.onAnswer({ key, status: "confirmed", rejected: state.archetype.rejected })}>
            Yes
          </button>
          <button type="button" className="btn min-h-11" onClick={() => props.onAnswer({ ...state.archetype, rejected: [...state.archetype.rejected, key] })}>
            No
          </button>
        </>
      )}
    </section>
  );
}

// ---------- cards ----------

export function CutTile({ score, onWhy, children }: { score: CardScore; onWhy: () => void; children?: React.ReactNode }) {
  const c = score.entry.card;
  return (
    <li className="space-y-2">
      <button type="button" onClick={onWhy} title={`Why ${c.name}?`} className="relative block w-full rounded-[5%/3.6%] hover:brightness-110">
        {c.image_normal ? (
          <img src={c.image_normal} alt={c.name} loading="lazy" width={244} height={340} className="block w-full rounded-[4.75%/3.5%] shadow" />
        ) : (
          <span className="flex aspect-[63/88] items-center justify-center rounded-lg border border-foreground/20 p-2 text-center">{c.name}</span>
        )}
        <span className="pointer-events-none absolute right-1.5 top-[7%] rounded bg-black/80 px-1.5 py-0.5 text-xs font-semibold text-white">
          keep {pctText(score.keep)}
        </span>
        {score.flags.bracket.length > 0 && (
          <span className="pointer-events-none absolute left-1.5 top-[7%] rounded bg-amber-500 px-1.5 py-0.5 text-xs font-semibold text-black"><TriangleAlert size={13} aria-label="Bracket flag" /></span>
        )}
      </button>
      <p className="text-[13px] leading-snug">
        <span className="font-semibold">{c.name}</span>
        <br />
        <span className="opacity-80">{cutReason(score)}</span>{" "}
        <button type="button" onClick={onWhy} className="min-h-9 text-accent underline">
          Why?
        </button>
      </p>
      {children}
    </li>
  );
}

export function SwapLine({ pick, error, onSwap }: { pick: SwapPick | null | undefined; error?: string; onSwap: (p: SwapPick) => void }) {
  if (error) return <p className="text-xs text-red-400">{error}</p>;
  if (pick === undefined) return <p className="text-xs opacity-60">Looking for a swap…</p>;
  if (!pick) return <p className="text-xs opacity-60">No better card found for its roles.</p>;
  return (
    <button type="button" className="btn min-h-11 w-full px-2 text-xs" onClick={() => onSwap(pick)} title={`Cut it and add ${pick.card.name}`}>
      <ArrowLeftRight size={14} aria-hidden />
      Swap for {pick.card.name}
    </button>
  );
}

// ---------- the floor ----------

export function FloorBar(props: {
  floor: Floor;
  lineOf: Map<string, DeckLine>;
  toMaybe: boolean;
  onToMaybe: (on: boolean) => void;
  onRestore: (id: string) => void;
  onRemoveAdd: (id: string) => void;
  onApply: () => void;
  onDiscard: () => void;
}) {
  const { floor } = props;
  // Open on wide screens; on phones the list starts folded so it doesn't cover the cards.
  const [open, setOpen] = useState(() => typeof window === "undefined" || window.matchMedia("(min-width: 640px)").matches);
  if (!floor.cuts.length && !floor.adds.length) return null;
  const n = floor.cuts.reduce((s, c) => s + c.quantity, 0);
  return (
    <div className="fixed inset-x-0 bottom-0 z-[55] border-t border-foreground/15 bg-panel-raised/95 px-4 py-2 shadow-2xl backdrop-blur sm:px-8 sm:py-3">
      <div className="mx-auto max-w-5xl space-y-1 text-sm">
        <div className="flex items-center gap-2">
          <button type="button" className="min-h-11 min-w-0 flex-1 truncate text-left font-semibold" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? <ChevronDown size={16} aria-hidden className="mr-1 inline-block align-[-3px]" /> : <ChevronRight size={16} aria-hidden className="mr-1 inline-block align-[-3px]" />}Floor: {plural(n, "cut")}
            {floor.adds.length > 0 && `, ${plural(floor.adds.length, "swap")}`}
          </button>
          <label className="hidden min-h-11 items-center gap-2 sm:flex">
            <input type="checkbox" checked={props.toMaybe} onChange={(e) => props.onToMaybe(e.target.checked)} className="h-5 w-5" />
            Send cuts to the maybeboard
          </label>
          <button type="button" className="btn min-h-11 shrink-0" onClick={props.onDiscard}>
            Discard
          </button>
          <button type="button" className="btn btn-accent min-h-11 shrink-0" onClick={props.onApply}>
            Apply
          </button>
        </div>
        <label className="flex min-h-9 items-center gap-2 text-xs sm:hidden">
          <input type="checkbox" checked={props.toMaybe} onChange={(e) => props.onToMaybe(e.target.checked)} className="h-5 w-5" />
          Send cuts to the maybeboard
        </label>
        {open && (
          <ul className="max-h-[32vh] space-y-1 overflow-y-auto">
            {floor.cuts.map((c) => (
              <li key={c.oracle_id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="text-red-400">−</span> {c.quantity > 1 && `${c.quantity} `}
                  {props.lineOf.get(c.oracle_id)?.card.name ?? "Card"} <span className="text-xs opacity-65">{c.reason}</span>
                </span>
                <button type="button" className="min-h-11 shrink-0 px-2 text-accent" onClick={() => props.onRestore(c.oracle_id)}>
                  Restore
                </button>
              </li>
            ))}
            {floor.adds.map((a) => (
              <li key={a.card.oracle_id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="text-green-700 dark:text-green-400">+</span> {a.card.name} <span className="text-xs opacity-65">{a.reason}</span>
                </span>
                <button type="button" className="min-h-11 shrink-0 px-2 text-accent" onClick={() => props.onRemoveAdd(a.card.oracle_id)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** What the Smart Cutter screen gets from the editor. */
export type CutterPanelProps = {
  deckId: string;
  /** Commander(s) and mainboard. */
  lines: DeckLine[];
  roleKeysOf: (l: DeckLine) => string[];
  tagsOf: (oracleId: string) => string[];
  /** The deck's visible roles. */
  roles: ResolvedRole[];
  tree: TagTree;
  themesFor: (cards: CutterCard[]) => ThemeTag[];
  keysOf: (tags: string[]) => TagKey[];
  rolesFor: (card: CardSummary, tags: string[]) => string[];
  combos: ComboRow[];
  bracketFindings: Finding[];
  bracket: { target: BracketNumber; deck: Omit<EvaluateInput, "combos"> };
  identity: Set<string> | null;
  dismissedSuggestions: Set<string>;
  state: CutterState;
  setState: (f: (s: CutterState) => CutterState) => void;
  prefs: CutterPrefs;
  setPrefs: (f: (p: CutterPrefs) => CutterPrefs) => void;
  saveError: string | null;
  paused: boolean;
  onApply: (cuts: CutItem[], adds: AddItem[], toMaybe: boolean) => boolean;
  onOpenCard: (line: DeckLine) => void;
  onSuggestRole: (key: string) => void;
  onClose: () => void;
};
