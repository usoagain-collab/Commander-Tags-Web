// The deck page as a signed-out visitor sees it, built on the first visit and then served from Vercel's edge for
// everyone (public deck cache, Dec 4, 2026). The middleware sends signed-out visitors of /decks/<id> here without
// changing the address (src/lib/deck/public-view.ts); signed-in visitors keep the per-visitor page.
//
// Nothing here reads cookies or the user, so one visitor's view can never reach another. Every write to a deck
// refreshes this copy (src/lib/deck/public-cache.ts): card saves and settings through /api/decks/<id>/refresh,
// rename, sharing and delete in the server actions. The hourly rebuild catches what changes outside the deck
// (prices, the builder's name).
import { notFound } from "next/navigation";
import { DeckUnavailable } from "@/components/deck-unavailable";
import { DeckView, deckMetadata } from "../deck-page-parts";
import { loadPublicDeck, UUID } from "../load-deck";

export const revalidate = 3600;
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return { title: "Deck · Deck Genome" };
  const meta = deckMetadata(await loadPublicDeck(id.toLowerCase()));
  // One address per deck for search engines and link previews: the visible one, not this internal route.
  return { ...meta, alternates: { canonical: `/decks/${id.toLowerCase()}` } };
}

export default async function PublicDeckPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const loaded = await loadPublicDeck(id.toLowerCase());
  if (!loaded.deck) return <DeckUnavailable next={`/decks/${id}`} />;
  return <DeckView loaded={loaded} />;
}
