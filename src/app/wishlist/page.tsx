import { redirect } from "next/navigation";
import { serverApi, getCurrentUser } from "@/api/server";
import { WishlistView, type WishRow } from "./wishlist-view";
import { priceCard, priceSourceLabel, readPriceSource } from "@/core/deck/store-prices";

export const metadata = { title: "Wish list · Deck Genome" };

export default async function WishlistPage() {
  const [api, user] = await Promise.all([serverApi(), getCurrentUser()]);
  if (!user) redirect("/login?next=/wishlist");
  const [{ data, error }, profile] = await Promise.all([
    api.wishlist.list(),
    api.profiles.tagView(user.id),
  ]);
  // Prices from your chosen store (Settings → Prices).
  const source = readPriceSource((profile.data?.tag_view ?? {}) as Record<string, unknown>);
  const rows = (data ?? []) as Omit<WishRow, "card">[];
  const cards = rows.length ? await api.cards.summaries(rows.map((r) => r.oracle_id)) : [];
  const byId = new Map(cards.map((c) => [c.oracle_id, priceCard(c, source)]));
  return (
    <WishlistView
      userId={user.id}
      initial={rows.flatMap((r) => (byId.has(r.oracle_id) ? [{ ...r, card: byId.get(r.oracle_id)! }] : []))}
      loadError={error?.message ?? null}
      priceLabel={source === "tcgplayer" ? null : priceSourceLabel(source)}
      priceSource={source}
    />
  );
}
