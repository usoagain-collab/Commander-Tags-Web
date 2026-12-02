// Card size (refactor M5b, David, Nov 30, 2026): a slider for Visual grid and Stacks, saved per page and per view
// in profiles.tag_view["cardSize:<page>"].<view>. No value = automatic (the page's own sizes, as before the slider).

export const CARD_SIZE_MIN = 90;
export const CARD_SIZE_MAX = 320;
export const CARD_SIZE_STEP = 10;
export type SizedView = "grid" | "stacks";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export const clampCardSize = (px: number) =>
  Math.min(CARD_SIZE_MAX, Math.max(CARD_SIZE_MIN, Math.round(px / CARD_SIZE_STEP) * CARD_SIZE_STEP));

/** The chosen card width in pixels, or null for automatic. */
export function readCardSize(tagView: Record<string, unknown>, page: string, view: SizedView): number | null {
  const saved = tagView[`cardSize:${page}`];
  const mine = isRecord(saved) ? saved : {};
  const v = mine[view];
  return typeof v === "number" && Number.isFinite(v) ? clampCardSize(v) : null;
}

/** The tag_view patch for one page and view; null goes back to automatic. Other pages and views are kept. */
export function cardSizePatch(tagView: Record<string, unknown>, page: string, view: SizedView, px: number | null) {
  const saved = tagView[`cardSize:${page}`];
  const mine = { ...(isRecord(saved) ? saved : {}) };
  if (px === null) delete mine[view];
  else mine[view] = clampCardSize(px);
  return { [`cardSize:${page}`]: mine };
}

/** Inline styles for a sized grid or stack (null = let the page's classes decide). */
export const gridStyle = (px: number | null) => (px ? { gridTemplateColumns: `repeat(auto-fill, minmax(${px}px, 1fr))` } : undefined);
export const stackStyle = (px: number | null) => (px ? { columnWidth: `${px}px` } : undefined);
