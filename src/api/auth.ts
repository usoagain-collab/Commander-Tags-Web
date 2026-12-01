// Sign-in (Supabase Auth): Discord, Google and email accounts.
import type { Db } from "./db";

type OAuthArgs = Parameters<Db["auth"]["signInWithOAuth"]>[0];
type PasswordArgs = Parameters<Db["auth"]["signInWithPassword"]>[0];
type SignUpArgs = Parameters<Db["auth"]["signUp"]>[0];

/** The signed-in user, checked with the Auth server. */
export async function user(db: Db) {
  return db.auth.getUser();
}

/** The session stored in this browser (no network call). */
export async function session(db: Db) {
  return db.auth.getSession();
}

/** Who is signed in, checking the token's signature locally (server code). */
export async function claims(db: Db) {
  return db.auth.getClaims();
}

export async function signInWithOAuth(db: Db, args: OAuthArgs) {
  return db.auth.signInWithOAuth(args);
}

export async function signInWithPassword(db: Db, args: PasswordArgs) {
  return db.auth.signInWithPassword(args);
}

export async function signUp(db: Db, args: SignUpArgs) {
  return db.auth.signUp(args);
}

export async function resetPassword(db: Db, email: string, redirectTo: string) {
  return db.auth.resetPasswordForEmail(email, { redirectTo });
}

export async function setPassword(db: Db, password: string) {
  return db.auth.updateUser({ password });
}

/** Finishes an OAuth or email-link sign-in (the ?code= in the callback). */
export async function exchangeCode(db: Db, code: string) {
  return db.auth.exchangeCodeForSession(code);
}

export async function signOut(db: Db) {
  return db.auth.signOut();
}
