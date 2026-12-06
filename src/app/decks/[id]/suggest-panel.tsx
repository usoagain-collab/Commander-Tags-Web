"use client";

// Suggestions (Phase 4a). Asks suggestion_pool() (migration 0012) for candidates, scores them in the browser
// against the deck's theme tags and under-target roles (src/core/suggest/score.ts), and shows why each card fits.
import { priceCard } from "@/core/deck/store-prices";
import { useEffect, useRef, useState } from "react";
import { browserApi } from "@/api/browser";
import { prettyTag } from "@/core/tags/pretty";
import type { CardSummary } from "@/core/deck/model";
import { pickStaples, scorePool, STYLE_LABELS, type PoolCard, type Scored } from "@/core/suggest/score";
import { candidateIssues, type ComboRow, type EvaluateInput, type Finding } from "@/core/brackets/evaluate";
import { cardFlag } from "./bracket-panel";
import { FiltersBox } from "./filters-box";
import { HiddenNote, RESULT_GRID, ResultCard, ShowingChip, type HiddenReason } from "./result-card";
import { appendSyntax, EMPTY_FILTERS, filterSyntax, type FilterForm } from "@/core/search/filters";
import { buildQuery } from "@/core/search/query";
import { scryfallOracleIds } from "@/core/scryfall/oracle-ids";
import { angleQuery, onePerReason, spreadByReason, type Angle } from "@/core/search/wording-pairs";
import { AngleButtons } from "./wording-ui";
import { strongFor } from "@/core/brackets/raise";
import { DismissedList, WhyLines, FilterInfo, StyleControls } from "./suggest-parts";
import { type Props } from "./suggest-parts";
export { type SuggestSource } from "./suggest-parts";

export function SuggestPanel(props: Props) {
  const { source, identity, deckIds, isInDeck, score, roleNames, hasCommander, onAdd, onPreview } = props;
  const api = browserApi();
  const [pool, setPool] = useState<PoolCard[] | null>(null);
  // Overall Suggest only: most-played cards for the roles the deck is short on.
  const [staplePool, setStaplePool] = useState<PoolCard[]>([]);
  // Overall Suggest under the Lands target only: lands, ranked like role picks.
  const [landPool, setLandPool] = useState<PoolCard[]>([]);
  // Overall Suggest (v2): cards whose rules text says the commander's wording or what feeds it.
  const [wordPool, setWordPool] = useState<(PoolCard & { says: string[] })[]>([]);
  // Other angles (v2): per idea, cards in the deck that already do it and how many more there are; one idea open.
  const [angleCounts, setAngleCounts] = useState<Record<string, { inDeck: number; toAdd: number }>>({});
  const [angle, setAngle] = useState<Angle | null>(null);
  const [anglePool, setAnglePool] = useState<(PoolCard & { says: string[] })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [combos, setCombos] = useState<ComboRow[] | null>(null);
  // Raise a stat shows cards above the target too, each with a warning (David, Dec 6, 2026).
  const [showAbove, setShowAbove] = useState(!!source.raise);
  const raiseKey = source.raise?.key;
  useEffect(() => setShowAbove(!!raiseKey), [raiseKey]);
  const [reviewDismissed, setReviewDismissed] = useState(false);
  // Scryfall filters (v2, Nov 8, 2026): the pool is narrowed to the cards a Scryfall search finds. Kept for the visit.
  const [filterDraft, setFilterDraft] = useState<FilterForm>(EMPTY_FILTERS);
  const [ownDraft, setOwnDraft] = useState("");
  const [filter, setFilter] = useState("");
  const [filterInfo, setFilterInfo] = useState<{ total: number; used: number; warnings: string[] } | null>(null);
  const applyFilter = (form = filterDraft, own = ownDraft) => setFilter(appendSyntax(filterSyntax(form), own));
  // Suggest from my collection (v2, Nov 25, 2026): every pool is narrowed to the cards you own. Kept for the visit.
  const [onlyOwned, setOnlyOwned] = useState(false);
  const ownedOn = onlyOwned && !!props.owned;
  const ownedRef = useRef(props.owned);
  useEffect(() => {
    ownedRef.current = props.owned;
  });
  const wordingPhrases = source.wording?.phrases ?? [];
  const requestKey = `${source.label}|${source.lands ? "lands" : source.slugs.join(",")}|${source.staples?.join(",") ?? ""}|${source.landsShort ? "L" : ""}|${wordingPhrases.join(";")}|${source.raise?.key ?? ""}|${identity.join("")}|${filter}|${ownedOn ? `own${props.owned!.length}` : ""}`;

  useEffect(() => {
    let live = true;
    setPool(null);
    setStaplePool([]);
    setLandPool([]);
    setWordPool([]);
    setCombos(null);
    setError(null);
    setFilterInfo(null);
    (async () => {
      let only: string[] | undefined;
      if (filter) {
        try {
          const found = await scryfallOracleIds(buildQuery(filter, { identity: new Set(identity), inIdentity: true, legalOnly: true }));
          if (!live) return;
          setFilterInfo({ total: found.total, used: found.ids.length, warnings: found.warnings });
          if (!found.ids.length) {
            setCombos([]);
            setPool([]);
            return;
          }
          only = found.ids;
        } catch (e) {
          if (live) setError(`Couldn't run the filter on Scryfall: ${e instanceof Error ? e.message : String(e)}`);
          return;
        }
      }
      if (ownedOn) {
        const mine = new Set(ownedRef.current ?? []);
        only = only ? only.filter((id) => mine.has(id)) : [...mine];
        if (!only.length) {
          setCombos([]);
          setPool([]);
          return;
        }
      }
      const ask = async (slugs: string[], lands: boolean, tail: number) => {
        const call = () =>
          // Raise a stat keeps only cards that add to it (cheap ramp for Speed), so it asks for the deepest pool.
          api.suggest.pool({ p_slugs: slugs, p_identity: identity, p_exclude: deckIds, p_lands: lands, p_tail: tail, ...(source.raise ? { p_top: 300 } : {}), ...(only ? { p_only: only } : {}) });
        let res = await call();
        // The first call after a quiet spell can hit the database's time limit while it loads the tag tables
        // into memory; the second try runs warm.
        if (res.error && /timeout/i.test(res.error.message) && live) res = await call();
        return res;
      };
      // Staples need only the most-played end, so no least-played tail.
      const [main, staples, lands, words] = await Promise.all([
        ask(source.slugs, !!source.lands, 60),
        source.staples?.length ? ask(source.staples, false, 0) : Promise.resolve({ data: [], error: null }),
        source.landsShort ? ask([], true, 60) : Promise.resolve({ data: [], error: null }),
        // Without migration 0050 this errors, and the row simply doesn't show.
        wordingPhrases.length
          ? api.suggest.wordingPool({ p_phrases: wordingPhrases, p_identity: identity, p_exclude: deckIds, p_lim: 60, ...(only ? { p_only: only } : {}) })
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (!live) return;
      // Filters need migration 0044 (suggestion_pool with p_only); before it runs, the database doesn't know p_only.
      if (main.error && only && /p_only|suggestion_pool/i.test(main.error.message))
        return setError("Filters aren't available yet: the database needs an update. Clear the filters to see suggestions.");
      if (main.error) return setError(`Couldn't load suggestions: ${main.error.message}`);
      // Prices from your chosen store (Settings → Prices), so Budget's cap and the cheap score follow it.
      const priced = <C extends PoolCard>(rows: unknown) => ((rows ?? []) as C[]).map((c) => priceCard(c, props.priceSource));
      const found = priced<PoolCard>(main.data);
      const foundStaples = staples.error ? [] : priced<PoolCard>(staples.data);
      const foundLands = lands.error ? [] : priced<PoolCard>(lands.data);
      const foundWords = words.error ? [] : priced<PoolCard & { says: string[] }>(words.data);
      // Combos between the deck and the candidates, so a card that completes one can be held back (5c).
      const ids = [
        ...new Set([
          ...props.bracket.deckIds,
          ...[...found, ...foundStaples, ...foundLands, ...foundWords].map((c) => c.oracle_id),
        ]),
      ];
      const c = ids.length ? await api.combos.within(ids) : { data: [], error: null };
      if (!live) return;
      setCombos(c.error ? [] : ((c.data ?? []) as ComboRow[]));
      if (c.error) setError(`Couldn't check combos, so suggestions may include some: ${c.error.message}`);
      setStaplePool(foundStaples);
      setLandPool(foundLands);
      setWordPool(foundWords);
      setPool(found);
    })();
    return () => {
      live = false;
    };
    // Re-ask only when what we're suggesting for changes; cards added meanwhile are filtered out below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey, api]);

  // Angle counts: one wording search per idea in the commander's colors, split into in the deck and not.
  const angles = source.wording?.angles ?? [];
  const anglesKey = angles.map((a) => a.phrases.join(";")).join("|");
  useEffect(() => {
    let live = true;
    setAngleCounts({});
    if (!angles.length) return;
    const inDeck = new Set(deckIds);
    Promise.all(
      angles.map(async (a) => {
        const { data, error } = await api.suggest.withWording(a.phrases, identity, 2000);
        if (error) return null;
        const ids = ((data ?? []) as { oracle_id: string }[]).map((r) => r.oracle_id);
        const have = ids.filter((id) => inDeck.has(id)).length;
        return [a.key, { inDeck: have, toAdd: ids.length - have }] as const;
      }),
    ).then((rows) => live && setAngleCounts(Object.fromEntries(rows.filter((r) => r !== null))));
    return () => {
      live = false;
    };
    // Counted once per opening, like the pool.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anglesKey, identity.join(""), api]);

  // One idea open: every card for it (up to 60, most phrases then most played), scored like the rest.
  useEffect(() => {
    let live = true;
    setAnglePool(null);
    if (!angle) return;
    api.suggest
      .wordingPool({ p_phrases: angle.phrases, p_identity: identity, p_exclude: deckIds, p_lim: 60, ...(ownedOn ? { p_only: ownedRef.current ?? [] } : {}) })
      .then(({ data, error }) => {
        if (!live) return;
        if (error) setError(`Couldn't load the cards for ${angle.name}: ${error.message}`);
        setAnglePool(error ? [] : ((data ?? []) as (PoolCard & { says: string[] })[]).map((c) => priceCard(c, props.priceSource)));
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [angle?.key, ownedOn, api]);

  const target = props.bracket.target;
  const raise = source.raise;
  const fitsAsk = (c: PoolCard) => (!source.roleKey || score.rolesOf(c).includes(source.roleKey)) && (!raise || raise.reason(c) !== null);
  const eligible = pool && combos ? pool.filter((c) => !isInDeck(c.oracle_id) && fitsAsk(c)) : [];
  const gameChangers = props.bracket.deck.lines.filter((l) => l.card.game_changer).reduce((n, l) => n + l.quantity, 0);
  const eligibleStaples = pool && combos ? staplePool.filter((c) => !isInDeck(c.oracle_id)) : [];
  const eligibleLands = pool && combos ? landPool.filter((c) => !isInDeck(c.oracle_id)) : [];
  const deckInput: EvaluateInput = { ...props.bracket.deck, combos: combos ?? [] };
  const issues = new Map<string, Finding[]>();
  for (const c of [
    ...eligible,
    ...eligibleStaples,
    ...eligibleLands,
    ...(pool && combos ? [...wordPool, ...(anglePool ?? [])].filter((w) => !isInDeck(w.oracle_id)) : []),
  ]) {
    if (issues.has(c.oracle_id)) continue;
    const found = candidateIssues(deckInput, { line: { board: "main", quantity: 1, card: c }, tags: c.tags }, target);
    if (found.length) issues.set(c.oracle_id, found);
  }
  const allowed = (c: PoolCard) => showAbove || !issues.has(c.oracle_id);
  // Hidden gems is about less-played cards, so no staples there; Budget keeps them under the price cap.
  const { style, priceCap } = score.settings;
  const staples: Scored[] =
    style === "gems"
      ? []
      : pickStaples(
          eligibleStaples.filter((c) => allowed(c) && (style !== "budget" || (c.price_usd != null && Number(c.price_usd) <= priceCap))),
          { ...score, dismissed: props.dismissed },
        );
  const stapleIds = new Set(staples.map((r) => r.card.oracle_id));
  // Lands while the deck is short of its target: themes, how cheap and how played, like a role's picks; up to 8.
  const lands: Scored[] = source.landsShort
    ? scorePool(
        eligibleLands.filter((c) => allowed(c) && (style !== "budget" || (c.price_usd != null && Number(c.price_usd) <= priceCap))),
        { ...score, dismissed: props.dismissed, role: true, limit: 8 },
      )
    : [];
  const landIds = new Set(lands.map((r) => r.card.oracle_id));
  // Wording matches (v2): every card saying a phrase gets a little fit, here and in the main list; the best 8
  // that aren't staples or lands get their own row, at most 3 per reason. Hidden gems keeps its less-played meaning.
  // Two phrases with one reason (typal: "choose a creature type", "of the chosen type") count once.
  const sayWhy = source.wording?.why ?? {};
  const wording = new Map(wordPool.map((c) => [c.oracle_id, onePerReason(c.says, sayWhy)]));
  const eligibleWords = pool && combos ? wordPool.filter((c) => !isInDeck(c.oracle_id) && !stapleIds.has(c.oracle_id) && !landIds.has(c.oracle_id)) : [];
  const words: Scored[] = eligibleWords.length
    ? spreadByReason(
        scorePool(
          eligibleWords.filter((c) => allowed(c) && (style !== "budget" || (c.price_usd != null && Number(c.price_usd) <= priceCap))),
          { ...score, wording, dismissed: props.dismissed, limit: 60 },
        ),
        sayWhy,
      )
    : [];
  const wordIds = new Set(words.map((r) => r.card.oracle_id));
  const angleRows: Scored[] =
    angle && anglePool && pool && combos
      ? scorePool(
          anglePool.filter((c) => !isInDeck(c.oracle_id) && allowed(c) && (style !== "budget" || (c.price_usd != null && Number(c.price_usd) <= priceCap))),
          { ...score, wording: new Map(anglePool.map((c) => [c.oracle_id, onePerReason(c.says, sayWhy)])), dismissed: props.dismissed, limit: 60 },
        )
      : [];
  // A card shows once: in the Lands, Staples or Wording row before the main list.
  const hiddenAbove = new Set(
    [...eligible, ...eligibleStaples, ...eligibleLands, ...eligibleWords]
      .filter((c) => issues.has(c.oracle_id) && !props.dismissed.has(c.oracle_id))
      .map((c) => c.oracle_id),
  ).size;
  const rows: Scored[] = scorePool(
    eligible.filter((c) => allowed(c) && !stapleIds.has(c.oracle_id) && !landIds.has(c.oracle_id) && !wordIds.has(c.oracle_id)),
    { ...score, wording, dismissed: props.dismissed, role: !!source.roleKey || !!raise },
  );
  const nameOf = (x: string) =>
    pool?.find((c) => c.oracle_id === x)?.name ??
    staplePool.find((c) => c.oracle_id === x)?.name ??
    landPool.find((c) => c.oracle_id === x)?.name ??
    wordPool.find((c) => c.oracle_id === x)?.name ??
    props.bracket.deck.lines.find((l) => l.card.oracle_id === x)?.card.name ??
    "a card in your deck";
  const flagsOf = (id: string) => (issues.get(id) ?? []).map((f) => cardFlag(f, id, nameOf));
  // Said on a card with no role filled and no shared theme, so it never just reads "matches the tag".
  const why = (kind: "land" | "staple" | "main") =>
    kind === "land"
      ? "A popular land in your colors"
      : kind === "staple"
        ? "Popular in your colors"
        : source.lands
          ? "A popular land in your colors"
          : raise
            ? `Adds to ${raise.label}`
            : source.roleKey
            ? `A popular ${prettyTag(source.label).toLowerCase()} card in your colors`
            : `Has the ${prettyTag(source.label).toLowerCase()} tag, but none of your other themes`;
  // A card opens the sheet, and Prev / Next step through everything shown, in screen order.
  let openList: CardSummary[] = [];
  const cardFor = (r: Scored, best: boolean, kind: "land" | "staple" | "main" = "main") => (
    <ResultCard
      key={r.card.oracle_id}
      name={r.card.name}
      image={r.card.image_normal}
      card={r.card}
      best={best}
      onPreview={() => onPreview(r.card)}
      onOpen={() => props.onOpen(openList, Math.max(0, openList.findIndex((c) => c.oracle_id === r.card.oracle_id)))}
      onAdd={(board) => onAdd(r.card, board)}
      wish={props.wish ? { on: props.wish.has(r.card.oracle_id), toggle: () => props.wish!.toggle(r.card.oracle_id) } : undefined}
      dismiss={{ on: false, toggle: () => props.onDismiss(r.card) }}
    >
      <WhyLines
        row={r}
        why={why(kind)}
        sayWhy={sayWhy}
        roleNames={roleNames}
        above={flagsOf(r.card.oracle_id)}
        target={target}
        raises={raise && kind === "main" ? { label: raise.label, reason: raise.reason(r.card) ?? "" } : null}
        soft={raise ? strongFor(r.card, target, gameChangers, raise.tutor(r.card)) : []}
      />
    </ResultCard>
  );
  openList = [...lands, ...staples, ...(angle ? angleRows : words), ...rows].map((r) => r.card);
  const overall = !source.roleKey && !source.lands && !!source.staples;
  const showing = raise
    ? `picks to raise ${raise.label}`
    : source.lands
    ? "picks for Lands"
    : source.roleKey
      ? `picks for ${prettyTag(source.label)}`
      : overall
        ? "picks for the whole deck"
        : `picks with the ${prettyTag(source.label)} tag`;

  // What the picks leave out, at the top so a card hidden long ago isn't forgotten.
  const nDismissed = props.dismissed.size;
  const hiddenReasons: HiddenReason[] = [
    ...(ownedOn ? [{ text: "Only cards in your collection", action: { label: "Show all cards", onClick: () => setOnlyOwned(false) } }] : []),
    ...(nDismissed
      ? [
          {
            text: `${nDismissed} ${nDismissed === 1 ? "card" : "cards"} you marked Not for this deck ${nDismissed === 1 ? "is" : "are"} never suggested`,
            action: { label: reviewDismissed ? "Close" : "Review", onClick: () => setReviewDismissed((o) => !o) },
          },
        ]
      : []),
    ...(hiddenAbove > 0 && !showAbove
      ? [{ text: `${hiddenAbove} ${hiddenAbove === 1 ? "card" : "cards"} would go above bracket ${target}`, action: { label: "Show", onClick: () => setShowAbove(true) } }]
      : showAbove
        ? [{ text: `Showing cards above bracket ${target} (marked with a warning)`, action: { label: "Hide", onClick: () => setShowAbove(false) } }]
        : []),
  ];

  return (
    <div>
      <StyleControls settings={score.settings} onChange={props.onSettings} />
      {props.owned && (
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-foreground/15 px-3 text-sm">
          <input type="checkbox" checked={onlyOwned} onChange={(e) => setOnlyOwned(e.target.checked)} className="h-4 w-4 accent-accent" />
          <span className="font-medium">Only cards I own</span>
          <span className="opacity-60">suggest from your collection</span>
        </label>
      )}
      <FiltersBox
        fields={["types", "rarity", "text", "mv", "price", "keyword", "set", "since", "instantSpeed", "noReserved"]}
        draft={filterDraft}
        onDraft={(next, immediate) => {
          setFilterDraft(next);
          if (immediate) applyFilter(next);
        }}
        own={{ value: ownDraft, onChange: setOwnDraft }}
        applied={filter}
        applyLabel="Apply filters"
        hint="type, mana value, rarity, price, set…"
        onApply={() => applyFilter()}
        onClear={() => {
          setFilterDraft(EMPTY_FILTERS);
          setOwnDraft("");
          setFilter("");
        }}
        footer={filter ? <FilterInfo applied={filter} info={filterInfo} /> : null}
      />
      <ShowingChip
        label={showing}
        detail={STYLE_LABELS[score.settings.style]}
        onClear={props.onOverall}
        clearLabel="Back to picks for the whole deck"
      />
      <HiddenNote reasons={hiddenReasons}>
        {reviewDismissed && props.dismissed.size > 0 && <DismissedList ids={[...props.dismissed]} pool={pool ?? []} onRestore={props.onRestore} />}
      </HiddenNote>
      {props.saveError && <p className="mt-1 text-sm text-red-400">{props.saveError}</p>}
      {!hasCommander && <p className="mt-2 text-sm opacity-70">No commander yet, so every color is allowed.</p>}
      {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
      {!error && (pool === null || combos === null) && (
        <>
          <p className="mt-3 text-sm opacity-80">Finding cards that fit… the first search can take a few seconds.</p>
          <ul aria-hidden className={`mt-3 ${RESULT_GRID}`}>
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="aspect-[63/88] motion-safe:animate-pulse rounded-xl bg-foreground/10" />
            ))}
          </ul>
        </>
      )}
      {lands.length > 0 && (
        <section aria-label="Lands" className="mt-3">
          <h3 className="eyebrow">
            Lands: you&apos;re {source.landsShort} short of your target
          </h3>
          <p className="text-[13px] opacity-70">Ranked like the other picks: your themes, then how widely played. More → Auto build land base fills them all at once.</p>
          <ul className={`mt-2 ${RESULT_GRID}`}>
            {lands.map((r) => cardFor(r, false, "land"))}
          </ul>
          {!staples.length && !words.length && rows.length > 0 && <h3 className="eyebrow mt-5">Built for this deck</h3>}
        </section>
      )}
      {staples.length > 0 && (
        <section aria-label="Staples" className="mt-3">
          <h3 className="eyebrow">Staples for roles you&apos;re short on</h3>
          <p className="text-[13px] opacity-70">The most-played cards in your colors that fill them, themes or not.</p>
          <ul className={`mt-2 ${RESULT_GRID}`}>
            {staples.map((r) => cardFor(r, false, "staple"))}
          </ul>
          {!words.length && rows.length > 0 && <h3 className="eyebrow mt-5">Built for this deck</h3>}
        </section>
      )}
      {(words.length > 0 || (angles.length > 0 && pool !== null)) && (
        <section aria-label="Wording matches" className="mt-3">
          <h3 className="eyebrow">Wording matches</h3>
          <p className="text-[13px] opacity-70">
            Cards whose rules text says what your commander says, or makes it happen, read straight from the text (so brand-new cards count too).
          </p>
          {angles.length > 0 && (
            <div className="mt-2 space-y-1.5">
              <p className="text-[13px] opacity-70">Angles: the ideas behind them. Tap one for every card for that idea.</p>
              <AngleButtons
                angles={angles}
                why={sayWhy}
                counts={angleCounts}
                active={angle?.key ?? null}
                onPick={(a) => setAngle(angle?.key === a.key ? null : a)}
              />
            </div>
          )}
          {angle ? (
            <>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-medium">
                  Every card for {angle.name}
                  {anglePool && (anglePool.length >= 60 ? ` (the top ${angleRows.length})` : ` (${angleRows.length})`)}
                </h4>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => props.onSearch(angleQuery(angle), `every card for ${angle.name}`)}
                    title="Every card for this idea on Scryfall, not only the ones that fit your themes"
                    className="min-h-11 rounded-lg border border-foreground/20 px-3 text-sm hover:bg-foreground/10"
                  >
                    Search all cards for this ›
                  </button>
                  <button type="button" onClick={() => setAngle(null)} className="min-h-11 rounded-lg px-3 text-sm opacity-80 hover:bg-foreground/10">
                    ← Back to the mix
                  </button>
                </div>
              </div>
              {anglePool === null ? (
                <p className="mt-2 text-sm opacity-70">Reading every card for {angle.name}…</p>
              ) : angleRows.length === 0 ? (
                <p className="mt-2 text-sm opacity-60">Nothing new for this idea in your colors (cards already in the deck, dismissed or over the price cap are left out).</p>
              ) : (
                <ul className={`mt-2 ${RESULT_GRID}`}>
                  {angleRows.map((r) => cardFor(r, false))}
                </ul>
              )}
            </>
          ) : (
            <ul className={`mt-2 ${RESULT_GRID}`}>
              {words.map((r) => cardFor(r, false))}
            </ul>
          )}
          {rows.length > 0 && <h3 className="eyebrow mt-5">Built for this deck</h3>}
        </section>
      )}
      {pool !== null && combos !== null && rows.length === 0 && !staples.length && !lands.length && !words.length && (
        <p className="mt-3 text-sm opacity-60">
          {ownedOn && !pool.length
            ? "None of the cards you own fit this deck's themes in its colors (cards already in the deck are left out)."
            : filter && !pool.length
            ? "No cards in your colors match these filters and this deck's themes. Try loosening a filter."
            : pool.length && score.settings.style === "budget"
            ? "Nothing under this price cap. Try raising it."
            : pool.length && score.settings.style === "gems"
              ? "No lesser-played cards share this deck's themes. Try Best fit."
              : "No new cards found for this in your colors."}
        </p>
      )}
      {rows.length > 0 && (
        <ul className={`mt-3 ${RESULT_GRID}`}>
          {rows.map((r, i) => cardFor(r, i === 0))}
        </ul>
      )}
    </div>
  );
}
