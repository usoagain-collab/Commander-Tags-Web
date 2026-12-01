// The monthly check-in email (migration 0063): who gets it, what they answered. Service role only.
import type { Db } from "./db";

export async function profilesPage(db: Db, from: number, to: number) {
  return db.from("profiles").select("id, checkin_emails, display_name").order("id").range(from, to);
}

export async function sentPage(db: Db, month: string, from: number, to: number) {
  return db.from("checkin_sends").select("user_id").eq("month", month).order("user_id").range(from, to);
}

/** Marks this month's email as sent to a person; fails if it already was (the claim). */
export async function claimSend(db: Db, userId: string, month: string) {
  return db.from("checkin_sends").insert({ user_id: userId, month });
}

export async function unclaimSend(db: Db, userId: string, month: string) {
  return db.from("checkin_sends").delete().eq("user_id", userId).eq("month", month);
}

export async function answer(db: Db, userId: string, month: string) {
  return db.from("checkin_answers").select("liked, easy, better, note").eq("user_id", userId).eq("month", month).maybeSingle();
}

export async function saveAnswer(db: Db, userId: string, month: string, answer: { liked: number; easy: number; better: number; note: string | null }) {
  return db.from("checkin_answers").upsert({ user_id: userId, month, ...answer, updated_at: new Date().toISOString() }, { onConflict: "user_id,month" });
}

/** Stops the monthly email for one person (unsubscribe links). */
export async function stopEmails(db: Db, userId: string) {
  return db.from("profiles").update({ checkin_emails: false }).eq("id", userId);
}
