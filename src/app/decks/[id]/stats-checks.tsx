"use client";

// Stats screen: deck health, mana checkup, commander on curve and opening hands (split from stats-panel.tsx, refactor M5a).
import { useMemo } from "react";
import type { DeckLine } from "@/core/deck/model";
import { isSpell } from "@/core/deck/stats";
import { handStats, sampleHand } from "@/core/deck/hand-stats";
import { COMMANDER_TURN, commanderTurn, curveCard, rampStep } from "@/core/deck/commander-turn";
import { isArtifactRamp, landAdvice, rampRisk, tappedLands } from "@/core/deck/mana-checkup";
import { deckHealth } from "@/core/deck/health";
import { pct, type Selection, matching, type Shared, Section, pressable, BarRow } from "./stats-shared";
import { TriangleAlert } from "@/components/icons/triangle-alert";

export type Checks = {
  advice: ReturnType<typeof landAdvice>;
  tapped: ReturnType<typeof tappedLands> | null;
  risk: ReturnType<typeof rampRisk>;
  health: ReturnType<typeof deckHealth>;
};

export const healthTone = (n: number) => (n >= 80 ? "text-green-700 dark:text-green-400" : n >= 60 ? "text-amber-700 dark:text-amber-400" : "text-red-700 dark:text-red-400");

export const healthBar = (n: number) => (n >= 80 ? "bg-green-600" : n >= 60 ? "bg-amber-500" : "bg-red-500");

/** V3 deck health score: one number, and a bar per check so you can see where the points went. */
export function DeckHealth({ health }: Shared & { health: Checks["health"] }) {
  return (
    <Section title="Deck health" note="A rough guide built from your role targets, land count, curve, colors and tapped lands. Not a power rating.">
      <p className="mb-3 flex items-baseline gap-2">
        <span className={`display text-4xl tabular-nums ${healthTone(health.score)}`}>{health.score}</span>
        <span className="opacity-70">out of 100</span>
      </p>
      <ul className="space-y-1">
        {health.parts.map((p) => {
          return (
            <li key={p.key}>
              <BarRow
                label={p.label}
                share={p.score / 100}
                value={`${p.score}`}
                barClass={healthBar(p.score)}
                on={false}
                disabled
                onClick={() => {}}
              />
              <p className="px-1 text-xs opacity-70">{p.detail}</p>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** V3 mana base checkup: a land count from the curve and cheap ramp, tapped lands, and artifact-heavy ramp. */
export function ManaCheckup({
  lines,
  selected,
  onSelect,
  checks,
  isRamp,
  isHelper,
  landTarget,
  onSetLandTarget,
}: Shared & { checks: Checks; isRamp: (l: DeckLine) => boolean; isHelper: (l: DeckLine) => boolean; landTarget?: number; onSetLandTarget?: (n: number) => void }) {
  const { advice, tapped, risk } = checks;
  const gap = advice.lands - advice.recommended;
  const copies = (ls: DeckLine[]) => ls.reduce((n, l) => n + l.quantity, 0);
  const isCheap = (l: DeckLine) => isSpell(l) && l.card.mana_value <= 2;
  return (
    <Section title="Mana base checkup" note="Lands suggested from your curve and cheap ramp, using Frank Karsten's formula for 99-card decks.">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span>
          <span className="display text-3xl tabular-nums">{advice.recommended}</span> <span className="opacity-75">lands suggested</span>
        </span>
        <span className={gap === 0 ? "opacity-75" : "text-amber-700 dark:text-amber-400"}>
          You have {advice.lands}
          {gap !== 0 && ` (${Math.abs(gap)} ${gap < 0 ? "short" : "over"})`}
        </span>
      </div>
      <p className="mb-2 text-xs opacity-70">
        Average mana value {advice.average.toFixed(2)}, and {advice.cheap} cheap ramp or draw {advice.cheap === 1 ? "card" : "cards"} (mana value 2 or less), each worth about a quarter of a land.
      </p>
      {onSetLandTarget && landTarget !== undefined && landTarget !== advice.recommended && (
        <button type="button" onClick={() => onSetLandTarget(advice.recommended)} className="btn mb-3">
          Set Lands target to {advice.recommended} (now {landTarget})
        </button>
      )}
      <BarRow
        label="Cheap helpers"
        share={advice.cheap / 15}
        value={`${advice.cheap}`}
        barClass="bg-foreground/50"
        on={selected === "mana:cheap"}
        disabled={!advice.cheap}
        onClick={() => onSelect(matching("mana:cheap", "Cheap ramp and draw", (l) => isCheap(l) && isHelper(l), { note: "Ramp or card advantage at mana value 2 or less.", detail: (l) => `MV ${l.card.mana_value}` }))}
      />
      <div className="mt-3 border-t border-foreground/15 pt-3">
        <h4 className="mb-1 font-medium">Lands that enter tapped</h4>
        {!tapped ? (
          <p className="text-xs opacity-70">Reading your lands…</p>
        ) : (
          <>
            <BarRow
              label="Always"
              share={copies(tapped.always) / Math.max(1, advice.lands)}
              value={`${copies(tapped.always)}`}
              barClass={copies(tapped.always) > 2 ? "bg-amber-500" : "bg-foreground/50"}
              on={selected === "mana:tapped"}
              disabled={!tapped.always.length}
              onClick={() => onSelect({ key: "mana:tapped", title: "Always enter tapped", note: "Each one costs you a turn's mana when you play it.", list: () => tapped.always.map((line) => ({ line })) })}
            />
            <BarRow
              label="Sometimes"
              share={copies(tapped.sometimes) / Math.max(1, advice.lands)}
              value={`${copies(tapped.sometimes)}`}
              barClass="bg-foreground/30"
              on={selected === "mana:maybe-tapped"}
              disabled={!tapped.sometimes.length}
              onClick={() => onSelect({ key: "mana:maybe-tapped", title: "Sometimes enter tapped", note: "Check lands, shock lands, fast and slow lands: untapped when their condition is met.", list: () => tapped.sometimes.map((line) => ({ line })) })}
            />
          </>
        )}
      </div>
      <div className="mt-3 border-t border-foreground/15 pt-3">
        <h4 className="mb-1 font-medium">Ramp an artifact wipe would hit</h4>
        <BarRow
          label="Artifact ramp"
          share={risk.ramp ? risk.artifacts / risk.ramp : 0}
          value={`${risk.artifacts} / ${risk.ramp}`}
          barClass={risk.risky ? "bg-amber-500" : "bg-foreground/50"}
          on={selected === "mana:rocks"}
          disabled={!risk.artifacts}
          onClick={() => onSelect(matching("mana:rocks", "Artifact ramp", (l) => isRamp(l) && isArtifactRamp(l)))}
        />
        {risk.risky && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400"><TriangleAlert size={12} aria-hidden className="mr-1 inline-block align-[-2px]" />Most of your ramp is artifacts, so one artifact wipe would take most of it. Land ramp or mana creatures spread the risk.</p>}
      </div>
      {lines.length < 60 && <p className="mt-3 text-xs opacity-70">The suggestion settles once the deck is close to 100 cards.</p>}
    </Section>
  );
}

/**
 * Commander on curve (v2, DefCat lesson 2): how often the commander can come down on the turn its mana value says,
 * from 1,000 sample games (mana only), and how the ramp lines up with its cost.
 */
export function CommanderOnCurve({ lines, selected, onSelect, isRamp }: Shared & { isRamp: (l: DeckLine) => boolean }) {
  const commanders = lines.filter((l) => l.board === "commander");
  const main = lines.filter((l) => l.board === "main");
  const library = main.map((l) => curveCard(l, isRamp(l)));
  const key = library.map((c) => `${c.land ? 1 : 0}${c.mv}.${c.tap}.${c.once}${c.now ? 1 : 0}x${c.quantity}`).join(",") + commanders.map((c) => c.card.mana_value).join("|");
  const results = useMemo(
    () => commanders.map((c) => ({ line: c, turn: commanderTurn(library, c.card.mana_value) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  if (!commanders.length) return null;

  return (
    <Section title="Commander on curve" note={`${COMMANDER_TURN.games.toLocaleString()} sample games: one land a turn, ramp cast when it fits. Colors, tax and mulligans aren't counted.`}>
      {results.map(({ line, turn }) => {
        const mv = turn.mv;
        const step = rampStep(lines, isRamp, mv);
        const onTime = Math.max(1, mv);
        const turns = [onTime, onTime + 1, onTime + 2].filter((t) => t <= COMMANDER_TURN.maxTurn);
        const stepKey = `step:${line.card.oracle_id}`;
        const lateKey = `late:${line.card.oracle_id}`;
        return (
          <div key={line.card.oracle_id} className="mb-3 last:mb-0">
            {commanders.length > 1 && <p className="mb-1 font-medium">{line.card.name}</p>}
            {turn.games === 0 ? (
              <p className="opacity-70">Add more cards to simulate games.</p>
            ) : (
              <>
                <table className="w-full text-left tabular-nums">
                  <thead>
                    <tr className="text-xs opacity-70">
                      <th className="py-1 font-normal">Cast by</th>
                      <th className="py-1 font-normal">On the play</th>
                      <th className="py-1 font-normal">On the draw</th>
                    </tr>
                  </thead>
                  <tbody>
                    {turns.map((t) => (
                      <tr key={t} className="border-t border-foreground/10">
                        <td className="py-1.5">
                          Turn {t}
                          {t === onTime && <span className="opacity-60"> (on curve)</span>}
                        </td>
                        <td className={`py-1.5 ${t === onTime ? "font-semibold" : ""}`}>{pct(turn.play[t])}</td>
                        <td className={`py-1.5 ${t === onTime ? "font-semibold" : ""}`}>{pct(turn.draw[t])}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {mv >= 3 && (
                  <div className="mt-3 space-y-1">
                    <p className="text-xs opacity-70">
                      Ramp steps toward a {mv}-drop: {step.pattern.join(" → ")}. Ramp that costs {mv - 2} or {mv - 1} lands it a turn early.
                    </p>
                    <button
                      type="button"
                      aria-pressed={selected === stepKey}
                      onClick={() => onSelect({ ...matching(stepKey, `Ramp on the step (mana value ${mv - 2} or ${mv - 1})`, (l) => step.onStep.some((x) => x.card.oracle_id === l.card.oracle_id)) })}
                      className={`block min-h-9 w-full px-2 text-left ${pressable(selected === stepKey)}`}
                    >
                      On the step: <strong>{step.onStep.reduce((n, l) => n + l.quantity, 0)}</strong> ramp cards
                    </button>
                    {step.tooLate.length > 0 && (
                      <button
                        type="button"
                        aria-pressed={selected === lateKey}
                        onClick={() =>
                          onSelect(
                            matching(lateKey, `Ramp costing ${mv} or more`, (l) => step.tooLate.some((x) => x.card.oracle_id === l.card.oracle_id), {
                              note: `On that turn you could cast ${line.card.name} instead. Fine if it does more than ramp.`,
                            }),
                          )
                        }
                        className={`block min-h-9 w-full px-2 text-left text-amber-700 dark:text-amber-400 ${pressable(selected === lateKey)}`}
                      >
                        <TriangleAlert size={12} aria-hidden className="mr-1 inline-block align-[-2px]" />
                        {step.tooLate.reduce((n, l) => n + l.quantity, 0)} ramp cards cost {mv} or more, as much as your commander
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
    </Section>
  );
}

/** Opening-hand stats (6d): 1,000 shuffles of the library (the commander starts in the command zone). */
export function OpeningHands({ lines, selected, onSelect, isRamp }: Shared & { isRamp: (l: DeckLine) => boolean }) {
  const main = lines.filter((l) => l.board === "main");
  const library = main.map((l) => ({ land: l.card.counts_as_land, ramp: isRamp(l), quantity: l.quantity, id: l.card.oracle_id }));
  const key = library.map((c) => `${c.land ? 1 : 0}${c.ramp ? 1 : 0}x${c.quantity}`).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const s = useMemo(() => handStats(library), [key]);
  const max = Math.max(0.01, ...s.landSpread);

  // "Show another hand" moves the seed on by one.
  const hand = (lands: number | null, seed: number): Selection => {
    const ids = (sampleHand(library, lands, seed) ?? []).map((c) => c.id);
    const counted = [...new Map(ids.map((id) => [id, ids.filter((x) => x === id).length]))];
    return {
      key: lands === null ? "hand:any" : `hand:${lands}`,
      title: lands === null ? "An example hand" : `A hand with ${lands} land${lands === 1 ? "" : "s"}`,
      note: lands === null ? undefined : `${pct(s.landSpread[lands])} of opening hands look like this.`,
      list: (all) => counted.flatMap(([id, copies]) => {
        const line = all.find((l) => l.card.oracle_id === id && l.board === "main");
        return line ? [{ line, copies }] : [];
      }),
      another: () => onSelect(hand(lands, seed + 1)),
    };
  };
  const rampCards = matching("ramp", "Ramp", (l) => l.board === "main" && isRamp(l));

  return (
    <Section title="Opening hands" note={s.hands === 0 ? undefined : `${s.hands.toLocaleString()} shuffled 7-card hands · average ${s.averageLands.toFixed(1)} lands · ${pct(s.keepable)} have 2–4 lands`}>
      {s.hands === 0 ? (
        <p className="opacity-70">Add more cards to simulate hands.</p>
      ) : (
        <>
          <div className="flex h-32 items-stretch gap-1">
            {s.landSpread.map((x, i) => {
              const possible = x > 0;
              return (
                <button
                  key={i}
                  type="button"
                  disabled={!possible}
                  aria-pressed={selected === `hand:${i}`}
                  aria-label={`${i} lands: ${pct(x)} of hands. Show an example.`}
                  onClick={() => onSelect(hand(i, 1 + i))}
                  className={`flex min-w-0 flex-1 flex-col items-center justify-end gap-1 px-0.5 pb-0.5 ${pressable(selected === `hand:${i}`)}`}
                >
                  <span className="text-[10px] tabular-nums opacity-70">{x >= 0.005 ? pct(x) : ""}</span>
                  <span className={`block w-full rounded-t ${i >= 2 && i <= 4 ? "bg-green-600/70" : "bg-foreground/35"}`} style={{ height: `${(x / max) * 72}%` }} />
                </button>
              );
            })}
          </div>
          <div className="mt-1 flex gap-1 border-t border-foreground/15 pt-1">
            {s.landSpread.map((_, i) => (
              <span key={i} className="flex-1 text-center text-xs opacity-70">
                {i}
              </span>
            ))}
          </div>
          <p className="mt-1 text-center text-xs opacity-60">lands in the opening 7. Click for an example hand.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" aria-pressed={selected === "hand:any"} onClick={() => onSelect(hand(null, 1))} className={`btn ${selected === "hand:any" ? "border-accent" : ""}`}>
              Deal a hand
            </button>
            <button type="button" aria-pressed={selected === "ramp"} onClick={() => onSelect(rampCards)} className={`min-h-9 flex-1 px-2 text-left ${pressable(selected === "ramp")}`}>
              Ramp by turn 2: <strong>{pct(s.rampByTurn2.play)}</strong> on the play, <strong>{pct(s.rampByTurn2.draw)}</strong> on the draw
              <span className="opacity-60"> ({s.rampCards} Ramp cards)</span>
            </button>
          </div>
        </>
      )}
    </Section>
  );
}
