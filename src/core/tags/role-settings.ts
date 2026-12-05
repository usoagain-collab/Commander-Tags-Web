// Role targets and custom roles (Phase 3c). Saved with each deck (decks.role_targets / custom_roles);
// "Save as my defaults" copies them to the user's profile so new decks start from them.
import { BRACKET_RULES, type BracketNumber } from "@/core/brackets/rules";
import type { DeckLine } from "@/core/deck/model";
import { STANDARD_ROLES, type RoleDef } from "./roles";

/** A role made from any oracle tag, e.g. { slug: "sacrifice-outlet", name: "Sac outlets", target: 6 }. */
export type CustomRole = { slug: string; name: string; target: number };

export const MAX_TARGET = 99;
export const customKey = (slug: string) => `c:${slug}`;

/** A hidden role is stored beside the targets as "hide:<key>": 1, so defaults and new decks carry it too. */
const HIDE_PREFIX = "hide:";
/**
 * Roles hidden until the user shows them, which is stored as "hide:<key>": 0. Tutors (David, Nov 8, 2026): a target
 * of 3 put every existing deck under target, so the role is opt-in. Finishers and Graveyard hate (V3, Nov 15, 2026)
 * are opt-in for the same reason.
 */
export const HIDDEN_BY_DEFAULT = ["tutors", "finishers", "gravehate"];
export const hiddenRoleKeys = (targets: Record<string, number>) =>
  new Set([
    ...Object.keys(targets).filter((k) => k.startsWith(HIDE_PREFIX) && targets[k]).map((k) => k.slice(HIDE_PREFIX.length)),
    ...HIDDEN_BY_DEFAULT.filter((k) => targets[HIDE_PREFIX + k] === undefined),
  ]);
export function withRoleHidden(targets: Record<string, number>, key: string, hidden: boolean) {
  const rest = { ...targets };
  delete rest[HIDE_PREFIX + key];
  if (HIDDEN_BY_DEFAULT.includes(key)) return { ...rest, [HIDE_PREFIX + key]: hidden ? 1 : 0 };
  return hidden ? { ...rest, [HIDE_PREFIX + key]: 1 } : rest;
}

/** Saved targets, cleaned up: whole numbers between 0 and 99, unknown junk dropped. */
export function readTargets(saved: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (saved && typeof saved === "object") {
    for (const [k, v] of Object.entries(saved)) {
      const n = Number(v);
      if (Number.isFinite(n)) out[k] = Math.max(0, Math.min(MAX_TARGET, Math.round(n)));
    }
  }
  return out;
}

export function readCustomRoles(saved: unknown): CustomRole[] {
  if (!Array.isArray(saved)) return [];
  const seen = new Set<string>();
  return saved.flatMap((r) => {
    const slug = typeof r?.slug === "string" ? r.slug : "";
    if (!slug || seen.has(slug)) return [];
    seen.add(slug);
    const target = Math.max(0, Math.min(MAX_TARGET, Math.round(Number(r.target) || 0)));
    return [{ slug, name: typeof r.name === "string" && r.name.trim() ? r.name.trim() : slug, target }];
  });
}

/** Roles whose default target comes from the deck's target bracket rather than from defaults (David, Nov 7, 2026). */
export const TUTORS_KEY = "tutors";
const bracketDefault = (key: string, bracket: BracketNumber): number | undefined =>
  key === TUTORS_KEY ? BRACKET_RULES.tutorTargets[bracket] : undefined;

/**
 * Targets without the bracket-based ones, for "Save as my defaults", Reset and new decks: a deck with no Tutors
 * number follows its own bracket.
 */
export function withoutBracketTargets(targets: Record<string, number>): Record<string, number> {
  const rest = { ...targets };
  delete rest[TUTORS_KEY];
  return rest;
}

/**
 * The roles for a deck: the standard ones with this deck's targets, then its custom roles. A role with no saved
 * target uses its bracket default (Tutors), otherwise the app default.
 */
export function buildRoleDefs(targets: Record<string, number>, custom: CustomRole[], bracket: BracketNumber = 3): RoleDef[] {
  return [
    ...STANDARD_ROLES.map((r) => ({ ...r, target: targets[r.key] ?? bracketDefault(r.key, bracket) ?? r.target })),
    ...custom.map((c) => ({ key: customKey(c.slug), name: c.name, target: c.target, slugs: [c.slug], custom: true })),
  ];
}

/** How many cards in the deck fill each role (a card can count toward several). */
export function roleCounts(lines: DeckLine[], rolesOf: (line: DeckLine) => string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const line of lines) for (const k of rolesOf(line)) counts[k] = (counts[k] ?? 0) + line.quantity;
  return counts;
}

export type RoleStatus = "under" | "met" | "over";
export function roleStatus(count: number, target: number): RoleStatus {
  return count < target ? "under" : count === target ? "met" : "over";
}

/** Lands this many over target turn amber: extra lands take spell slots (David, Dec 5, 2026). */
export const LANDS_WARN_OVER = 3;

/**
 * How a role's count reads at a glance: amber when short, green on target, grey with "+N" when over, and amber
 * again for Lands that are LANDS_WARN_OVER or more over (David, Dec 5, 2026: "6 of 6 met" with 5 extra lands read
 * as good).
 */
export type RoleTone = RoleStatus | "warn";
export function roleTone(key: string, count: number, target: number): RoleTone {
  const s = roleStatus(count, target);
  return s === "over" && key === "lands" && count - target >= LANDS_WARN_OVER ? "warn" : s;
}

/** "need 3", "on target", "+2" */
export function statusText(count: number, target: number) {
  const s = roleStatus(count, target);
  return s === "under" ? `need ${target - count}` : s === "met" ? "on target" : `+${count - target}`;
}

/** A readable default name for a role made from a tag: "sacrifice-outlet" -> "Sacrifice outlet". */
export function roleNameFromLabel(label: string) {
  const s = label.replace(/[-_]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
