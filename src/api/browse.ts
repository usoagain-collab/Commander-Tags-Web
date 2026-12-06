// Public decks for Browse, the home page, Commander pages and Similar decks.
import type { Db } from "./db";

/** Commanders whose name contains `q` (at most 40). */
export async function commanderIdsNamed(db: Db, q: string) {
  const pattern = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  return db.from("card_summaries").select("oracle_id").eq("can_be_commander", true).ilike("name", pattern).limit(40);
}

export type PublicDeckFilter = {
  limit: number;
  precons: boolean;
  bracket: number | null;
  /** Only decks that ask for feedback. */
  help: boolean;
  /** Read needs_help too (false on a database before migration 0060). */
  withHelp: boolean;
  /** Only decks led by one of these commanders (null = any). */
  commanderIds: string[] | null;
};

/** Public decks that have a commander, newest change first. */
export async function publicDecks(db: Db, f: PublicDeckFilter) {
  let req = db
    .from("decks")
    .select(`id, name, updated_at, target_bracket, precon,${f.withHelp ? " needs_help," : ""} deck_cards!inner(oracle_id)`)
    .eq("visibility", "public")
    .eq("deck_cards.board", "commander")
    .order("updated_at", { ascending: false })
    .limit(f.limit);
  if (!f.precons) req = req.is("precon", null);
  if (f.bracket) req = req.eq("target_bracket", f.bracket);
  if (f.withHelp && f.help) req = req.eq("needs_help", true);
  if (f.commanderIds) req = req.in("deck_cards.oracle_id", f.commanderIds);
  return req;
}

/** Public decks led by any of these commanders, one deck left out, newest change first. */
export async function publicDecksLedBy(db: Db, commanderIds: string[], exceptDeck: string, limit: number) {
  return db
    .from("decks")
    .select("id, name, updated_at, precon, deck_cards!inner(oracle_id)")
    .eq("visibility", "public")
    .eq("deck_cards.board", "commander")
    .in("deck_cards.oracle_id", commanderIds)
    .neq("id", exceptDeck)
    .order("updated_at", { ascending: false })
    .limit(limit);
}

/** The commanders of these decks (at most 100 ids). */
export async function commandersOf(db: Db, deckIds: string[]) {
  return db.from("deck_cards").select("deck_id, oracle_id").eq("board", "commander").in("deck_id", deckIds);
}

/** Card rows of these decks on the given boards (at most 1000 rows). */
export async function cardsOf(db: Db, deckIds: string[], boards: string[], limit = 1000) {
  return db.from("deck_cards").select("deck_id, oracle_id, board, quantity").in("deck_id", deckIds).in("board", boards).limit(limit);
}

/** What a deck tile shows of its commanders (at most 100 ids). */
export async function tileCards(db: Db, oracleIds: string[]) {
  return db.from("card_summaries").select("oracle_id, name, image_art_crop, artist, color_identity").in("oracle_id", oracleIds);
}

/** Every precon for /precons, prepared nightly. */
export async function precons(db: Db) {
  return db.rpc("precon_list");
}

/** Every public precon deck, for the sitemap. */
export async function preconDeckIds(db: Db, limit = 1000) {
  return db.from("decks").select("id, updated_at").not("precon", "is", null).eq("visibility", "public").limit(limit);
}

/** Public decks people built (not precons), newest change first, for the sitemap. */
export async function publicUserDeckIds(db: Db, limit = 2000) {
  return db.from("decks").select("id, updated_at").is("precon", null).eq("visibility", "public").order("updated_at", { ascending: false }).limit(limit);
}

/** Commanders of public decks, for the sitemap's Commander pages. */
export async function publicCommanderIds(db: Db, limit = 5000) {
  return db.from("deck_cards").select("oracle_id, decks!inner(visibility)").eq("board", "commander").eq("decks.visibility", "public").limit(limit);
}
