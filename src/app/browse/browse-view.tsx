"use client";

// Browse's form and results. The page is built once (refactor M2, Dec 1, 2026) with the unfiltered list; a search
// in the address (?q=, colors, bracket, ...) is read here and fetched from /api/browse.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ManaSymbol } from "@/components/mana-cost";
import { BRACKETS } from "@/core/brackets/rules";
import { browseHref, parseBrowseQuery, type BrowseQuery, type DeckTile } from "@/lib/browse/public-decks";
import { PublicDeckTile } from "@/components/public-deck-tile";
import { ChevronLeft } from "@/components/icons/chevron-left";
import { ChevronRight } from "@/components/icons/chevron-right";

type Result = { decks: DeckTile[]; more: boolean };

const DEFAULT_QUERY = parseBrowseQuery({});

/** Reads the address. Kept apart, under its own Suspense, so the rest of the page is in the cached HTML. */
function QueryFromUrl({ onQuery }: { onQuery: (search: string) => void }) {
  const search = useSearchParams().toString();
  useEffect(() => onQuery(search), [search, onQuery]);
  return null;
}

export function BrowseView({ initial }: { initial: Result | null }) {
  const [search, setSearch] = useState("");
  const [loaded, setLoaded] = useState<{ search: string; result: Result | null }>({ search: "", result: initial });
  const params = new URLSearchParams(search);
  const query: BrowseQuery = search ? parseBrowseQuery(Object.fromEntries([...new Set(params.keys())].map((k) => [k, params.getAll(k)]))) : DEFAULT_QUERY;
  const plain = browseHref(query, {}) === browseHref(DEFAULT_QUERY, {});

  useEffect(() => {
    if (plain) {
      setLoaded({ search, result: initial });
      return;
    }
    let live = true;
    const get = () =>
      fetch(`/api/browse?${search}`)
        .then((r) => (r.ok ? (r.json() as Promise<Result>) : null))
        .catch(() => null);
    // One retry: the first search after a quiet spell can time out while the database warms up.
    get()
      .then((result) => result ?? get())
      .then((result) => live && setLoaded({ search, result }));
    return () => {
      live = false;
    };
  }, [search, plain, initial]);

  const loading = loaded.search !== search;
  const result = loaded.result;

  return (
    <>
      <Suspense fallback={null}>
        <QueryFromUrl onQuery={setSearch} />
      </Suspense>
      {/* Keyed by the search, so the boxes show what the address asks for after Back or a link. */}
      <div key={search} className={loading ? "opacity-60 transition-opacity" : undefined} aria-busy={loading}>
      <form method="get" action="/browse" className="panel mt-4 flex flex-wrap items-end gap-3 p-3">
          <label className="flex min-w-0 flex-1 flex-col text-sm">
            <span className="opacity-80">Commander</span>
            <input
              name="q"
              defaultValue={query.q}
              placeholder="Any commander, e.g. Atraxa"
              className="mt-1 min-h-11 rounded-md border border-foreground/20 bg-background px-3"
            />
          </label>
          <fieldset className="text-sm">
            <legend className="opacity-80">Colors (exactly)</legend>
            <div className="mt-1 flex gap-1">
              {[..."WUBRGC"].map((c) => (
                <label key={c} className="flex min-h-11 cursor-pointer items-center gap-1 rounded-md border border-foreground/20 px-2">
                  <input type="checkbox" name="colors" value={c} defaultChecked={c === "C" ? query.colors === "C" : query.colors.includes(c)} className="accent-accent" />
                  <ManaSymbol symbol={c} size={18} />
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex flex-col text-sm">
            <span className="opacity-80">Bracket</span>
            <select name="bracket" defaultValue={query.bracket ?? ""} className="mt-1 min-h-11 rounded-md border border-foreground/20 bg-background px-2">
              <option value="">Any</option>
              {BRACKETS.map((b) => (
                <option key={b.n} value={b.n}>
                  {b.n}: {b.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="precons" value="1" defaultChecked={query.precons} className="h-4 w-4 accent-accent" />
            Include precons
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="help" value="1" defaultChecked={query.help} className="h-4 w-4 accent-accent" />
            Wants feedback
          </label>
          <button className="btn btn-accent min-h-11">Search</button>
        </form>

        {!result ? (
          <p className="mt-6 text-sm text-red-400">Couldn&rsquo;t load decks just now. Try again in a moment.</p>
        ) : result.decks.length === 0 ? (
          <p className="mt-6 text-sm opacity-70">
            {query.help ? "No public decks are asking for feedback right now." : "No public decks match."}{" "}
            {query.q || query.colors || query.bracket || query.help ? (
              <Link href="/browse" className="underline">
                Clear the filters
              </Link>
            ) : null}
          </p>
        ) : (
          <>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {result.decks.map((d) => (
                <PublicDeckTile key={d.id} deck={d} showAge />
              ))}
            </ul>
            <nav aria-label="Pages" className="mt-6 flex justify-between text-sm">
              {query.page > 1 ? (
                <Link className="btn min-h-11" href={browseHref(query, { page: query.page - 1 })}>
                  <ChevronLeft size={16} aria-hidden />
                  Newer
                </Link>
              ) : (
                <span />
              )}
              {result.more && (
                <Link className="btn min-h-11" href={browseHref(query, { page: query.page + 1 })}>
                  Older
                  <ChevronRight size={16} aria-hidden />
                </Link>
              )}
            </nav>
          </>
        )}
      </div>
    </>
  );
}
