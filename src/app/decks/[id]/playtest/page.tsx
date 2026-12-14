import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DeckUnavailable } from "@/components/deck-unavailable";
import { readCardLang, type Localized } from "@/core/deck/card-language";
import { printingIdFromImage, printingImage } from "@/core/deck/printing";
import { serverApi, getProfileLook } from "@/api/server";
import { loadDeck, UUID } from "../load-deck";
import { PlaytestView, TABLE_FALLBACK, playtestCards } from "./playtest-view";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return { title: "Playtest · Deck Genome" };
  const { deck } = await loadDeck(id, "playtest");
  return { title: deck ? `Playtest: ${deck.name} · Deck Genome` : "Playtest · Deck Genome" };
}

/** The playtester (Phase 6), signed in. Signed-out visitors get the cached copy in view/page.tsx (Dec 5, 2026). */
export default async function PlaytestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  // Streamed like the deck page (refactor M8): the table's code downloads while the deck loads. The placeholder is
  // the empty dark table, so nothing jumps when the cards arrive.
  return (
    <Suspense fallback={TABLE_FALLBACK}>
      <PlaytestContent id={id} />
    </Suspense>
  );
}

async function PlaytestContent({ id }: { id: string }) {
  // One call brings the deck, its card details and the tokens it can make (6c).
  const [loaded, look] = await Promise.all([loadDeck(id, "playtest"), getProfileLook()]);
  const { user, deck } = loaded;
  if (!deck) {
    if (!user) return <DeckUnavailable next={`/decks/${id}/playtest`} />;
    notFound();
  }
  const cards = playtestCards(loaded);
  // Card language (v2): pictures already looked up for your language (the deck page looks up the rest).
  const lang = readCardLang(loaded.profile?.tag_view);
  if (lang !== "en") {
    const ids = [...new Set(cards.map((c) => printingIdFromImage(c.image)).filter((x): x is string => !!x))];
    const api = await serverApi();
    const found = new Map<string, Localized>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await api.cards.localized(lang, ids.slice(i, i + 100));
      for (const r of data ?? []) if (r.localized_id) found.set(r.printing_id, { localized_id: r.localized_id, image_v: r.image_v });
    }
    for (const c of cards) {
      const id = printingIdFromImage(c.image);
      const hit = id ? found.get(id) : undefined;
      if (hit) c.image = printingImage(hit.localized_id, "normal", "front", hit.image_v);
    }
  }

  return <PlaytestView loaded={loaded} cards={cards} playerName={look.name} />;
}
