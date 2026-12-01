// Comments, likes, feedback requests and change suggestions on shared decks. All go through security-definer
// functions, because the decks policies hide other people's unlisted decks.
import type { Db } from "./db";

export async function load(db: Db, deckId: string) {
  return db.rpc("deck_social", { p_id: deckId });
}

export async function like(db: Db, deckId: string, on: boolean) {
  return db.rpc("set_deck_like", { p_deck: deckId, p_on: on });
}

export async function addComment(db: Db, deckId: string, body: string) {
  return db.rpc("add_deck_comment", { p_deck: deckId, p_body: body });
}

export async function deleteComment(db: Db, commentId: string) {
  return db.rpc("delete_deck_comment", { p_id: commentId });
}

export async function suggestions(db: Db, deckId: string) {
  return db.rpc("deck_suggestions_for", { p_deck: deckId });
}

export async function suggest(db: Db, deckId: string, s: { adds: string[]; cuts: string[]; note: string | null }) {
  return db.rpc("suggest_deck_changes", { p_deck: deckId, p_adds: s.adds, p_cuts: s.cuts, p_note: s.note as string });
}

export async function decideSuggestion(db: Db, id: string, status: string) {
  return db.rpc("decide_deck_suggestion", { p_id: id, p_status: status });
}

export async function withdrawSuggestion(db: Db, id: string) {
  return db.rpc("withdraw_deck_suggestion", { p_id: id });
}
