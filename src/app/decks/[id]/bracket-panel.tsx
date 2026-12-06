"use client";

// Bracket targeting in the editor (Phase 5b): the header badge, the one place that says the deck is above its
// target, and the Bracket panel it opens (target picker and every finding). Nothing is ever blocked.
import { useState } from "react";
import { bracketSections, estimateLabel, overTarget, type BracketEstimate, type Finding } from "@/core/brackets/evaluate";
import { BRACKETS, COMBO_TAG_NAMES, type BracketNumber } from "@/core/brackets/rules";
import type { CardSummary, DeckLine } from "@/core/deck/model";
import { useCombosOneAway } from "@/lib/brackets/use-one-away";
import { GlassOverlay } from "./glass-overlay";
import { bandWords, type PowerEstimate, type PowerPart } from "@/core/brackets/power";
import { canRaise } from "@/core/brackets/raise";
import { DnaIcon } from "@/components/icons/dna";
import { SPEED, turnWords } from "@/core/brackets/speed";
import { ExternalLink } from "@/components/icons/external-link";
import { TriangleAlert } from "@/components/icons/triangle-alert";

export { BracketBadge, BRACKET_VERDICT_MIN, cardFlag } from "./bracket-badge";

/** The whole screen under frosted glass: the target, then every card and combo behind the estimate. */
export function BracketPanel({
  target,
  estimate,
  lines,
  readOnly,
  saveError,
  comboError,
  paused,
  power,
  onTarget,
  onOpenCard,
  onClose,
  identity = null,
  maybeIds,
  onAddToMaybe,
  onRaise,
}: {
  /** Raise a stat: opens Suggest with picks that add to one How it plays part; absent on decks you can't edit. */
  onRaise?: (key: string) => void;
  /** The commander's colors, so "Combos one card away" only offers cards the deck can play. */
  identity?: Set<string> | null;
  /** Cards already on the maybeboard. */
  maybeIds?: Set<string>;
  /** Puts a missing combo piece on the maybeboard; absent on decks you can't edit. */
  onAddToMaybe?: (card: CardSummary) => void;
  /** Refined estimate (v2): how the deck is likely to play, with the points behind it. */
  power?: PowerEstimate | null;
  target: BracketNumber;
  estimate: BracketEstimate | null;
  /** The cards the estimate looked at. */
  lines: DeckLine[];
  readOnly: boolean;
  saveError: string | null;
  comboError: string | null;
  /** A card is open on top, so Esc belongs to it. */
  paused: boolean;
  onTarget: (b: BracketNumber) => void;
  onOpenCard: (line: DeckLine) => void;
  onClose: () => void;
}) {
  const lineOf = new Map(lines.map((l) => [l.card.oracle_id, l]));
  const oneAway = useCombosOneAway(
    lines.map((l) => l.card.oracle_id),
    identity,
    true,
  );
  const linesIn = (ids: string[]) => ids.flatMap((id) => lineOf.get(id) ?? []);
  const combos = estimate?.findings.filter((f) => f.combo) ?? [];
  const over = estimate ? estimate.floor > target : false;
  const reasons = estimate ? overTarget(estimate, target) : [];

  return (
    <GlassOverlay label="Bracket" paused={paused} onClose={onClose}>
      <div className="mx-auto max-w-5xl space-y-8 text-sm">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="display text-3xl">
              Bracket {target}: {BRACKETS[target - 1].name}
            </h2>
            <p className={`mt-1 text-base ${over ? "text-amber-300" : ""}`}>
              {over && estimate && <TriangleAlert size={16} aria-hidden className="mr-1.5 inline-block align-[-3px]" />}
              {!estimate ? "Checking the cards…" : over ? `The cards fit ${estimateLabel(estimate.floor)}, above your target.` : `The cards fit ${estimateLabel(estimate.floor)}, within your target.`}
            </p>
            {reasons.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-amber-300">
                {reasons.map((f) => (
                  <li key={findingKey(f)}>{f.label}</li>
                ))}
              </ul>
            )}
          </div>
          <button type="button" autoFocus onClick={onClose} className="btn shrink-0">
            Close
          </button>
        </div>

        <section>
          <h3 className="eyebrow mb-2">Target bracket</h3>
          <div className="grid gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Target bracket">
            {BRACKETS.map((b) => (
              <button
                key={b.n}
                type="button"
                role="radio"
                aria-checked={target === b.n}
                disabled={readOnly}
                onClick={() => onTarget(b.n)}
                title={b.blurb}
                className={`min-h-11 rounded-lg border px-3 py-1.5 text-left ${
                  target === b.n ? "border-accent bg-accent text-accent-ink" : "border-foreground/20 hover:bg-foreground/10"
                }`}
              >
                <span className="font-semibold">{b.n}</span> {b.name}
              </button>
            ))}
          </div>
          <p className="mt-2 opacity-80">
            {BRACKETS[target - 1].blurb} {BRACKETS[target - 1].turns}
          </p>
          {saveError && <p className="mt-1 text-red-400">{saveError}</p>}
          {comboError && <p className="mt-1 text-amber-400">{comboError}</p>}
        </section>

        {power && <HowItPlays power={power} floor={estimate?.floor ?? 1} target={target} linesIn={linesIn} onOpenCard={onOpenCard} onRaise={onRaise} />}

        {estimate &&
          bracketSections(estimate, target).map((s) => {
            const cards = linesIn(s.cards);
            return (
              <section key={s.kind}>
                <SectionHeading title={s.title} count={cards.length} note={s.limit} over={s.over} />
                {cards.length === 0 ? (
                  <p className="opacity-70">None in this deck.</p>
                ) : (
                  <ul className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3">
                    {cards.map((l) => (
                      <li key={l.card.oracle_id}>
                        <CardButton line={l} onOpen={onOpenCard} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}

        {estimate && (
          <section>
            <SectionHeading title="Two-card combos" count={combos.length} note="Commander Spellbook's rating sets each one's bracket" over={combos.some((f) => f.minBracket > target)} />
            {combos.length === 0 ? (
              <p className="opacity-70">None found in this deck.</p>
            ) : (
              <ul className="grid gap-3 lg:grid-cols-2">
                {combos.map((f) => {
                  const c = f.combo!;
                  const tooHigh = f.minBracket > target;
                  const pair = linesIn(f.cards);
                  return (
                    <li key={c.id} className={`panel flex gap-3 p-3 ${tooHigh ? "border-amber-500/60" : ""}`}>
                      <div className="grid w-44 shrink-0 grid-cols-2 gap-1.5 sm:w-56">
                        {pair.map((l) => (
                          <CardButton key={l.card.oracle_id} line={l} onOpen={onOpenCard} />
                        ))}
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium">{pair.map((l) => l.card.name).join(" + ")}</p>
                        <p className={`mt-1 ${tooHigh ? "text-amber-300" : "opacity-80"}`}>
                          {f.minBracket === 1 ? "Fits any bracket" : `Fits bracket ${f.minBracket} and up`} · Spellbook: {c.bracket_tag ? COMBO_TAG_NAMES[c.bracket_tag] ?? c.bracket_tag : "unrated"}
                        </p>
                        <a
                          href={`https://commanderspellbook.com/combo/${c.id}/`}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-block underline opacity-80 hover:opacity-100"
                        >
                          How it works on Commander Spellbook <ExternalLink size={12} aria-hidden className="inline-block align-[-1px]" />
                        </a>
                        {c.results.length > 0 && (
                          <ul className="mt-2 list-disc pl-4 opacity-85">
                            {c.results.slice(0, 4).map((r) => (
                              <li key={r}>{r}</li>
                            ))}
                            {c.results.length > 4 && <li className="list-none opacity-70">and {c.results.length - 4} more</li>}
                          </ul>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {estimate && (estimate.alsoNeeds?.length ?? 0) > 0 && (
          <section>
            <SectionHeading title="Combos that need one more piece" count={estimate.alsoNeeds!.length} note="Not two-card combos, so they don't set the bracket" over={false} />
            <p className="mb-2 opacity-80">
              These two cards make a combo once you also have a common kind of card (for example any sacrifice outlet). If your deck has that piece, your table may treat them like a two-card combo.
            </p>
            <ul className="grid gap-2 lg:grid-cols-2">
              {estimate.alsoNeeds!.map((c) => {
                const pair = linesIn([c.card_a, c.card_b]);
                return (
                  <li key={c.id} className="panel flex items-center gap-3 p-3">
                    <div className="grid w-28 shrink-0 grid-cols-2 gap-1">
                      {pair.map((l) => (
                        <CardButton key={l.card.oracle_id} line={l} onOpen={onOpenCard} />
                      ))}
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium">{pair.map((l) => l.card.name).join(" + ")}</p>
                      <p className="opacity-80">
                        {c.results.slice(0, 2).join(" · ") || "Combo"} · Spellbook: {c.bracket_tag ? COMBO_TAG_NAMES[c.bracket_tag] ?? c.bracket_tag : "unrated"}
                      </p>
                      <a href={`https://commanderspellbook.com/combo/${c.id}/`} target="_blank" rel="noreferrer" className="underline opacity-80 hover:opacity-100">
                        What else it needs <ExternalLink size={12} aria-hidden className="inline-block align-[-1px]" />
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {(oneAway.groups.length > 0 || oneAway.error) && (
          <section>
            <SectionHeading title="Combos one card away" count={oneAway.groups.length} note="Two-card combos you have half of" over={false} />
            <p className="mb-2 opacity-80">
              Each card here would finish a two-card combo with a card already in your deck. Adding one makes the combo real, which can raise your bracket, so they go to the maybeboard first.
            </p>
            {oneAway.error && <p className="mb-2 text-amber-700 dark:text-amber-400">{oneAway.error}</p>}
            <ul className="grid gap-2 lg:grid-cols-2">
              {oneAway.groups.map((g) => {
                const card = oneAway.cards.get(g.missing);
                if (!card) return null;
                const onMaybe = maybeIds?.has(g.missing);
                return (
                  <li key={g.missing} className="panel flex items-start gap-3 p-3">
                    <div className="w-16 shrink-0">
                      {card.image_normal ? (
                        <img src={card.image_normal} alt={card.name} loading="lazy" width={244} height={340} className="w-full rounded-[5%/3.6%]" />
                      ) : (
                        <span className="flex aspect-[63/88] items-center justify-center rounded-lg border border-foreground/20 p-1 text-center text-xs">{card.name}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{card.name}</p>
                      <ul className="mt-1 space-y-1 opacity-85">
                        {g.combos.slice(0, 3).map(({ combo, have }) => (
                          <li key={combo.id}>
                            with {lineOf.get(have)?.card.name ?? "a card in your deck"}: {combo.results.slice(0, 2).join(" · ") || "Combo"} ·{" "}
                            <a href={`https://commanderspellbook.com/combo/${combo.id}/`} target="_blank" rel="noreferrer" className="underline opacity-80 hover:opacity-100">
                              How <ExternalLink size={12} aria-hidden className="inline-block align-[-1px]" />
                            </a>
                          </li>
                        ))}
                        {g.combos.length > 3 && <li className="opacity-70">and {g.combos.length - 3} more</li>}
                      </ul>
                      {onAddToMaybe &&
                        (onMaybe ? (
                          <p className="mt-2 text-xs opacity-70">On your maybeboard</p>
                        ) : (
                          <button type="button" onClick={() => onAddToMaybe(card)} className="btn mt-2">
                            + Add to maybeboard
                          </button>
                        ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section className="space-y-2 border-t border-foreground/15 pt-4 pb-4 opacity-85">
          <h3 className="eyebrow">What this checks</h3>
          <p>
            The bracket line above comes only from the rules Wizards of the Coast set for each bracket: Game Changers (their official list), mass land denial, extra turns and two-card combos (from Commander Spellbook, using its own rating of each combo). It reads every card in the commander zone, companion and mainboard, whatever roles or tags you track. Tutors have had no bracket limit since Wizards&apos; October 2025 update (the strongest ones are Game Changers), so they count toward How it plays but never move the bracket.
          </p>
          <p>
            Cards can&apos;t show intent. Whether a deck is 1 or 2, whether a combo comes together early, whether extra turns chain, and whether a deck is cEDH depend on how it&apos;s built to play, so the estimate never claims bracket 5 and says &quot;2 or lower&quot; or &quot;4+&quot; where the cards can&apos;t tell.
          </p>
          <h3 className="eyebrow pt-2">Brackets are a rough guide</h3>
          <p>
            A bracket is an estimate of power, not an exact measure. Your bracket 3 deck may be much stronger or much weaker than another bracket 3 deck: the commander, card quality, speed, synergy, how often it draws its best cards and the person piloting it all matter, and no card list shows all of that. Wizards of the Coast describes the brackets as a tool to guide the conversation before a game, not a ruling on who can play against whom.
          </p>
          <p>
            Use this number to start that conversation, not to end it. Tell the table your bracket, mention anything they&apos;d want to know (a combo, Game Changers, fast mana, a plan that ends games early), and adjust together so everyone has a good game.
          </p>
          <p className="text-[13px] opacity-80">
            Sources: Wizards of the Coast,{" "}
            <a className="underline" href="https://magic.wizards.com/en/news/announcements/introducing-commander-brackets-beta" target="_blank" rel="noreferrer">
              Introducing Commander Brackets
            </a>
            ,{" "}
            <a className="underline" href="https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-october-21-2025" target="_blank" rel="noreferrer">
              October 2025 update
            </a>{" "}
            and{" "}
            <a className="underline" href="https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-february-9-2026" target="_blank" rel="noreferrer">
              February 2026 update
            </a>
            ; combos from{" "}
            <a className="underline" href="https://commanderspellbook.com" target="_blank" rel="noreferrer">
              Commander Spellbook
            </a>
            , refreshed nightly.
          </p>
        </section>
      </div>
    </GlassOverlay>
  );
}

function SectionHeading({ title, count, note, over }: { title: string; count: number; note: string; over: boolean }) {
  return (
    <h3 className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="display text-xl">
        {title} <span className="tabular-nums opacity-70">({count})</span>
      </span>
      <span className={over ? "text-amber-300" : "opacity-70"}>
        {over && <TriangleAlert size={13} aria-hidden className="mr-1 inline-block align-[-2px]" />}
        {note}
      </span>
    </h3>
  );
}

function CardButton({ line, onOpen }: { line: DeckLine; onOpen: (l: DeckLine) => void }) {
  return (
    <button type="button" onClick={() => onOpen(line)} title={`Open ${line.card.name}`} className="card-lift block w-full rounded-[5%/3.6%]">
      {line.card.image_normal ? (
        <img src={line.card.image_normal} alt={line.card.name} loading="lazy" width={244} height={340} className="w-full rounded-[5%/3.6%]" />
      ) : (
        <span className="flex aspect-[63/88] items-center justify-center rounded-lg border border-foreground/20 p-2 text-center text-xs">{line.card.name}</span>
      )}
    </button>
  );
}

const findingKey = (f: Finding) => (f.combo ? `combo:${f.combo.id}` : f.kind);

/**
 * How it plays (v2): the points model behind "plays like N". Each part opens its cards, so the reason for the
 * number is never hidden. Rules still set the floor: the cards above can only raise it.
 */
function HowItPlays({
  power,
  floor,
  target,
  linesIn,
  onOpenCard,
  onRaise,
}: {
  onRaise?: (key: string) => void;
  power: PowerEstimate;
  floor: BracketNumber;
  target: BracketNumber;
  linesIn: (ids: string[]) => DeckLine[];
  onOpenCard: (line: DeckLine) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const shown = open ? power.parts.find((p) => p.key === open) : null;
  const ahead = power.playsLike > target;
  return (
    <section>
      <h3 className="eyebrow mb-2">How it plays</h3>
      <div className="panel p-4">
        <p className="text-base">
          <span className={`display text-2xl ${ahead ? "text-amber-300" : ""}`}>Plays like bracket {power.playsLike}</span>
          <span className="ml-2 opacity-80">power {power.score} / 100</span>
        </p>
        {power.speed && (
          <p className="mt-1">
            {power.speed.turn > SPEED.maxTurn ? `No win route ready by turn ${SPEED.maxTurn}` : `Threatens a win around ${turnWords(power.speed.turn)}`} · route:{" "}
            {power.speed.route.label}
            {power.speed.archetype && (
              <span className="opacity-70">
                {" "}
                ({power.speed.archetype.picked ? "routes from your pick" : "routes from the likely archetype"}: {power.speed.archetype.name})
              </span>
            )}
          </p>
        )}
        <p className="mt-1 opacity-80">
          {power.playsLike > power.mapped
            ? `The points alone say ${power.mapped}, but its cards already put it at ${floor} or higher.`
            : ahead
              ? `Stronger than your target of ${target}: the parts below show where the power comes from.`
              : `Within your target of ${target}.`}{" "}
          {bandWords()}
        </p>
        {power.whyNotHigher && <p className="mt-1 opacity-80">{power.whyNotHigher}</p>}
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {power.parts.map((p) => (
            <li key={p.key}>
              <button
                type="button"
                onClick={() => setOpen(open === p.key ? null : p.key)}
                disabled={p.cards.length === 0 && !(onRaise && canRaise(p.key))}
                aria-expanded={open === p.key}
                className={`block w-full rounded-lg border px-3 py-2 text-left ${open === p.key ? "border-accent" : "border-foreground/15"} ${p.cards.length || (onRaise && canRaise(p.key)) ? "hover:bg-foreground/5" : "cursor-default"}`}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{p.label}</span>
                  <span className="tabular-nums">
                    {p.points} <span className="opacity-60">/ {p.max}</span>
                  </span>
                </span>
                <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-foreground/10">
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${(p.points / p.max) * 100}%` }} />
                </span>
                <span className="mt-1 block text-[13px] opacity-75">{p.detail}</span>
              </button>
            </li>
          ))}
        </ul>
        {shown && <RaiseRow part={shown} onRaise={onRaise} />}
        {shown && (
          <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-3">
            {linesIn(shown.cards).map((l) => (
              <li key={l.card.oracle_id}>
                <button type="button" onClick={() => onOpenCard(l)} className="block w-full text-left" title={`Open ${l.card.name}`}>
                  {l.card.image_normal ? <img src={l.card.image_normal} alt={l.card.name} className="w-full rounded-[4.75%/3.5%]" /> : <span className="text-sm">{l.card.name}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Above an open tile's cards: what they are and, for a part new cards can raise, the way to Suggest. */
function RaiseRow({ part, onRaise }: { part: PowerPart; onRaise?: (key: string) => void }) {
  const raisable = canRaise(part.key);
  const full = part.points >= part.max;
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-foreground/10 pt-3">
      <p className="opacity-80">
        {part.cards.length ? `${part.label}: the cards behind it.` : `No cards add to ${part.label} yet.`}
        {!raisable && " Only the commander itself sets this."}
        {raisable && full && " Already full points, so new cards won't raise the score."}
      </p>
      {raisable && onRaise && (
        <button type="button" onClick={() => onRaise(part.key)} className="btn btn-accent min-h-11">
          <DnaIcon size={16} aria-hidden className="mr-1.5 inline-block align-[-3px]" />
          Suggest cards to raise {part.label}
        </button>
      )}
    </div>
  );
}
