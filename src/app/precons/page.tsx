import { unstable_cache } from "next/cache";
import { anonClient } from "@/lib/supabase/anon";
import { PreconsView, type PreconTile } from "./precons-view";

export const metadata = {
  title: "Commander precons · Deck Genome",
  description: "Every Commander precon deck, card for card. Open one, playtest it, or start your own deck from it.",
};

// Precons are public and change once a night at most, so the list is read signed out (no cookies) and kept for an
// hour across visitors. A failed read throws, so it isn't cached and the next visit tries again.
const loadPrecons = unstable_cache(
  async () => {
    const supabase = anonClient();
    let last: unknown = null;
    // One retry: the first call after a quiet spell can time out while the free database warms up.
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data, error } = await supabase.rpc("precon_list");
      if (!error) return (data ?? []) as PreconTile[];
      last = error;
    }
    throw last;
  },
  ["precon-list"],
  { revalidate: 3600, tags: ["precons"] },
);

// Built once and rebuilt at most hourly, served from Vercel's edge (refactor M2, Dec 1, 2026).
export const revalidate = 3600;

export default async function PreconsPage() {
  try {
    return <PreconsView precons={await loadPrecons()} failed={false} />;
  } catch (e) {
    console.error("precon_list failed", e);
    // A rebuild that fails keeps serving the last good page; only the very first build shows Try again.
    if (process.env.NEXT_PHASE !== "phase-production-build") throw e;
    return <PreconsView precons={[]} failed />;
  }
}
