"use client";

// Where the deck page's panels sit (refactor M5b): Roles, Top tags and My tags on the left, the docked card preview
// on the right, by default. Saved per account in tag_view["layout:deck"]. The card preview is special: it shows only
// while Preview is Docked, so hiding it switches the preview back to floating, and placing it docks it again.
import { useMemo } from "react";
import { defaultLayout, isDefaultLayout, layoutPatch, readLayout, savedLayoutOf, type LayoutDefaults, type PanelLayout } from "@/core/layout/panels";
import { cardSizePatch, readCardSize } from "@/core/layout/card-size";
import { railWidthOf, RAIL_DEFAULT, type PreviewMode } from "@/lib/tags/layout-prefs";

export const DECK_PANELS = ["roles", "tags", "mine", "preview"] as const;
export type DeckPanelId = (typeof DECK_PANELS)[number];

const deckDefaults = (left: number): LayoutDefaults => ({
  place: { roles: "left", tags: "left", mine: "left", preview: "right" },
  order: [...DECK_PANELS],
  widths: { left, right: 240 },
});
/** Reset layout goes back to these (the left column's standard width, not an old saved one). */
export const DECK_DEFAULTS = deckDefaults(RAIL_DEFAULT);

export function useDeckLayout(prefs: Record<string, unknown>, updatePrefs: (patch: Record<string, unknown>) => void, previewMode: PreviewMode) {
  // Before M5b only the left column's width was saved (railWidth); it stays the starting width.
  const saved = useMemo(() => readLayout(savedLayoutOf(prefs, "deck"), deckDefaults(railWidthOf(prefs))), [prefs]);
  const docked = previewMode === "docked";
  // The saved layout never keeps the preview hidden: its place is where it goes when docked.
  const lastPreviewPlace = saved.place.preview === "hidden" ? "right" : saved.place.preview;
  const layout: PanelLayout = useMemo(
    () => ({ ...saved, place: { ...saved.place, preview: docked ? lastPreviewPlace : "hidden" } }),
    [saved, docked, lastPreviewPlace],
  );
  const setLayout = (next: PanelLayout) => {
    const shown = next.place.preview !== "hidden";
    const toSave = shown ? next : { ...next, place: { ...next.place, preview: lastPreviewPlace } };
    updatePrefs({ ...layoutPatch("deck", toSave), ...(shown !== docked ? { previewMode: shown ? "docked" : "float" } : {}) });
  };
  const resetLayout = () => updatePrefs(layoutPatch("deck", defaultLayout(DECK_DEFAULTS)));
  const layoutIsDefault = isDefaultLayout({ ...saved, place: { ...saved.place, preview: lastPreviewPlace } }, DECK_DEFAULTS);
  // Card size for Visual grid and Stacks, saved per view.
  const cardSize = (view: "grid" | "stacks") => readCardSize(prefs, "deck", view);
  const setCardSize = (view: "grid" | "stacks", px: number | null) => updatePrefs(cardSizePatch(prefs, "deck", view, px));
  return { layout, setLayout, resetLayout, layoutIsDefault, cardSize, setCardSize };
}
