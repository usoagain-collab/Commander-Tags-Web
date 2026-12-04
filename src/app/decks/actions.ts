"use server";

// Server actions for the "My decks" page. They run on the server as the signed-in user,
// so row-level security still decides what each one may touch.
import { revalidatePath, revalidateTag } from "next/cache";
import { refreshPublicDeck } from "@/lib/deck/public-cache";
import { redirect } from "next/navigation";
import type { Json } from "@/api/db";
import { serverApi } from "@/api/server";
import { DEFAULT_ROLE_TARGETS } from "@/core/roles";
import { withoutBracketTargets } from "@/core/tags/role-settings";
import { cobuildError } from "@/core/deck/cobuild";

async function requireUser() {
  const api = await serverApi();
  const {
    data: { user },
  } = await api.auth.user();
  if (!user) redirect("/login?next=/decks");
  return { api, user };
}

export async function createDeck(formData: FormData) {
  const { api, user } = await requireUser();
  const name = String(formData.get("name") ?? "").trim().slice(0, 120) || "Untitled deck";
  // Target bracket (Phase 5b), 1-5; anything else falls back to the default, 3 (Upgraded).
  const bracket = Number(formData.get("bracket"));
  const target_bracket = Number.isInteger(bracket) && bracket >= 1 && bracket <= 5 ? bracket : 3;

  // New decks start from the user's saved default targets, falling back to the app defaults.
  const { data: profile } = await api.profiles.roleDefaults(user.id);

  // Folders (V3): the form sends a folder only once folders exist, so this stays out until migration 0056 has run.
  const folder = String(formData.get("folder") ?? "");
  const folder_id = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(folder) ? folder : null;

  const { data, error } = await api.decks.create({
      name,
      target_bracket,
      // Public by default (David, Nov 21, 2026), so Browse and the home page show what people build. One tap on
      // My decks or Share makes it private. Set here rather than as a column default, so no migration is needed.
      visibility: "public",
      ...(folder_id ? { folder_id } : {}),
      // No Tutors number: a new deck follows its bracket for that one.
      role_targets: withoutBracketTargets({ ...DEFAULT_ROLE_TARGETS, ...((profile?.default_role_targets ?? {}) as Record<string, number>) }),
      custom_roles: profile?.custom_roles ?? [],
    });
  if (error) throw new Error(`Couldn't create the deck: ${error.message}`);

  // From a Commander page (V3): the new deck starts with that commander. A bad id only means an empty deck.
  const commander = String(formData.get("commander") ?? "");
  if (UUID.test(commander)) {
    const { error: cardError } = await api.decks.insertCards([{ deck_id: data.id, oracle_id: commander, board: "commander", quantity: 1 }]);
    if (cardError) console.error("Couldn't add the commander", cardError.message);
  }

  revalidatePath("/decks");
  // Scan cards (Nov 30, 2026): the Collection page's "New deck" opens the deck with its scanner running.
  const scan = String(formData.get("scan") ?? "");
  redirect(scan === "collection" ? `/decks/${data.id}?scan=collection` : `/decks/${data.id}`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function renameDeck(formData: FormData) {
  const { api } = await requireUser();
  const id = String(formData.get("id"));
  const name = String(formData.get("name") ?? "").trim().slice(0, 120);
  if (!name) return;
  const { error } = await api.decks.update(id, { name });
  if (error) throw new Error(`Couldn't rename the deck: ${error.message}`);
  revalidatePath("/decks");
  revalidatePath(`/decks/${id}`);
  refreshPublicDeck(id);
}

/** Rename from the deck page: returns a sentence to show instead of throwing, and notices a deck it couldn't change. */
export async function renameDeckFromPage(id: string, raw: string): Promise<string | null> {
  const { api } = await requireUser();
  const name = raw.trim().slice(0, 120);
  if (!name) return "A deck needs a name.";
  if (!UUID.test(id)) return "That deck wasn't found.";
  const { data, error } = await api.decks.updateChecked(id, { name });
  if (error) return "Couldn't rename the deck. Try again in a minute.";
  // RLS lets only the owner change a deck; anyone else changes nothing and gets no error.
  if (!data?.length) return "Only the deck's owner can rename it.";
  revalidatePath("/decks");
  revalidatePath(`/decks/${id}`);
  refreshPublicDeck(id);
  return null;
}

export async function deleteDeck(formData: FormData) {
  const { api } = await requireUser();
  const id = String(formData.get("id"));
  const { error } = await api.decks.remove(id);
  if (error) throw new Error(`Couldn't delete the deck: ${error.message}`);
  revalidatePath("/decks");
  if (UUID.test(id)) refreshPublicDeck(id);
}

type SharedRow = {
  oracle_id: string;
  board: string;
  quantity: number;
  category: string | null;
  printing: ({ id: string; foil?: boolean } & Record<string, unknown>) | null;
};

/**
 * Copy to my decks (v2): a copy (public, like every new deck) of any deck you can open (yours, unlisted or public), with its cards,
 * printings, categories, role targets and bracket. My tags, flags and suggestion settings stay with the original.
 * shared_deck decides what you may read, so a private deck of someone else can't be copied.
 */
export async function copyDeck(id: string) {
  const api = await serverApi();
  const {
    data: { user },
  } = await api.auth.user();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/decks/${id}`)}`);

  const { data: shared, error: readError } = await api.decks.shared(id);
  if (readError || !shared) throw new Error(`Couldn't read that deck${readError ? `: ${readError.message}` : "."}`);
  const bundle = shared as { deck: unknown; rows?: unknown };
  const src = bundle.deck as { name: string; owner_id: string; role_targets: unknown; custom_roles: unknown; target_bracket: number | null; cover_oracle_id: string | null; mana_values?: unknown; plays?: unknown };
  const rows = (bundle.rows ?? []) as SharedRow[];

  const name = (src.owner_id === user.id ? `${src.name} (copy)` : src.name).slice(0, 120);
  const { data: deck, error } = await api.decks.create({
      name,
      visibility: "public",
      target_bracket: src.target_bracket ?? 3,
      role_targets: (src.role_targets ?? {}) as NonNullable<Json>,
      custom_roles: (src.custom_roles ?? []) as NonNullable<Json>,
      cover_oracle_id: src.cover_oracle_id,
      ...(src.mana_values && Object.keys(src.mana_values).length ? { mana_values: src.mana_values as NonNullable<Json> } : {}),
      ...(src.plays ? { plays: src.plays as NonNullable<Json> } : {}),
    });
  if (error) throw new Error(`Couldn't copy the deck: ${error.message}`);

  if (rows.length > 0) {
    const { error: rowsError } = await api.decks.insertCards(
      rows.map((r) => {
        const { id: printingId, foil, ...info } = r.printing ?? { id: null };
        return {
          deck_id: deck.id,
          oracle_id: r.oracle_id,
          board: r.board,
          quantity: r.quantity,
          category: r.category,
          printing_id: printingId,
          foil: r.printing ? foil === true : false,
          printing_info: r.printing ? info : null,
        };
      }),
    );
    if (rowsError) {
      // Leave no half-copied deck behind.
      await api.decks.remove(deck.id);
      throw new Error(`Couldn't copy the cards: ${rowsError.message}`);
    }
  }

  revalidatePath("/decks");
  redirect(`/decks/${deck.id}`);
}

/** Co-build (V3, migration 0064): join a deck from its invite link. The database checks the link and the limits. */
export async function joinCobuild(formData: FormData) {
  const api = await serverApi();
  const code = String(formData.get("code") ?? "").slice(0, 64);
  const { data, error } = await api.cobuild.join(code);
  if (error) redirect(`/decks/cobuild/${encodeURIComponent(code)}?error=${encodeURIComponent(cobuildError(error.message, "Couldn't join this deck."))}`);
  redirect(`/decks/${data as string}`);
}

/**
 * Public / private switch on My decks (Nov 21, 2026). Row-level security keeps it to the owner's own decks; the
 * update asks for the row back so a deck that isn't yours says so instead of silently doing nothing.
 */
export async function setDeckVisibility(id: string, visibility: "private" | "unlisted" | "public"): Promise<{ ok: true } | { error: string }> {
  const api = await serverApi();
  const {
    data: { user },
  } = await api.auth.user();
  if (!user) return { error: "Sign in first." };
  if (!UUID.test(id) || !["private", "unlisted", "public"].includes(visibility)) return { error: "That deck wasn't found." };
  const { data, error } = await api.decks.updateChecked(id, { visibility }, user.id);
  if (error) return { error: `Couldn't save: ${error.message}` };
  if (!data?.length) return { error: "That deck wasn't found." };
  // The signed-in deck page is never cached, so it isn't refreshed here (that would re-render an open editor). Its
  // edge-cached public copy is: made private, it must stop showing at once.
  revalidatePath("/decks");
  refreshPublicDeck(id);
  // Browse and the home page cache public decks for five minutes; a deck made public shows there straight away.
  revalidateTag("browse");
  return { ok: true };
}
