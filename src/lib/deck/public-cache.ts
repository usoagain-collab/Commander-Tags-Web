// Public deck cache (Dec 4, 2026): server-side refresh of a deck's edge-cached view (src/app/decks/[id]/view/).
// Call it after anything a visitor would see changes: cards, name, settings, sharing, deletion. Vercel then drops
// the cached copy everywhere and the next visitor gets a fresh one.
import "server-only";
import { revalidatePath } from "next/cache";
import { publicViewPath } from "@/core/deck/public-view";

export function refreshPublicDeck(deckId: string) {
  revalidatePath(publicViewPath(deckId));
  revalidatePath(publicViewPath(deckId, true));
}
