"use client";

// Smart Cutter screen (v2, docs/spec.md → Smart Cutter): full-screen frosted glass like Bracket and Stats.
// The cutting-room floor lives only here (session storage for this tab, so a refresh keeps it); Apply saves every
// cut and swap as one edit: one Ctrl+Z, one Timeline entry labeled "Smart Cutter" with each card's reason.
import { useEffect, useMemo, useRef, useState } from "react";
import { candidateIssues, type ComboRow, type EvaluateInput } from "@/core/brackets/evaluate";
import { archetypeLabel, chooseArchetype, detectArchetypes, type CutterCard } from "@/core/cutter/archetype";
import { ARCHETYPES } from "@/core/cutter/archetypes";
import { cutReason } from "@/core/cutter/explain";
import { keepScores, suggestCuts, type CardScore, type CutterContext } from "@/core/cutter/score";
import { H2H_LIMIT } from "@/core/cutter/state";
import { pickSwap, pickTwoForOne, twoForOnePairs, type Pair, type SwapPick } from "@/core/cutter/swaps";
import { browserApi } from "@/api/browser";
import type { PoolCard } from "@/core/suggest/score";
import { roleColor } from "@/core/tags/pretty";
import { isLand } from "@/core/tags/roles";
import { GlassOverlay } from "./glass-overlay";
import { WhySheet, PowerTools } from "./cutter-tools";
import {
  type CutItem,
  type AddItem,
  type Floor,
  EMPTY,
  readFloor,
  writeFloor,
  pctText,
  plural,
  protectLabel,
  ArchetypeBar,
  CutTile,
  SwapLine,
  FloorBar,
} from "./cutter-parts";
import { type CutterPanelProps } from "./cutter-parts";
import { ChevronDown } from "@/components/icons/chevron-down";
import { ChevronRight } from "@/components/icons/chevron-right";
import { DnaIcon } from "@/components/icons/dna";
import { Lock } from "@/components/icons/lock";

export function CutterPanel(props: CutterPanelProps) {
  const { deckId, state, setState, prefs, setPrefs } = props;
  const [floor, setFloorState] = useState<Floor>(() => readFloor(deckId));
  const setFloor = (f: (x: Floor) => Floor) =>
    setFloorState((x) => {
      const next = f(x);
      writeFloor(deckId, next);
      return next;
    });
  const [why, setWhy] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [tool, setTool] = useState<"walk" | "h2h" | "two" | "whatif" | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [pickList, setPickList] = useState(false);

  // The deck as the cutter sees it, and with the floor taken out and swaps put in.
  const entries: CutterCard[] = useMemo(
    () =>
      props.lines.map((l) => ({
        card: l.card,
        quantity: l.quantity,
        commander: l.board === "commander",
        tags: props.tagsOf(l.card.oracle_id),
        roles: props.roleKeysOf(l),
      })),
    [props],
  );
  const lineOf = useMemo(() => new Map(props.lines.map((l) => [l.card.oracle_id, l])), [props.lines]);

  // Floor cards no longer on the mainboard (the deck changed in another tab) drop off.
  useEffect(() => {
    const onMain = new Set(props.lines.filter((l) => l.board === "main").map((l) => l.card.oracle_id));
    if (floor.cuts.some((c) => !onMain.has(c.oracle_id))) setFloor((f) => ({ ...f, cuts: f.cuts.filter((c) => onMain.has(c.oracle_id)) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.lines]);

  const working: CutterCard[] = useMemo(() => {
    const removed = new Map(floor.cuts.map((c) => [c.oracle_id, c.quantity]));
    const kept = entries.flatMap((e) => {
      const n = e.commander ? 0 : removed.get(e.card.oracle_id) ?? 0;
      return e.quantity - n > 0 ? [{ ...e, quantity: e.quantity - n }] : [];
    });
    const added = floor.adds.map((a) => ({ card: a.card, quantity: 1, commander: false, tags: a.card.tags, roles: props.rolesFor(a.card, a.card.tags) }));
    return [...kept, ...added];
  }, [entries, floor, props]);

  const allArchetypes = useMemo(() => [...ARCHETYPES, ...prefs.archetypes], [prefs.archetypes]);
  const ranked = useMemo(
    () => detectArchetypes({ cards: entries, tree: props.tree, combos: props.combos.length, archetypes: allArchetypes }),
    [entries, props.tree, props.combos.length, allArchetypes],
  );
  const { chosen, askToPick } = chooseArchetype(ranked, state.archetype);

  const ctx: CutterContext = useMemo(
    () => ({
      cards: working,
      roles: props.roles,
      tree: props.tree,
      themes: props.themesFor(working),
      themesFor: props.themesFor,
      keysOf: (c) => props.keysOf(c.tags),
      archetype: chosen.archetype,
      combos: props.combos,
      bracketFindings: props.bracketFindings,
      identity: props.identity,
      state,
      prefs,
    }),
    [working, props, chosen.archetype, state, prefs],
  );
  const plan = useMemo(() => suggestCuts(ctx), [ctx]);
  const scores = useMemo(() => keepScores(ctx), [ctx]);
  const scoreOf = useMemo(() => new Map(scores.map((s) => [s.entry.card.oracle_id, s])), [scores]);
  const onFloor = new Set(floor.cuts.map((c) => c.oracle_id));

  // ---------- floor actions ----------
  const cut = (s: CardScore, reason = cutReason(s)) => {
    const id = s.entry.card.oracle_id;
    setFloor((f) => {
      const have = f.cuts.find((c) => c.oracle_id === id);
      const max = entries.find((e) => e.card.oracle_id === id && !e.commander)?.quantity ?? 1;
      if (have) return have.quantity >= max ? f : { ...f, cuts: f.cuts.map((c) => (c.oracle_id === id ? { ...c, quantity: c.quantity + 1 } : c)) };
      return { ...f, cuts: [...f.cuts, { oracle_id: id, quantity: 1, reason }] };
    });
  };
  const restore = (id: string) =>
    setFloor((f) => ({
      cuts: f.cuts.filter((c) => c.oracle_id !== id),
      // A swap made for this card goes with it.
      adds: f.adds.filter((a) => !a.replaces.includes(id)),
    }));
  const swap = (pick: SwapPick, cuts: CardScore[]) => {
    setFloor((f) => ({
      cuts: [...f.cuts.filter((c) => !cuts.some((s) => s.entry.card.oracle_id === c.oracle_id)), ...cuts.map((s) => ({ oracle_id: s.entry.card.oracle_id, quantity: 1, reason: `${cutReason(s)} · swapped for ${pick.card.name}` }))],
      adds: pick.fromFloor ? f.adds : [...f.adds, { card: { ...pick.card, tags: pick.tags } as PoolCard, reason: `Swapped in for ${cuts.map((s) => s.entry.card.name).join(" and ")}`, replaces: pick.replaces }],
    }));
  };
  const removeAdd = (id: string) => setFloor((f) => ({ ...f, adds: f.adds.filter((a) => a.card.oracle_id !== id) }));
  const lock = (id: string, on: boolean) =>
    setState((s) => ({ ...s, locks: on ? [...new Set([...s.locks, id])] : s.locks.filter((x) => x !== id) }));
  const dismiss = (id: string, reason: string) => setState((s) => ({ ...s, dismissed: { ...s.dismissed, [id]: reason } }));
  const undismiss = (id: string) =>
    setState((s) => {
      const d = { ...s.dismissed };
      delete d[id];
      return { ...s, dismissed: d };
    });

  const apply = () => {
    const cuts: CutItem[] = floor.cuts.flatMap((c) => {
      const l = lineOf.get(c.oracle_id);
      return l ? [{ card: l.card, quantity: c.quantity, reason: c.reason }] : [];
    });
    const adds: AddItem[] = floor.adds.map((a) => ({ card: a.card, reason: a.reason }));
    if (props.onApply(cuts, adds, prefs.cutsToMaybe)) {
      setFloor(() => EMPTY);
      setMessage(`Applied: ${plural(cuts.reduce((n, c) => n + c.quantity, 0), "cut")}${adds.length ? `, ${plural(adds.length, "swap")}` : ""}. Ctrl+Z undoes it.`);
      setClosing(false);
    }
  };
  const pending = floor.cuts.length + floor.adds.length;
  const close = () => (pending ? setClosing(true) : props.onClose());

  // ---------- swaps: one-for-one at exactly 100, and 2-for-1 for power users ----------
  const api = browserApi();
  const poolCache = useRef(new Map<string, Promise<{ pool: PoolCard[]; combos: ComboRow[] } | { error: string }>>());
  const [swaps, setSwaps] = useState<{ key: string; picks: Record<string, SwapPick | null>; pairs: { pair: Pair; pick: SwapPick | null }[]; error?: string } | null>(null);
  const exactCuts = plan.mode === "exact" ? plan.cuts.map((c) => c.score) : [];
  // Power users' 2-for-1 pairs load with the swaps, so switching tool tabs doesn't fetch again.
  const pairs = useMemo(() => (prefs.power ? twoForOnePairs(scores) : []), [prefs.power, scores]);
  const swapKey = [...exactCuts.map((s) => s.entry.card.oracle_id), "|", ...pairs.flatMap((p) => [p.a.entry.card.oracle_id, p.b.entry.card.oracle_id])].join(",");
  useEffect(() => {
    if (!exactCuts.length && !pairs.length) return;
    let live = true;
    (async () => {
      const roleKeys = new Set([...exactCuts.flatMap((s) => s.facts.roles.map((r) => r.key)), ...pairs.flatMap((p) => p.roles)]);
      const slugs = new Set<string>();
      for (const r of props.roles) if (roleKeys.has(r.key) && r.tagSet) r.tagSet.forEach((t) => slugs.add(t));
      for (const s of exactCuts) if (!s.facts.roles.length) s.facts.themes.forEach((t) => slugs.add(t.slug));
      if (!slugs.size) return setSwaps({ key: swapKey, picks: {}, pairs: [] });
      const deckIds = [...new Set(props.lines.map((l) => l.card.oracle_id))];
      // The pool query is heavy (and can time out on a cold database), so each set of tags is asked for once per
      // visit: cutting, locking or restoring a card reshuffles the weakest three but usually not their roles.
      const cacheKey = `${[...slugs].sort().join(",")}|${[...deckIds].sort().join(",")}`;
      let load = poolCache.current.get(cacheKey);
      if (!load) {
        load = (async () => {
          const call = () =>
            api.suggest.pool({ p_slugs: [...slugs], p_identity: props.identity ? [...props.identity] : ["W", "U", "B", "R", "G"], p_exclude: deckIds, p_lands: false, p_tail: 60 });
          let res = await call();
          if (res.error && /timeout/i.test(res.error.message)) res = await call();
          if (res.error) return { error: res.error.message };
          const pool = (res.data ?? []) as PoolCard[];
          const c = await api.combos.within([...deckIds, ...pool.map((p) => p.oracle_id)]);
          return { pool, combos: c.error ? [] : ((c.data ?? []) as ComboRow[]) };
        })();
        poolCache.current.set(cacheKey, load);
      }
      const loaded = await load;
      if (!live) return;
      if ("error" in loaded) {
        poolCache.current.delete(cacheKey); // try again next time
        return setSwaps({ key: swapKey, picks: {}, pairs: [], error: `Couldn't load swaps: ${loaded.error}` });
      }
      const { pool, combos } = loaded;
      const deck: EvaluateInput = { ...props.bracket.deck, combos };
      const skip = (p: PoolCard) =>
        props.dismissedSuggestions.has(p.oracle_id) ||
        candidateIssues(deck, { line: { board: "main", quantity: 1, card: p }, tags: p.tags }, props.bracket.target).length > 0;
      const floorEntries = entries.filter((e) => onFloor.has(e.card.oracle_id));
      const opts = { rolesFor: props.rolesFor, skip, floor: floorEntries };
      // Each card gets its own swap: a card offered once isn't offered again for the next one.
      const offered = new Set<string>();
      const fresh = { ...opts, skip: (p: PoolCard) => offered.has(p.oracle_id) || skip(p) };
      const picks: Record<string, SwapPick | null> = {};
      for (const s of exactCuts) {
        const pick = pickSwap(ctx, s, pool, fresh);
        if (pick) offered.add(pick.card.oracle_id);
        picks[s.entry.card.oracle_id] = pick;
      }
      const twoForOne = pairs.map((pair) => {
        const pick = pickTwoForOne(ctx, pair, pool, fresh);
        if (pick) offered.add(pick.card.oracle_id);
        return { pair, pick };
      });
      setSwaps({ key: swapKey, picks, pairs: twoForOne });
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swapKey]);
  const swapsReady = swaps?.key === swapKey ? swaps : null;

  // ---------- render ----------
  const whyScore = why ? scoreOf.get(why) ?? null : null;
  const label = archetypeLabel(chosen);
  const headline =
    plan.mode === "over"
      ? `${plan.size} cards: cut ${plan.size - 100} to reach 100`
      : plan.mode === "exact"
        ? "100 cards: the 3 weakest, each with a swap"
        : `${plan.size} cards: ${plural(plan.need, "card")} to add`;

  return (
    <GlassOverlay label="Smart Cutter" paused={props.paused} onClose={close} onEscape={() => (why ? setWhy(null) : closing ? setClosing(false) : close())}>
      <div className="mx-auto max-w-5xl space-y-6 pb-40 text-sm">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="display text-3xl">Smart Cutter</h2>
            <p className="mt-1 text-base">{headline}</p>
            {message && <p className="mt-1 text-green-700 dark:text-green-400">{message}</p>}
            {props.saveError && <p className="mt-1 text-red-400">{props.saveError}</p>}
          </div>
          <button type="button" autoFocus onClick={close} className="btn shrink-0">
            Close
          </button>
        </div>

        <ArchetypeBar
          chosen={chosen}
          label={label}
          ranked={ranked}
          state={state}
          askToPick={askToPick}
          pickList={pickList}
          onPickList={setPickList}
          onAnswer={(next) => setState((s) => ({ ...s, archetype: next }))}
        />

        {plan.mode === "under" ? (
          <section className="panel space-y-3 p-4">
            <h3 className="eyebrow">Nothing to cut yet</h3>
            <p>Add {plural(plan.need, "more card")} first. These roles are under target:</p>
            {plan.under.length ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {plan.under.map((r) => (
                  <li key={r.key} className="flex items-center justify-between gap-2 rounded-lg border border-foreground/15 px-3 py-2">
                    <span>
                      <span className="font-semibold" style={{ color: roleColor(r.name) }}>
                        {r.name}
                      </span>{" "}
                      {r.count} / {r.target}
                    </span>
                    <button type="button" className="btn min-h-11" onClick={() => props.onSuggestRole(r.key)}>
                      <DnaIcon size={16} />
                      Suggest
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="opacity-75">Every role is on target: any card that fits your themes will do.</p>
            )}
          </section>
        ) : (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="eyebrow">{plan.mode === "over" ? "Suggested cuts" : "Weakest cards"}</h3>
              {plan.mode === "over" && plan.cuts.length > 1 && (
                <button type="button" className="btn btn-accent min-h-11" onClick={() => plan.cuts.forEach((c) => cut(c.score))}>
                  Cut all {plan.cuts.length}
                </button>
              )}
            </div>
            {!plan.cuts.length ? (
              <p className="panel p-4 opacity-85">
                Nothing safe to cut: every card left either holds a role at its target, is locked, is a combo piece or is a land. Lower a
                role target, or cut by hand from &quot;Every card&quot; below.
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {plan.cuts.map(({ score: s }) => (
                  <CutTile key={s.entry.card.oracle_id} score={s} onWhy={() => setWhy(s.entry.card.oracle_id)}>
                    <button type="button" className="btn btn-accent min-h-11 w-full" onClick={() => cut(s)}>
                      Cut
                    </button>
                    {plan.mode === "exact" && (
                      <SwapLine
                        pick={swapsReady ? swapsReady.picks[s.entry.card.oracle_id] : undefined}
                        error={swapsReady?.error}
                        onSwap={(p) => swap(p, [s])}
                      />
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" className="btn min-h-11 px-2 text-xs" onClick={() => lock(s.entry.card.oracle_id, true)} title="Never suggest cutting this card">
                        <Lock size={14} aria-hidden />
                        Keep
                      </button>
                      <button
                        type="button"
                        className="btn min-h-11 px-2 text-xs"
                        onClick={() => (prefs.power ? setWhy(s.entry.card.oracle_id) : dismiss(s.entry.card.oracle_id, ""))}
                        title={prefs.power ? "Pick a reason" : "Stop suggesting this card"}
                      >
                        Not a cut
                      </button>
                    </div>
                  </CutTile>
                ))}
              </ul>
            )}
          </section>
        )}

        {prefs.power && (
          <PowerTools
            tool={tool}
            onTool={setTool}
            ctx={ctx}
            scores={scores}
            entries={entries}
            roles={props.roles}
            onFloor={onFloor}
            state={state}
            pairs={swapsReady?.pairs ?? null}
            swapError={swapsReady?.error}
            onCut={cut}
            onWhy={setWhy}
            onSwap={swap}
            onH2h={(winner, loser) => setState((s) => ({ ...s, h2h: [...s.h2h, [winner, loser] as [string, string]].slice(-H2H_LIMIT) }))}
          />
        )}

        <section>
          <button type="button" className="eyebrow min-h-11" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
            {showAll ? <ChevronDown size={16} aria-hidden className="mr-1 inline-block align-[-3px]" /> : <ChevronRight size={16} aria-hidden className="mr-1 inline-block align-[-3px]" />}Every card, weakest first
          </button>
          {showAll && (
            <ul className="mt-2 divide-y divide-foreground/10 rounded-lg border border-foreground/15">
              {scores
                .filter((s) => !s.entry.commander && !isLand(s.entry.card.type_line))
                .sort((a, b) => a.keep - b.keep)
                .map((s) => (
                  <li key={s.entry.card.oracle_id} className="flex items-center gap-2 px-3 py-1.5">
                    <button type="button" className="min-h-11 min-w-0 flex-1 truncate text-left" onClick={() => setWhy(s.entry.card.oracle_id)}>
                      <span className="mr-2 inline-block w-8 text-right tabular-nums opacity-70">{pctText(s.keep)}</span>
                      {s.entry.card.name}
                      {s.protect && <span className="ml-2 text-xs opacity-60">{protectLabel(s)}</span>}
                    </button>
                    {onFloor.has(s.entry.card.oracle_id) ? (
                      <span className="text-xs opacity-60">on the floor</span>
                    ) : (
                      <button type="button" className="btn min-h-11 px-3 text-xs" onClick={() => cut(s, `Cut by hand · ${cutReason(s)}`)}>
                        Cut
                      </button>
                    )}
                  </li>
                ))}
            </ul>
          )}
        </section>

        {Object.keys(state.dismissed).length > 0 && (
          <section>
            <h3 className="eyebrow mb-2">Not cuts ({Object.keys(state.dismissed).length})</h3>
            <ul className="flex flex-wrap gap-2">
              {Object.entries(state.dismissed).map(([id, reason]) => (
                <li key={id} className="flex items-center gap-2 rounded-lg border border-foreground/15 px-3 py-1">
                  {lineOf.get(id)?.card.name ?? "A card no longer in the deck"}
                  {reason && <span className="text-xs opacity-60">({reason})</span>}
                  <button type="button" className="min-h-9 text-xs text-accent" onClick={() => undismiss(id)}>
                    Bring back
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <FloorBar
        floor={floor}
        lineOf={lineOf}
        toMaybe={prefs.cutsToMaybe}
        onToMaybe={(on) => setPrefs((p) => ({ ...p, cutsToMaybe: on }))}
        onRestore={restore}
        onRemoveAdd={removeAdd}
        onApply={apply}
        onDiscard={() => setFloor(() => EMPTY)}
      />

      {whyScore && (
        <WhySheet
          score={whyScore}
          ctx={ctx}
          archetypeName={label}
          power={prefs.power}
          locked={state.locks.includes(whyScore.entry.card.oracle_id)}
          dismissed={whyScore.entry.card.oracle_id in state.dismissed}
          curveOverride={state.curve[whyScore.entry.card.oracle_id]}
          onFloor={onFloor.has(whyScore.entry.card.oracle_id)}
          onCut={() => cut(whyScore)}
          onRestore={() => restore(whyScore.entry.card.oracle_id)}
          onLock={(on) => lock(whyScore.entry.card.oracle_id, on)}
          onDismiss={(reason) => {
            dismiss(whyScore.entry.card.oracle_id, reason);
            setWhy(null);
          }}
          onUndismiss={() => undismiss(whyScore.entry.card.oracle_id)}
          onCurve={(v) =>
            setState((s) => {
              const curve = { ...s.curve };
              if (v) curve[whyScore.entry.card.oracle_id] = v;
              else delete curve[whyScore.entry.card.oracle_id];
              return { ...s, curve };
            })
          }
          onOpenCard={() => {
            const l = lineOf.get(whyScore.entry.card.oracle_id);
            if (l) props.onOpenCard(l);
          }}
          onClose={() => setWhy(null)}
        />
      )}

      {closing && (
        <div role="alertdialog" aria-label="Unapplied cuts" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={(e) => e.target === e.currentTarget && setClosing(false)}>
          <div className="panel w-full max-w-md space-y-3 bg-panel-raised p-5">
            <h3 className="display text-xl">Apply {plural(floor.cuts.length + floor.adds.length, "change")}?</h3>
            <p className="opacity-85">The cutting-room floor goes away when you leave. Apply saves it as one edit (Ctrl+Z undoes it).</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <button type="button" className="btn btn-accent min-h-11" onClick={() => (apply(), props.onClose())}>
                Apply
              </button>
              <button
                type="button"
                className="btn min-h-11"
                onClick={() => {
                  setFloor(() => EMPTY);
                  props.onClose();
                }}
              >
                Discard
              </button>
              <button type="button" className="btn min-h-11" onClick={() => setClosing(false)}>
                Keep editing
              </button>
            </div>
          </div>
        </div>
      )}
    </GlassOverlay>
  );
}
