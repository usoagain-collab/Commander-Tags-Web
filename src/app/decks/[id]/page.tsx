import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DeckUnavailable } from "@/components/deck-unavailable";
import { DeckSkeleton } from "./deck-skeleton";
import { DeckView, deckMetadata } from "./deck-page-parts";
import { loadDeck, UUID } from "./load-deck";

// Signed-in visitors land here. Signed-out ones are sent to the cached copy in view/page.tsx by the middleware
// (src/lib/deck/public-view.ts), so this page always runs per visitor and is never cached.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return { title: "Deck · Deck Genome" };
  return deckMetadata(await loadDeck(id, "editor"));
}

export default async function DeckPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  // Stream the page (refactor M8): the header, styles and the editor's JavaScript leave right away, and the deck
  // follows when the database answers, so the browser fetches code while the server waits instead of after.
  return (
    <Suspense fallback={<DeckSkeleton />}>
      <DeckContent id={id} />
    </Suspense>
  );
}

async function DeckContent({ id }: { id: string }) {
  // One call brings the deck, card details, the deck's tags and your view settings, so the editor opens with
  // its role profile and top tags ready.
  const loaded = await loadDeck(id, "editor");
  if (!loaded.deck) {
    if (!loaded.user) return <DeckUnavailable next={`/decks/${id}`} />;
    notFound();
  }
  return <DeckView loaded={loaded} />;
}
