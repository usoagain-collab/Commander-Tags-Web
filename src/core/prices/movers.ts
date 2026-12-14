// Market movers (v2, Dec 6, 2026): the cards whose cheapest TCGplayer price moved most over 7 or 30 days, from
// `cards.price_trend` (MTGJSON, nightly). The page loads the top of each list once an hour; filters run here.
import type { PriceTrend } from "../deck/store-prices";

export type MoverDays = 7 | 30;
export type MoverDirection = "up" | "down";

export type MoverRow = {
  oracle_id: string;
  name: string;
  released_at: string | null;
  color_identity: string[];
  type_line: string;
  price_trend: PriceTrend | null;
  normal: string | null;
};

export type Mover = {
  oracleId: string;
  name: string;
  image: string | null;
  typeLine: string;
  identity: string[];
  releasedAt: string | null;
  was: number;
  now: number;
  share: number;
};

export type MoverLists = Record<`${MoverDirection}${MoverDays}`, Mover[]>;

/** A card printed within this many days counts as a new printing: preorder and release-week prices swing on hype
 * and supply, not on play, so "Leave out new printings" hides them. */
export const NEW_PRINTING_DAYS = 60;

/** Price floors a person can pick. Under a dollar, a 10 cent change reads as +100%. */
export const MIN_PRICES = [1, 5, 20] as const;

/** One database row as a mover for this period, or null when the trend is missing. */
export function toMover(row: MoverRow, days: MoverDays): Mover | null {
  const t = row.price_trend;
  const share = days === 7 ? t?.d7 : t?.d30;
  const was = days === 7 ? t?.was7 : t?.was30;
  if (share == null || was == null || !Number.isFinite(share) || !Number.isFinite(was)) return null;
  return {
    oracleId: row.oracle_id,
    name: row.name,
    image: row.normal,
    typeLine: row.type_line,
    identity: row.color_identity ?? [],
    releasedAt: row.released_at,
    was,
    now: Math.round(was * (1 + share) * 100) / 100,
    share,
  };
}

/** Whether a card came out (or was last reprinted) within NEW_PRINTING_DAYS of `today` (YYYY-MM-DD), future dates
 * included. */
export function isNewPrinting(releasedAt: string | null, today: string): boolean {
  if (!releasedAt) return false;
  const days = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${releasedAt}T00:00:00Z`)) / 86_400_000;
  return days < NEW_PRINTING_DAYS;
}

export type MoverFilter = { minPrice: number; leaveOutNew: boolean; today: string; limit: number };

/** The movers to show: at least `minPrice` at either end of the period, new printings left out when asked. */
export function filterMovers(list: Mover[], f: MoverFilter): Mover[] {
  return list
    .filter((m) => Math.max(m.was, m.now) >= f.minPrice && (!f.leaveOutNew || !isNewPrinting(m.releasedAt, f.today)))
    .slice(0, f.limit);
}

/** "+42%" or "-18%". */
export const shareText = (share: number) => `${share > 0 ? "+" : share < 0 ? "−" : ""}${Math.round(Math.abs(share) * 100)}%`;
