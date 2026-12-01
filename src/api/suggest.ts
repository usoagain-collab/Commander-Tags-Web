// Suggest: candidate pools prepared nightly in card_pool (refactor M1), lands and wording matches.
import type { Database, Db } from "./db";

type PoolArgs = Database["public"]["Functions"]["suggestion_pool"]["Args"];
type WordingArgs = Database["public"]["Functions"]["wording_pool"]["Args"];

/** Commander-legal cards in the colors carrying any of these tags, most played and least played ends. */
export async function pool(db: Db, args: PoolArgs) {
  return db.rpc("suggestion_pool", args);
}

/** Cards that say any of these phrases, shaped like pool rows plus what they say. */
export async function wordingPool(db: Db, args: WordingArgs) {
  return db.rpc("wording_pool", args);
}

/** Which phrases each Commander-legal card in the colors says. */
export async function withWording(db: Db, phrases: string[], identity: string[] | undefined, limit?: number) {
  return db.rpc("cards_with_wording", { p_phrases: phrases, p_identity: identity, lim: limit });
}

/** Nonbasic lands in the colors, most played first (Auto build land base). */
export async function landCandidates(db: Db, identity: string[], limit = 250) {
  return db
    .from("card_summaries")
    .select("*")
    .ilike("type_line", "%Land%")
    .not("type_line", "ilike", "%Basic%")
    .containedBy("color_identity", identity)
    // The stored flag, not the computed commander_status column: filtering on that one timed out (4 s+).
    .eq("commander_legal", true)
    .not("edhrec_rank", "is", null)
    .order("edhrec_rank")
    .limit(limit);
}

/** The basic lands' rows, by name. */
export async function basics(db: Db, names: string[]) {
  return db.from("card_summaries").select("*").in("name", names).ilike("type_line", "Basic%");
}
