"use server";

// Delete my account (David, Nov 9, 2026). Deleting the sign-in row removes everything else: profiles, decks,
// deck cards, versions, my tags, wish list, collection and default printings all cascade from it. Feedback the
// user sent stays, with its user id cleared. Uploaded profile pictures live in Storage, outside the database, so
// they are removed first.
import { adminApi } from "@/api/admin";
import { serverApi } from "@/api/server";
import { refreshPublicDeck } from "@/lib/deck/public-cache";

export async function deleteAccount(confirm: string): Promise<{ error: string } | { ok: true }> {
  if (confirm.trim().toUpperCase() !== "DELETE") return { error: "Type DELETE to confirm." };
  const api = await serverApi();
  const { data } = await api.auth.claims();
  const uid = data?.claims?.sub;
  if (typeof uid !== "string") return { error: "You're signed out. Sign in again first." };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { error: "Account deletion isn't set up on this server yet. Use Feedback and we'll delete it for you." };

  // Their decks' edge-cached public copies are dropped after the delete (public deck cache, Dec 4, 2026).
  const { data: decks } = await api.decks.mine(uid);
  const admin = adminApi();
  const { data: files } = await admin.storage.avatarFiles(uid);
  if (files?.length) await admin.storage.removeAvatars(files.map((f) => `${uid}/${f.name}`));
  const { error } = await admin.accounts.deleteUser(uid);
  if (error) return { error: `Couldn't delete the account: ${error.message}` };
  for (const d of decks ?? []) refreshPublicDeck(d.id);
  // The session's tokens now point at a deleted user; clear the cookies.
  await api.auth.signOut();
  return { ok: true };
}
