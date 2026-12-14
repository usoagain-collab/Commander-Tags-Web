import Link from "next/link";
import { Suspense } from "react";
import { anonApi } from "@/api/anon";
import { DeletedNotice } from "@/components/deleted-notice";
import { HERO_CARDS, HomeHero } from "@/components/home-hero";
import { roleColor } from "@/core/tags/pretty";
import { recentPublicDecks } from "@/lib/browse/cached";
import { PublicDeckTile } from "@/components/public-deck-tile";
import type { DeckTile } from "@/lib/browse/public-decks";

// Redesign (Dec 4, 2026), first screen redone Dec 6 (David: "show, don't tell, minimal words"): the hero is three
// pictures, Scan, Build and Playtest (src/components/home-hero.tsx). Color only ever means a role; the one accent marks
// what to do next; "short" is amber.

/**
 * Two real cards for the "by function" example, with the reason Suggest would give. Looked up by oracle id, which is
 * indexed. cards has no index on the plain name, so the name lookup read the whole table (5-10 s, Nov 21, 2026) and
 * signed-out visitors hit their 3 s cutoff and got blank boxes.
 */
const SAMPLE_PICKS = [
  { id: "0715e860-3b3b-4331-9718-207973e94fee", name: "Tatyova, Benthic Druid", role: "Card advantage", tags: ["landfall", "draw", "lifegain"] },
  { id: "c450f6b7-bb2a-4b8c-aec7-d27555137b63", name: "Retreat to Coralhelm", role: "Ramp", tags: ["landfall", "untap", "tap down"] },
];

// Built once and kept five minutes for everyone (refactor M2, Dec 1, 2026): nothing here reads cookies. Signed-in
// differences are drawn by CSS (.auth-in / .auth-out), the deleted-account note in the browser.
export const revalidate = 300;

export default async function Home() {
  const api = anonApi();
  // Fresh public decks (Nov 21, 2026) sit right under the hero, so a visitor sees people building here. A failed
  // read only hides the row.
  const [{ data: picks }, recent] = await Promise.all([
    api.cards.images([...SAMPLE_PICKS.map((p) => p.id), ...Object.values(HERO_CARDS)]),
    recentPublicDecks().catch((e): DeckTile[] => {
      console.error("home: public decks failed", e);
      return [];
    }),
  ]);
  const pickImage = new Map(((picks ?? []) as { oracle_id: string; image_normal: string | null }[]).map((p) => [p.oracle_id, p.image_normal]));

  return (
    <main>
      <Suspense fallback={null}>
        <DeletedNotice />
      </Suspense>

      <HomeHero img={pickImage} />

      {recent.length > 0 && (
        <section aria-labelledby="fresh-decks" className="mx-auto max-w-[1280px] px-5 pb-16 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="fresh-decks" className="display text-3xl sm:text-4xl">
              Decks people are building
            </h2>
            <Link href="/browse" className="btn min-h-11 px-5">
              Browse all decks
            </Link>
          </div>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {recent.map((d) => (
              <PublicDeckTile key={d.id} deck={d} showAge />
            ))}
          </ul>
        </section>
      )}

      <section className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-12 px-5 py-20 sm:px-6">
        <div className="min-w-0 flex-[1_1_380px]">
          <h2 className="display text-4xl leading-[1.02] sm:text-5xl">Suggestions by function, not popularity.</h2>
          <p className="mt-5 max-w-[34rem] text-lg leading-relaxed text-foreground/75">
            Every suggestion says why: the role it fills and the themes it shares with your deck. Switch to Hidden gems
            for what fits but few people play, or set a budget cap.
          </p>
        </div>
        <ul className="grid min-w-0 flex-[1_1_560px] gap-4 sm:grid-cols-2">
          {SAMPLE_PICKS.map((p) => (
            <li key={p.name} className="panel flex gap-4 p-4">
              {pickImage.get(p.id) ? (
                <img src={pickImage.get(p.id)!} alt={p.name} width={488} height={680} loading="lazy" className="h-auto w-[96px] shrink-0 self-start rounded-[4.75%/3.5%]" />
              ) : (
                <span aria-hidden className="aspect-[63/88] w-[96px] shrink-0 rounded-lg bg-panel-raised" />
              )}
              <div className="flex min-w-0 flex-col gap-2">
                <p className="font-bold">{p.name}</p>
                <p className="text-sm text-foreground/80">
                  Fills <strong style={{ color: roleColor(p.role) }}>{p.role}</strong>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {p.tags.map((t) => (
                    <span key={t} className="rounded-full bg-foreground/10 px-2.5 py-0.5 text-[13px] text-foreground/85">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-t border-line">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-6 px-5 py-16 sm:px-6">
          <div>
            <h2 className="display text-4xl">Or start from a precon</h2>
            <p className="mt-2 text-lg text-foreground/75">Every official Commander deck back to 2011, ready to open and upgrade.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/precons" className="btn min-h-12 px-6">
              Browse precons
            </Link>
            {/* Fresh decks above already links to Browse; say it once (David, Nov 21, 2026). */}
            {recent.length === 0 && (
              <Link href="/browse" className="btn min-h-12 px-6">
                Browse public decks
              </Link>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
