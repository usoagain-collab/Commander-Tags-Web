// The playtester as a signed-out visitor sees it, cached at Vercel's edge like the deck page's view (Dec 5, 2026).
// The middleware sends signed-out visitors of /decks/<id>/playtest here without changing the address. Nothing here
// reads cookies or the user; every deck write refreshes this copy (src/lib/deck/public-cache.ts).
import { notFound } from "next/navigation";
import { DeckUnavailable } from "@/components/deck-unavailable";
import { loadPublicDeck, UUID } from "../../load-deck";
import { PlaytestView, playtestCards } from "../playtest-view";

export const revalidate = 3600;
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return { title: "Playtest · Deck Genome" };
  const { deck } = await loadPublicDeck(id.toLowerCase(), "playtest");
  return {
    title: deck ? `Playtest: ${deck.name} · Deck Genome` : "Playtest · Deck Genome",
    alternates: { canonical: `/decks/${id.toLowerCase()}/playtest` },
  };
}

export default async function PublicPlaytestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const loaded = await loadPublicDeck(id.toLowerCase(), "playtest");
  if (!loaded.deck) return <DeckUnavailable next={`/decks/${id}/playtest`} />;
  // Signed out there is no card language or player name, so English pictures and "Player", as before.
  return <PlaytestView loaded={loaded} cards={playtestCards(loaded)} playerName={null} />;
}
