// Browse public decks (V3): anyone, signed in or not, can find public decks by commander, colors and bracket.
// Precons have their own page, so they are left out unless asked for. Read signed out (no cookies) and kept for
// five minutes per search, like the precons list. No migration: public decks are already readable by anyone.
import { parseBrowseQuery } from "@/lib/browse/public-decks";
import { searchPublicDecks as search } from "@/lib/browse/cached";
import { BrowseView } from "./browse-view";

export const metadata = {
  title: "Browse Commander decks · Deck Genome",
  description: "Find public Commander decks by commander, colors and bracket, and see how each one is built.",
};

// Built with the unfiltered list and rebuilt every five minutes, served from Vercel's edge (refactor M2, Dec 1, 2026).
// Searches are read and fetched in the browser (browse-view.tsx, /api/browse).
export const revalidate = 300;

export default async function BrowsePage() {
  const query = parseBrowseQuery({});
  let result: Awaited<ReturnType<typeof search>> | null = null;
  try {
    result = await search(query);
  } catch (e) {
    console.error("browse failed", e);
    // A rebuild that fails keeps serving the last good page; only the very first build shows the error.
    if (process.env.NEXT_PHASE !== "phase-production-build") throw e;
  }

  return (
    <main className="mx-auto max-w-[1500px] px-4 py-8 sm:px-6">
      <h1 className="display text-3xl">Browse decks</h1>
      <p className="mt-1 text-sm opacity-80">Public decks people have built here. Open one to see its role bars, play it, or copy it to your decks.</p>

      <BrowseView initial={result} />
    </main>
  );
}
