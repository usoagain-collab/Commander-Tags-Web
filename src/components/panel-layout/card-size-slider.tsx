"use client";

// Card size (David, Nov 30, 2026): a slider for Visual grid and Stacks. Moving it changes the cards at once; the
// value saves when you let go. Auto goes back to the page's own sizes.
import { useEffect, useState } from "react";
import { CARD_SIZE_MAX, CARD_SIZE_MIN, CARD_SIZE_STEP } from "@/core/layout/card-size";

export function CardSizeSlider({
  value,
  auto,
  onLive,
  onChange,
  className = "",
}: {
  /** The chosen width, or null for automatic. */
  value: number | null;
  /** What automatic looks like, so the slider starts there. */
  auto: number;
  /** While dragging (no save). */
  onLive?: (px: number) => void;
  onChange: (px: number | null) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  useEffect(() => setDraft(null), [value]);
  const shown = draft ?? value ?? auto;
  const commit = () => {
    if (draft !== null && draft !== value) onChange(draft);
  };
  return (
    <label className={`flex items-center gap-1.5 text-sm ${className}`} title="Card size">
      <span className="sr-only lg:not-sr-only lg:opacity-75">Size</span>
      <input
        type="range"
        aria-label="Card size"
        min={CARD_SIZE_MIN}
        max={CARD_SIZE_MAX}
        step={CARD_SIZE_STEP}
        value={shown}
        onChange={(e) => {
          const px = Number(e.target.value);
          setDraft(px);
          onLive?.(px);
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="h-10 w-20 accent-accent sm:w-24 xl:w-28"
      />
      {value !== null && (
        <button type="button" onClick={() => onChange(null)} className="min-h-9 px-1 text-xs underline opacity-75 hover:opacity-100" title="Back to the automatic size">
          Auto
        </button>
      )}
    </label>
  );
}
