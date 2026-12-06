"use client";

import { priceCard } from "@/core/deck/store-prices";
import { useEffect, useRef, useState } from "react";
import { browserApi } from "@/api/browser";
import { entryKey, type CardSummary } from "@/core/deck/model";
import { buildQuery, isPlainWords, widenPlainWords, scryfallSearchUrl } from "@/core/search/query";
import {
  appendSyntax,
  CHEAT_SHEET,
  EMPTY_FILTERS,
  EXAMPLES,
  filterSyntax,
  SORTS,
  sortNote,
  type FilterForm,
  type SearchOrder,
  type SortDir,
} from "@/core/search/filters";
import { wordingQuery } from "@/core/search/wording";
import { WordingChips } from "./wording-ui";
import { FiltersBox } from "./filters-box";
import { HiddenNote, RESULT_GRID, ResultCard, ShowingChip, type HiddenReason } from "./result-card";
import { useTagAutocomplete } from "./tag-autocomplete";
import { type ScryfallCard, type ScryfallList, oracleIdOf, imageOf, type Props, FetchNewCard } from "./card-search-parts";
import { ArrowUpDown } from "@/components/icons/arrow-up-down";

export function CardSearch({ entries, identity, commanderName, onAdd, onPreview, onOpen, hideInDeck, onHideInDeck, withBanned, onWithBanned, initialText, initialLabel, wording = [], wish, dismissed, ownedOf, loadInOtherDecks, priceSource = "tcgplayer" }: Props) {
  const api = browserApi();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(initialText ?? "");
  const [inIdentity, setInIdentity] = useState(true);
  const [legalOnly, setLegalOnly] = useState(true);
  const [results, setResults] = useState<ScryfallCard[]>([]);
  const [summaries, setSummaries] = useState<Record<string, CardSummary>>({});
  const [total, setTotal] = useState<number | null>(null);
  const [nextPage, setNextPage] = useState<string | null>(null);
  const [sentQuery, setSentQuery] = useState<string | null>(null);
  // What the box held when it was sent, and a label for it when the search came from a chip or example.
  const [sentText, setSentText] = useState("");
  const [label, setLabel] = useState<{ text: string; label: string } | null>(initialText && initialLabel ? { text: initialText.trim(), label: initialLabel } : null);
  // Plain words were widened to names or rules text: say that in words rather than showing the syntax.
  const [sentPlain, setSentPlain] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [matching, setMatching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  // v2 (Nov 8, 2026): sort order, and the Filters drawer that writes syntax into the box.
  const [order, setOrder] = useState<SearchOrder>("edhrec");
  const [dir, setDir] = useState<SortDir>("auto");
  const [sentOrder, setSentOrder] = useState<{ order: SearchOrder; dir: SortDir }>({ order: "edhrec", dir: "auto" });
  const [filters, setFilters] = useState<FilterForm>(EMPTY_FILTERS);

  const { token, setToken, tags, activeTag, setActiveTag, updateToken, pickTag, onKeyDown } = useTagAutocomplete({ inputRef, text, setText, onEnter: () => search() });

  useEffect(() => {
    inputRef.current?.focus();
    if (initialText?.trim()) search();
    // Only on opening: later searches start from the Search button or Enter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- Scryfall search ----------

  async function fetchPage(url: string, append: boolean) {
    setLoading(true);
    setError(null);
    if (!append) setWarnings([]);
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      const body = await res.json();
      if (res.status === 404) {
        // Scryfall answers "no results" with a 404; that's an empty list, not an error.
        if (!append) {
          // An odd number of quotes is the usual reason a query finds nothing, and Scryfall doesn't say so.
          const quotes = (decodeURIComponent(url).match(/"/g) ?? []).length;
          setWarnings([...(body.warnings ?? []), ...(quotes % 2 ? ["Your search has an unmatched quote mark."] : [])]);
          setResults([]);
          setTotal(0);
          setNextPage(null);
        }
        return;
      }
      if (!res.ok) {
        setError(body.details ?? `Scryfall returned an error (${res.status}).`);
        return;
      }
      const list = body as ScryfallList;
      if (!append) setWarnings(list.warnings ?? []);
      // Show Scryfall's results right away; the add buttons appear as each card is matched to our data.
      setResults((prev) => (append ? [...prev, ...list.data] : list.data));
      setTotal(list.total_cards);
      setNextPage(list.has_more ? (list.next_page ?? null) : null);
      setLoading(false);
      setMatching(true);
      await loadSummaries(list.data);
    } catch {
      setError("Couldn't reach Scryfall. Check your connection and try again.");
    } finally {
      setLoading(false);
      setMatching(false);
    }
  }

  /** Match Scryfall's results to our card table (copy limits, commander flag, prices, tags later). */
  async function loadSummaries(cards: ScryfallCard[]) {
    const ids = [...new Set(cards.map(oracleIdOf).filter((id): id is string => !!id))].filter((id) => !summaries[id]);
    const found: Record<string, CardSummary> = {};
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += 60) batches.push(ids.slice(i, i + 60));
    // A page has up to 175 cards: the batches go out together rather than one after another.
    const results = await Promise.all(batches.map((b) => api.cards.summariesBatch(b)));
    for (const { data } of results) for (const c of (data ?? []) as CardSummary[]) found[c.oracle_id] = priceCard(c, priceSource);
    setSummaries((prev) => ({ ...prev, ...found }));
  }

  function search(typed = text, sort = { order, dir }) {
    const q = buildQuery(widenPlainWords(typed), { identity, inIdentity, legalOnly, withBanned });
    if (!typed.trim()) return;
    setSentQuery(q);
    setSentText(typed.trim());
    setSentPlain(isPlainWords(typed) ? typed.trim() : null);
    setSentOrder(sort);
    setToken(null);
    void fetchPage(scryfallSearchUrl(q, sort.order, sort.dir), false);
  }

  /** A new sort re-runs the last search straight away. */
  function changeSort(next: { order: SearchOrder; dir: SortDir }) {
    setOrder(next.order);
    setDir(next.dir);
    if (sentQuery && text.trim()) search(text, next);
  }

  /** Filters drawer: put the built syntax after what's typed, and search. */
  function addFilters() {
    const next = appendSyntax(text, filterSyntax(filters));
    setText(next);
    setFilters(EMPTY_FILTERS);
    search(next);
  }

  /** A chip or example: search it, and say what it is in words. */
  function runExample(query: string, named?: string) {
    setText(query);
    setLabel(named ? { text: query.trim(), label: named } : null);
    search(query);
  }

  /** ✕ on the Showing line: back to an empty box. */
  function clearSearch() {
    setText("");
    setLabel(null);
    setSentQuery(null);
    setSentText("");
    setResults([]);
    setTotal(null);
    setNextPage(null);
    setWarnings([]);
    setError(null);
    inputRef.current?.focus();
  }

  // ---------- render ----------

  const inDeck = (id: string) =>
    (entries[entryKey("commander", id)] ?? 0) + (entries[entryKey("main", id)] ?? 0) + (entries[entryKey("companion", id)] ?? 0);
  // Moxfield's #3 request: optionally hide results that are already in the deck. Filtered here rather than
  // in the Scryfall query, which can't know what's in this deck.
  const isInDeck = (sf: ScryfallCard) => {
    const id = oracleIdOf(sf);
    return !!id && inDeck(id) > 0;
  };
  const [onlyOwned, setOnlyOwned] = useState(false);
  // "Not already in another deck" (Dec 6, 2026): copies you own minus the copies your other decks use.
  const [freeOnly, setFreeOnly] = useState(false);
  const [inOtherDecks, setInOtherDecks] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    if (!onlyOwned || !freeOnly || inOtherDecks || !loadInOtherDecks) return;
    let live = true;
    loadInOtherDecks().then((m) => live && setInOtherDecks(m), () => live && setFreeOnly(false));
    return () => {
      live = false;
    };
  }, [onlyOwned, freeOnly, inOtherDecks, loadInOtherDecks]);
  const isOwned = (sf: ScryfallCard) => {
    const id = oracleIdOf(sf);
    return !!id && !!ownedOf && ownedOf(id) - (freeOnly && inOtherDecks ? (inOtherDecks.get(id) ?? 0) : 0) > 0;
  };
  const [showDismissed, setShowDismissed] = useState(false);
  const isDismissed = (sf: ScryfallCard) => {
    const id = oracleIdOf(sf);
    return !!id && !!dismissed?.has(id);
  };
  const shown = results.filter(
    (sf) => (!hideInDeck || !isInDeck(sf)) && (!onlyOwned || !ownedOf || isOwned(sf)) && (showDismissed || !isDismissed(sf)),
  );
  const hiddenCount = results.length - shown.length;
  // What the list leaves out, each with its own way back (counted per reason, so a card can count twice).
  const plural = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;
  const nDismissed = results.filter(isDismissed).length;
  const nInDeck = hideInDeck ? results.filter(isInDeck).length : 0;
  const nUnowned = onlyOwned && ownedOf ? results.filter((sf) => !isOwned(sf)).length : 0;
  const hiddenReasons: HiddenReason[] = [
    ...(nDismissed && !showDismissed
      ? [{ text: `${plural(nDismissed)} you marked Not for this deck`, action: { label: "Show", onClick: () => setShowDismissed(true) } }]
      : nDismissed
        ? [{ text: `Showing ${plural(nDismissed)} you marked Not for this deck`, action: { label: "Hide", onClick: () => setShowDismissed(false) } }]
        : []),
    ...(nInDeck ? [{ text: `${plural(nInDeck)} already in your deck`, action: { label: "Show", onClick: () => onHideInDeck(false) } }] : []),
    ...(nUnowned ? [{ text: freeOnly ? `${plural(nUnowned)} you don't own or already use in another deck` : `${plural(nUnowned)} you don't own`, action: { label: "Show", onClick: () => setOnlyOwned(false) } }] : []),
  ];

  // The cards the sheet steps through: results we've matched to our data, in screen order.
  const openable = shown.map((sf) => oracleIdOf(sf)).flatMap((id) => (id && summaries[id] ? [summaries[id]] : []));
  const showingLabel =
    label && label.text === sentText ? (
      label.label
    ) : sentPlain ? (
      <span title={sentQuery ?? undefined}>cards whose name or rules text has “{sentPlain}”</span>
    ) : (
      <code className="break-all font-mono text-[13px]">{sentQuery}</code>
    );

  return (
    <div>
      <div className="relative flex gap-2">
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            requestAnimationFrame(updateToken);
          }}
          onKeyDown={onKeyDown}
          onKeyUp={(e) => ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) && updateToken()}
          onClick={updateToken}
          onBlur={() => setTimeout(() => setToken(null), 150)}
          placeholder="A name, words from the rules, or otag:ramp t:creature"
          aria-label="Search all cards"
          spellCheck={false}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-foreground/20 bg-transparent px-3"
        />
        <button type="button" onClick={() => search()} disabled={loading || !text.trim()} className="btn btn-accent min-h-11 px-4 disabled:opacity-50">
          Search
        </button>

        {token && tags.length > 0 && (
          <ul
            role="listbox"
            aria-label={{ oracle: "Oracle tags", art: "Art tags", type: "Card types", keyword: "Keywords", set: "Sets" }[token.kind]}
            className="absolute left-0 top-full z-20 mt-1 max-h-80 w-full max-w-xl overflow-auto rounded-md border border-foreground/15 bg-background text-sm shadow-lg"
          >
            {tags.map((t, i) => (
              <li
                key={t.slug}
                role="option"
                aria-selected={i === activeTag}
                title={t.description ?? undefined}
                onMouseEnter={() => setActiveTag(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pickTag(t);
                }}
                className={`flex cursor-pointer items-baseline justify-between gap-3 px-3 py-1.5 ${
                  i === activeTag ? "bg-foreground/10" : ""
                }`}
              >
                <span className="min-w-0 truncate">
                  <span className="font-mono">{t.slug}</span>
                  {t.description && <span className="ml-2 text-xs opacity-60">{t.description}</span>}
                </span>
                {t.size > 0 && <span className="shrink-0 text-xs tabular-nums opacity-60">{t.size.toLocaleString()} cards</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2">
          <span className="opacity-70">Sort</span>
          <select
            value={order}
            onChange={(e) => changeSort({ order: e.target.value as SearchOrder, dir })}
            aria-label="Sort results by"
            className="min-h-11 rounded-lg border border-foreground/20 bg-background px-2"
          >
            {SORTS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => changeSort({ order, dir: dir === "auto" ? "desc" : dir === "desc" ? "asc" : "auto" })}
          title="Change the direction"
          className="min-h-11 rounded-lg border border-foreground/20 px-3 hover:bg-foreground/10"
        >
          <ArrowUpDown size={14} aria-hidden className="mr-1.5 inline-block align-[-2px]" />
          {sortNote(order, dir)}
        </button>
        <details className="relative">
          <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-foreground/20 px-3 hover:bg-foreground/10" title="Search syntax cheat sheet">
            ? Syntax
          </summary>
          <div className="absolute right-0 top-full z-20 mt-1 w-[min(26rem,calc(100vw-3rem))] rounded-lg border border-foreground/15 bg-background p-3 text-xs shadow-lg sm:left-0 sm:right-auto">
            <table className="w-full">
              <tbody>
                {CHEAT_SHEET.map((r) => (
                  <tr key={r.syntax} className="align-top">
                    <td className="whitespace-nowrap py-1 pr-3 font-mono">{r.syntax}</td>
                    <td className="py-1 opacity-80">{r.means}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 opacity-80">
              Type <code>otag:</code>, <code>art:</code>, <code>t:</code>, <code>kw:</code> or <code>s:</code> in the box for suggestions.
            </p>
            <a href="https://scryfall.com/docs/syntax" target="_blank" rel="noopener noreferrer" className="mt-2 inline-block underline opacity-80">
              Full syntax guide on Scryfall
            </a>
          </div>
        </details>
      </div>

      <FiltersBox
        fields={["types", "colors", "rarity", "text", "mv", "price", "keyword", "set", "since", "instantSpeed", "noReserved"]}
        colorChoices={identity && inIdentity ? [...["W", "U", "B", "R", "G"].filter((c) => identity.has(c)), "C"] : undefined}
        draft={filters}
        onDraft={(next) => setFilters(next)}
        applyLabel="Add to search"
        hint="build a search without the syntax"
        onApply={addFilters}
        onClear={() => setFilters(EMPTY_FILTERS)}
      />

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs opacity-80">
        {identity && (
          <label className="flex min-h-9 items-center gap-1.5">
            <input type="checkbox" checked={inIdentity} onChange={(e) => setInIdentity(e.target.checked)} />
            Only {commanderName ? `${commanderName}${commanderName.endsWith("s") ? "'" : "'s"}` : "commander"} colors
          </label>
        )}
        <label className="flex min-h-9 items-center gap-1.5">
          <input type="checkbox" checked={legalOnly} onChange={(e) => setLegalOnly(e.target.checked)} />
          Commander-legal paper cards
        </label>
        {legalOnly && (
          <label className="flex min-h-9 items-center gap-1.5" title="Also show cards banned in Commander, and new cards that aren't released yet">
            <input type="checkbox" checked={withBanned} onChange={(e) => onWithBanned(e.target.checked)} />
            Include banned and preview cards
          </label>
        )}
        <label className="flex min-h-9 items-center gap-1.5">
          <input type="checkbox" checked={hideInDeck} onChange={(e) => onHideInDeck(e.target.checked)} />
          Hide cards in deck
        </label>
        {ownedOf && (
          <label className="flex min-h-9 items-center gap-1.5" title="Only cards in your collection">
            <input type="checkbox" checked={onlyOwned} onChange={(e) => setOnlyOwned(e.target.checked)} />
            Hide cards I don&apos;t own
          </label>
        )}
        {ownedOf && onlyOwned && loadInOtherDecks && (
          <label className="flex min-h-9 items-center gap-1.5" title="Also hide cards whose copies your other decks already use">
            <input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} />
            {freeOnly && !inOtherDecks ? "Checking your decks…" : "Not already in another deck"}
          </label>
        )}
      </div>

      {wording.length > 0 && (!text.trim() || wording.some((p) => wordingQuery(p) === text.trim())) && (
        <div className="mt-3 space-y-1.5 text-sm">
          <p className="text-xs opacity-60">
            Wording from {commanderName ?? "your commander"}: find cards that say the same thing (~ means the card&apos;s own name)
          </p>
          <WordingChips phrases={wording} active={text.trim()} onSearch={(q, phrase) => runExample(q, `cards that say “${phrase}”`)} />
        </div>
      )}

      {!sentQuery && !text.trim() && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs opacity-60">Try:</span>
          {EXAMPLES.map((ex) => (
            <button
              key={ex.query}
              type="button"
              onClick={() => runExample(ex.query, ex.label.toLowerCase())}
              title={ex.query}
              className="min-h-11 rounded-full border border-foreground/20 px-3 hover:bg-foreground/10"
            >
              {ex.label}
            </button>
          ))}
        </div>
      )}

      {sentQuery && (
        <ShowingChip
          label={showingLabel}
          detail={
            total !== null
              ? `${total.toLocaleString()} ${total === 1 ? "card" : "cards"}${total > 1 ? `, ${sortNote(sentOrder.order, sentOrder.dir)}` : ""}`
              : loading
                ? "searching…"
                : undefined
          }
          onClear={clearSearch}
          clearLabel="Clear the search"
        />
      )}
      {sentQuery && (
        <HiddenNote reasons={hiddenReasons}>
          {shown.length === 0 && nextPage && hiddenCount > 0 && <p className="pb-1 text-xs opacity-75">Everything on this page is hidden. Show more loads the next page.</p>}
        </HiddenNote>
      )}
      {warnings.map((w) => (
        <p key={w} className="mt-2 text-sm text-amber-700 dark:text-amber-400">
          Scryfall: {w}
        </p>
      ))}
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
      {total === 0 && !error && !loading && <p className="mt-3 text-sm opacity-70">No cards match that search.</p>}

      {shown.length > 0 && (
        <ul className={`mt-3 ${RESULT_GRID}`}>
          {shown.map((sf) => {
            const id = oracleIdOf(sf);
            const card = id ? summaries[id] : undefined;
            return (
              <ResultCard
                key={sf.id}
                name={sf.name}
                image={imageOf(sf)}
                card={card}
                inDeck={id ? inDeck(id) : 0}
                onPreview={() => card && onPreview(card)}
                onOpen={() => card && onOpen(openable, Math.max(0, openable.indexOf(card)))}
                onAdd={(board) => card && onAdd(card, board)}
                wish={wish && card ? { on: wish.has(card.oracle_id), toggle: () => wish.toggle(card.oracle_id) } : undefined}
                dismiss={dismissed && card ? { on: dismissed.has(card.oracle_id), toggle: () => dismissed.toggle(card) } : undefined}
                pending={
                  matching ? (
                    <p className="min-h-6 text-xs opacity-50">Matching…</p>
                  ) : (
                    <FetchNewCard
                      scryfallId={sf.id}
                      onFetched={(fetched) => {
                        setSummaries((s) => ({ ...s, [fetched.oracle_id]: fetched }));
                        onAdd(fetched, "main");
                      }}
                    />
                  )
                }
              />
            );
          })}
        </ul>
      )}

      {nextPage && (
        <button
          type="button"
          onClick={() => fetchPage(nextPage, true)}
          disabled={loading}
          className="mt-4 min-h-11 rounded-lg border border-foreground/20 px-4 text-sm disabled:opacity-50"
        >
          {loading ? "Loading…" : `Show more (${results.length} of ${total?.toLocaleString()})`}
        </button>
      )}
      {loading && !nextPage && <p className="mt-3 text-sm opacity-60">Searching Scryfall…</p>}
    </div>
  );
}

