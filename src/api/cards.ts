// Card data from the nightly Scryfall import: card_summaries rows, names, rules text, tokens, printings.
import type { CardSummary } from "@/core/deck/model";
import type { Database, Db, Json } from "./db";

/** card_summaries rows for these cards, read in batches of 100 (hundreds of ids don't fit in one request URL).
 * Throws when any batch fails. */
export async function summaries(db: Db, oracleIds: string[]): Promise<CardSummary[]> {
  const ids = [...new Set(oracleIds)];
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) batches.push(ids.slice(i, i + 100));
  const results = await Promise.all(batches.map((b) => db.from("card_summaries").select("*").in("oracle_id", b)));
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(`Couldn't load card details: ${failed.error.message}`);
  return results.flatMap((r) => (r.data ?? []) as unknown as CardSummary[]);
}

/** One card's card_summaries row, or null. */
export async function summary(db: Db, oracleId: string) {
  return db.from("card_summaries").select("*").eq("oracle_id", oracleId).maybeSingle();
}

/** Cards by exact name (case and accents ignored; front face of split and double-faced cards). */
export async function resolveNames(db: Db, names: string[]) {
  return db.rpc("resolve_card_names", { names });
}

/** The tokens these cards make. */
export async function tokens(db: Db, oracleIds: string[]) {
  return db.rpc("tokens_for", { p_ids: oracleIds });
}

/** Rules text of these cards. */
export async function oracleText(db: Db, oracleIds: string[]) {
  return db.from("cards").select("oracle_id, oracle_text").in("oracle_id", oracleIds);
}

/** Cached answers for printings in another language (localized_printings). */
export async function localized(db: Db, lang: string, printingIds: string[]) {
  return db.from("localized_printings").select("printing_id, localized_id, image_v").eq("lang", lang).in("printing_id", printingIds);
}

/** Saves the signed-in person's default printing of a card, or (null) clears it. */
export async function setPreferredPrinting(db: Db, oracleId: string, printing: { id: string; info: NonNullable<Json> } | null) {
  return printing
    ? db.from("preferred_printings").upsert({ oracle_id: oracleId, printing_id: printing.id, printing_info: printing.info, updated_at: new Date().toISOString() })
    : db.from("preferred_printings").delete().eq("oracle_id", oracleId);
}

/** The first card that can lead a deck at or after this EDHREC rank (not a Background). */
export async function commanderAtRank(db: Db, rank: number) {
  return db
    .from("card_summaries")
    .select("*")
    .eq("can_be_commander", true)
    .eq("commander_legal", true)
    .not("type_line", "ilike", "%Background%")
    .gte("edhrec_rank", rank)
    .order("edhrec_rank")
    .limit(1);
}

/** card_summaries rows for up to 100 cards, as one request (the caller handles errors). */
export async function summariesBatch(db: Db, oracleIds: string[]) {
  return db.from("card_summaries").select("*").in("oracle_id", oracleIds);
}

type Nullable<T, K extends keyof T> = Omit<T, K> & { [P in K]?: T[P] | null };
type FuzzyArgs = Nullable<Database["public"]["Functions"]["fuzzy_card_names"]["Args"], "p_identity">;
type SearchArgs = Nullable<Database["public"]["Functions"]["search_cards"]["Args"], "p_identity">;

/** Card names that look like `q` (pg_trgm word similarity), for "Did you mean". p_identity null = any colors. */
export async function fuzzyNames(db: Db, args: FuzzyArgs) {
  return db.rpc("fuzzy_card_names", args as Database["public"]["Functions"]["fuzzy_card_names"]["Args"]);
}

/** Cards whose name contains `q` (quick add, commander picker, avatar picker). p_identity null = any colors. */
export async function search(db: Db, args: SearchArgs) {
  return db.rpc("search_cards", args as Database["public"]["Functions"]["search_cards"]["Args"]);
}

/** The signed-in person's default printings. */
export async function preferredPrintings(db: Db) {
  return db.from("preferred_printings").select("oracle_id, printing_id, printing_info");
}

/** The most played commanders that have art (home page hero). */
export async function topCommanders(db: Db, limit: number) {
  return db
    .from("card_summaries")
    .select("oracle_id, name, image_art_crop, artist")
    .eq("can_be_commander", true)
    .not("image_art_crop", "is", null)
    .not("edhrec_rank", "is", null)
    .order("edhrec_rank")
    .limit(limit);
}

/** Full card images of these cards. */
export async function images(db: Db, oracleIds: string[]) {
  return db.from("card_summaries").select("oracle_id, image_normal").in("oracle_id", oracleIds);
}

/** Inserts a card fetched live from Scryfall, never overwriting the nightly import's row (service role). */
export async function insertIfMissing(db: Db, row: Database["public"]["Tables"]["cards"]["Insert"]) {
  return db.from("cards").upsert(row, { onConflict: "oracle_id", ignoreDuplicates: true });
}

/** Saves answers about printings in other languages (service role). */
export async function saveLocalized(db: Db, rows: Database["public"]["Tables"]["localized_printings"]["Insert"][]) {
  return db.from("localized_printings").upsert(rows);
}

/** The cards whose cheapest TCGplayer price moved most over 7 or 30 days, for the Market movers page. Reads the
 * nightly `price_trend` (MTGJSON), skips cards that were under `minWas` dollars at the start, paper cards only. */
export async function movers(db: Db, days: 7 | 30, direction: "up" | "down", minWas: number, limit: number) {
  const d = days === 7 ? "d7" : "d30";
  const was = days === 7 ? "was7" : "was30";
  return db
    .from("cards")
    .select("oracle_id, name, released_at, color_identity, type_line, price_trend, image_uris->>normal")
    .contains("games", ["paper"])
    .gte(`price_trend->${was}`, minWas)
    .not(`price_trend->${d}`, "is", null)
    .order(`price_trend->${d}`, { ascending: direction === "down", nullsFirst: false })
    .limit(limit);
}
