// The wish list (owner only).
import type { Db } from "./db";

export async function ids(db: Db) {
  return db.from("wishlist").select("oracle_id");
}

export async function set(db: Db, userId: string, oracleId: string, on: boolean) {
  return on
    ? db.from("wishlist").upsert({ owner_id: userId, oracle_id: oracleId }, { onConflict: "owner_id,oracle_id", ignoreDuplicates: true })
    : db.from("wishlist").delete().eq("oracle_id", oracleId);
}

/** The wish list with copies, foil and notes, newest first. */
export async function list(db: Db) {
  return db.from("wishlist").select("oracle_id, quantity, foil, note, added_at").order("added_at", { ascending: false });
}

export async function update(db: Db, userId: string, oracleId: string, patch: { quantity?: number; foil?: boolean; note?: string | null }) {
  return db.from("wishlist").update(patch).eq("owner_id", userId).eq("oracle_id", oracleId);
}

export async function remove(db: Db, userId: string, oracleId: string) {
  return db.from("wishlist").delete().eq("owner_id", userId).eq("oracle_id", oracleId);
}

/** Adds a card with one copy, or sets an existing row back to one copy. */
export async function addOne(db: Db, userId: string, oracleId: string) {
  return db.from("wishlist").upsert({ owner_id: userId, oracle_id: oracleId, quantity: 1 }, { onConflict: "owner_id,oracle_id" });
}
