import { describe, expect, it } from "vitest";
import {
  canStep,
  defaultLayout,
  isDefaultLayout,
  layoutPatch,
  movePanel,
  panelsIn,
  readLayout,
  savedLayoutOf,
  setSideWidth,
  shownPanels,
  stepPanel,
  toggleCollapsed,
  type LayoutDefaults,
} from "./panels";
import { cardSizePatch, clampCardSize, gridStyle, readCardSize, stackStyle } from "./card-size";

const DEFAULTS: LayoutDefaults = {
  place: { roles: "left", tags: "left", mine: "left", preview: "right" },
  order: ["roles", "tags", "mine", "preview"],
  widths: { left: 232, right: 240 },
};

describe("readLayout", () => {
  it("gives the defaults for nothing saved or junk", () => {
    for (const saved of [undefined, null, 4, "x", [], { place: "no", order: 3, widths: [] }]) {
      const l = readLayout(saved, DEFAULTS);
      expect(l.order).toEqual(DEFAULTS.order);
      expect(l.place).toEqual(DEFAULTS.place);
      expect(l.widths).toEqual({ left: 232, right: 240 });
      expect(l.collapsed).toEqual([]);
    }
  });
  it("keeps saved places, order and widths, and drops unknown panels and bad values", () => {
    const l = readLayout(
      { place: { roles: "top", tags: "nowhere", gone: "left" }, order: ["preview", "gone", "roles", "roles", 7], collapsed: ["roles", "gone"], widths: { left: 5000, right: 50 } },
      DEFAULTS,
    );
    expect(l.place).toEqual({ roles: "top", tags: "left", mine: "left", preview: "right" });
    expect(l.collapsed).toEqual(["roles"]);
    expect(l.widths).toEqual({ left: 1000, right: 130 });
    // tags and mine were missing: each goes after the panel before it in the defaults.
    expect(l.order).toEqual(["preview", "roles", "tags", "mine"]);
  });
  it("puts a new panel first when nothing before it was saved", () => {
    expect(readLayout({ order: ["mine"] }, DEFAULTS).order).toEqual(["roles", "tags", "mine", "preview"]);
  });
});

describe("moving panels", () => {
  const base = defaultLayout(DEFAULTS);
  it("moves a panel to the end of another place", () => {
    const l = movePanel(base, "roles", "right");
    expect(l.place.roles).toBe("right");
    expect(panelsIn(l, "right")).toEqual(["preview", "roles"]);
    expect(panelsIn(l, "left")).toEqual(["tags", "mine"]);
    expect(movePanel(l, "roles", "right")).toBe(l);
    expect(movePanel(l, "nope", "top")).toBe(l);
  });
  it("hides panels and leaves them out of the phone column", () => {
    const l = movePanel(base, "tags", "hidden");
    expect(shownPanels(l)).toEqual(["roles", "mine", "preview"]);
    expect(shownPanels(l, new Set(["roles", "tags"]))).toEqual(["roles"]);
  });
  it("steps within a place or among every shown panel", () => {
    const l = stepPanel(base, "mine", -1, "place");
    expect(panelsIn(l, "left")).toEqual(["roles", "mine", "tags"]);
    expect(canStep(base, "roles", -1, "place")).toBe(false);
    expect(canStep(base, "mine", 1, "place")).toBe(false);
    expect(canStep(base, "mine", 1, "shown")).toBe(true);
    expect(stepPanel(base, "roles", -1, "place")).toBe(base);
    const phone = stepPanel(base, "preview", -1, "shown", new Set(["roles", "preview"]));
    expect(phone.order).toEqual(["preview", "tags", "mine", "roles"]);
  });
  it("folds, sizes and resets", () => {
    const l = setSideWidth(toggleCollapsed(base, "tags"), "right", 300);
    expect(l.collapsed).toEqual(["tags"]);
    expect(l.widths.right).toBe(300);
    expect(toggleCollapsed(l, "tags").collapsed).toEqual([]);
    expect(isDefaultLayout(base, DEFAULTS)).toBe(true);
    expect(isDefaultLayout(l, DEFAULTS)).toBe(false);
    expect(isDefaultLayout(movePanel(base, "roles", "top"), DEFAULTS)).toBe(false);
  });
  it("saves each page under its own key", () => {
    const patch = layoutPatch("deck", base);
    expect(Object.keys(patch)).toEqual(["layout:deck"]);
    expect(savedLayoutOf({ view: "grid", ...patch }, "deck")).toBe(base);
    expect(savedLayoutOf(patch, "collection")).toBeUndefined();
  });
});

describe("card size", () => {
  it("reads per page and view, automatic by default", () => {
    const tv = { "cardSize:deck": { grid: 203, stacks: "big" }, "cardSize:collection": { stacks: 9999 } };
    expect(readCardSize(tv, "deck", "grid")).toBe(200);
    expect(readCardSize(tv, "deck", "stacks")).toBeNull();
    expect(readCardSize(tv, "collection", "stacks")).toBe(320);
    expect(readCardSize({}, "deck", "grid")).toBeNull();
    expect(clampCardSize(1)).toBe(90);
  });
  it("patches one value and keeps the rest", () => {
    const tv = { "cardSize:deck": { grid: 200 }, "cardSize:collection": { grid: 150 } };
    expect(cardSizePatch(tv, "deck", "stacks", 181)).toEqual({ "cardSize:deck": { grid: 200, stacks: 180 } });
    expect(cardSizePatch(tv, "deck", "grid", null)).toEqual({ "cardSize:deck": {} });
  });
  it("makes styles only for a chosen size", () => {
    expect(gridStyle(null)).toBeUndefined();
    expect(gridStyle(160)).toEqual({ gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))" });
    expect(stackStyle(200)).toEqual({ columnWidth: "200px" });
  });
});
