// Two-card combos from Commander Spellbook (imported nightly into the combos table).
import type { Db } from "./db";

const COLUMNS = "id, card_a, card_b, results, bracket_tag, requires, popularity";

/** Combos whose two cards are both in `ids`. */
export async function within(db: Db, ids: string[]) {
  return db.rpc("combos_within", { p_ids: ids });
}

/** Combos needing nothing else that use one of `ids` as `side` (card_a or card_b), most popular first, 400 at most. */
export async function touching(db: Db, side: "card_a" | "card_b", ids: string[]) {
  return db.from("combos").select(COLUMNS).eq("requires", 0).in(side, ids).order("popularity", { ascending: false, nullsFirst: false }).limit(400);
}

/** Three-card combos needing nothing else that hold at least one of `ids`, most played first, 1000 at most (migration
 * 0074; errors until it has run). */
export async function triosTouching(db: Db, ids: string[]) {
  return db.rpc("combo_trios_touching", { p_ids: ids });
}
