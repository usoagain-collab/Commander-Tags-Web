"use client";

// Smart Cutter: the why sheet and the power user tools (split from cutter-panel.tsx, refactor M5a).
import { useState } from "react";
import { CURVE_LABELS, effectiveCurve, cheatTargets, type CutterCard } from "@/core/cutter/archetype";
import { cutReason, explainCut } from "@/core/cutter/explain";
import { roleCountsOf, type CardScore, type CutterContext } from "@/core/cutter/score";
import { DISMISS_REASONS, type CutterState } from "@/core/cutter/state";
import { type Pair, type SwapPick } from "@/core/cutter/swaps";
import { roleColor } from "@/core/tags/pretty";
import { isLand, type ResolvedRole } from "@/core/tags/roles";
import { pctText, plural, protectLabel } from "./cutter-parts";
import { ArrowLeftRight } from "@/components/icons/arrow-left-right";
import { Lock } from "@/components/icons/lock";
import { LockOpen } from "@/components/icons/lock-open";
import { TriangleAlert } from "@/components/icons/triangle-alert";

// ---------- why ----------

export function WhySheet(props: {
  score: CardScore;
  ctx: CutterContext;
  archetypeName: string;
  power: boolean;
  locked: boolean;
  dismissed: boolean;
  curveOverride?: "curve" | "cheat";
  onFloor: boolean;
  onCut: () => void;
  onRestore: () => void;
  onLock: (on: boolean) => void;
  onDismiss: (reason: string) => void;
  onUndismiss: () => void;
  onCurve: (v: "curve" | "cheat" | null) => void;
  onOpenCard: () => void;
  onClose: () => void;
}) {
  const s = props.score;
  const c = s.entry.card;
  const e = explainCut(s, props.ctx.archetype, props.archetypeName);
  const [reason, setReason] = useState<string>(DISMISS_REASONS[0]);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-6" onClick={(ev) => ev.target === ev.currentTarget && props.onClose()}>
      <div role="dialog" aria-label={`Why ${c.name}`} className="panel max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-b-none bg-panel-raised p-5 sm:rounded-b-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="display text-2xl">{c.name}</h3>
            <p className="opacity-75">
              Keep score {pctText(s.keep)} of 100{s.protect ? ` · ${s.protect.detail}` : ""}
            </p>
          </div>
          <button type="button" className="btn shrink-0" onClick={props.onClose}>
            Close
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-[160px_1fr]">
          <button type="button" onClick={props.onOpenCard} title="Open the card" className="mx-auto block w-40">
            {c.image_normal ? <img src={c.image_normal} alt={c.name} className="w-full rounded-[4.75%/3.5%] shadow" /> : <span>{c.name}</span>}
          </button>
          <div className="space-y-3">
            <div>
              <h4 className="eyebrow mb-1">What it does for the deck</h4>
              {e.hits.length ? (
                <ul className="space-y-0.5">
                  {e.hits.map((h) => (
                    <li key={h.label}>
                      <span className="font-semibold">{h.label}</span> <span className="opacity-80">{h.text}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="opacity-80">No role and none of your top themes.</p>
              )}
            </div>
            <p>
              <span className="eyebrow mr-1">In its role</span> {e.rank}
            </p>
            <p>
              <span className="eyebrow mr-1">Curve</span> {e.curve}
            </p>
            {e.flags.length > 0 && (
              <ul className="text-amber-800 dark:text-amber-300">
                {e.flags.map((f) => (
                  <li key={f}><TriangleAlert size={12} aria-hidden className="mr-1 inline-block align-[-2px]" />{f}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="mt-4">
          <h4 className="eyebrow mb-1">Score breakdown</h4>
          <ul className="space-y-1.5">
            {e.parts.map((p) => (
              <li key={p.part} className="grid grid-cols-[110px_60px_1fr] items-center gap-2">
                <span>{p.label}</span>
                <span className="h-2 overflow-hidden rounded bg-foreground/10" aria-label={`${pctText(p.value)} of 100`}>
                  <span className="block h-full bg-accent" style={{ width: `${Math.round(p.value * 100)}%` }} />
                </span>
                <span className="opacity-80">{p.text}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-5 grid gap-2 sm:grid-cols-3">
          {props.onFloor ? (
            <button type="button" className="btn min-h-11" onClick={props.onRestore}>
              Restore
            </button>
          ) : (
            !s.entry.commander && (
              <button type="button" className="btn btn-accent min-h-11" onClick={props.onCut}>
                Cut
              </button>
            )
          )}
          <button type="button" className="btn min-h-11" onClick={() => props.onLock(!props.locked)}>
            {props.locked ? <LockOpen size={16} aria-hidden /> : <Lock size={16} aria-hidden />}
            {props.locked ? "Unlock" : "Never suggest"}
          </button>
          {props.dismissed ? (
            <button type="button" className="btn min-h-11" onClick={props.onUndismiss}>
              Suggest it again
            </button>
          ) : props.power ? (
            <div className="flex gap-1">
              <select value={reason} onChange={(ev) => setReason(ev.target.value)} aria-label="Why it isn't a cut" className="min-h-11 min-w-0 flex-1 rounded-lg border border-foreground/20 bg-background px-1">
                {DISMISS_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <button type="button" className="btn min-h-11 px-2" onClick={() => props.onDismiss(reason)}>
                Not a cut
              </button>
            </div>
          ) : (
            <button type="button" className="btn min-h-11" onClick={() => props.onDismiss("")}>
              Not a cut
            </button>
          )}
        </div>
        {props.power && !isLand(c.type_line) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="opacity-75">On the curve:</span>
            {(["auto", "curve", "cheat"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={(props.curveOverride ?? "auto") === v}
                onClick={() => props.onCurve(v === "auto" ? null : v)}
                className={`min-h-11 rounded-lg border px-3 ${(props.curveOverride ?? "auto") === v ? "border-accent bg-accent text-accent-ink" : "border-foreground/20"}`}
              >
                {v === "auto" ? "Automatic" : v === "curve" ? "Count it" : "Cheated in"}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- power user tools ----------

export function PowerTools(props: {
  tool: "walk" | "h2h" | "two" | "whatif" | null;
  onTool: (t: "walk" | "h2h" | "two" | "whatif" | null) => void;
  ctx: CutterContext;
  scores: CardScore[];
  entries: CutterCard[];
  roles: ResolvedRole[];
  onFloor: Set<string>;
  state: CutterState;
  pairs: { pair: Pair; pick: SwapPick | null }[] | null;
  swapError?: string;
  onCut: (s: CardScore, reason?: string) => void;
  onWhy: (id: string) => void;
  onSwap: (p: SwapPick, cuts: CardScore[]) => void;
  onH2h: (winner: string, loser: string) => void;
}) {
  const tabs = [
    ["walk", "Walkthrough"],
    ["h2h", "Head to head"],
    ["two", "2-for-1 swaps"],
    ["whatif", "What-if"],
  ] as const;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Power user tools">
        {tabs.map(([k, name]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={props.tool === k}
            onClick={() => props.onTool(props.tool === k ? null : k)}
            className={`min-h-11 rounded-lg border px-3 ${props.tool === k ? "border-accent bg-accent text-accent-ink" : "border-foreground/20"}`}
          >
            {name}
          </button>
        ))}
      </div>
      {props.tool === "walk" && <Walkthrough {...props} />}
      {props.tool === "h2h" && <HeadToHead {...props} />}
      {props.tool === "two" && (
        <div className="panel space-y-2 p-4">
          <p className="opacity-80">Two cards that each fill one role, swapped for one card that fills both.</p>
          {props.swapError ? (
            <p className="text-red-400">{props.swapError}</p>
          ) : !props.pairs ? (
            <p className="opacity-60">Looking for swaps…</p>
          ) : !props.pairs.some((p) => p.pick) ? (
            <p className="opacity-70">No card found that fills both roles of any pair and scores higher.</p>
          ) : (
            <ul className="space-y-2">
              {props.pairs
                .filter((p) => p.pick)
                .map(({ pair, pick }) => (
                  <li key={pair.a.entry.card.oracle_id + pair.b.entry.card.oracle_id} className="flex flex-wrap items-center gap-2 rounded-lg border border-foreground/15 px-3 py-2">
                    <span className="min-w-0 flex-1">
                      Cut <strong>{pair.a.entry.card.name}</strong> ({pair.a.facts.roles[0].name}) and <strong>{pair.b.entry.card.name}</strong> ({pair.b.facts.roles[0].name}), add{" "}
                      <strong>{pick!.card.name}</strong>
                    </span>
                    <button type="button" className="btn min-h-11" onClick={() => props.onSwap(pick!, [pair.a, pair.b])}>
                      <ArrowLeftRight size={16} aria-hidden />
                      Swap
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}
      {props.tool === "whatif" && <WhatIf {...props} />}
    </section>
  );
}

export function Walkthrough(props: { ctx: CutterContext; scores: CardScore[]; roles: ResolvedRole[]; onFloor: Set<string>; onCut: (s: CardScore, reason?: string) => void; onWhy: (id: string) => void }) {
  const counts = roleCountsOf(props.ctx.cards);
  const over = props.roles.filter((r) => !r.land && (counts[r.key] ?? 0) > r.target);
  const [i, setI] = useState(0);
  if (!over.length) return <p className="panel p-4 opacity-80">No role is over its target.</p>;
  const role = over[Math.min(i, over.length - 1)];
  const inRole = props.scores.filter((s) => !s.entry.commander && s.entry.roles.includes(role.key)).sort((a, b) => a.keep - b.keep);
  return (
    <div className="panel space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <span className="font-semibold" style={{ color: roleColor(role.name) }}>
            {role.name}
          </span>{" "}
          {counts[role.key]} / {role.target}: {counts[role.key] - role.target} over · role {Math.min(i, over.length - 1) + 1} of {over.length}
        </p>
        <div className="flex gap-2">
          <button type="button" className="btn min-h-11" disabled={i === 0} onClick={() => setI((n) => Math.max(0, n - 1))}>
            ‹ Back
          </button>
          <button type="button" className="btn min-h-11" disabled={i >= over.length - 1} onClick={() => setI((n) => n + 1)}>
            Next role ›
          </button>
        </div>
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {inRole.map((s, k) => (
          <li key={s.entry.card.oracle_id} className={`space-y-1 rounded-lg p-1 ${k === 0 && !s.protect ? "ring-2 ring-red-400" : ""}`}>
            <button type="button" onClick={() => props.onWhy(s.entry.card.oracle_id)} className="block w-full">
              {s.entry.card.image_normal ? <img src={s.entry.card.image_normal} alt={s.entry.card.name} loading="lazy" className="w-full rounded-[4.75%/3.5%]" /> : s.entry.card.name}
            </button>
            <p className="text-xs">keep {pctText(s.keep)}{s.protect ? ` · ${protectLabel(s)}` : k === 0 ? " · weakest" : ""}</p>
            {!s.protect && !props.onFloor.has(s.entry.card.oracle_id) && (
              <button type="button" className="btn min-h-11 w-full text-xs" onClick={() => props.onCut(s, `Walkthrough · ${cutReason(s)}`)}>
                Cut
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HeadToHead(props: { scores: CardScore[]; roles: ResolvedRole[]; state: CutterState; onH2h: (w: string, l: string) => void; onWhy: (id: string) => void }) {
  // The pair compared least so far among same-role cards with the closest keep scores.
  const seen = new Map<string, number>();
  for (const [a, b] of props.state.h2h) {
    const k = [a, b].sort().join("|");
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  let best: { a: CardScore; b: CardScore; role: string; cost: number } | null = null;
  for (const r of props.roles) {
    if (r.land) continue;
    const list = props.scores.filter((s) => !s.entry.commander && s.entry.roles.includes(r.key)).sort((x, y) => x.keep - y.keep);
    for (let i = 0; i + 1 < list.length; i++) {
      const [a, b] = [list[i], list[i + 1]];
      const cost = (seen.get([a.entry.card.oracle_id, b.entry.card.oracle_id].sort().join("|")) ?? 0) * 10 + Math.abs(a.keep - b.keep);
      if (!best || cost < best.cost) best = { a, b, role: r.name, cost };
    }
  }
  if (!best) return <p className="panel p-4 opacity-80">No role has two cards to compare yet.</p>;
  const { a, b, role } = best;
  return (
    <div className="panel space-y-3 p-4">
      <p>
        Two {role} cards. <strong>Which one stays?</strong> <span className="opacity-70">({plural(props.state.h2h.length, "pick")} so far; they count toward &quot;weakest in role&quot;)</span>
      </p>
      <div className="grid grid-cols-2 gap-4 sm:max-w-md">
        {[a, b].map((s, k) => (
          <div key={s.entry.card.oracle_id} className="space-y-2">
            <button type="button" onClick={() => props.onWhy(s.entry.card.oracle_id)} className="block w-full">
              {s.entry.card.image_normal ? <img src={s.entry.card.image_normal} alt={s.entry.card.name} className="w-full rounded-[4.75%/3.5%]" /> : s.entry.card.name}
            </button>
            <button type="button" className="btn btn-accent min-h-11 w-full" onClick={() => props.onH2h(s.entry.card.oracle_id, (k ? a : b).entry.card.oracle_id)}>
              Keep this one
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function WhatIf(props: { ctx: CutterContext; entries: CutterCard[]; roles: ResolvedRole[] }) {
  const before = roleCountsOf(props.entries);
  const after = roleCountsOf(props.ctx.cards);
  const cheatBefore = cheatTargets(props.entries, props.ctx.tree, props.ctx.archetype, props.ctx.state?.curve);
  const cheatAfter = cheatTargets(props.ctx.cards, props.ctx.tree, props.ctx.archetype, props.ctx.state?.curve);
  const curveBefore = effectiveCurve(props.entries, cheatBefore.targets);
  const curveAfter = effectiveCurve(props.ctx.cards, cheatAfter.targets);
  const max = Math.max(1, ...props.ctx.archetype.curve, ...curveBefore.shares, ...curveAfter.shares);
  return (
    <div className="panel grid gap-6 p-4 sm:grid-cols-2">
      <div>
        <h4 className="eyebrow mb-2">Roles: now → after the floor</h4>
        <ul className="space-y-1">
          {props.roles.map((r) => {
            const a = after[r.key] ?? 0;
            return (
              <li key={r.key} className="flex items-center justify-between gap-2">
                <span style={{ color: roleColor(r.name) }}>{r.name}</span>
                <span className={a < r.target ? "text-amber-700 dark:text-amber-300" : a === r.target ? "text-green-700 dark:text-green-400" : "opacity-80"}>
                  {before[r.key] ?? 0} → {a} / {r.target}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <div>
        <h4 className="eyebrow mb-2">Curve (share of spells): now, after, expected</h4>
        <div className="flex h-40 items-end gap-2">
          {CURVE_LABELS.map((lbl, b) => (
            <div key={lbl} className="flex flex-1 flex-col items-center gap-1">
              <div className="flex h-32 w-full items-end gap-0.5">
                <span className="flex-1 rounded-t bg-foreground/30" style={{ height: `${(curveBefore.shares[b] / max) * 100}%` }} title={`Now ${Math.round(curveBefore.shares[b])}%`} />
                <span className="flex-1 rounded-t bg-accent" style={{ height: `${(curveAfter.shares[b] / max) * 100}%` }} title={`After ${Math.round(curveAfter.shares[b])}%`} />
                <span className="flex-1 rounded-t border border-dashed border-foreground/50" style={{ height: `${(props.ctx.archetype.curve[b] / max) * 100}%` }} title={`Expected ${props.ctx.archetype.curve[b]}%`} />
              </div>
              <span className="text-xs">{lbl}</span>
            </div>
          ))}
        </div>
        <p className="mt-1 text-xs opacity-70">Grey: now · teal: after · dashed: what {props.ctx.archetype.name} expects</p>
      </div>
    </div>
  );
}
