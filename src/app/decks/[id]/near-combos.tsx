"use client";

// The Bracket screen's near combos (split from bracket-panel.tsx, Dec 6, 2026): combos one card away (two- and
// three-card combos, each missing card with substitutes that do the same job) and combos two cards away (three-card
// combos you hold one piece of). Missing pieces go to the maybeboard first, since adding one can raise the bracket.
import type { CardSummary, DeckLine } from "@/core/deck/model";
import type { NearCombo } from "@/core/brackets/one-away";
import { useCombosOneAway } from "@/lib/brackets/use-one-away";
import { ExternalLink } from "@/components/icons/external-link";

function SectionTitle({ title, count, note }: { title: string; count: number; note: string }) {
  return (
    <h3 className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="display text-xl">
        {title} <span className="tabular-nums opacity-70">({count})</span>
      </span>
      <span className="opacity-70">{note}</span>
    </h3>
  );
}

function CardThumb({ card }: { card: CardSummary }) {
  return card.image_normal ? (
    <img src={card.image_normal} alt={card.name} loading="lazy" width={244} height={340} className="w-full rounded-[5%/3.6%]" />
  ) : (
    <span className="flex aspect-[63/88] items-center justify-center rounded-lg border border-foreground/20 p-1 text-center text-xs">{card.name}</span>
  );
}

function HowLink({ combo }: { combo: NearCombo }) {
  return (
    <a href={`https://commanderspellbook.com/combo/${combo.id}/`} target="_blank" rel="noreferrer" className="underline opacity-80 hover:opacity-100">
      How <ExternalLink size={12} aria-hidden className="inline-block align-[-1px]" />
    </a>
  );
}

export function NearCombos({
  lines,
  identity,
  maybeIds,
  onAddToMaybe,
}: {
  lines: DeckLine[];
  identity: Set<string> | null;
  maybeIds?: Set<string>;
  onAddToMaybe?: (card: CardSummary) => void;
}) {
  const near = useCombosOneAway(
    lines.map((l) => l.card.oracle_id),
    identity,
    true,
  );
  const nameOf = new Map(lines.map((l) => [l.card.oracle_id, l.card.name]));
  const deckName = (id: string) => nameOf.get(id) ?? "a card in your deck";
  const addButton = (card: CardSummary) =>
    onAddToMaybe &&
    (maybeIds?.has(card.oracle_id) ? (
      <p className="mt-2 text-xs opacity-70">{card.name} is on your maybeboard</p>
    ) : (
      <button type="button" onClick={() => onAddToMaybe(card)} className="btn mt-2">
        + Add {card.name} to maybeboard
      </button>
    ));

  return (
    <>
      {(near.groups.length > 0 || near.error) && (
        <section>
          <SectionTitle title="Combos one card away" count={near.groups.length} note="Combos you have every piece of but one" />
          <p className="mb-2 opacity-80">
            Each card here would finish a combo with cards already in your deck. Adding one makes the combo real, which can raise your bracket, so they go to the maybeboard first.
          </p>
          {near.error && <p className="mb-2 text-amber-700 dark:text-amber-400">{near.error}</p>}
          <ul className="grid gap-2 lg:grid-cols-2">
            {near.groups.map((g) => {
              const card = near.cards.get(g.missing);
              if (!card) return null;
              const subs = g.substitutes.flatMap((id) => near.cards.get(id) ?? []);
              return (
                <li key={g.missing} className="panel flex items-start gap-3 p-3">
                  <div className="w-16 shrink-0">
                    <CardThumb card={card} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{card.name}</p>
                    <ul className="mt-1 space-y-1 opacity-85">
                      {g.combos.slice(0, 3).map(({ combo, have }) => (
                        <li key={combo.id}>
                          with {have.map(deckName).join(" and ")}: {combo.results.slice(0, 2).join(" · ") || "Combo"} · <HowLink combo={combo} />
                        </li>
                      ))}
                      {g.combos.length > 3 && <li className="opacity-70">and {g.combos.length - 3} more</li>}
                    </ul>
                    {subs.length > 0 && (
                      <p className="mt-1 text-[13px] opacity-75">
                        Same job, if you&apos;d rather: {subs.map((c) => c.name).join(", ")}
                        {subs.some((c) => maybeIds?.has(c.oracle_id)) && " (one is on your maybeboard)"}
                      </p>
                    )}
                    {addButton(card)}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {near.twoAway.length > 0 && (
        <section>
          <SectionTitle title="Combos two cards away" count={near.twoAway.length} note="Three-card combos you have one piece of" />
          <p className="mb-2 opacity-80">Two more cards would finish each of these. Most played first.</p>
          <ul className="grid gap-2 lg:grid-cols-2">
            {near.twoAway.map((t) => {
              const cards = t.missing.flatMap((id) => near.cards.get(id) ?? []);
              if (cards.length < 2) return null;
              return (
                <li key={t.combo.id} className="panel p-3">
                  <div className="flex gap-2">
                    {cards.map((c) => (
                      <div key={c.oracle_id} className="w-16 shrink-0">
                        <CardThumb card={c} />
                      </div>
                    ))}
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{cards.map((c) => c.name).join(" + ")}</p>
                      <p className="mt-1 opacity-85">
                        with {deckName(t.have)}: {t.combo.results.slice(0, 2).join(" · ") || "Combo"} · <HowLink combo={t.combo} />
                      </p>
                    </div>
                  </div>
                  {onAddToMaybe && <div className="flex flex-wrap gap-x-2">{cards.map((c) => <span key={c.oracle_id}>{addButton(c)}</span>)}</div>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
