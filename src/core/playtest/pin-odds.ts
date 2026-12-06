// Opening-hand pins (Dec 6, 2026): when you pin cards into the opening hand, how likely that hand is for real, and
// how often the rest of it is keepable. Exact counts (hypergeometric), so the numbers don't wobble between deals.

/** Ways to choose k of n (as a float; a 99-card library stays far inside double precision). */
export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const m = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= m; i++) r = (r * (n - m + i)) / i;
  return r;
}

/** Chance that `drawn` cards from a library of `size` hold exactly `hits` of the `copies` wanted cards. */
export const exactly = (size: number, copies: number, drawn: number, hits: number) =>
  choose(size, drawn) ? (choose(copies, hits) * choose(size - copies, drawn - hits)) / choose(size, drawn) : 0;

/** Chance that `drawn` cards hold at least one of `copies` wanted cards. */
export const atLeastOne = (size: number, copies: number, drawn: number) => 1 - exactly(size, copies, drawn, 0);

export type PinOdds = {
  /** Each pinned card: the chance a random 7 has it, and with one more free mulligan to find it. */
  cards: { oracleId: string; opening: number; withMulligan: number }[];
  /** The chance a random 7 has every pinned card at once (just the card's own chance when one is pinned). */
  allPinned: number;
  /** Given the pinned cards in hand, the chance the hand has 2 to 4 lands (the Stats panel's "keepable" range). */
  keepable: number;
};

export type PinLibraryCard = { oracleId: string; land: boolean; quantity: number };

/**
 * Odds for an opening 7 holding one copy of each pinned card. `library` is every card that can be drawn (the
 * commander stays out). The chance of all pins at once is exact for one or two pins and multiplies the
 * single-card chances (close enough) for more.
 */
export function pinOdds(library: PinLibraryCard[], pinned: string[]): PinOdds {
  const size = library.reduce((n, c) => n + c.quantity, 0);
  const lands = library.reduce((n, c) => n + (c.land ? c.quantity : 0), 0);
  const copiesOf = (id: string) => library.find((c) => c.oracleId === id)?.quantity ?? 0;
  const pins = pinned.filter((id) => copiesOf(id) > 0).slice(0, 7);
  const cards = pins.map((oracleId) => {
    const opening = atLeastOne(size, copiesOf(oracleId), 7);
    return { oracleId, opening, withMulligan: 1 - (1 - opening) ** 2 };
  });
  let allPinned = cards.reduce((p, c) => p * c.opening, cards.length ? 1 : 0);
  if (pins.length === 2) {
    // Inclusion and exclusion: 1 - P(no A) - P(no B) + P(neither).
    const [a, b] = pins.map(copiesOf);
    allPinned = 1 - exactly(size, a, 7, 0) - exactly(size, b, 7, 0) + exactly(size, a + b, 7, 0);
  }
  const pinnedLands = pins.filter((id) => library.find((c) => c.oracleId === id)?.land).length;
  const rest = 7 - pins.length;
  let keepable = 0;
  for (let extra = 0; extra <= rest; extra++) {
    const total = pinnedLands + extra;
    if (total >= 2 && total <= 4) keepable += exactly(size - pins.length, lands - pinnedLands, rest, extra);
  }
  return { cards, allPinned, keepable };
}

/** "34%", or "under 1%". */
export const percent = (p: number) => (p > 0 && p < 0.005 ? "under 1%" : `${Math.round(p * 100)}%`);
