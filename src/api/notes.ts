// Private card notes on a deck (deck_card_notes, owner only).
import type { Db } from "./db";

export async function list(db: Db, deckId: string) {
  return db.from("deck_card_notes").select("oracle_id, note").eq("deck_id", deckId);
}

/** Saves a note; an empty note deletes it. */
export async function save(db: Db, deckId: string, oracleId: string, note: string) {
  return note
    ? db.from("deck_card_notes").upsert({ deck_id: deckId, oracle_id: oracleId, note, updated_at: new Date().toISOString() })
    : db.from("deck_card_notes").delete().eq("deck_id", deckId).eq("oracle_id", oracleId);
}
