// What the rules engine table (playtester alpha) reads: deck rows, card names and printed faces.
import type { Db } from "./db";

export async function deckRows(db: Db, deckIds: string[]) {
  return db.from("deck_cards").select("deck_id, oracle_id, board, quantity").in("deck_id", deckIds).in("board", ["commander", "main"]).limit(10000);
}

export async function cardNames(db: Db, oracleIds: string[]) {
  return db.from("card_summaries").select("oracle_id, name, layout, type_line, image_normal").in("oracle_id", oracleIds);
}

export async function faces(db: Db, oracleIds: string[]) {
  return db
    .from("card_faces")
    .select("oracle_id, face_index, name, mana_cost, type_line, oracle_text, power, toughness, loyalty, defense, colors")
    .in("oracle_id", oracleIds);
}
