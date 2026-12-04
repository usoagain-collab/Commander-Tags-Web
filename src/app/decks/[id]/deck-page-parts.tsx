// Shared by the deck page (per visitor) and its cached public view (view/page.tsx): the link preview and the editor
// built from one loaded deck.
import { isAdmin } from "@/lib/admin/access";
import { preload } from "react-dom";
import { tagTreeUrl } from "@/core/tags/tree";
import { entryKey, type Board, type Categories, type Entries, type Printings } from "@/core/deck/model";
import { printingImage } from "@/core/deck/printing";
import { readManaValues } from "@/core/deck/mana-values";
import { readPlays } from "@/core/tags/plays";
import { readSplit, type Splits } from "@/core/deck/splits";
import { DEFAULT_ROLE_TARGETS } from "@/core/roles";
import { readCustomRoles, readTargets, withoutBracketTargets } from "@/core/tags/role-settings";
import { readCutterPrefs, readCutterState } from "@/core/cutter/state";
import { readSuggestSettings } from "@/core/suggest/score";
import type { BracketNumber } from "@/core/brackets/rules";
import { DeckEditor } from "./deck-editor";
import type { LoadedDeck } from "./load-deck";

type Found = Exclude<LoadedDeck, { deck: null }>;

/** What a pasted link shows in Discord and elsewhere. Only someone allowed to open the deck gets this far. */
export function deckMetadata(loaded: LoadedDeck) {
  if (!loaded.deck) return { title: "Deck · Deck Genome" };
  const { deck, builder, rows, cards, preferred } = loaded as Found;
  const commanderIds = new Set(rows.filter((r) => r.board === "commander").map((r) => r.oracle_id));
  const commanders = cards.filter((c) => commanderIds.has(c.oracle_id));
  const commanderPrinting = rows.filter((r) => r.board === "commander").map((r) => r.printing ?? preferred[r.oracle_id]).find(Boolean);
  const size = rows.filter((r) => r.board === "commander" || r.board === "main").reduce((n, r) => n + r.quantity, 0);
  const title = `${deck.name} · Deck Genome`;
  const description = [commanders.map((c) => c.name).join(" & ") || "Commander deck", `${size} cards`, `Bracket ${deck.target_bracket ?? 3}`, builder?.name && `by ${builder.name}`]
    .filter(Boolean)
    .join(" · ");
  const art = commanderPrinting ? printingImage(commanderPrinting.id, "art_crop") : commanders.find((c) => c.image_art_crop)?.image_art_crop;
  return {
    title,
    description,
    openGraph: { title, description, images: art ? [art] : undefined },
    twitter: { card: art ? "summary_large_image" : "summary", title, description, images: art ? [art] : undefined },
  };
}

/** The editor for a loaded deck. Owner-only data (suggest settings, flags, cutter) only reaches the owner. */
export function DeckView({ loaded }: { loaded: Found }) {
  const { user, deck } = loaded;
  // Start the tag tree download with the page itself instead of after the editor's code runs (refactor M1).
  if (loaded.tags?.treeVersion) preload(tagTreeUrl(loaded.tags.treeVersion), { as: "fetch", crossOrigin: "anonymous" });
  const { rows, cards: summaries, tags: initialTags, combos: initialCombos, profile } = loaded;

  const entries: Entries = {};
  const categories: Categories = {};
  const printings: Printings = {};
  const splits: Splits = {};
  for (const r of rows) {
    entries[entryKey(r.board as Board, r.oracle_id)] = r.quantity;
    if (r.category) categories[entryKey(r.board as Board, r.oracle_id)] = r.category;
    if (r.printing) printings[entryKey(r.board as Board, r.oracle_id)] = r.printing;
    const split = readSplit(r.split);
    if (split) splits[entryKey(r.board as Board, r.oracle_id)] = split;
  }
  const cards = Object.fromEntries(summaries.map((c) => [c.oracle_id, c]));
  const owner = deck.owner_id === user?.id;
  // A co-builder (V3) edits the deck's cards; everything else stays the owner's.
  const cobuilder = !owner && loaded.cobuilder;

  return (
    <DeckEditor
      deck={{ id: deck.id, name: deck.name, visibility: deck.visibility, cover_oracle_id: deck.cover_oracle_id, mana_values: readManaValues(deck.mana_values), plays: readPlays(deck.plays) }}
      initialEntries={entries}
      initialCategories={categories}
      initialPrintings={printings}
      initialSplits={splits}
      initialPreferred={loaded.preferred}
      initialCards={cards}
      initialTags={initialTags}
      initialCombos={initialCombos}
      readOnly={!owner && !cobuilder}
      cobuilder={cobuilder}
      builder={owner ? null : loaded.builder}
      savedTagView={profile?.tag_view ?? {}}
      hiddenTags={profile?.hidden_tags ?? []}
      userId={user?.id ?? null}
      alpha={isAdmin(user?.id)}
      roleTargets={readTargets(deck.role_targets)}
      customRoles={readCustomRoles(deck.custom_roles)}
      suggestSettings={readSuggestSettings(owner ? deck.suggest_settings : null)}
      dismissedSuggestions={owner ? (deck.dismissed_suggestions ?? []) : []}
      playtestFlags={owner ? (deck.playtest_flags ?? {}) : {}}
      cutterState={readCutterState(owner ? deck.cutter : null)}
      cutterPrefs={readCutterPrefs(profile?.cutter_prefs)}
      targetBracket={((deck.target_bracket as number | null) ?? 3) as BracketNumber}
      profileDefaults={{
        targets: withoutBracketTargets({ ...DEFAULT_ROLE_TARGETS, ...readTargets(profile?.default_role_targets) }),
        custom: readCustomRoles(profile?.custom_roles),
      }}
    />
  );
}

