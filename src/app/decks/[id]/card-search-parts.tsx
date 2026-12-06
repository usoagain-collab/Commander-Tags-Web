"use client";

// Card search: Scryfall result types, helpers and the new card button (split from card-search.tsx, refactor M5a).
import { type PriceSource } from "@/core/deck/store-prices";
import { useState } from "react";
import { type Board, type CardSummary, type Entries } from "@/core/deck/model";
import { importCard } from "@/lib/scryfall/import-card";

/** The few fields we use from a Scryfall card object. */
export type ScryfallCard = {
  id: string;
  oracle_id?: string;
  name: string;
  image_uris?: { normal?: string };
  card_faces?: { oracle_id?: string; image_uris?: { normal?: string } }[];
};

export type ScryfallList = {
  data: ScryfallCard[];
  has_more: boolean;
  next_page?: string;
  total_cards: number;
  warnings?: string[]; // e.g. "Invalid expression “foo:bar” was ignored."
};

/** An autocomplete choice: a tag from our data, or (size 0) a type, keyword or set from Scryfall's catalogs. */
export type Tag = { slug: string; label: string; size: number; description: string | null };

export const oracleIdOf = (c: ScryfallCard) => c.oracle_id ?? c.card_faces?.[0]?.oracle_id;

export const imageOf = (c: ScryfallCard) => c.image_uris?.normal ?? c.card_faces?.[0]?.image_uris?.normal;

export type Props = {
  /** Where prices come from (Settings → Prices). */
  priceSource?: PriceSource;
  entries: Entries;
  identity: Set<string> | null;
  commanderName: string | null;
  onAdd: (card: CardSummary, board: Board) => void;
  /** Wish list (v2): mark and toggle cards on your list. */
  wish?: { has: (oracleId: string) => boolean; toggle: (oracleId: string) => void };
  /** Not for this deck: hidden from search results too, unless shown; the same list Suggested uses. */
  dismissed?: { has: (oracleId: string) => boolean; toggle: (card: CardSummary) => void };
  /** Collection tracking (v2): copies you own of a card, when you track a collection. */
  ownedOf?: (oracleId: string) => number;
  /** Copies of each card in your other decks, for "Not already in another deck" (loaded on first use). */
  loadInOtherDecks?: () => Promise<Map<string, number>>;
  onPreview: (card: CardSummary | null) => void;
  /** Opens the card sheet on one result; Prev / Next step through `list`. */
  onOpen: (list: CardSummary[], index: number) => void;
  /** "Hide cards in deck" (remembered with the other view settings). */
  hideInDeck: boolean;
  onHideInDeck: (hide: boolean) => void;
  /** "Include banned and preview cards" (remembered; the commander picker shares it). */
  withBanned: boolean;
  onWithBanned: (on: boolean) => void;
  /** Text handed over from quick add's "See all results", a phrase chip or an angle: filled in and searched on opening. */
  initialText?: string;
  /** What that search is, in words ("Cards that say …"), for the Showing line. */
  initialLabel?: string;
  /** Search by wording (v2): phrases from the commander's rules text, shown as tap-to-search chips. */
  wording?: string[];
};

/**
 * A card that's on Scryfall but not in our nightly data yet (new spoilers): fetch it now and add it (Phase 7b).
 * Its tags come with the next nightly import.
 */
export function FetchNewCard({ scryfallId, onFetched }: { scryfallId: string; onFetched: (card: CardSummary) => void }) {
  const [state, setState] = useState<"idle" | "busy" | string>("idle");
  return (
    <div className="text-xs">
      <button
        type="button"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          const r = await importCard(scryfallId);
          if (r.ok) {
            setState("idle");
            onFetched(r.card);
          } else setState(r.reason);
        }}
        title="This card is newer than our nightly card data. Fetch it from Scryfall and add it to the mainboard."
        className="min-h-10 w-full rounded-lg border border-foreground/20 px-2 hover:bg-foreground/10 disabled:opacity-50"
      >
        {state === "busy" ? "Fetching…" : "New card: fetch + add"}
      </button>
      {state !== "idle" && state !== "busy" && <p className="mt-1 text-red-400">{state}</p>}
    </div>
  );
}
