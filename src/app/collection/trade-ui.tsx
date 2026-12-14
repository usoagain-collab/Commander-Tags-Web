"use client";

// Trade binders on the Collection page (Dec 6, 2026; migration 0072): the For trade chip and one chip per trade
// binder, the rule editor (color, price, set, rarity, type, mana value, finish, name, Game Changers, catch-all,
// whole collection), and the For trade control in the card sheet. Rules: src/core/deck/trade-rules.ts.
import { useState, type ReactNode } from "react";
import { GlassOverlay } from "@/app/decks/[id]/glass-overlay";
import { locationNameProblem, type CollectionLocation, type LocationView } from "@/core/deck/locations";
import {
  CARD_TYPES,
  COLORS,
  COLOR_MODE_LABELS,
  COLOR_NAMES,
  FINISH_RULE_LABELS,
  RARITIES,
  RARITY_LABELS,
  SOURCE_LABELS,
  describeRule,
  emptyRule,
  parseSets,
  type ColorMode,
  type FinishRule,
  type RuleSource,
  type TradeRule,
} from "@/core/deck/trade-rules";
import { ArrowLeftRight } from "@/components/icons/arrow-left-right";
import { Dot } from "./locations-ui";

const chipClass = (on: boolean) =>
  `flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 text-sm ${on ? "border-accent bg-accent/15 font-medium text-accent" : "border-foreground/20 hover:bg-foreground/10"}`;

/** The For trade chip, one chip per trade binder, and a button for a new one. Shown after the places. */
export function TradeChips({
  binders,
  counts,
  total,
  view,
  onView,
  onNew,
}: {
  binders: CollectionLocation[];
  /** Copies each trade binder shows, by id. */
  counts: Map<string, number>;
  /** Every copy marked for trade. */
  total: number;
  view: LocationView;
  onView: (v: LocationView) => void;
  onNew: () => void;
}) {
  return (
    <>
      <button type="button" aria-pressed={view === "trade"} onClick={() => onView("trade")} className={chipClass(view === "trade")} title="Every copy you marked for trade">
        <ArrowLeftRight size={15} aria-hidden />
        For trade <span className="opacity-60">{total}</span>
      </button>
      {binders.map((b) => (
        <button key={b.id} type="button" aria-pressed={view === b.id} onClick={() => onView(b.id)} className={chipClass(view === b.id)} title={b.rule ? describeRule(b.rule) : undefined}>
          <Dot color={b.style.color} />
          <span className="max-w-[12rem] truncate">{b.name}</span>
          <span className="opacity-60">{counts.get(b.id) ?? 0}</span>
        </button>
      ))}
      <button type="button" onClick={onNew} className="flex min-h-11 shrink-0 items-center rounded-full border border-dashed border-foreground/30 px-3 text-sm hover:border-accent hover:text-accent">
        ＋ Trade binder
      </button>
    </>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-start sm:gap-3">
      <span className="pt-2 text-sm font-medium opacity-80">
        {label}
        {hint && <span className="block text-xs font-normal opacity-70">{hint}</span>}
      </span>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

const pill = (on: boolean) => `btn min-h-10 px-3 text-sm ${on ? "border-accent text-accent" : ""}`;
const field = "min-h-10 rounded-md border border-foreground/20 bg-transparent px-3 text-sm";
const toNum = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) || Number(s) < 0 ? null : Number(s));
const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/**
 * Making or changing a trade binder: its name and rule. `count` says how many copies the rule takes right now, so
 * the numbers move while you choose.
 */
export function TradeRuleEditor({
  binder,
  names,
  count,
  onSave,
  onClose,
}: {
  /** The trade binder being changed; missing = a new one. */
  binder?: CollectionLocation;
  /** Every binder, box and trade binder, for the name check. */
  names: Pick<CollectionLocation, "id" | "name">[];
  count: (rule: TradeRule) => number;
  onSave: (name: string, rule: TradeRule) => Promise<string | null>;
  onClose: () => void;
}) {
  const [name, setName] = useState(binder?.name ?? "");
  const [rule, setRule] = useState<TradeRule>(binder?.rule ?? emptyRule());
  const [setsText, setSetsText] = useState((binder?.rule?.sets ?? []).map((s) => s.toUpperCase()).join(", "));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<TradeRule>) => setRule((r) => ({ ...r, ...patch }));
  const n = count(rule);
  const picksColors = rule.colorMode === "exactly" || rule.colorMode === "within" || rule.colorMode === "including";
  return (
    <GlassOverlay label={binder ? `Rules for ${binder.name}` : "New trade binder"} paused={false} onClose={onClose}>
      <form
        className="panel mx-auto max-w-2xl p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const problem = locationNameProblem(name, names, binder?.id);
          if (problem) return setError(problem);
          setBusy(true);
          const failed = await onSave(name, { ...rule, sets: parseSets(setsText) });
          setBusy(false);
          if (failed) setError(failed);
        }}
      >
        <h2 className="display text-2xl">{binder ? "Trade binder rules" : "New trade binder"}</h2>
        <p className="mt-1 text-sm opacity-80">
          Mark cards for trade and they file themselves into every trade binder whose rules they match. Nothing moves on your shelf.
        </p>
        <div className="mt-4 space-y-3">
          <Row label="Name">
            <input autoFocus={!binder} aria-label="Trade binder name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Trades over $5, Red trades…" className={`${field} min-h-11 w-full`} />
          </Row>
          <Row label="Takes from">
            {(Object.keys(SOURCE_LABELS) as RuleSource[]).map((s) => (
              <button key={s} type="button" aria-pressed={rule.source === s && !rule.rest} onClick={() => set({ source: s, rest: false })} className={pill(rule.source === s && !rule.rest)}>
                {SOURCE_LABELS[s]}
              </button>
            ))}
            <button type="button" aria-pressed={rule.rest} onClick={() => set({ rest: !rule.rest, source: "trade" })} className={pill(rule.rest)} title="Cards for trade that no other trade binder takes">
              Everything else for trade
            </button>
          </Row>
          {!rule.rest && (
            <>
              <Row label="Color identity">
                {(Object.keys(COLOR_MODE_LABELS) as ColorMode[]).map((m) => (
                  <button key={m} type="button" aria-pressed={rule.colorMode === m} onClick={() => set({ colorMode: m })} className={pill(rule.colorMode === m)}>
                    {COLOR_MODE_LABELS[m]}
                  </button>
                ))}
              </Row>
              {picksColors && (
                <Row label="Colors" hint={rule.colorMode === "exactly" && !rule.colors.length ? "None picked = colorless" : undefined}>
                  {COLORS.map((c) => (
                    <button key={c} type="button" aria-pressed={rule.colors.includes(c)} onClick={() => set({ colors: toggle(rule.colors, c) })} className={`${pill(rule.colors.includes(c))} gap-1.5`}>
                      <img src={`https://svgs.scryfall.io/card-symbols/${c}.svg`} alt="" width={16} height={16} className="h-4 w-4" />
                      {COLOR_NAMES[c]}
                    </button>
                  ))}
                </Row>
              )}
              <Row label="Price each" hint="At your chosen store">
                <input inputMode="decimal" aria-label="Lowest price" placeholder="From $" defaultValue={rule.priceMin ?? ""} onChange={(e) => set({ priceMin: toNum(e.target.value) })} className={`${field} w-28`} />
                <input inputMode="decimal" aria-label="Highest price" placeholder="To $" defaultValue={rule.priceMax ?? ""} onChange={(e) => set({ priceMax: toNum(e.target.value) })} className={`${field} w-28`} />
              </Row>
              <Row label="Rarity">
                {RARITIES.map((r) => (
                  <button key={r} type="button" aria-pressed={rule.rarities.includes(r)} onClick={() => set({ rarities: toggle(rule.rarities, r) })} className={pill(rule.rarities.includes(r))}>
                    {RARITY_LABELS[r]}
                  </button>
                ))}
              </Row>
              <Row label="Type" hint="Any of these">
                {CARD_TYPES.map((t) => (
                  <button key={t} type="button" aria-pressed={rule.types.includes(t)} onClick={() => set({ types: toggle(rule.types, t) })} className={pill(rule.types.includes(t))}>
                    {t}
                  </button>
                ))}
              </Row>
              <Row label="Sets" hint="Set codes, like MH3, LTR">
                <input aria-label="Set codes" value={setsText} onChange={(e) => setSetsText(e.target.value)} placeholder="Any set" className={`${field} w-full`} />
              </Row>
              <Row label="Mana value">
                <input inputMode="numeric" aria-label="Lowest mana value" placeholder="From" defaultValue={rule.mvMin ?? ""} onChange={(e) => set({ mvMin: toNum(e.target.value) })} className={`${field} w-24`} />
                <input inputMode="numeric" aria-label="Highest mana value" placeholder="To" defaultValue={rule.mvMax ?? ""} onChange={(e) => set({ mvMax: toNum(e.target.value) })} className={`${field} w-24`} />
              </Row>
              <Row label="Finish">
                {(Object.keys(FINISH_RULE_LABELS) as FinishRule[]).map((f) => (
                  <button key={f} type="button" aria-pressed={rule.finish === f} onClick={() => set({ finish: f })} className={pill(rule.finish === f)}>
                    {FINISH_RULE_LABELS[f]}
                  </button>
                ))}
              </Row>
              <Row label="Name has">
                <input aria-label="Name has" value={rule.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} placeholder="Any name" className={`${field} w-full sm:w-64`} />
              </Row>
              <Row label="Only">
                <button type="button" aria-pressed={rule.gameChanger} onClick={() => set({ gameChanger: !rule.gameChanger })} className={pill(rule.gameChanger)}>
                  Game Changers
                </button>
              </Row>
            </>
          )}
        </div>
        <p className="mt-4 text-sm" aria-live="polite">
          <span className="font-medium">{describeRule({ ...rule, sets: parseSets(setsText) })}</span>
          <span className="opacity-75">
            {" "}
            · takes {n} {n === 1 ? "copy" : "copies"} now
          </span>
        </p>
        {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn min-h-11 px-4">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="btn btn-accent min-h-11 px-4 disabled:opacity-50">
            {busy ? "Saving…" : binder ? "Save rules" : "Make it"}
          </button>
        </div>
      </form>
    </GlassOverlay>
  );
}

/** For trade in a card sheet row: a toggle for one copy, else how many of these copies are for trade. */
export function TradeControl({ have, forTrade, onChange }: { have: number; forTrade: number; onChange: (n: number) => void }) {
  const on = forTrade > 0;
  if (have <= 1)
    return (
      <button type="button" aria-pressed={on} onClick={() => onChange(on ? 0 : 1)} className={`flex min-h-10 items-center gap-1 rounded-md border px-2 text-xs ${on ? "border-accent text-accent" : "border-foreground/20"}`}>
        <ArrowLeftRight size={13} aria-hidden />
        {on ? "For trade" : "Trade it"}
      </button>
    );
  return (
    <span className={`flex items-center gap-1 rounded-md border px-1 text-xs ${on ? "border-accent text-accent" : "border-foreground/20"}`}>
      <ArrowLeftRight size={13} aria-hidden className="ml-1" />
      <span className="hidden sm:inline">For trade</span>
      <button type="button" aria-label="One fewer for trade" disabled={forTrade <= 0} onClick={() => onChange(forTrade - 1)} className="min-h-10 min-w-9 disabled:opacity-40">
        −
      </button>
      <span className="w-5 text-center font-semibold tabular-nums">{forTrade}</span>
      <button type="button" aria-label="One more for trade" disabled={forTrade >= have} onClick={() => onChange(forTrade + 1)} className="min-h-10 min-w-9 disabled:opacity-40">
        +
      </button>
    </span>
  );
}
