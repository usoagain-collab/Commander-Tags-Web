// Loads one deck for the editor or the playtester in a single database call (deck_bundle, migration 0023): the
// deck, its card rows, card details, and the deck's tags (editor) or tokens (playtester), plus your view
// settings. React cache() lets a page and its generateMetadata share the request. Row-level security decides
// what you can read; an unlisted deck opened from a share link comes through shared_deck (Phase 7a).
import { cache } from "react";
import { serverApi, getCurrentUser } from "@/api/server";
import { anonApi } from "@/api/anon";
import type { CardSummary } from "@/core/deck/model";
import type { ChosenPrinting } from "@/core/deck/printing";
import type { DeckToken } from "@/core/deck/token-merge";
import type { InitialTags } from "@/lib/tags/use-tag-data";
import type { ComboRow } from "@/core/brackets/evaluate";
import type { Visibility } from "./deck-editor";

export type DeckRow = {
  id: string;
  name: string;
  owner_id: string;
  visibility: Visibility;
  role_targets: unknown;
  custom_roles: unknown;
  suggest_settings?: unknown;
  dismissed_suggestions?: string[] | null;
  target_bracket: number | null;
  cover_oracle_id?: string | null;
  playtest_flags?: Record<string, number> | null;
  /** Change mana cost (migration 0036): oracle id -> counted mana value. */
  mana_values?: unknown;
  /** The Plays line (migration 0052): picked tags, text, archetype. */
  plays?: unknown;
  /** Smart Cutter state (migration 0033), owner only. */
  cutter?: unknown;
};
/** A precon deck (v2, migration 0041): which product it is. */
export type PreconInfo = { code: string; set_name: string; release: string | null; collector: boolean; source: string | null };
/** The deck's builder, shown as "Built by …" to everyone else, or the precon it is. */
export type Builder = { name: string | null; avatarUrl: string | null; precon?: PreconInfo | null };
export type CardRow = { oracle_id: string; board: string; quantity: number; category: string | null; printing?: ChosenPrinting | null; split?: unknown };
export type Profile = {
  tag_view?: Record<string, unknown> | null;
  default_role_targets?: unknown;
  custom_roles?: unknown;
  hidden_tags?: string[] | null;
  cutter_prefs?: unknown;
};
type Bundle = {
  deck: DeckRow;
  rows: CardRow[];
  cards: CardSummary[];
  tags: Omit<InitialTags, "ids"> | null;
  combos: ComboRow[] | null;
  tokens: DeckToken[] | null;
  profile: Profile | null;
  preferred: Record<string, ChosenPrinting> | null;
};

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Results = [
  { data: unknown; error: { message: string } | null },
  { data: unknown; error: unknown },
  { data: unknown; error: unknown },
  { data: unknown; error: unknown },
];

/** Turns the four answers (bundle, builder, co-builder, tag tree time) into what the page renders. */
function shape(user: Awaited<ReturnType<typeof getCurrentUser>>, [res, builderRes, cobuildRes, treeRes]: Results) {
  if (res.error) throw new Error(`Couldn't load the deck: ${res.error.message}`);
  const b = res.data as Bundle | null;
  if (!b) return { user, deck: null } as const;
  const builtAt = (treeRes.data as { built_at?: string } | null)?.built_at;
  const treeVersion = builtAt ? String(Math.floor(Date.parse(builtAt) / 1000)) : undefined;
  const tags: InitialTags | undefined = b.tags ? { ...b.tags, ids: b.cards.map((c) => c.oracle_id), treeVersion } : undefined;
  const raw = builderRes.data as { name: string | null; avatar_url: string | null; precon?: PreconInfo | null } | null;
  const builder: Builder | null = raw ? { name: raw.name, avatarUrl: raw.avatar_url, precon: raw.precon ?? null } : null;
  const cobuilder = !cobuildRes.error && cobuildRes.data === true;
  return { user, deck: b.deck, builder, cobuilder, rows: b.rows, cards: b.cards, tags, combos: b.combos ?? undefined, tokens: b.tokens ?? [], profile: b.profile, preferred: b.preferred ?? {} } as const;
}

export type LoadedDeck = ReturnType<typeof shape>;

export const loadDeck = cache(async (id: string, kind: "editor" | "playtest") => {
  const api = await serverApi();
  const [user, ...results] = await Promise.all([
    getCurrentUser(),
    api.decks.bundle(id, { tags: kind === "editor", tokens: kind === "playtest" }),
    // Who built it (migration 0035), asked alongside so it costs no extra wait. A failure only hides the name.
    api.decks.builder(id),
    // Co-build (V3, migration 0064): are you building this deck with its owner? Signed out, or before the
    // migration runs, this fails and the answer is no.
    api.cobuild.isCobuilder(id),
    // The tag tree's build time (refactor M1, migration 0069), so the editor fetches it under a versioned address
    // the browser keeps. Before the migration this fails and the tree loads unversioned, as before.
    kind === "editor" ? api.tags.treeBuiltAt() : Promise.resolve({ data: null, error: null }),
  ]);
  return shape(user, results as unknown as Results);
});

/**
 * The deck as a signed-out visitor sees it, read with no cookies so the page can be cached at the edge for everyone
 * (public deck cache, Dec 4, 2026). Only signed-out visitors are sent here (src/lib/deck/public-view.ts), so this is
 * exactly what they got before: no user, no profile, no co-builder.
 */
export const loadPublicDeck = cache(async (id: string, kind: "editor" | "playtest" = "editor") => {
  const api = anonApi();
  const results = await Promise.all([
    api.decks.bundle(id, { tags: kind === "editor", tokens: kind === "playtest" }),
    api.decks.builder(id),
    Promise.resolve({ data: null, error: null }),
    kind === "editor" ? api.tags.treeBuiltAt() : Promise.resolve({ data: null, error: null }),
  ]);
  return shape(null, results as unknown as Results);
});
