// Decks and their card rows: reading, saving edits, settings saved on the deck row.
import { sqlNull, type Database, type Db, type Json } from "./db";

type DeckPatch = Database["public"]["Tables"]["decks"]["Update"];
type ApplyArgs = Database["public"]["Functions"]["apply_deck_changes"]["Args"];

/** Saves one change to a deck's own row (name, settings, sharing...). Owner-only by row-level security. */
export async function update(db: Db, deckId: string, patch: DeckPatch) {
  return db.from("decks").update(patch).eq("id", deckId);
}

/** One edit of a deck's cards, in one transaction (apply_deck_changes). */
export async function applyChanges(db: Db, args: ApplyArgs) {
  return db.rpc("apply_deck_changes", args);
}

/** The rows one card has in a deck (board and copies), on every board. */
export async function cardRows(db: Db, deckId: string, oracleId: string) {
  return db.from("deck_cards").select("board, quantity").eq("deck_id", deckId).eq("oracle_id", oracleId);
}

export async function description(db: Db, deckId: string) {
  return db.from("decks").select("description").eq("id", deckId).maybeSingle();
}

/** The signed-in person's other decks, newest change first. */
export async function mine(db: Db, userId: string, exceptDeck?: string) {
  let q = db.from("decks").select("id, name").eq("owner_id", userId);
  if (exceptDeck) q = q.neq("id", exceptDeck);
  return q.order("updated_at", { ascending: false });
}

/** Copies of each card in the signed-in person's other decks (commander, main and companion; maybeboards don't
 * hold a physical copy). Pages through every row, 1000 at a time. */
export async function copiesInOtherDecks(db: Db, userId: string, exceptDeck: string) {
  const out: { oracle_id: string; quantity: number }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("deck_cards")
      .select("oracle_id, quantity, decks!inner(owner_id)")
      .eq("decks.owner_id", userId)
      .neq("deck_id", exceptDeck)
      .in("board", ["commander", "main", "companion"])
      .order("deck_id")
      .order("oracle_id")
      .order("board")
      .range(from, from + 999);
    if (error) return { data: null, error };
    for (const r of data ?? []) out.push({ oracle_id: r.oracle_id, quantity: r.quantity });
    if ((data ?? []).length < 1000) return { data: out, error: null };
  }
}

/** A deck's card rows with board, copies and manual category. */
export async function rows(db: Db, deckId: string) {
  return db.from("deck_cards").select("oracle_id, board, quantity, category").eq("deck_id", deckId);
}

/** Mixed copies (v2): how a card's copies split across printings, or null for one printing. */
export async function setSplit(db: Db, deckId: string, oracleId: string, board: string, parts: Json[] | null) {
  return db.from("deck_cards").update({ printing_split: parts as Json }).eq("deck_id", deckId).eq("oracle_id", oracleId).eq("board", board);
}

/** Counts one more underperformer flag on a card (atomic); answers the new count. */
export async function flag(db: Db, deckId: string, oracleId: string) {
  return db.rpc("flag_card", { p_deck: deckId, p_oracle: oracleId });
}

export async function clearFlag(db: Db, deckId: string, oracleId: string) {
  return db.rpc("clear_flag", { p_deck: deckId, p_oracle: oracleId });
}

/** Everything the deck page needs in one call: deck, rows, card details, tags and combos (editor) or tokens
 * (playtester), and the viewer's profile. */
export async function bundle(db: Db, deckId: string, kind: { tags: boolean; tokens: boolean }) {
  return db.rpc("deck_bundle", { p_id: deckId, p_tags: kind.tags, p_tokens: kind.tokens });
}

/** Who built a shared deck: name and picture only. */
export async function builder(db: Db, deckId: string) {
  return db.rpc("deck_builder", { p_id: deckId });
}

/** The newest 150 card changes of a deck. "*" so newer columns come along when they exist. */
export async function changeLog(db: Db, deckId: string) {
  return db.from("deck_change_log").select("*").eq("deck_id", deckId).order("id", { ascending: false }).limit(150);
}

export async function versions(db: Db, deckId: string) {
  return db.from("deck_versions").select("id, created_at, kind, name, card_count, cards").eq("deck_id", deckId).order("created_at", { ascending: false });
}

/** Saves a named version of the deck as it is now. */
export async function saveVersion(db: Db, deckId: string, name: string | null) {
  return db.rpc("snapshot_deck", { p_deck: deckId, p_kind: "manual", p_name: name ?? sqlNull });
}

export async function deleteVersion(db: Db, versionId: string) {
  return db.from("deck_versions").delete().eq("id", versionId);
}

/** Public precons with their set name and release date, for pickers. */
export async function preconOptions(db: Db) {
  return db.from("decks").select("id, name, set_name:precon->>set_name, release:precon->>release").not("precon", "is", null).eq("visibility", "public");
}

/** Precons led by one of these commanders (at most 50 rows). */
export async function preconsLedBy(db: Db, commanderIds: string[]) {
  return db.from("deck_cards").select("deck_id, decks!inner(id)").eq("board", "commander").in("oracle_id", commanderIds).not("decks.precon", "is", null).limit(50);
}

type DeckInsert = Database["public"]["Tables"]["decks"]["Insert"];
type CardInsert = Database["public"]["Tables"]["deck_cards"]["Insert"];

/** Creates a deck owned by the signed-in person; answers its id. */
export async function create(db: Db, deck: DeckInsert) {
  return db.from("decks").insert(deck).select("id").single();
}

/** Adds card rows to a deck directly (new decks and copies; edits go through applyChanges). */
export async function insertCards(db: Db, rows: CardInsert[]) {
  return db.from("deck_cards").insert(rows);
}

export async function remove(db: Db, deckId: string) {
  return db.from("decks").delete().eq("id", deckId);
}

/** Like update, but answers the rows it changed, so a refusal by row-level security shows as none. */
export async function updateChecked(db: Db, deckId: string, patch: DeckPatch, ownerId?: string) {
  let q = db.from("decks").update(patch).eq("id", deckId);
  if (ownerId) q = q.eq("owner_id", ownerId);
  return q.select("id");
}

/** One deck plus its rows, when it is unlisted, public or yours (security definer). */
export async function shared(db: Db, deckId: string) {
  return db.rpc("shared_deck", { p_id: deckId });
}

/** A deck's history of totals per price source (owner, or public decks). */
export async function priceHistory(db: Db, deckId: string) {
  return db.from("deck_price_history").select("day, totals").eq("deck_id", deckId).order("day");
}

/** The signed-in person's decks by name (the bot table's deck picker). */
export async function mineByName(db: Db, userId: string) {
  return db.from("decks").select("id, name").eq("owner_id", userId).order("name");
}

/** My decks: the signed-in person's decks with their card rows (for tiles), newest change first. */
export async function myTiles(db: Db, userId: string) {
  return db
    .from("decks")
    .select("id, name, updated_at, visibility, cover_oracle_id, deck_cards(quantity, board, oracle_id, printing_id, printing_info)")
    .eq("owner_id", userId)
    .order("updated_at", { ascending: false });
}

/** Which folder each of the person's decks is in (read apart, so My decks works before migration 0056). */
export async function myFolderPlaces(db: Db, userId: string) {
  return db.from("decks").select("id, folder_id").eq("owner_id", userId);
}
