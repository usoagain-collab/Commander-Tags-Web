// Card packages: named groups of cards a person adds to decks together (owner only).
import type { Db } from "./db";

export async function list(db: Db) {
  return db.from("card_packages").select("id, name, card_package_cards(oracle_id, quantity)").order("name");
}

/** Creates a package with its cards; if the cards fail, the empty package is removed again. */
export async function create(db: Db, name: string, cards: { oracle_id: string; quantity: number }[]) {
  const made = await db.from("card_packages").insert({ name }).select("id").single();
  if (made.error) return { error: made.error, cardsFailed: false };
  const { error } = await db.from("card_package_cards").insert(cards.map((c) => ({ package_id: made.data.id, ...c })));
  if (error) {
    await db.from("card_packages").delete().eq("id", made.data.id);
    return { error, cardsFailed: true };
  }
  return { error: null, cardsFailed: false };
}

export async function rename(db: Db, id: string, name: string) {
  return db.from("card_packages").update({ name }).eq("id", id);
}

export async function remove(db: Db, id: string) {
  return db.from("card_packages").delete().eq("id", id);
}
