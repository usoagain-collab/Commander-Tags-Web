// A deck's game log (deck_games, owner only).
import type { Database, Db } from "./db";

type NewGame = Omit<Database["public"]["Tables"]["deck_games"]["Insert"], "deck_id">;

export async function list(db: Db, deckId: string) {
  return db
    .from("deck_games")
    .select("id, played_on, result, pod_size, opponents, note, standouts, flops")
    .eq("deck_id", deckId)
    .order("played_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);
}

export async function add(db: Db, deckId: string, game: NewGame) {
  return db.from("deck_games").insert({ deck_id: deckId, ...game }).select("id").single();
}

export async function remove(db: Db, id: string) {
  return db.from("deck_games").delete().eq("id", id);
}
