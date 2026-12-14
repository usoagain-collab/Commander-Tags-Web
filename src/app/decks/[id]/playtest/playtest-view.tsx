// Shared by the playtester (per visitor, page.tsx) and its cached copy for signed-out visitors (view/page.tsx):
// builds the table's cards from one loaded deck.
import { backImageOf, type DeckCard } from "@/core/playtest/game";
import { printingImage } from "@/core/deck/printing";
import { mergeTokens } from "@/core/deck/token-merge";
import type { LoadedDeck } from "../load-deck";
import { PlaytestTable } from "./playtest-table";

type Found = Exclude<LoadedDeck, { deck: null }>;

/** The commander(s) and mainboard as table cards; the maybeboard and companion stay out of the game. */
export function playtestCards(loaded: Found): DeckCard[] {
  const byId = new Map(loaded.cards.map((c) => [c.oracle_id, c]));
  return loaded.rows
    .filter((r) => r.board === "commander" || r.board === "main")
    .flatMap((r) => {
      const c = byId.get(r.oracle_id);
      const printing = r.printing ?? loaded.preferred[r.oracle_id];
      return c ? [{ oracleId: c.oracle_id, name: c.name, image: printing ? printingImage(printing.id, "normal", "front", printing.image_v) : c.image_normal, typeLine: c.type_line, quantity: r.quantity, commander: r.board === "commander" }] : [];
    });
}

/** The table, once card pictures are final. Two-image cards get their back from the chosen printing and language. */
export function PlaytestView({ loaded, cards, playerName }: { loaded: Found; cards: DeckCard[]; playerName: string | null }) {
  const layouts = new Map(loaded.cards.map((c) => [c.oracle_id, c.layout]));
  for (const c of cards) c.back = backImageOf(c.image, layouts.get(c.oracleId));
  const { deck, user } = loaded;
  // A game table: dark in both looks, so the felt and the cards keep their contrast.
  return (
    <div data-theme="dark" className="h-full bg-background text-foreground">
      <PlaytestTable deck={{ id: deck.id, name: deck.name }} cards={cards} tokens={mergeTokens(loaded.tokens)} canFlag={!!user && deck.owner_id === user.id} playerName={playerName} />
    </div>
  );
}

export const TABLE_FALLBACK = <div data-theme="dark" role="status" aria-label="Loading the table" className="h-full min-h-screen bg-background" />;
