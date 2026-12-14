// Commander Brackets rules, as DATA (spec: "Rules as config"). When WotC updates the brackets, edit this file;
// the evaluator (evaluate.ts) reads everything from here.
//
// Source: WotC Commander Brackets beta (Feb 11, 2025), the October 21, 2025 update (tutor limits removed entirely),
// the February 9, 2026 update (Farewell and Biorhythm became Game Changers) and the December 14, 2026 update
// ("Commander Brackets and Banned List Update, December 14, 2026" on magic.wizards.com, read Dec 14, 2026):
// brackets 2-4 renamed Battlecruiser, Clash and High-Power, bracket 5 renamed Unlimited; bracket 3 bans every
// two-card combo and fast-mana Game Changers; bracket 4 allows up to 6 Game Changers (3 of them fast mana) and no
// mass land denial; brackets 1-3 allow no intent to take more than one extra turn; Game Changers split into five
// categories (GAME_CHANGER_CATEGORIES below).
// Choices made with David (Oct 19 and 21, 2026), kept through the Dec 2026 update:
//   - two-card combos follow Commander Spellbook's own rating of each combo (see comboBracketByTag);
//   - combos that also need a generic piece ("any sacrifice outlet") don't count as two-card combos.
// Dec 14, 2026: "more than one extra turn" is read from the cards as more than one extra-turn card.

export type BracketNumber = 1 | 2 | 3 | 4 | 5;

export const BRACKETS: { n: BracketNumber; name: string; blurb: string; turns: string }[] = [
  { n: 1, name: "Exhibition", blurb: "Theme first; no Game Changers, two-card combos or mass land denial; no more than one extra turn.", turns: "Games are expected to last about 9 turns." },
  { n: 2, name: "Battlecruiser", blurb: "Precon level; no Game Changers, two-card combos or mass land denial; no more than one extra turn.", turns: "Games are expected to last about 8 turns." },
  { n: 3, name: "Clash", blurb: "Up to 3 Game Changers, none of them fast mana; no two-card combos or mass land denial; no more than one extra turn.", turns: "Games are expected to last about 7 turns." },
  { n: 4, name: "High-Power", blurb: "Up to 6 Game Changers, at most 3 of them fast mana; no mass land denial; combos and extra turns are fine.", turns: "Games are expected to last about 5 turns." },
  { n: 5, name: "Unlimited", blurb: "No restrictions: anything legal goes. Includes competitive (cEDH) decks, but isn't only them.", turns: "Games can end on any turn." },
];

/**
 * WotC's Game Changer categories (Dec 14, 2026), by card name. Scryfall's `game_changer` flag says whether a card is
 * one; only this list says which kind. Bracket rules use the fast-mana category (none in 3, up to 3 in 4).
 */
export const GAME_CHANGER_CATEGORIES: Record<"disruption" | "tutors" | "resourceAdvantage" | "fastMana" | "comboPieces", string[]> = {
  disruption: [
    "Aura Shards", "Braids, Cabal Minion", "Cyclonic Rift", "Drannith Magistrate", "Farewell", "Fierce Guardianship",
    "Force of Will", "Glacial Chasm", "Grand Arbiter Augustin IV", "Humility", "Narset, Parter of Veils", "Notion Thief",
    "Opposition Agent", "Orcish Bowmasters", "Teferi's Protection", "Tergrid, God of Fright", "The Tabernacle at Pendrell Vale",
  ],
  tutors: [
    "Crop Rotation", "Demonic Consultation", "Demonic Tutor", "Enlightened Tutor", "Entomb", "Gamble", "Gifts Ungiven",
    "Imperial Seal", "Intuition", "Mystical Tutor", "Natural Order", "Survival of the Fittest", "Tainted Pact",
    "Vampiric Tutor", "Worldly Tutor",
  ],
  resourceAdvantage: [
    "Bolas's Citadel", "Field of the Dead", "Griselbrand", "Jeska's Will", "Mana Drain", "Necropotence", "Rhystic Study",
    "Seedborn Muse", "Smothering Tithe", "Sylvan Primordial", "The One Ring",
  ],
  fastMana: [
    "Ancient Tomb", "Chrome Mox", "Gaea's Cradle", "Gemstone Caverns", "Grim Monolith", "Lion's Eye Diamond", "Mana Vault",
    "Mishra's Workshop", "Mox Amber", "Mox Diamond", "Mox Opal", "Serra's Sanctum",
  ],
  comboPieces: ["Ad Nauseam", "Displacer Kitten", "Thassa's Oracle", "Underworld Breach"],
};

/** WotC's "Permanent Fast Mana" Game Changers. Sol Ring is not one. */
export const FAST_MANA_GAME_CHANGERS = new Set(GAME_CHANGER_CATEGORIES.fastMana);

export const BRACKET_RULES = {
  /** Most Game Changers allowed in each bracket. */
  gameChangersMax: { 1: 0, 2: 0, 3: 3, 4: 6, 5: Infinity } as Record<BracketNumber, number>,
  /** Most fast-mana Game Changers allowed (they also count toward gameChangersMax). */
  fastManaGameChangersMax: { 1: 0, 2: 0, 3: 0, 4: 3, 5: Infinity } as Record<BracketNumber, number>,
  /** Lowest bracket that allows mass land denial. */
  massLandDenialFrom: 5 as BracketNumber,
  /** Most extra-turn cards allowed ("no intent to take more than one extra turn" in 1-3 = 1 card). */
  extraTurnsMax: { 1: 1, 2: 1, 3: 1, 4: Infinity, 5: Infinity } as Record<BracketNumber, number>,
  /**
   * The lowest bracket a two-card combo fits in, from Commander Spellbook's rating letter. Brackets 1-3 allow no
   * two-card combos since Dec 14, 2026, so Ruthless, Spicy and Powerful are 4; Oddball 2, Core 2 and Exhibition 1
   * keep David's Oct 21 choice to follow Spellbook (they rate loops that don't win alone that low).
   */
  comboBracketByTag: { R: 4, S: 4, P: 4, O: 2, C: 2, E: 1 } as Record<string, BracketNumber>,
  /** A combo Spellbook hasn't rated. */
  comboBracketUntagged: 4 as BracketNumber,
  /** Count combos that also need a generic piece ("any sacrifice outlet") as two-card combos? */
  comboCountsWithRequirements: false,
  /**
   * Default Tutors role target per bracket (David, Nov 7, 2026): fewer tutors in low brackets, more in high ones.
   * Deck Genome's suggestion, not a WotC rule (the October 2025 update removed tutor limits), so it never moves the
   * bracket estimate. A deck follows these until its Tutors slider is moved.
   */
  tutorTargets: { 1: 0, 2: 1, 3: 3, 4: 6, 5: 10 } as Record<BracketNumber, number>,
  /** Oracle tags (with their sub-tags) that mark the card kinds the brackets limit. */
  tags: { massLandDenial: ["mass-land-denial"], extraTurn: ["extra-turn"] },
};

export const COMBO_TAG_NAMES: Record<string, string> = {
  R: "Ruthless",
  S: "Spicy",
  P: "Powerful",
  O: "Oddball",
  C: "Core",
  E: "Exhibition",
};
