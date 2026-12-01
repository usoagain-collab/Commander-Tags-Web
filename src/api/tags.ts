// Scryfall Tagger tags: per-card oracle and art tags, and the art tag tree.
import type { Db } from "./db";

/** Oracle and art tags of these cards (at most 400 ids). */
export async function forCards(db: Db, oracleIds: string[]) {
  return db.rpc("card_tags_for", { oracle_ids: oracleIds });
}

/** Ancestors of these art tags, for Flavor / Broad mode. */
export async function artAncestry(db: Db, slugs: string[]) {
  return db.rpc("art_tag_ancestry", { slugs });
}

/** Art tags of chosen illustrations (a printing picked in the deck). */
export async function forIllustrations(db: Db, illustrationIds: string[]) {
  return db.rpc("art_tags_for_illustrations", { p_ids: illustrationIds });
}

/** The whole oracle tag tree as one JSON value (prepared nightly). */
export async function tree(db: Db) {
  return db.rpc("oracle_tag_tree");
}

/** When the prepared tag tree was last built, so the browser can keep it under a versioned address. */
export async function treeBuiltAt(db: Db) {
  return db.from("prepared_json").select("built_at").eq("key", "oracle_tag_tree").maybeSingle();
}

/** Tags of one kind whose slug contains `partial`, biggest first (search autocomplete). */
export async function search(db: Db, kind: string, partial: string | null, limit = 40) {
  let q = db.from("tags").select("slug, label, size, description").eq("kind", kind);
  if (partial) q = q.ilike("slug", `%${partial}%`);
  return q.order("size", { ascending: false }).limit(limit);
}

/** Label and size of these oracle tags. */
export async function oracleTagInfo(db: Db, slugs: string[]) {
  return db.from("tags").select("slug, label, size").eq("kind", "oracle").in("slug", slugs);
}
