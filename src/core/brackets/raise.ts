// Raise a stat (Dec 6, 2026; idea from a friend of David's): tap a "How it plays" tile on the Bracket screen and get
// Suggest picks that would add to that part's points. Each plan says which tags to ask the pool for and, per card,
// what it adds ("Cheap ramp"), read the same way power.ts counts the deck. Cards that may push the deck past its
// target are still shown (David's choice), with a warning: the hard rules come from candidateIssues in evaluate.ts,
// the softer "strong for this bracket" ones from strongFor below.
import { resolveRoles, rolesOf, STANDARD_ROLES } from "@/core/tags/roles";
import type { TagTree } from "@/core/tags/tree";
import type { CardSummary } from "@/core/deck/model";
import { FAST_MANA, SPEED_TAGS } from "./speed";
import { FREE_SPELLS, POWER, POWER_TAGS } from "./power";
import { BRACKET_RULES, type BracketNumber } from "./rules";

/** The parts a new card can raise. Commander isn't one: only the commander itself sets it. */
export const RAISE_KEYS = ["speed", "consistency", "interaction", "resilience", "quality"] as const;
export type RaiseKey = (typeof RAISE_KEYS)[number];
export const canRaise = (key: string): key is RaiseKey => (RAISE_KEYS as readonly string[]).includes(key);

/** A candidate as the plan sees it: its summary and its oracle tag slugs. */
export type RaiseCard = CardSummary & { tags: string[] };

export type RaisePlan = {
  key: RaiseKey;
  /** The part's name, as on its tile ("Speed"). */
  label: string;
  /** Oracle tag slugs to ask the pool for, already expanded to their subtrees. */
  slugs: string[];
  /** What the card adds to this part ("Cheap ramp"), or null when it adds nothing. */
  reason: (card: RaiseCard) => string | null;
  /** A tutor by the standard roles, for strongFor's "Cheap tutor". */
  tutor: (card: RaiseCard) => boolean;
};

const front = (c: CardSummary) => c.type_line.split(" // ")[0];

/**
 * The plan for one part. `themeSlugs` are the deck's theme tags (expanded), the pool for Card quality, where any
 * widely played card that fits the deck counts. Returns null for a part no card can raise.
 */
export function raisePlan(key: string, tree: TagTree, themeSlugs: string[] = []): RaisePlan | null {
  if (!canRaise(key)) return null;
  const roles = resolveRoles(STANDARD_ROLES, tree);
  const roleSet = (k: string) => roles.find((r) => r.key === k)?.tagSet ?? new Set<string>();
  const tagSet = (slugs: string[]) => tree.descendants(slugs.filter((s) => tree.has(s)));
  const has = (c: RaiseCard, s: Set<string>) => c.tags.some((t) => s.has(t));
  const role = (c: RaiseCard, k: string) => rolesOf(c, c.tags, roles).includes(k);
  const free = (c: RaiseCard) => FREE_SPELLS.has(c.name) || has(c, sets.free);
  const permanent = (c: RaiseCard) => !/\b(Instant|Sorcery)\b/.test(front(c));
  const threat = (c: RaiseCard) => /\b(Creature|Planeswalker)\b/.test(front(c));
  // A noncreature permanent that draws every turn (Rhystic Study), as power.ts counts engines.
  const engine = (c: RaiseCard) => role(c, "draw") && permanent(c) && !threat(c) && !role(c, "ramp");
  const sets = {
    free: tagSet(POWER_TAGS.free),
    ritual: tagSet(SPEED_TAGS.ritual),
    selection: tagSet(POWER_TAGS.selection),
    stax: tagSet(POWER_TAGS.stax),
    tokens: tagSet(POWER_TAGS.tokens),
  };
  const slugs = (...groups: Set<string>[]) => [...new Set(groups.flatMap((g) => [...g]))];
  const tutor = (c: RaiseCard) => role(c, "tutors");

  switch (key) {
    case "speed":
      return {
        key,
        label: "Speed",
        slugs: slugs(roleSet("ramp"), roleSet("tutors"), sets.ritual),
        tutor,
        reason: (c) => {
          if (has(c, sets.ritual)) return "Ritual: a burst of mana";
          if (FAST_MANA[c.name]) return "Fast mana: a quicker start";
          if (role(c, "ramp") && c.mana_value <= 2) return "Cheap ramp: a quicker start";
          if (role(c, "tutors") && c.mana_value <= 2) return "Cheap tutor: finds a win piece sooner";
          return null;
        },
      };
    case "consistency":
      return {
        key,
        label: "Consistency",
        slugs: slugs(roleSet("tutors"), roleSet("draw"), sets.selection),
        tutor,
        reason: (c) => {
          if (role(c, "tutors")) return c.mana_value <= 2 ? "Cheap tutor" : "Tutor";
          if (engine(c)) return "Draw engine: draws every turn";
          if (role(c, "draw")) return "Card draw";
          if (has(c, sets.selection)) return "Card selection";
          return null;
        },
      };
    case "interaction":
      return {
        key,
        label: "Interaction",
        slugs: slugs(roleSet("removal"), roleSet("wipes"), sets.stax),
        tutor,
        reason: (c) => {
          if (role(c, "removal")) {
            if (free(c)) return "Free interaction";
            const cheap = c.mana_value <= 2 ? "Cheap " : "";
            return `${cheap}${cheap ? "removal" : "Removal"} or counterspell${c.instant_speed ? " at instant speed" : ""}`;
          }
          if (role(c, "wipes")) return "Board wipe";
          if (has(c, sets.stax)) return "Stax: slows the table";
          return null;
        },
      };
    case "resilience":
      return {
        key,
        label: "Resilience",
        slugs: slugs(roleSet("protection"), roleSet("recursion"), sets.tokens, roleSet("draw")),
        tutor,
        reason: (c) => {
          if (role(c, "protection")) return "Protection";
          if (role(c, "recursion")) return "Recursion";
          if (has(c, sets.tokens)) return "Repeatable tokens to rebuild with";
          if (engine(c)) return "Draw engine to rebuild with";
          return null;
        },
      };
    case "quality":
      return {
        key,
        label: "Card quality",
        slugs: [...new Set(themeSlugs)],
        tutor,
        reason: (c) => {
          if (c.game_changer) return "Game Changer";
          if (c.edhrec_rank !== null && c.edhrec_rank <= POWER.quality.topRank)
            return `Among EDHREC's ${POWER.quality.topRank.toLocaleString("en-US")} most played`;
          return null;
        },
      };
  }
}

/** Fast mana every precon already plays: flagging it would only be noise. */
const COMMON_FAST_MANA = new Set(["Sol Ring"]);

/**
 * Softer warnings: cards that break no bracket rule but play above a low target (fast mana, free spells, cheap
 * tutors), and a Game Changer that uses up one of bracket 3's three or bracket 4's six. The hard rules (Game Changers
 * over the limit, fast-mana Game Changers, combos, extra turns, mass land denial) come from candidateIssues. Bracket 4
 * gets only the Game Changer count; bracket 5 nothing.
 */
export function strongFor(card: RaiseCard, target: BracketNumber, gameChangersInDeck: number, isTutor: boolean): string[] {
  if (target >= 5) return [];
  const out: string[] = [];
  if (target === 4) {
    const limit4 = BRACKET_RULES.gameChangersMax[4];
    if (card.game_changer && gameChangersInDeck < limit4) out.push(`Game Changer (${gameChangersInDeck + 1} of ${limit4})`);
    return out;
  }
  if (FAST_MANA[card.name] && !COMMON_FAST_MANA.has(card.name)) out.push("Fast mana");
  if (FREE_SPELLS.has(card.name)) out.push("Free spell");
  if (isTutor && card.mana_value <= 2) out.push("Cheap tutor");
  const limit = BRACKET_RULES.gameChangersMax[target];
  if (card.game_changer && limit > 0 && gameChangersInDeck < limit) out.push(`Game Changer (${gameChangersInDeck + 1} of ${limit})`);
  return out;
}
