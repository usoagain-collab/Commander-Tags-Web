"use client";

// Split from result-card.tsx (refactor M5a) so quick add can show it without loading the result tiles.
import type { CardSummary } from "@/core/deck/model";
import { statusLabel } from "@/core/deck/model";

/** "Banned" or "Preview" on a card that isn't Commander-legal (yet). */
export function StatusBadge({ card, className = "" }: { card: CardSummary; className?: string }) {
  const label = statusLabel(card);
  if (!label) return null;
  return (
    <span
      title={label === "Banned" ? "Banned in Commander" : "Not released yet: legal in Commander from its release day"}
      className={`rounded px-1.5 py-0.5 text-xs font-semibold ${label === "Banned" ? "bg-red-700 text-white" : "bg-sky-600 text-white"} ${className}`}
    >
      {label}
    </span>
  );
}
