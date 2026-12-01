// My tags: labels people put on cards, for one deck or account-wide (user_tags, user_tag_cards).
import type { Database, Db } from "./db";

type TagPatch = Database["public"]["Tables"]["user_tags"]["Update"];

/** Account-wide tags plus this deck's, and all their cards, as one JSON value. */
export async function forDeck(db: Db, deckId: string) {
  return db.rpc("my_tags_for", { p_deck: deckId });
}

export async function create(db: Db, tag: { name: string; color: string; deck_id: string | null }) {
  return db.from("user_tags").insert(tag).select("id, name, color, deck_id").single();
}

export async function update(db: Db, id: string, patch: TagPatch) {
  return db.from("user_tags").update(patch).eq("id", id);
}

export async function remove(db: Db, id: string) {
  return db.from("user_tags").delete().eq("id", id);
}
