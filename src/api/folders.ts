// Folders on My decks (deck_folders, owner only; migration 0056).
import type { Db } from "./db";

export async function list(db: Db) {
  return db.from("deck_folders").select("id, name");
}

export async function create(db: Db, name: string) {
  return db.from("deck_folders").insert({ name }).select("id").single();
}

export async function rename(db: Db, id: string, name: string) {
  return db.from("deck_folders").update({ name }).eq("id", id);
}

export async function remove(db: Db, id: string) {
  return db.from("deck_folders").delete().eq("id", id);
}

/** Puts a deck in a folder (null = no folder). */
export async function move(db: Db, deckId: string, folderId: string | null) {
  return db.from("decks").update({ folder_id: folderId }).eq("id", deckId);
}
