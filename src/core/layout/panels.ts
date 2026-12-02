// Movable panels (refactor M5b): where each panel of a page sits (left, right, top, bottom or hidden), in which
// order, which are folded shut, and how wide the side columns are. Pure data, saved per page in
// profiles.tag_view["layout:<page>"] (a key of its own per page, so two open pages never overwrite each other's
// layout); the shared shell in src/components/panel-layout draws it.

export type Place = "left" | "right" | "top" | "bottom" | "hidden";
export const PLACES: readonly Exclude<Place, "hidden">[] = ["left", "right", "top", "bottom"];
export const PLACE_LABELS: Record<Place, string> = { left: "Left", right: "Right", top: "Top", bottom: "Bottom", hidden: "Hidden" };

export type Side = "left" | "right";

export type PanelLayout = {
  /** Where each panel sits. */
  place: Record<string, Place>;
  /** Every panel, in order: the order inside a place on wide screens, and the whole column on phones. */
  order: string[];
  /** Panels folded shut (top and bottom strips, and phones). */
  collapsed: string[];
  /** The side columns' dragged widths, in pixels. */
  widths: Record<Side, number>;
};

export type LayoutDefaults = {
  place: Record<string, Place>;
  order: string[];
  widths: Record<Side, number>;
};

export const SIDE_MIN = 130;
export const SIDE_MAX = 1000;
export const clampSide = (px: number) => Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, px)));

const isPlace = (v: unknown): v is Place => v === "left" || v === "right" || v === "top" || v === "bottom" || v === "hidden";
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The saved layout for one page, cleaned: unknown panels dropped, new panels added where the defaults put them. */
export function readLayout(saved: unknown, defaults: LayoutDefaults): PanelLayout {
  const ids = defaults.order;
  const known = new Set(ids);
  const s = isRecord(saved) ? saved : {};
  const savedPlace = isRecord(s.place) ? s.place : {};
  const place: Record<string, Place> = {};
  for (const id of ids) {
    const p = savedPlace[id];
    place[id] = isPlace(p) ? p : (defaults.place[id] ?? "left");
  }
  const savedOrder = Array.isArray(s.order) ? s.order.filter((x): x is string => typeof x === "string" && known.has(x)) : [];
  const order = [...new Set(savedOrder)];
  // A panel new since the layout was saved goes after the panel before it in the defaults.
  for (const id of ids) {
    if (order.includes(id)) continue;
    const i = ids.indexOf(id);
    const before = ids.slice(0, i).reverse().find((x) => order.includes(x));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  }
  const collapsed = Array.isArray(s.collapsed) ? [...new Set(s.collapsed.filter((x): x is string => typeof x === "string" && known.has(x)))] : [];
  const w = isRecord(s.widths) ? s.widths : {};
  const width = (side: Side) => (typeof w[side] === "number" && Number.isFinite(w[side]) ? clampSide(w[side] as number) : clampSide(defaults.widths[side]));
  return { place, order, collapsed, widths: { left: width("left"), right: width("right") } };
}

/** The panels in one place, in order, leaving out the ones this page can't show right now. */
export function panelsIn(layout: PanelLayout, place: Place, available?: ReadonlySet<string>) {
  return layout.order.filter((id) => layout.place[id] === place && (!available || available.has(id)));
}

/** Every panel that isn't hidden, in order: the phone column. */
export function shownPanels(layout: PanelLayout, available?: ReadonlySet<string>) {
  return layout.order.filter((id) => layout.place[id] !== "hidden" && (!available || available.has(id)));
}

/** Puts a panel in a place, at the end of the panels already there. */
export function movePanel(layout: PanelLayout, id: string, to: Place): PanelLayout {
  if (!(id in layout.place)) return layout;
  if (layout.place[id] === to) return layout;
  const rest = layout.order.filter((x) => x !== id);
  const last = [...rest].reverse().find((x) => layout.place[x] === to);
  const at = last ? rest.indexOf(last) + 1 : rest.length;
  rest.splice(at, 0, id);
  return { ...layout, place: { ...layout.place, [id]: to }, order: rest };
}

/**
 * Moves a panel one step up (-1) or down (1). `scope: "place"` swaps it with its neighbour in the same place (wide
 * screens); `"shown"` with its neighbour among every shown panel (phones, one column).
 */
export function stepPanel(layout: PanelLayout, id: string, dir: -1 | 1, scope: "place" | "shown", available?: ReadonlySet<string>): PanelLayout {
  const list = scope === "place" ? panelsIn(layout, layout.place[id], available) : shownPanels(layout, available);
  const i = list.indexOf(id);
  const other = list[i + dir];
  if (i < 0 || !other) return layout;
  const order = [...layout.order];
  const a = order.indexOf(id);
  const b = order.indexOf(other);
  [order[a], order[b]] = [order[b], order[a]];
  return { ...layout, order };
}

/** Can the panel step that way? */
export function canStep(layout: PanelLayout, id: string, dir: -1 | 1, scope: "place" | "shown", available?: ReadonlySet<string>) {
  const list = scope === "place" ? panelsIn(layout, layout.place[id], available) : shownPanels(layout, available);
  const i = list.indexOf(id);
  return i >= 0 && !!list[i + dir];
}

export function toggleCollapsed(layout: PanelLayout, id: string): PanelLayout {
  const has = layout.collapsed.includes(id);
  return { ...layout, collapsed: has ? layout.collapsed.filter((x) => x !== id) : [...layout.collapsed, id] };
}

export function setSideWidth(layout: PanelLayout, side: Side, px: number): PanelLayout {
  return { ...layout, widths: { ...layout.widths, [side]: clampSide(px) } };
}

/** The defaults as a layout (Reset layout). */
export function defaultLayout(defaults: LayoutDefaults): PanelLayout {
  return readLayout(null, defaults);
}

/** True when nothing differs from the defaults (Reset layout is then greyed out). */
export function isDefaultLayout(layout: PanelLayout, defaults: LayoutDefaults) {
  const d = defaultLayout(defaults);
  return (
    layout.order.join() === d.order.join() &&
    layout.order.every((id) => layout.place[id] === d.place[id]) &&
    layout.collapsed.length === 0 &&
    layout.widths.left === d.widths.left &&
    layout.widths.right === d.widths.right
  );
}

/** Reads one page's saved layout out of tag_view. */
export const savedLayoutOf = (tagView: Record<string, unknown>, page: string) => tagView[`layout:${page}`];

/** The tag_view patch that saves one page's layout. */
export const layoutPatch = (page: string, layout: PanelLayout) => ({ [`layout:${page}`]: layout });

/** compact: the barest version (numbers only). slim: a short list. full: the whole panel, in more columns as it widens. */
export type PanelStage = "compact" | "slim" | "full";
export const stageOf = (px: number): PanelStage => (px < 150 ? "compact" : px < 250 ? "slim" : "full");
/** Edit › on a slim panel widens its column to this, so the whole panel shows. */
export const SIDE_EXPANDED = 280;
/** ‹ Collapse shrinks a column back to this. */
export const SIDE_COLLAPSED = 160;
