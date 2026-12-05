// Sign-in accounts (Supabase Auth). The admin.* calls need the service-role key, so they only work on adminApi().
import type { Db } from "./db";

/** One page of sign-in accounts, 1000 a page (admin only). */
export async function listUsers(db: Db, page: number) {
  return db.auth.admin.listUsers({ page, perPage: 1000 });
}

/** Deletes an account; profiles and everything owned cascade (admin only). */
export async function deleteUser(db: Db, userId: string) {
  return db.auth.admin.deleteUser(userId);
}

/** Creates a confirmed account with no password (local test sign-in, admin only). */
export async function createUser(db: Db, email: string) {
  return db.auth.admin.createUser({ email, email_confirm: true });
}

/** A one-time sign-in link for an account (local test sign-in, admin only). */
export async function magicLink(db: Db, email: string) {
  return db.auth.admin.generateLink({ type: "magiclink", email });
}

/** Signs in with a magic link's hashed token. */
export async function verifyMagicLink(db: Db, tokenHash: string) {
  return db.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
}

/** One sign-in account by id (admin only). */
export async function byId(db: Db, userId: string) {
  return db.auth.admin.getUserById(userId);
}
