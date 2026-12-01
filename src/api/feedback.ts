// The Feedback button (insert-only; read in the admin inbox). Written with the service role by /api/feedback.
import type { Database, Db } from "./db";

type FeedbackRow = Database["public"]["Tables"]["feedback"]["Insert"];

/** How many messages since `since`, from one visitor (ip hash) or, with null, from everyone. */
export async function countSince(db: Db, since: string, ipHash: string | null) {
  let q = db.from("feedback").select("id", { count: "exact", head: true });
  if (ipHash) q = q.eq("ip_hash", ipHash);
  return q.gte("created_at", since);
}

export async function send(db: Db, row: FeedbackRow) {
  return db.from("feedback").insert(row);
}
