// A person's card collection by printing (collection_cards) and its binders and boxes (collection_locations).
import type { Database, Db } from "./db";

type CollectionRow = Database["public"]["Tables"]["collection_cards"]["Insert"];
type LocationRow = Database["public"]["Tables"]["collection_locations"]["Insert"];

/** One page of the signed-in person's collection rows, by id. */
export async function page(db: Db, columns: string, from: number, to: number) {
  return db.from("collection_cards").select(columns).order("id").range(from, to);
}

export async function upsert(db: Db, rows: CollectionRow[], onConflict: string) {
  return db.from("collection_cards").upsert(rows, { onConflict });
}

/** Deletes one row: a card in one finish, one printing (null = unknown) and, when `located`, one location. */
export async function removeRow(
  db: Db,
  t: { oracle_id: string; finish: string; printing_id: string | null; location_id?: string | null },
  located: boolean,
) {
  let q = db.from("collection_cards").delete().eq("oracle_id", t.oracle_id).eq("finish", t.finish);
  q = t.printing_id ? q.eq("printing_id", t.printing_id) : q.is("printing_id", null);
  if (located) q = t.location_id ? q.eq("location_id", t.location_id) : q.is("location_id", null);
  return q;
}

export async function clear(db: Db, userId: string) {
  return db.from("collection_cards").delete().eq("owner_id", userId);
}

const LOCATION_COLUMNS = "id, name, kind, style, sort";
// Trade binders (migration 0072) keep their rule in its own column.
const RULED = `${LOCATION_COLUMNS}, rule`;

/** Your binders, boxes and trade binders. `ruled` false reads without the rule column (before migration 0072). */
export async function locations(db: Db, ruled = true) {
  return db.from("collection_locations").select(ruled ? RULED : LOCATION_COLUMNS);
}

export async function createLocation(db: Db, row: LocationRow, ruled = true) {
  return db.from("collection_locations").insert(row).select(ruled ? RULED : LOCATION_COLUMNS).single();
}

export async function updateLocation(db: Db, id: string, patch: Database["public"]["Tables"]["collection_locations"]["Update"]) {
  return db.from("collection_locations").update(patch).eq("id", id);
}

/** Deletes a location; its copies join Unsorted. Answers how many copies moved. */
export async function deleteLocation(db: Db, id: string) {
  return db.rpc("delete_collection_location", { p_id: id });
}
