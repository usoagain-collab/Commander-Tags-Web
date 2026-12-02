// Files in Supabase Storage: profile pictures (public bucket "avatars") and scanner test captures (private bucket
// "scan-captures", written through one-time upload links).
import type { Db } from "./db";

const AVATARS = "avatars";
const CAPTURES = "scan-captures";

export async function avatarFiles(db: Db, userId: string) {
  return db.storage.from(AVATARS).list(userId);
}

export async function removeAvatars(db: Db, paths: string[]) {
  return db.storage.from(AVATARS).remove(paths);
}

export async function uploadAvatar(db: Db, path: string, file: Blob, contentType: string) {
  return db.storage.from(AVATARS).upload(path, file, { contentType });
}

export async function avatarUrl(db: Db, path: string): Promise<string> {
  return db.storage.from(AVATARS).getPublicUrl(path).data.publicUrl;
}

/** A one-time upload link for a scanner capture file (service role). */
export async function captureUploadLink(db: Db, path: string) {
  return db.storage.from(CAPTURES).createSignedUploadUrl(path);
}

export async function uploadCapture(db: Db, path: string, token: string, file: Blob, contentType: string) {
  return db.storage.from(CAPTURES).uploadToSignedUrl(path, token, file, { contentType });
}
