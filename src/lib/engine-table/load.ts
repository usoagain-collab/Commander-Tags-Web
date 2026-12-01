// Playtester alpha (server only): reads card scripts from engine-cards/ and builds decks for the table.
// The scripts ship with the server functions that need them (next.config.ts, outputFileTracingIncludes).

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deckCoverage, type Coverage } from "./coverage";
import type { FaceRow, GameCard, GameDeck } from "./defs";

const ROOT = join(process.cwd(), "engine-cards");
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const scriptPath = (id: string) => join(ROOT, id.slice(0, 2), `${id}.json`);

export const hasScript = (id: string): boolean => ID.test(id) && existsSync(scriptPath(id));

export function readScript(id: string): unknown | null {
  if (!hasScript(id)) return null;
  try {
    return JSON.parse(readFileSync(scriptPath(id), "utf8"));
  } catch {
    return null;
  }
}

type Row = { deck_id: string; oracle_id: string; board: string; quantity: number };
type Summary = { oracle_id: string; name: string; layout: string; type_line: string; image_normal: string | null };
type Face = FaceRow & { oracle_id: string; face_index: number };

async function inBatches<T>(ids: string[], read: (part: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await read(ids.slice(i, i + 100));
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
  }
  return out;
}

async function deckRows(sb: SupabaseClient, deckIds: string[]): Promise<Row[]> {
  return inBatches<Row>(deckIds, (part) => sb.from("deck_cards").select("deck_id, oracle_id, board, quantity").in("deck_id", part).in("board", ["commander", "main"]).limit(10000));
}

async function summaries(sb: SupabaseClient, ids: string[]): Promise<Map<string, Summary>> {
  const rows = await inBatches<Summary>(ids, (part) => sb.from("card_summaries").select("oracle_id, name, layout, type_line, image_normal").in("oracle_id", part));
  return new Map(rows.map((r) => [r.oracle_id, r]));
}

/** Coverage for each deck (commander and mainboard). */
export async function coverageOf(sb: SupabaseClient, deckIds: string[]): Promise<Map<string, Coverage>> {
  const rows = await deckRows(sb, deckIds);
  const cards = await summaries(sb, [...new Set(rows.map((r) => r.oracle_id))]);
  const out = new Map<string, Coverage>();
  for (const id of deckIds) {
    const mine = rows.filter((r) => r.deck_id === id);
    out.set(
      id,
      deckCoverage(
        mine.map((r) => ({ oracleId: r.oracle_id, name: cards.get(r.oracle_id)?.name ?? "Unknown card", quantity: r.quantity, typeLine: cards.get(r.oracle_id)?.type_line ?? "" })),
        hasScript,
      ),
    );
  }
  return out;
}

/** Full decks for a game: printed faces, scripts and pictures. */
export async function loadGameDecks(sb: SupabaseClient, decks: { id: string; name: string }[]): Promise<GameDeck[]> {
  const rows = await deckRows(sb, decks.map((d) => d.id));
  const ids = [...new Set(rows.map((r) => r.oracle_id))];
  const [cards, faces] = await Promise.all([
    summaries(sb, ids),
    inBatches<Face>(ids, (part) => sb.from("card_faces").select("oracle_id, face_index, name, mana_cost, type_line, oracle_text, power, toughness, loyalty, defense, colors").in("oracle_id", part)),
  ]);
  const facesOf = new Map<string, Face[]>();
  for (const f of faces.sort((a, b) => a.face_index - b.face_index)) facesOf.set(f.oracle_id, [...(facesOf.get(f.oracle_id) ?? []), f]);
  const built = new Map<string, GameCard>();
  const card = (id: string): GameCard => {
    let c = built.get(id);
    if (!c) {
      const s = cards.get(id);
      c = {
        oracleId: id,
        name: s?.name ?? "Unknown card",
        layout: s?.layout ?? "normal",
        image: s?.image_normal ?? null,
        script: readScript(id),
        faces: (facesOf.get(id) ?? []).map(({ name, mana_cost, type_line, oracle_text, power, toughness, loyalty, defense, colors }) => ({ name, mana_cost, type_line, oracle_text, power, toughness, loyalty, defense, colors })),
      };
      built.set(id, c);
    }
    return c;
  };
  return decks.map((d) => {
    const mine = rows.filter((r) => r.deck_id === d.id);
    return {
      id: d.id,
      name: d.name,
      commanders: mine.filter((r) => r.board === "commander").map((r) => ({ card: card(r.oracle_id), quantity: 1 })),
      cards: mine.filter((r) => r.board === "main").map((r) => ({ card: card(r.oracle_id), quantity: r.quantity })),
    };
  });
}
