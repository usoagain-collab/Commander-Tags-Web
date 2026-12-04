"use client";

// Stats screen sections: overview, curve, roles, colors, types, prices and tokens (split from stats-panel.tsx, refactor M5a).
import type { DeckLine } from "@/core/deck/model";
import {
  COLOR_NAMES,
  colorBalance,
  creatureTypeCounts,
  creatureTypesOf,
  deckOverview,
  hasType,
  inCurveBucket,
  isCreature,
  isSpell,
  landMakes,
  manaCurve,
  pipCount,
  priceBandOf,
  priceBands,
  typeCounts,
} from "@/core/deck/stats";
import { tokenImage, type DeckToken } from "@/lib/deck/tokens";
import { roleColor } from "@/core/tags/pretty";
import {
  COLOR_BAR,
  COLOR_BAR_LIGHT,
  usd,
  byName,
  byPrice,
  priceOf,
  pct,
  type Selection,
  matching,
  type Shared,
  Section,
  pressable,
  BarRow,
} from "./stats-shared";
import { Crown } from "@/components/icons/crown";
import { TriangleAlert } from "@/components/icons/triangle-alert";

export function Overview({ lines, selected, onSelect }: Shared) {
  const o = deckOverview(lines);
  const { average } = manaCurve(lines);
  const tiles: { value: string; label: string; pick: Selection }[] = [
    { value: String(o.cards), label: "Cards", pick: matching("all", "All cards", () => true) },
    { value: String(o.lands), label: "Lands", pick: matching("lands", "Lands", (l) => l.card.counts_as_land, { note: "Modal double-faced cards with a land side count." }) },
    { value: String(o.creatures), label: "Creatures", pick: matching("creatures", "Creatures", isCreature, { sort: (a, b) => a.card.mana_value - b.card.mana_value || byName(a, b), detail: (l) => `MV ${l.card.mana_value}` }) },
    {
      value: average.toFixed(2),
      label: `Average mana value (median ${o.medianValue})`,
      pick: matching("topend", "Spells, highest mana value first", isSpell, { sort: (a, b) => b.card.mana_value - a.card.mana_value || byName(a, b), detail: (l) => `MV ${l.card.mana_value}` }),
    },
    { value: usd(o.price), label: "Deck price", pick: matching("value", "Most expensive first", () => true, { sort: byPrice, detail: priceOf }) },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
      {tiles.map((t) => (
        <button key={t.pick.key} type="button" aria-pressed={selected === t.pick.key} onClick={() => onSelect(t.pick)} className={`panel min-h-20 p-3 text-left ${pressable(selected === t.pick.key)}`}>
          <span className="display block text-2xl tabular-nums">{t.value}</span>
          <span className="block text-xs opacity-75">{t.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Curve({ lines, selected, onSelect }: Shared) {
  const { buckets, average, spells } = manaCurve(lines);
  // The commander's mana value, marked under the curve (DefCat lesson 2: build the curve around it).
  const commanderMvs = lines.filter((l) => l.board === "commander").map((l) => Math.min(7, Math.floor(l.card.mana_value)));
  const max = Math.max(1, ...buckets.map((b) => b.creatures + b.other));
  return (
    <Section title="Mana curve" note={`${spells} spells · average mana value ${average.toFixed(2)}${commanderMvs.length ? " · crown = your commander" : ""}`}>
      <div className="flex h-48 items-stretch gap-1">
        {buckets.map((b) => {
          const total = b.creatures + b.other;
          const key = `curve:${b.mv}`;
          return (
            <button
              key={b.mv}
              type="button"
              disabled={!total}
              aria-pressed={selected === key}
              aria-label={`Mana value ${b.label}: ${b.creatures} creatures, ${b.other} other spells`}
              onClick={() =>
                onSelect(
                  matching(key, `Mana value ${b.label}`, (l) => inCurveBucket(l, b.mv), {
                    note: `${b.creatures} creatures, ${b.other} other spells`,
                    sort: (x, y) => Number(isCreature(y)) - Number(isCreature(x)) || byName(x, y),
                  }),
                )
              }
              className={`flex min-w-0 flex-1 flex-col items-center justify-end gap-1 px-0.5 pb-0.5 ${pressable(selected === key)}`}
            >
              <span className="text-xs tabular-nums opacity-75">{total || ""}</span>
              <span className="flex w-full flex-col overflow-hidden rounded-t" style={{ height: `${(total / max) * 78}%` }}>
                <span className="block bg-foreground/35" style={{ flexGrow: b.other }} />
                <span className="block bg-foreground/80" style={{ flexGrow: b.creatures }} />
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-1 flex gap-1 border-t border-foreground/15 pt-1">
        {buckets.map((b) => {
          const here = commanderMvs.includes(b.mv);
          return (
            <span key={b.mv} className={`flex-1 text-center text-xs ${here ? "font-semibold text-accent" : "opacity-70"}`} title={here ? "Your commander's mana value" : undefined}>
              {here && <Crown size={12} aria-label="Commander" className="mr-0.5 inline-block align-[-1px]" />}
              {b.label}
            </span>
          );
        })}
      </div>
      <p className="mt-2 flex gap-4 text-xs opacity-70">
        <span>
          <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-foreground/80" />
          Creatures
        </span>
        <span>
          <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-foreground/35" />
          Other spells
        </span>
      </p>
    </Section>
  );
}

export function Roles({ selected, onSelect, roles, counts, roleKeysOf }: Shared & { roles: { key: string; name: string; target: number }[]; counts: Record<string, number>; roleKeysOf: (l: DeckLine) => string[] }) {
  return (
    <Section title="Roles" note="Cards filling each role against your target.">
      {roles.map((r) => {
        const n = counts[r.key] ?? 0;
        const key = `role:${r.key}`;
        return (
          <BarRow
            key={r.key}
            label={r.name}
            share={r.target ? n / r.target : n ? 1 : 0}
            value={`${n} / ${r.target}`}
            barColor={roleColor(r.name)}
            on={selected === key}
            onClick={() => onSelect(matching(key, r.name, (l) => roleKeysOf(l).includes(r.key), { note: n < r.target ? `${r.target - n} short of your target of ${r.target}.` : `Target ${r.target}.` }))}
          />
        );
      })}
    </Section>
  );
}

export function Colors({ lines, selected, onSelect, identity }: Shared & { identity: Set<string> | null }) {
  const { rows, lands, colorlessLands } = colorBalance(lines, identity);
  return (
    <Section title="Colors: pips vs land sources" note="Each color's share of the colored symbols in your spells' costs, next to its share of what your lands can make.">
      {rows.length === 0 ? (
        <p className="opacity-70">{identity && identity.size === 0 ? "Your commander is colorless, so there are no colors to balance." : "No colored costs or lands yet."}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const short = r.pipShare - r.sourceShare > 0.1;
            const name = COLOR_NAMES[r.color];
            return (
              <li key={r.color}>
                <div className="mb-0.5 flex items-baseline justify-between px-1">
                  <span className="font-medium">{name}</span>
                  {short && (
                    <span className="text-xs text-amber-700 dark:text-amber-400" title="Its share of pips is over 10 points above its share of land sources">
                      <TriangleAlert size={12} aria-hidden className="mr-1 inline-block align-[-2px]" />
                      few sources
                    </span>
                  )}
                </div>
                <BarRow
                  label="Pips"
                  share={r.pipShare}
                  value={`${pct(r.pipShare)} (${r.pips})`}
                  barClass={COLOR_BAR[r.color]}
                  on={selected === `pips:${r.color}`}
                  disabled={!r.pips}
                  onClick={() =>
                    onSelect(
                      matching(`pips:${r.color}`, `${name} spells`, (l) => pipCount(l, r.color) > 0, {
                        note: "Most demanding first.",
                        sort: (a, b) => pipCount(b, r.color) - pipCount(a, r.color) || byName(a, b),
                        detail: (l) => `${pipCount(l, r.color)} pip${pipCount(l, r.color) === 1 ? "" : "s"}`,
                      }),
                    )
                  }
                />
                <BarRow
                  label="Land sources"
                  share={r.sourceShare}
                  value={`${pct(r.sourceShare)} (${r.sources})`}
                  barClass={COLOR_BAR_LIGHT[r.color]}
                  on={selected === `sources:${r.color}`}
                  disabled={!r.sources}
                  onClick={() => onSelect(matching(`sources:${r.color}`, `Lands making ${name.toLowerCase()}`, (l) => landMakes(l, r.color)))}
                />
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs opacity-60">
        {lands} lands (MDFCs included).
        {colorlessLands > 0 && ` ${colorlessLands} make no colored mana themselves (colorless lands and fetch lands like Evolving Wilds), so they aren't counted as sources.`}
      </p>
    </Section>
  );
}

export function Types({ lines, selected, onSelect }: Shared) {
  const types = typeCounts(lines);
  const max = Math.max(1, ...types.map((t) => t.count));
  return (
    <Section title="Card types" note="A card with two types (Artifact Creature) counts under both.">
      {types.map((t) => (
        <BarRow
          key={t.type}
          label={t.type}
          share={t.count / max}
          value={String(t.count)}
          barClass="bg-foreground/60"
          on={selected === `type:${t.type}`}
          onClick={() => onSelect(matching(`type:${t.type}`, t.type, (l) => hasType(l, t.type)))}
        />
      ))}
    </Section>
  );
}

export function CreatureTypes({ lines, selected, onSelect }: Shared) {
  const types = creatureTypeCounts(lines);
  const top = types.slice(0, 8);
  const max = Math.max(1, ...top.map((t) => t.count));
  return (
    <Section title="Creature types" note={types.length > 8 ? `The top 8 of ${types.length}.` : undefined}>
      {top.length === 0 ? (
        <p className="opacity-70">No creatures with a type yet.</p>
      ) : (
        top.map((t) => (
          <BarRow
            key={t.type}
            label={t.type}
            share={t.count / max}
            value={String(t.count)}
            barClass="bg-foreground/60"
            on={selected === `tribe:${t.type}`}
            onClick={() => onSelect(matching(`tribe:${t.type}`, t.type, (l) => creatureTypesOf(l).includes(t.type)))}
          />
        ))
      )}
    </Section>
  );
}

export function Prices({ lines, selected, onSelect }: Shared) {
  const bands = priceBands(lines);
  const max = Math.max(1, ...bands.map((b) => b.count));
  return (
    <Section title="Price" note="Cards in each price range, and what they add up to.">
      {bands.map((b) => (
        <BarRow
          key={b.key}
          label={b.label}
          share={b.count / max}
          value={`${b.count} · ${usd(b.value)}`}
          barClass="bg-accent"
          on={selected === `price:${b.key}`}
          disabled={!b.count}
          onClick={() => onSelect(matching(`price:${b.key}`, b.label, (l) => priceBandOf(l) === b.key, { sort: byPrice, detail: priceOf }))}
        />
      ))}
    </Section>
  );
}

/** Tokens list (Phase 6c): every token the deck's cards can make; click one for the cards that make it. */
export function Tokens({ selected, onSelect, tokens, nameOf }: Shared & { tokens: DeckToken[] | null; nameOf: (id: string) => string }) {
  return (
    <Section title={`Tokens${tokens ? ` (${tokens.length})` : ""}`}>
      {tokens === null ? (
        <p className="opacity-70">Checking…</p>
      ) : tokens.length === 0 ? (
        <p className="opacity-70">No cards in this deck make tokens.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-3">
          {tokens.map((t) => {
            const key = `token:${t.token_id}`;
            return (
              <li key={t.token_id} className="text-xs">
                <button
                  type="button"
                  aria-pressed={selected === key}
                  onClick={() => onSelect(matching(key, `Makes: ${t.name}`, (l) => t.made_by.includes(l.card.oracle_id)))}
                  className={`block w-full p-1 text-left ${pressable(selected === key)}`}
                >
                  <img src={tokenImage(t.token_id)} alt={t.name} loading="lazy" width={146} height={204} className="w-full rounded-[4.75%/3.5%] shadow" />
                  <span className="mt-1 block font-medium">{t.name}</span>
                  <span className="block opacity-60" title={t.made_by.map(nameOf).join(", ")}>
                    from {t.made_by.slice(0, 2).map(nameOf).join(", ")}
                    {t.made_by.length > 2 ? ` +${t.made_by.length - 2}` : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
