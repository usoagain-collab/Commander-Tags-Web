// Admin pages (/admin/stats, /admin/feedback, /admin/checkin). Service role only: callers check requireAdmin first.
import type { Db } from "./db";

export async function decksPage(db: Db, from: number, to: number) {
  return db.from("decks").select("id, name, visibility, owner_id, created_at, updated_at").order("id").range(from, to);
}

export async function names(db: Db, userIds: string[]) {
  return db.from("profiles").select("id, display_name").in("id", userIds);
}

export async function feedback(db: Db, limit: number) {
  return db.from("feedback").select("id, user_id, page, message, email, created_at").order("created_at", { ascending: false }).limit(limit);
}

export async function checkinSends(db: Db) {
  return db.from("checkin_sends").select("month").limit(10000);
}

export async function checkinAnswers(db: Db) {
  return db.from("checkin_answers").select("month, liked, easy, better").limit(10000);
}

export async function checkinNotes(db: Db, limit = 30) {
  return db.from("checkin_answers").select("month, note, liked, easy, better, updated_at").not("note", "is", null).order("updated_at", { ascending: false }).limit(limit);
}

export async function displayName(db: Db, userId: string) {
  return db.from("profiles").select("display_name").eq("id", userId).maybeSingle();
}
