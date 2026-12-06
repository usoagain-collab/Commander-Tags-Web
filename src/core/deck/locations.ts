// Binders and boxes (v2, migration 0067): where your copies are, and how each binder looks.
// Each location has a kind and a style the owner sets (color, cover card, layout, pocket size, card size, sort,
// texture). The style is one jsonb value read here, so a new style field needs no migration: add it to
// LocationStyle, give it a default in readLocationStyle, and the page can use it.
// Pure helpers; the hook is use-locations.ts and the page is src/app/collection/collection-view.tsx.
import type { OwnedRow } from "./collection";
import type { CollectionGroup, CollectionSort } from "./collection-view";
import { readTradeRule, tradeRows, type TradeRule } from "./trade-rules";

/** Places hold copies; a trade binder (migration 0072) holds none and shows the copies its rule matches. */
export type LocationKind = "binder" | "box" | "deckbox" | "other" | "trade";
export type PlaceKind = Exclude<LocationKind, "trade">;
export const LOCATION_KINDS: Record<LocationKind, { label: string; icon: string }> = {
  binder: { label: "Binder", icon: "📒" },
  box: { label: "Box", icon: "📦" },
  deckbox: { label: "Deck box", icon: "🗃" },
  other: { label: "Other", icon: "📍" },
  trade: { label: "Trade binder", icon: "🤝" },
};
/** The kinds a place can be (what New binder or box and Customize offer). */
export const PLACE_KINDS: PlaceKind[] = ["binder", "box", "deckbox", "other"];
export const isTradeBinder = (l: Pick<CollectionLocation, "kind">) => l.kind === "trade";

/** Binder pages show pockets like a real binder; the rest are the collection's usual views. */
export type LocationLayout = "pages" | "grid" | "stacks" | "text";
export const LAYOUT_LABELS: Record<LocationLayout, string> = { pages: "Binder pages", grid: "Visual grid", stacks: "Stacks", text: "Text" };
/** Pockets per page: columns × rows. */
export const POCKETS = { "2x2": [2, 2], "3x3": [3, 3], "4x3": [4, 3] } as const;
export type PocketSize = keyof typeof POCKETS;
export type CardSize = "small" | "medium" | "large";
export const CARD_SIZE_LABELS: Record<CardSize, string> = { small: "Small", medium: "Medium", large: "Large" };
export type Texture = "leather" | "canvas" | "plain";
export const TEXTURE_LABELS: Record<Texture, string> = { leather: "Leather", canvas: "Canvas", plain: "Plain" };

/** Binder colors: hand-picked so text on them reads in both looks. */
export const LOCATION_COLORS = ["#b8892f", "#8c2f39", "#2f5d8c", "#2f7a56", "#5b3f8c", "#3b3b3b", "#a4552a", "#2f7f86"] as const;

export type LocationCover = { oracle_id: string; printing_id: string | null; image_v?: string | null; artist?: string | null };

export type LocationStyle = {
  color: string;
  cover: LocationCover | null;
  layout: LocationLayout;
  pockets: PocketSize;
  size: CardSize;
  sort: CollectionSort;
  group: CollectionGroup;
  texture: Texture;
  /** Short line under the name (what's in it, where it sits on the shelf). */
  note: string;
};

export type CollectionLocation = {
  id: string;
  name: string;
  kind: LocationKind;
  style: LocationStyle;
  sort: number;
  /** A trade binder's rule; null for places. */
  rule: TradeRule | null;
};

const HEX = /^#[0-9a-f]{6}$/i;
const UUID = /^[0-9a-f-]{36}$/i;
export const NOTE_MAX = 80;
export const NAME_MAX = 40;

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback);

export function defaultStyle(kind: LocationKind = "binder", index = 0): LocationStyle {
  return {
    color: LOCATION_COLORS[index % LOCATION_COLORS.length],
    cover: null,
    layout: kind === "binder" || kind === "trade" ? "pages" : "grid",
    pockets: "3x3",
    size: "medium",
    sort: kind === "binder" ? "set" : kind === "trade" ? "price" : "name",
    group: "none",
    texture: kind === "binder" || kind === "trade" ? "leather" : "plain",
    note: "",
  };
}

/** A stored style with anything unknown or broken replaced by the default for that kind. */
export function readLocationStyle(raw: unknown, kind: LocationKind = "binder"): LocationStyle {
  const d = defaultStyle(kind);
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const c = r.cover as Record<string, unknown> | null | undefined;
  const cover: LocationCover | null =
    c && typeof c === "object" && typeof c.oracle_id === "string" && UUID.test(c.oracle_id)
      ? {
          oracle_id: c.oracle_id,
          printing_id: typeof c.printing_id === "string" && UUID.test(c.printing_id) ? c.printing_id : null,
          image_v: typeof c.image_v === "string" ? c.image_v : null,
          artist: typeof c.artist === "string" ? c.artist : null,
        }
      : null;
  return {
    color: typeof r.color === "string" && HEX.test(r.color) ? r.color : d.color,
    cover,
    layout: pick(r.layout, Object.keys(LAYOUT_LABELS) as LocationLayout[], d.layout),
    pockets: pick(r.pockets, Object.keys(POCKETS) as PocketSize[], d.pockets),
    size: pick(r.size, Object.keys(CARD_SIZE_LABELS) as CardSize[], d.size),
    sort: pick(r.sort, ["name", "price", "set", "added"] as CollectionSort[], d.sort),
    group: pick(r.group, ["none", "set", "type", "color"] as CollectionGroup[], d.group),
    texture: pick(r.texture, Object.keys(TEXTURE_LABELS) as Texture[], d.texture),
    note: typeof r.note === "string" ? r.note.slice(0, NOTE_MAX) : "",
  };
}

export function readLocations(rows: unknown): CollectionLocation[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .flatMap((x) => {
      const r = x as Record<string, unknown>;
      if (typeof r.id !== "string" || typeof r.name !== "string") return [];
      const kind = pick(r.kind, Object.keys(LOCATION_KINDS) as LocationKind[], "other");
      return [{ id: r.id, name: r.name, kind, style: readLocationStyle(r.style, kind), sort: typeof r.sort === "number" ? r.sort : 0, rule: kind === "trade" ? readTradeRule(r.rule) : null }];
    })
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
}

/** Null when the name is fine, else why not. Names are unique per person, ignoring case. */
export function locationNameProblem(name: string, others: Pick<CollectionLocation, "id" | "name">[], selfId?: string): string | null {
  const n = name.trim();
  if (!n) return "Give it a name.";
  if (n.length > NAME_MAX) return `Keep the name to ${NAME_MAX} characters.`;
  if (["unsorted", "all", "for trade"].includes(n.toLowerCase())) return `“${n}” is taken by the collection itself.`;
  if (others.some((o) => o.id !== selfId && o.name.trim().toLowerCase() === n.toLowerCase())) return "You already have one with that name.";
  return null;
}

/** "all" = every row, "unsorted" = rows in no location, "trade" = every copy for trade, else one location id. */
export type LocationView = "all" | "unsorted" | string;

export const rowsIn = (rows: OwnedRow[], view: LocationView) =>
  view === "all" ? rows : view === "unsorted" ? rows.filter((r) => !r.location_id) : view === "trade" ? tradeRows(rows) : rows.filter((r) => r.location_id === view);

/** Copies per location id ("" = Unsorted). */
export function copiesByLocation(rows: OwnedRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.location_id ?? "", (out.get(r.location_id ?? "") ?? 0) + r.quantity);
  return out;
}

/** The location a new copy goes into while this view is open: the location itself, else Unsorted. */
export const locationForAdds = (view: LocationView, trade: Pick<CollectionLocation, "id">[] = []): string | null =>
  view === "all" || view === "unsorted" || view === "trade" || trade.some((t) => t.id === view) ? null : view;

/**
 * Moving `count` copies of one row to another location: the source row shrinks (0 deletes it) and the row already
 * at the destination grows. Returns the two quantity changes for useCollection.setMany.
 */
export function planMove(rows: OwnedRow[], from: OwnedRow, to: string | null, count = from.quantity) {
  return planMoveCounts(rows, [{ from, n: count }], to);
}

/** Rows to take copies from when removing `n` copies of a printing without naming a location: Unsorted first. */
export function removalOrder(rows: OwnedRow[]): OwnedRow[] {
  return [...rows].sort((a, b) => Number(!!a.location_id) - Number(!!b.location_id) || a.quantity - b.quantity);
}

/** Splits items into binder pages of cols × rows pockets. */
export function binderPages<T>(items: T[], pockets: PocketSize): T[][] {
  const [c, r] = POCKETS[pockets];
  const per = c * r;
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += per) pages.push(items.slice(i, i + per));
  return pages.length ? pages : [[]];
}

/**
 * Changes that add (delta > 0) or take away (delta < 0) copies of one printing and finish. Adds go to `location`;
 * removals come from that location when given, else Unsorted first, then the smallest piles.
 */
export function deltaChanges(rows: OwnedRow[], target: Omit<OwnedRow, "quantity">, delta: number, location: string | null | undefined) {
  const same = rows.filter((r) => r.oracle_id === target.oracle_id && r.printing_id === target.printing_id && r.finish === target.finish);
  if (delta > 0) {
    const to = location ?? null;
    const there = same.find((r) => (r.location_id ?? null) === to);
    return [{ target: { ...target, location_id: to }, quantity: Math.min(9999, (there?.quantity ?? 0) + delta) }];
  }
  let left = -delta;
  const out: { target: OwnedRow; quantity: number }[] = [];
  const from = location !== undefined ? same.filter((r) => (r.location_id ?? null) === location) : removalOrder(same);
  for (const r of from) {
    if (left <= 0) break;
    const take = Math.min(left, r.quantity);
    out.push({ target: r, quantity: r.quantity - take });
    left -= take;
  }
  return out;
}

const placeKey = (r: Pick<OwnedRow, "oracle_id" | "printing_id" | "finish">, at: string | null) => `${r.oracle_id}|${r.printing_id ?? ""}|${r.finish}|${at ?? ""}`;

/**
 * Moving copies to one location (or Unsorted, null) in one save: each move takes `n` copies from its row, and copies
 * landing on the same printing add up (several binders into one, or a row already at the destination). One change
 * per row, so the save never touches a row twice. Moves from the destination itself are skipped.
 * For-trade marks (migration 0072) travel too: copies not for trade leave first, so a partial move keeps the marks
 * where they were as far as it can, and any marked copies that do move stay marked at the destination.
 */
export function planMoveCounts(rows: OwnedRow[], moves: { from: OwnedRow; n: number }[], to: string | null) {
  type Out = { target: OwnedRow; quantity: number; forTrade: number };
  const out = new Map<string, Out>();
  const stored = (key: string) => rows.find((r) => placeKey(r, r.location_id ?? null) === key);
  for (const { from, n: asked } of moves) {
    if ((from.location_id ?? null) === to) continue;
    const fromKey = placeKey(from, from.location_id ?? null);
    const src: Out = out.get(fromKey) ?? (() => {
      const row = stored(fromKey) ?? from;
      return { target: from, quantity: row.quantity, forTrade: Math.min(row.quantity, row.for_trade ?? 0) };
    })();
    const n = Math.max(0, Math.min(src.quantity, Math.round(asked)));
    if (n === 0) continue;
    const left = src.quantity - n;
    const keptTrade = Math.min(src.forTrade, left);
    out.set(fromKey, { ...src, quantity: left, forTrade: keptTrade });
    const destKey = placeKey(from, to);
    const there: Out = out.get(destKey) ?? (() => {
      const row = stored(destKey);
      return { target: { ...from, location_id: to }, quantity: row?.quantity ?? 0, forTrade: row?.for_trade ?? 0 };
    })();
    const quantity = Math.min(9999, there.quantity + n);
    out.set(destKey, { ...there, quantity, forTrade: Math.min(quantity, there.forTrade + src.forTrade - keptTrade) });
  }
  return [...out.values()];
}

/** Every copy in `sources` moves (duplicates of one row count once). */
export function planMoveAll(rows: OwnedRow[], sources: OwnedRow[], to: string | null) {
  const seen = new Set<string>();
  const moves = sources.filter((r) => {
    const k = placeKey(r, r.location_id ?? null);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return planMoveCounts(rows, moves.map((from) => ({ from, n: from.quantity })), to);
}

/** Copies of one card (its rows) that can move to `to`: every row not already there. */
export const movableCopies = (rows: OwnedRow[], to: string | null) => rows.filter((r) => (r.location_id ?? null) !== to).reduce((n, r) => n + r.quantity, 0);

/**
 * Taking `count` copies of one card for a move to `to`: from rows not already there, Unsorted first, then the
 * biggest piles, so a partial move empties as few binders as it can.
 */
export function takeCopies(rows: OwnedRow[], to: string | null, count: number) {
  let left = Math.max(0, Math.round(count));
  const out: { from: OwnedRow; n: number }[] = [];
  const order = rows.filter((r) => (r.location_id ?? null) !== to).sort((a, b) => Number(!!a.location_id) - Number(!!b.location_id) || b.quantity - a.quantity);
  for (const r of order) {
    if (left <= 0) break;
    const n = Math.min(left, r.quantity);
    out.push({ from: r, n });
    left -= n;
  }
  return out;
}

/** "Blue binder", or "Unsorted" for null. */
export const locationName = (list: CollectionLocation[], id: string | null) => (id ? (list.find((l) => l.id === id)?.name ?? "that binder") : "Unsorted");
