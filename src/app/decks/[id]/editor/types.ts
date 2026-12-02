import type { CardSummary, Categories, Entries, PreferredPrintings, Printings } from "@/core/deck/model";
import type { Splits } from "@/core/deck/splits";
import type { ManaValues } from "@/core/deck/mana-values";
import type { Plays } from "@/core/tags/plays";
import type { InitialTags } from "@/lib/tags/use-tag-data";
import type { ComboRow } from "@/core/brackets/evaluate";
import type { CustomRole } from "@/core/tags/role-settings";
import type { SuggestSettings } from "@/core/suggest/score";
import type { CutterPrefs, CutterState } from "@/core/cutter/state";
import type { BracketNumber } from "@/core/brackets/rules";
import type { Builder } from "../load-deck";

/** Who can open a deck (decks.visibility). */
export type Visibility = "private" | "unlisted" | "public";

export type EditorProps = {
  deck: { id: string; name: string; visibility: Visibility; cover_oracle_id?: string | null; mana_values?: ManaValues; plays?: Plays };
  initialEntries: Entries;
  initialCategories: Categories;
  initialPrintings: Printings;
  /** Mixed copies (v2): printings for some copies of a row, by entry key. */
  initialSplits?: Splits;
  initialPreferred: PreferredPrintings;
  initialCards: Record<string, CardSummary>;
  /** The deck's tags, loaded with the page (undefined if that failed: the editor then fetches them). */
  initialTags?: InitialTags;
  /** Two-card combos in the deck, loaded with the page. */
  initialCombos?: ComboRow[];
  readOnly: boolean;
  /** Co-build (V3, migration 0064): you build this deck with its owner. Its cards are yours to change; its
   *  settings, sharing, notes and history stay the owner's. */
  cobuilder?: boolean;
  /** Who built the deck, for a deck shared with you (null for your own). */
  builder?: Builder | null;
  savedTagView: Record<string, unknown>;
  hiddenTags: string[];
  userId: string | null;
  /** Playtester alpha (Dec 1, 2026): admins get the coverage badge and the game against bots. */
  alpha?: boolean;
  roleTargets: Record<string, number>;
  customRoles: CustomRole[];
  suggestSettings: SuggestSettings;
  dismissedSuggestions: string[];
  playtestFlags: Record<string, number>;
  /** Smart Cutter: this deck's state (decks.cutter) and your settings (profiles.cutter_prefs). */
  cutterState: CutterState;
  cutterPrefs: CutterPrefs;
  targetBracket: BracketNumber;
  profileDefaults: { targets: Record<string, number>; custom: CustomRole[] };
  /** Try the builder before signing in (V3): a deck kept in this browser, with no saving, sharing or history. */
  guest?: boolean;
};
