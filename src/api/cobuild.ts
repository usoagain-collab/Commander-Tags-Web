// Building a deck together: co-builders and invite links (migration 0064).
import { sqlNull, type Db } from "./db";

export async function load(db: Db, deckId: string) {
  return db.rpc("deck_cobuild", { p_deck: deckId });
}

export async function manage(db: Db, deckId: string, action: "new_link" | "stop_link" | "remove", user: string | null) {
  return db.rpc("manage_cobuild", { p_deck: deckId, p_action: action, p_user: user ?? sqlNull });
}

export async function leave(db: Db, deckId: string) {
  return db.rpc("leave_cobuild", { p_deck: deckId });
}

export async function invite(db: Db, code: string) {
  return db.rpc("cobuild_invite", { p_code: code });
}

export async function join(db: Db, code: string) {
  return db.rpc("join_cobuild", { p_code: code });
}

export async function myDecks(db: Db) {
  return db.rpc("my_cobuild_decks");
}

export async function isCobuilder(db: Db, deckId: string) {
  return db.rpc("is_deck_cobuilder", { p_deck: deckId });
}
