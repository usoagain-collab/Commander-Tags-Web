"use client";

// Turns a dropped card (see scryfall-drop.ts) into one of our CardSummary rows.
// Exact ids go through Scryfall's API (one request) to get the oracle_id; a bare name uses our own lookup.
import type { Api } from "@/api";
import type { CardSummary } from "@/core/deck/model";
import type { DropRef } from "./scryfall-drop";
import type { ChosenPrinting } from "@/core/deck/printing";
import { oracleIdOf, toPrinting, type ScryfallPrint } from "@/core/scryfall/printings";
import { importCard } from "@/lib/scryfall/import-card";
import { isTokenPrint } from "@/core/scan/tokens";

/** `printing`: the exact printing that was dragged, when the drop says which. `token`: that printing is a token,
 *  emblem-like helper card or memorabilia (the deck scanner won't add those on its own). */
type Result = { ok: true; card: CardSummary; printing?: ChosenPrinting; token?: boolean } | { ok: false; reason: string };

async function printFromScryfall(ref: DropRef): Promise<ScryfallPrint | null> {
  const path = ref.scryfallId
    ? `cards/${ref.scryfallId}`
    : ref.set && ref.number
      ? `cards/${encodeURIComponent(ref.set)}/${encodeURIComponent(ref.number)}`
      : null;
  if (!path) return null;
  try {
    const res = await fetch(`https://api.scryfall.com/${path}`, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as ScryfallPrint;
  } catch {
    return null;
  }
}

export async function resolveDrop(ref: DropRef, api: Api): Promise<Result> {
  const print = await printFromScryfall(ref);
  const oracleId = print && oracleIdOf(print);
  if (oracleId) {
    const { data } = await api.cards.summary(oracleId);
    if (data) {
      const card = data as unknown as CardSummary;
      const token = isTokenPrint({ set_type: print!.set_type, layout: print!.layout ?? card.layout, type_line: print!.type_line ?? card.type_line });
      return { ok: true, card, printing: toPrinting(print!, false), token };
    }
    // Not in our nightly data yet (a new spoiler): fetch it live when we know its printing (Phase 7b).
    if (ref.scryfallId) {
      const fetched = await importCard(ref.scryfallId);
      if (fetched.ok) return { ...fetched, token: isTokenPrint({ set_type: print!.set_type, layout: print!.layout, type_line: print!.type_line }) };
    }
    if (!ref.name) return { ok: false, reason: "That card isn't in our card data yet (it refreshes daily)." };
  }
  if (ref.name) {
    const { data } = await api.cards.resolveNames([ref.name]);
    const hit = ((data ?? []) as unknown as { card: CardSummary }[])[0];
    if (hit) return { ok: true, card: hit.card };
    return { ok: false, reason: `Couldn't find a card called “${ref.name}”.` };
  }
  return { ok: false, reason: "Couldn't tell which card that was. Try dragging the card image from Scryfall." };
}
