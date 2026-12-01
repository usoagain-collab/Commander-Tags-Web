"use server";

// Saves the deck built before signing in (V3) as a new deck: the deck row, then every card in one
// apply_deck_changes call, which checks the cards as it does for any edit. If the cards fail, the empty deck is
// removed again so a retry doesn't leave a spare one behind.
import { revalidatePath } from "next/cache";
import { sqlNull } from "@/api/db";
import { serverApi } from "@/api/server";
import { DEFAULT_ROLE_TARGETS } from "@/core/roles";
import { withoutBracketTargets } from "@/core/tags/role-settings";
import type { SavePayload } from "@/core/deck/model";

export async function saveGuestDeck(name: string, payload: SavePayload): Promise<{ id: string } | { error: string }> {
  const api = await serverApi();
  const {
    data: { user },
  } = await api.auth.user();
  if (!user) return { error: "Sign in first." };
  if (!Array.isArray(payload?.rows) || payload.rows.length === 0 || payload.rows.length > 400) return { error: "That deck looks empty." };

  const { data: profile } = await api.profiles.roleDefaults(user.id);
  const { data, error } = await api.decks.create({
      name: String(name ?? "").trim().slice(0, 120) || "My first deck",
      target_bracket: 3,
      visibility: "public",
      role_targets: withoutBracketTargets({ ...DEFAULT_ROLE_TARGETS, ...((profile?.default_role_targets ?? {}) as Record<string, number>) }),
      custom_roles: profile?.custom_roles ?? [],
    });
  if (error) return { error: error.message };

  const { error: cardsError } = await api.decks.applyChanges({
    p_deck: data.id,
    p_changes: payload.rows,
    p_categories: payload.categories ?? [],
    p_tag_cards: [],
    p_snapshot_name: sqlNull,
    p_printings: payload.printings ?? [],
  });
  if (cardsError) {
    await api.decks.remove(data.id);
    return { error: cardsError.message };
  }
  revalidatePath("/decks");
  return { id: data.id as string };
}
