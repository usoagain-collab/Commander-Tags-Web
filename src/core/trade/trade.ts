// Trading between players (migration 0073). All reads and writes go through the trade functions in the database;
// this file shapes what they return, builds offers and totals them. Pure: no React, no Supabase.
import { rowUnitPrice, type PrintingInfo } from "../deck/collection";
import type { PriceSource } from "../deck/store-prices";

export type Finish = "nonfoil" | "foil" | "etched";
export type TradeStatus = "open" | "accepted" | "completed" | "declined" | "cancelled";
export type TradeAction = "accept" | "decline" | "cancel" | "received" | "message";

/** One card, printing and finish with its copies: a for-trade entry, or a line of an offer. */
export type TradeCard = { oracle_id: string; printing_id: string | null; finish: Finish; quantity: number; printing_info: PrintingInfo | null };
export type TradeProfile = { listed: boolean; area: string | null; note: string | null; show_wants: boolean; emails: boolean };
export type Trader = {
  user_id: string;
  me: boolean;
  name: string | null;
  avatar_url: string | null;
  area: string | null;
  note: string | null;
  listed: boolean;
  blocked_by_me: boolean;
  cards: TradeCard[];
  wants: { oracle_id: string; quantity: number }[];
};
export type TraderSummary = { user_id: string; name: string | null; avatar_url: string | null; area: string | null; for_trade: number; they_have: number; they_want: number };
export type TradeSummary = {
  id: string;
  status: TradeStatus;
  my_turn: boolean;
  proposed_by_me: boolean;
  other_id: string;
  other_name: string | null;
  other_avatar: string | null;
  give: number;
  get: number;
  unread: boolean;
  i_received: boolean;
  updated_at: string;
};
export type TradeItem = TradeCard & { from_me: boolean };
export type TradeEvent = { kind: string; mine: boolean; system: boolean; body: string | null; at: string };
export type Trade = {
  id: string;
  status: TradeStatus;
  my_turn: boolean;
  proposed_by_me: boolean;
  other: { user_id: string; name: string | null; avatar_url: string | null; area: string | null; trading: boolean };
  i_received: boolean;
  they_received: boolean;
  created_at: string;
  updated_at: string;
  items: TradeItem[];
  events: TradeEvent[];
};

export const TRADE_AREA_MAX = 60;
export const TRADE_NOTE_MAX = 500;
export const TRADE_MESSAGE_MAX = 1000;
export const TRADE_LINES_MAX = 100;
export const TRADE_COPIES_MAX = 99;

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const finish = (v: unknown): Finish => (v === "foil" || v === "etched" ? v : "nonfoil");
const STATUSES: TradeStatus[] = ["open", "accepted", "completed", "declined", "cancelled"];
const status = (v: unknown): TradeStatus => (STATUSES.includes(v as TradeStatus) ? (v as TradeStatus) : "open");

function readCard(raw: unknown): TradeCard | null {
  const x = obj(raw);
  if (!x || typeof x.oracle_id !== "string") return null;
  return {
    oracle_id: x.oracle_id,
    printing_id: str(x.printing_id),
    finish: finish(x.finish),
    quantity: Math.max(0, Math.floor(num(x.quantity))),
    printing_info: (obj(x.printing_info) as PrintingInfo | null) ?? null,
  };
}

export function readTradeProfile(raw: unknown): TradeProfile | null {
  const x = obj(raw);
  if (!x) return null;
  return { listed: x.listed !== false, area: str(x.area), note: str(x.note), show_wants: x.show_wants !== false, emails: x.emails !== false };
}

export function readTrader(raw: unknown): Trader | null {
  const x = obj(raw);
  if (!x || typeof x.user_id !== "string") return null;
  const cards = (Array.isArray(x.cards) ? x.cards : []).map(readCard).filter((c): c is TradeCard => !!c && c.quantity > 0);
  const wants = (Array.isArray(x.wants) ? x.wants : []).flatMap((w) => {
    const y = obj(w);
    return y && typeof y.oracle_id === "string" ? [{ oracle_id: y.oracle_id, quantity: Math.max(1, num(y.quantity)) }] : [];
  });
  return {
    user_id: x.user_id,
    me: x.me === true,
    name: str(x.name),
    avatar_url: str(x.avatar_url),
    area: str(x.area),
    note: str(x.note),
    listed: x.listed !== false,
    blocked_by_me: x.blocked_by_me === true,
    cards,
    wants,
  };
}

export function readTraders(raw: unknown): TraderSummary[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): TraderSummary[] => {
    const x = obj(r);
    if (!x || typeof x.user_id !== "string") return [];
    return [{ user_id: x.user_id, name: str(x.name), avatar_url: str(x.avatar_url), area: str(x.area), for_trade: num(x.for_trade), they_have: num(x.they_have), they_want: num(x.they_want) }];
  });
}

export function readMyTrades(raw: unknown): TradeSummary[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): TradeSummary[] => {
    const x = obj(r);
    if (!x || typeof x.id !== "string" || typeof x.other_id !== "string") return [];
    return [{
      id: x.id,
      status: status(x.status),
      my_turn: x.my_turn === true,
      proposed_by_me: x.proposed_by_me === true,
      other_id: x.other_id,
      other_name: str(x.other_name),
      other_avatar: str(x.other_avatar),
      give: num(x.give),
      get: num(x.get),
      unread: x.unread === true,
      i_received: x.i_received === true,
      updated_at: str(x.updated_at) ?? "",
    }];
  });
}

export function readTrade(raw: unknown): Trade | null {
  const x = obj(raw);
  const o = obj(x?.other);
  if (!x || !o || typeof x.id !== "string" || typeof o.user_id !== "string") return null;
  const items = (Array.isArray(x.items) ? x.items : []).flatMap((r): TradeItem[] => {
    const c = readCard(r);
    return c ? [{ ...c, from_me: obj(r)?.from_me === true }] : [];
  });
  const events = (Array.isArray(x.events) ? x.events : []).flatMap((r): TradeEvent[] => {
    const e = obj(r);
    return e && typeof e.kind === "string" ? [{ kind: e.kind, mine: e.mine === true, system: e.system === true, body: str(e.body), at: str(e.at) ?? "" }] : [];
  });
  return {
    id: x.id,
    status: status(x.status),
    my_turn: x.my_turn === true,
    proposed_by_me: x.proposed_by_me === true,
    other: { user_id: o.user_id, name: str(o.name), avatar_url: str(o.avatar_url), area: str(o.area), trading: o.trading === true },
    i_received: x.i_received === true,
    they_received: x.they_received === true,
    created_at: str(x.created_at) ?? "",
    updated_at: str(x.updated_at) ?? "",
    items,
    events,
  };
}

/** The display name for someone who never set one. */
export const traderName = (name: string | null) => name ?? "A trader";

/** Same card, printing and finish. */
export const cardKey = (c: Pick<TradeCard, "oracle_id" | "printing_id" | "finish">) => `${c.oracle_id}|${c.printing_id ?? ""}|${c.finish}`;

/** An offer being built: what you give and what you get, each keyed by cardKey. */
export type Offer = { give: TradeCard[]; get: TradeCard[] };
export const emptyOffer = (): Offer => ({ give: [], get: [] });

/** Sets one line's copies (0 removes it), never above `max` (what the giver has) or 99. */
export function setLine(offer: Offer, side: keyof Offer, card: TradeCard, quantity: number, max: number): Offer {
  const cap = Math.min(TRADE_COPIES_MAX, Math.max(0, Math.floor(max)));
  const q = Math.max(0, Math.min(cap, Math.floor(quantity)));
  const key = cardKey(card);
  const rest = offer[side].filter((c) => cardKey(c) !== key);
  const at = offer[side].findIndex((c) => cardKey(c) === key);
  const next = q === 0 ? rest : at < 0 ? [...rest, { ...card, quantity: q }] : offer[side].map((c) => (cardKey(c) === key ? { ...card, quantity: q } : c));
  return { ...offer, [side]: next };
}

export const offerLines = (o: Offer) => o.give.length + o.get.length;

/** What the database takes: one entry per line, side me or them. */
export function offerItems(o: Offer) {
  const line = (from: "me" | "them") => (c: TradeCard) => ({ from, oracle_id: c.oracle_id, printing_id: c.printing_id, finish: c.finish, quantity: c.quantity });
  return [...o.give.map(line("me")), ...o.get.map(line("them"))];
}

/** A trade's cards as an offer from your side, to start a counter from. */
export function offerFromTrade(items: TradeItem[]): Offer {
  const strip = (i: TradeItem): TradeCard => ({ oracle_id: i.oracle_id, printing_id: i.printing_id, finish: i.finish, quantity: i.quantity, printing_info: i.printing_info });
  return { give: items.filter((i) => i.from_me).map(strip), get: items.filter((i) => !i.from_me).map(strip) };
}

/** Value of some cards: the printing's price in its finish, else the card's cheapest price. */
export function cardsValue(cards: TradeCard[], priceOf: (oracleId: string) => number | null, source: PriceSource = "tcgplayer"): number {
  return cards.reduce((s, c) => s + c.quantity * rowUnitPrice(c, priceOf(c.oracle_id), source), 0);
}

export function offerError(o: Offer): string | null {
  if (offerLines(o) === 0) return "Add at least one card.";
  if (offerLines(o) > TRADE_LINES_MAX) return `A trade can hold up to ${TRADE_LINES_MAX} different cards.`;
  return null;
}

/** Cards on `wants` that are in `cards` (oracle ids). */
export function wantedIn(cards: TradeCard[], wants: Set<string>): TradeCard[] {
  return cards.filter((c) => wants.has(c.oracle_id));
}

/** One short line for where a trade stands, from your side. */
export function statusLine(t: Pick<Trade, "status" | "my_turn" | "i_received" | "they_received">): string {
  switch (t.status) {
    case "open":
      return t.my_turn ? "Your turn to answer" : "Waiting for their answer";
    case "accepted":
      if (t.i_received && !t.they_received) return "Waiting for them to get your cards";
      if (!t.i_received && t.they_received) return "They got your cards. Tap Received when theirs arrive";
      return "Agreed. Swap the cards, then tap Received";
    case "completed":
      return "Done. Your collection is updated";
    case "declined":
      return "Declined";
    case "cancelled":
      return "Cancelled";
  }
}

const EVENT_WORDS: Record<string, [mine: string, theirs: string]> = {
  offer: ["You offered a trade", "They offered a trade"],
  counter: ["You sent a counter offer", "They sent a counter offer"],
  accept: ["You accepted", "They accepted"],
  decline: ["You declined", "They declined"],
  cancel: ["You cancelled", "They cancelled"],
  received: ["You got their cards", "They got your cards"],
  message: ["You", "They"],
};

export function eventLine(e: TradeEvent): string {
  if (e.kind === "completed") return "Trade done. Both collections are updated";
  const w = EVENT_WORDS[e.kind];
  return w ? w[e.mine ? 0 : 1] : e.kind;
}

/** The database's own message from a failed call, else the fallback. */
export function tradeError(message: string | undefined, fallback: string): string {
  const m = (message ?? "").trim();
  if (!m || /function|schema cache|does not exist|permission denied|violates|invalid input/i.test(m)) return fallback;
  return m.slice(0, 200);
}

/** Which events send an email to the other person. Messages and Received do not, to keep mail rare. */
export const EMAIL_EVENTS = new Set(["offer", "counter", "accept", "decline", "cancel", "completed"]);
