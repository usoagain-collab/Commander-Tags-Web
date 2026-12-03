import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DeckUnavailable } from "@/components/deck-unavailable";
import { backImageOf, type DeckCard } from "@/core/playtest/game";
import { readCardLang, type Localized } from "@/core/deck/card-language";
import { printingIdFromImage, printingImage } from "@/core/deck/printing";
import { serverApi, getProfileLook } from "@/api/server";
import { mergeTokens } from "@/core/deck/token-merge";
import { loadDeck, UUID } from "../load-deck";
import { PlaytestTable } from "./playtest-table";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return { title: "Playtest · Deck Genome" };
  const { deck } = await loadDeck(id, "playtest");
  return { title: deck ? `Playtest: ${deck.name} · Deck Genome` : "Playtest · Deck Genome" };
}

/** The playtester (Phase 6): the commander(s) and mainboard; the maybeboard and companion stay out of the game. */
export default async function PlaytestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  // Streamed like the deck page (refactor M8): the table's code downloads while the deck loads. The placeholder is
  // the empty dark table, so nothing jumps when the cards arrive.
  return (
    <Suspense fallback={<div data-theme="dark" role="status" aria-label="Loading the table" className="h-full min-h-screen bg-background" />}>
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
  const byId = new Map(loaded.cards.map((c) => [c.oracle_id, c]));
  const cards: DeckCard[] = loaded.rows
    .filter((r) => r.board === "commander" || r.board === "main")
    .flatMap((r) => {
      const c = byId.get(r.oracle_id);
      const printing = r.printing ?? loaded.preferred[r.oracle_id];
      return c ? [{ oracleId: c.oracle_id, name: c.name, image: printing ? printingImage(printing.id, "normal", "front", printing.image_v) : c.image_normal, typeLine: c.type_line, quantity: r.quantity, commander: r.board === "commander" }] : [];
    });
  const layouts = new Map(loaded.cards.map((c) => [c.oracle_id, c.layout]));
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

  // Two-image cards (transform, modal DFCs) can flip on the table; the back follows the chosen printing and language.
  for (const c of cards) c.back = backImageOf(c.image, layouts.get(c.oracleId));

  // A game table: dark in both looks, so the felt and the cards keep their contrast.
  return (
    <div data-theme="dark" className="h-full bg-background text-foreground">
      <PlaytestTable deck={{ id: deck.id, name: deck.name }} cards={cards} tokens={mergeTokens(loaded.tokens)} canFlag={deck.owner_id === user?.id} playerName={look.name} />
    </div>
  );
}
