// The signed-in person's profile row: settings, look, defaults.
import type { Database, Db, Json } from "./db";

type ProfilePatch = Database["public"]["Tables"]["profiles"]["Update"];

export async function update(db: Db, userId: string, patch: ProfilePatch) {
  return db.from("profiles").update(patch).eq("id", userId);
}

/** Theme, name and picture, for the look cookies and the header. */
export async function look(db: Db, userId: string) {
  return db.from("profiles").select("theme, avatar_url, display_name").eq("id", userId).maybeSingle();
}

/** The role targets new decks start from. */
export async function roleDefaults(db: Db, userId: string) {
  return db.from("profiles").select("default_role_targets, custom_roles").eq("id", userId).single();
}

/** Merges a change into profiles.tag_view (view settings), reading the saved value first so other keys stay. */
export async function setTagView(db: Db, userId: string, patch: Record<string, Json>) {
  const { data, error } = await db.from("profiles").select("tag_view").eq("id", userId).single();
  if (error) return { error };
  return db.from("profiles").update({ tag_view: { ...((data.tag_view ?? {}) as Record<string, Json>), ...patch } }).eq("id", userId);
}

/** Everything the Settings page shows. */
export async function settings(db: Db, userId: string) {
  return db.from("profiles").select("tag_view, cutter_prefs, default_role_targets, custom_roles").eq("id", userId).single();
}

/** Read on its own: before migration 0063 the column is missing and the switch stays hidden. */
export async function checkinEmails(db: Db, userId: string) {
  return db.from("profiles").select("checkin_emails").eq("id", userId).maybeSingle();
}

export async function tagView(db: Db, userId: string) {
  return db.from("profiles").select("tag_view").eq("id", userId).maybeSingle();
}
