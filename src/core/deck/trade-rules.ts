// Trade binders with rules (Dec 6, 2026; migration 0072). You mark copies "for trade" (collection_cards.for_trade)
// and every trade binder whose rule a copy matches shows it: by color identity, price, set, rarity, type, mana
// value, finish or name. A trade binder holds no copies; it is a saved filter, so one card can be in several.
// A rule can also look at your whole collection (a smart binder), or catch every for-trade card no other trade
// binder takes. Pure logic; stored in collection_locations.rule and read by readTradeRule.
import { rowUnitPrice, type OwnedRow } from "./collection";
import type { CardSummary } from "./model";
import type { PriceSource } from "./store-prices";

export const COLORS = ["W", "U", "B", "R", "G"] as const;
export type Color = (typeof COLORS)[number];
export const COLOR_NAMES: Record<Color, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" };

/**
 * exactly: identity is those colors (none picked = colorless). within: fits a deck of those colors (colorless
 * too). including: has every picked color. multicolor: two or more colors. colorless: no colors.
 */
export type ColorMode = "any" | "exactly" | "within" | "including" | "multicolor" | "colorless";
export const COLOR_MODE_LABELS: Record<ColorMode, string> = {
  any: "Any",
  exactly: "Exactly",
  within: "Fits in",
  including: "Including",
  multicolor: "Multicolor",
  colorless: "Colorless",
};

export const RARITIES = ["common", "uncommon", "rare", "mythic", "special", "bonus"] as const;
export type Rarity = (typeof RARITIES)[number];
export const RARITY_LABELS: Record<Rarity, string> = { common: "Common", uncommon: "Uncommon", rare: "Rare", mythic: "Mythic", special: "Special", bonus: "Bonus" };

export const CARD_TYPES = ["Creature", "Instant", "Sorcery", "Artifact", "Enchantment", "Planeswalker", "Land", "Battle", "Legendary"] as const;
export type CardType = (typeof CARD_TYPES)[number];

export type FinishRule = "any" | "foil" | "nonfoil";
export const FINISH_RULE_LABELS: Record<FinishRule, string> = { any: "Any", foil: "Foil or etched", nonfoil: "Not foil" };

/** Where the binder looks: copies marked for trade, or every copy you own. */
export type RuleSource = "trade" | "all";
export const SOURCE_LABELS: Record<RuleSource, string> = { trade: "Cards for trade", all: "My whole collection" };

export type TradeRule = {
  source: RuleSource;
  /** Catch-all: for-trade copies that no other trade binder takes. The filters below are ignored. */
  rest: boolean;
  colorMode: ColorMode;
  colors: Color[];
  /** Price of one copy at your chosen store, in dollars; null = no limit. */
  priceMin: number | null;
  priceMax: number | null;
  /** Set codes, lower case; empty = any set. Copies with an unknown printing never match a set list. */
  sets: string[];
  rarities: Rarity[];
  /** A copy matches when its type line has any of these. */
  types: CardType[];
  mvMin: number | null;
  mvMax: number | null;
  finish: FinishRule;
  /** Part of the name. */
  name: string;
  /** Game Changers only (Commander brackets). */
  gameChanger: boolean;
};

export const emptyRule = (): TradeRule => ({
  source: "trade",
  rest: false,
  colorMode: "any",
  colors: [],
  priceMin: null,
  priceMax: null,
  sets: [],
  rarities: [],
  types: [],
  mvMin: null,
  mvMax: null,
  finish: "any",
  name: "",
  gameChanger: false,
});

const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(max, Math.round(v * 100) / 100) : null);
const list = <T extends string>(v: unknown, allowed: readonly T[]) => (Array.isArray(v) ? [...new Set(v.filter((x): x is T => (allowed as readonly string[]).includes(x as string)))] : []);
const pick = <T extends string>(v: unknown, labels: Record<T, string>, fallback: T): T => (typeof v === "string" && v in labels ? (v as T) : fallback);

/** A stored rule with anything unknown or broken dropped. */
export function readTradeRule(raw: unknown): TradeRule {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = emptyRule();
  return {
    source: pick(r.source, SOURCE_LABELS, d.source),
    rest: r.rest === true,
    colorMode: pick(r.colorMode, COLOR_MODE_LABELS, d.colorMode),
    colors: list(r.colors, COLORS),
    priceMin: num(r.priceMin, 100000),
    priceMax: num(r.priceMax, 100000),
    sets: Array.isArray(r.sets) ? [...new Set(r.sets.filter((s): s is string => typeof s === "string" && /^[a-z0-9]{2,6}$/i.test(s)).map((s) => s.toLowerCase()))].slice(0, 50) : [],
    rarities: list(r.rarities, RARITIES),
    types: list(r.types, CARD_TYPES),
    mvMin: num(r.mvMin, 20),
    mvMax: num(r.mvMax, 20),
    finish: pick(r.finish, FINISH_RULE_LABELS, d.finish),
    name: typeof r.name === "string" ? r.name.slice(0, 40) : "",
    gameChanger: r.gameChanger === true,
  };
}

/** Set codes from what someone typed: "MH3, ltr  cmm" → ["mh3", "ltr", "cmm"]. */
export const parseSets = (text: string) => [...new Set(text.toLowerCase().split(/[\s,;]+/).filter((s) => /^[a-z0-9]{2,6}$/.test(s)))];

/** The key a printing's rarity is stored under: the printing id, or the card for an unknown printing. */
export const rarityKey = (r: Pick<OwnedRow, "oracle_id" | "printing_id">) => r.printing_id ?? `o:${r.oracle_id}`;

export type RuleContext = { priceSource: PriceSource; rarity: (row: OwnedRow) => string | undefined };

function colorsMatch(rule: TradeRule, identity: string[]) {
  const ci = new Set(identity);
  switch (rule.colorMode) {
    case "any":
      return true;
    case "colorless":
      return ci.size === 0;
    case "multicolor":
      return ci.size >= 2;
    case "exactly":
      return ci.size === rule.colors.length && rule.colors.every((c) => ci.has(c));
    case "within":
      return [...ci].every((c) => (rule.colors as string[]).includes(c));
    case "including":
      return rule.colors.every((c) => ci.has(c));
  }
}

/** True when a row (copies of one printing, finish and place) passes every filter of the rule. Ignores source and rest. */
export function matchesRule(rule: TradeRule, row: OwnedRow, card: CardSummary, ctx: RuleContext): boolean {
  if (!colorsMatch(rule, card.color_identity)) return false;
  if (rule.priceMin !== null || rule.priceMax !== null) {
    const price = rowUnitPrice(row, card.price_usd, ctx.priceSource);
    if (rule.priceMin !== null && price < rule.priceMin) return false;
    if (rule.priceMax !== null && price > rule.priceMax) return false;
  }
  if (rule.sets.length && !(row.printing_info && rule.sets.includes(row.printing_info.set.toLowerCase()))) return false;
  if (rule.rarities.length) {
    const r = ctx.rarity(row);
    if (!r || !(rule.rarities as string[]).includes(r)) return false;
  }
  if (rule.types.length && !rule.types.some((t) => card.type_line.includes(t))) return false;
  if (rule.mvMin !== null && card.mana_value < rule.mvMin) return false;
  if (rule.mvMax !== null && card.mana_value > rule.mvMax) return false;
  if (rule.finish === "foil" && row.finish === "nonfoil") return false;
  if (rule.finish === "nonfoil" && row.finish !== "nonfoil") return false;
  if (rule.name.trim() && !card.name.toLowerCase().includes(rule.name.trim().toLowerCase())) return false;
  if (rule.gameChanger && !card.game_changer) return false;
  return true;
}

/** Copies of a row that are for trade (0 before migration 0072). */
export const tradeCopies = (r: OwnedRow) => Math.max(0, Math.min(r.quantity, r.for_trade ?? 0));

/** For-trade copies only, each row's quantity cut to its for-trade count. */
export const tradeRows = (rows: OwnedRow[]) => rows.flatMap((r) => (tradeCopies(r) > 0 ? [{ ...r, quantity: tradeCopies(r) }] : []));

export type TradeBinder = { id: string; rule: TradeRule };

/**
 * The rows a trade binder shows. Rows of cards whose details have not loaded yet are left out. A catch-all binder
 * shows the for-trade rows that no other (non catch-all, for-trade) binder takes.
 */
export function rowsForBinder(binder: TradeBinder, all: TradeBinder[], rows: OwnedRow[], cards: Record<string, CardSummary>, ctx: RuleContext): OwnedRow[] {
  const known = rows.filter((r) => cards[r.oracle_id]);
  if (binder.rule.rest) {
    const others = all.filter((b) => b.id !== binder.id && !b.rule.rest && b.rule.source === "trade");
    return tradeRows(known).filter((r) => !others.some((b) => matchesRule(b.rule, r, cards[r.oracle_id], ctx)));
  }
  const pool = binder.rule.source === "trade" ? tradeRows(known) : known;
  return pool.filter((r) => matchesRule(binder.rule, r, cards[r.oracle_id], ctx));
}

/** True when any binder needs rarities (they come from Scryfall, not from the collection rows). */
export const needsRarity = (binders: TradeBinder[]) => binders.some((b) => !b.rule.rest && b.rule.rarities.length > 0);

/** A short line saying what a rule takes: "Blue, Fits in · $5+ · Rare, Mythic". */
export function describeRule(rule: TradeRule): string {
  if (rule.rest) return "Every card for trade that no other trade binder takes";
  const parts: string[] = [];
  if (rule.colorMode === "colorless" || rule.colorMode === "multicolor") parts.push(COLOR_MODE_LABELS[rule.colorMode]);
  else if (rule.colorMode !== "any") parts.push(`${COLOR_MODE_LABELS[rule.colorMode]} ${rule.colors.length ? rule.colors.join("") : "colorless"}`);
  if (rule.priceMin !== null && rule.priceMax !== null) parts.push(`$${rule.priceMin} to $${rule.priceMax}`);
  else if (rule.priceMin !== null) parts.push(`$${rule.priceMin}+`);
  else if (rule.priceMax !== null) parts.push(`up to $${rule.priceMax}`);
  if (rule.rarities.length) parts.push(rule.rarities.map((r) => RARITY_LABELS[r]).join(", "));
  if (rule.types.length) parts.push(rule.types.join(", "));
  if (rule.sets.length) parts.push(rule.sets.map((s) => s.toUpperCase()).join(", "));
  if (rule.mvMin !== null || rule.mvMax !== null) parts.push(`MV ${rule.mvMin ?? 0} to ${rule.mvMax ?? "any"}`);
  if (rule.finish !== "any") parts.push(FINISH_RULE_LABELS[rule.finish]);
  if (rule.name.trim()) parts.push(`name has “${rule.name.trim()}”`);
  if (rule.gameChanger) parts.push("Game Changers");
  const what = parts.length ? parts.join(" · ") : "Every card";
  return rule.source === "all" ? `${what} (whole collection)` : what;
}

/** Sets how many copies of each row are for trade: `count(row)` copies, kept between 0 and the row's quantity. */
export const tradeChanges = (rows: OwnedRow[], count: (row: OwnedRow) => number) =>
  rows.map((r) => ({ target: r, quantity: r.quantity, forTrade: Math.max(0, Math.min(r.quantity, Math.round(count(r)))) }));
