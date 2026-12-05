// Download my data (Settings → Account): every table a person owns, read as that person.
import type { Db } from "./db";

export async function profile(db: Db, userId: string) {
  return db.from("profiles").select("display_name, created_at").eq("id", userId).single();
}

export async function decksPage(db: Db, userId: string, from: number, to: number) {
  return db.from("decks").select("id, name, visibility, target_bracket, description, created_at, updated_at").eq("owner_id", userId).order("id").range(from, to);
}

export async function deckCardsPage(db: Db, deckIds: string[], from: number, to: number) {
  return db
    .from("deck_cards")
    .select("deck_id, oracle_id, board, quantity, foil, printing_info, cards(name)")
    .in("deck_id", deckIds)
    .order("deck_id")
    .order("oracle_id")
    .order("board")
    .range(from, to);
}

export async function cardNotes(db: Db, deckIds: string[]) {
  return db.from("deck_card_notes").select("deck_id, oracle_id, note").in("deck_id", deckIds);
}

export async function packages(db: Db) {
  return db.from("card_packages").select("name, card_package_cards(quantity, cards(name))");
}

export async function games(db: Db) {
  return db.from("deck_games").select("deck_id, played_on, result, pod_size, opponents, note, standouts, flops").order("played_on", { ascending: false }).limit(5000);
}

export async function myTagsPage(db: Db, userId: string, from: number, to: number) {
  return db.from("user_tags").select("name, deck_id, user_tag_cards(cards(name))").eq("owner_id", userId).order("id").range(from, to);
}

export async function wishlistPage(db: Db, userId: string, from: number, to: number) {
  return db.from("wishlist").select("quantity, foil, note, cards(name)").eq("owner_id", userId).order("oracle_id").range(from, to);
}

export async function collectionPage(db: Db, userId: string, from: number, to: number) {
  return db.from("collection_cards").select("quantity, finish, printing_info, cards(name)").eq("owner_id", userId).order("id").range(from, to);
}
