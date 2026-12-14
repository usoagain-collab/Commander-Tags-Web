"use client";

// The header's bracket badge and the short words on a card's bracket warning. Kept apart from the Bracket panel,
// so the deck page shows the badge without loading the whole panel (refactor M5a).
import { estimateLabel, overTarget, type BracketEstimate, type Finding } from "@/core/brackets/evaluate";
import type { BracketNumber } from "@/core/brackets/rules";
import { TriangleAlert } from "@/components/icons/triangle-alert";

/** Below this many cards, "on target" says more than the cards can prove (stress test, Nov 2026). */
export const BRACKET_VERDICT_MIN = 60;

/** "Bracket 3 · cards 4+": target and estimate; amber when the cards go above the target. */
export function BracketBadge({
  target,
  estimate,
  size,
  active,
  onClick,
}: {
  target: BracketNumber;
  estimate: BracketEstimate | null;
  /** Cards in the deck (commander + mainboard). */
  size: number;
  active: boolean;
  onClick: () => void;
}) {
  const over = estimate ? estimate.floor > target : false;
  // Going over the target is news at any size; being on it only means something once most of the deck is in.
  const verdict = !estimate ? "" : over ? `cards fit ${estimateLabel(estimate.floor)}` : size < BRACKET_VERDICT_MIN ? "too early to tell" : "on target";
  const reasons = estimate ? overTarget(estimate, target).map((f) => f.label) : [];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={over ? `Above your target:\n${reasons.join("\n")}\nClick for details.` : "Target bracket, and the bracket this deck's cards fit. Click for details."}
      className={`min-h-9 rounded-lg border bg-background/65 px-3 text-sm backdrop-blur ${
        active
          ? "border-accent bg-accent text-accent-ink"
          : over
            ? "border-amber-500 bg-amber-400/15 text-amber-800 dark:text-amber-300"
            : "border-foreground/20"
      }`}
    >
      Bracket {target}
      {/* Phones keep "on target" in the button's name only, so the numbers fit one row (Dec 5, 2026 review). */}
      <span className={`opacity-80 ${over ? "" : "sr-only sm:not-sr-only"}`}>{verdict && ` · ${verdict}`}</span>
      {over && <TriangleAlert size={13} aria-label="above target" className="ml-1 inline-block align-[-2px]" />}
    </button>
  );
}

/** Short words for a card's badge, e.g. "Game Changer" or "Combo with Thassa's Oracle". */
export function cardFlag(f: Finding, oracleId: string, nameOf: (id: string) => string) {
  if (f.kind === "game-changers") return "Game Changer";
  if (f.kind === "fast-mana") return "Fast-mana Game Changer";
  if (f.kind === "mass-land-denial") return "Mass land denial";
  if (f.kind === "extra-turns") return "Extra turn";
  const other = f.cards.find((c) => c !== oracleId);
  return `Combo with ${other ? nameOf(other) : "another card"}`;
}
