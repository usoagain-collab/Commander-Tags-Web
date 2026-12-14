import Link from "next/link";
import type { ComponentType } from "react";
import { Camera } from "@/components/icons/camera";
import { DnaIcon } from "@/components/icons/dna";
import { Layers } from "@/components/icons/layers";
import { Swords } from "@/components/icons/swords";
import type { IconProps } from "@/components/icons/icon";
import { roleColor } from "@/core/tags/pretty";

// Home first screen (David, Dec 6, 2026): "show, don't tell, minimal words". A short headline, the two buttons, then
// three pictures of the site's three jobs: Scan, Build, Playtest. Each picture is made of real cards (images from
// Scryfall's CDN, looked up by oracle id) so a visitor sees the product, not a description of it. Illustration only.

/** Oracle ids of every card the hero draws. Looked up by oracle id, which is indexed (see page.tsx). */
export const HERO_CARDS = {
  omo: "021b91ea-18d8-4b50-97da-dd003380cd68",
  solRing: "6ad8011d-3471-4369-9d68-b264cc027487",
  forest: "b34bb2dc-c1af-4d77-b0b3-a0fb342a5fc6",
  island: "b2c6aa39-2d2a-459c-a555-fb48ba993373",
  explore: "b8f566ea-8283-4afa-9ac8-737e26419283",
  prismaticOmen: "d90882ae-6572-4214-8d9c-0bdfb75f9be2",
  tatyova: "0715e860-3b3b-4331-9718-207973e94fee",
} as const;

type Images = ReadonlyMap<string, string | null | undefined>;

/** The example deck's roles in the Build picture: one over, two short. */
const ROLES: { name: string; have: number; target: number }[] = [
  { name: "Ramp", have: 12, target: 10 },
  { name: "Card advantage", have: 8, target: 10 },
  { name: "Targeted removal", have: 5, target: 8 },
];

/** An opening hand of seven, left to right. */
const HAND = [
  HERO_CARDS.forest,
  HERO_CARDS.explore,
  HERO_CARDS.solRing,
  HERO_CARDS.omo,
  HERO_CARDS.island,
  HERO_CARDS.prismaticOmen,
  HERO_CARDS.tatyova,
];

function Card({ src, width, className = "" }: { src: string | null | undefined; width: number; className?: string }) {
  if (!src) return <span aria-hidden className={`block aspect-[63/88] rounded-[4.75%/3.5%] bg-panel-raised ${className}`} style={{ width }} />;
  return (
    <img
      src={src}
      alt=""
      width={488}
      height={680}
      style={{ width }}
      className={`block h-auto max-w-none rounded-[4.75%/3.5%] shadow-[0_10px_28px_rgb(0_0_0/0.45)] ${className}`}
    />
  );
}

function Tile({ icon: Icon, title, children }: { icon: ComponentType<IconProps>; title: string; children: React.ReactNode }) {
  return (
    <li className="panel flex min-h-[19rem] w-[82%] shrink-0 snap-center flex-col overflow-hidden p-5 sm:min-h-[21rem] md:w-auto">
      <h2 className="display flex items-center gap-2.5 text-2xl">
        <Icon size={22} className="text-accent" />
        {title}
      </h2>
      <div className="flex flex-1 items-center justify-center pt-5">{children}</div>
    </li>
  );
}

/** A phone pointed at a card: the scanner frame, then the card landing in a binder. */
function ScanPicture({ img }: { img: Images }) {
  return (
    <div className="mx-auto w-[164px] rounded-[26px] bg-[#0b0d18] p-[6px] shadow-[0_20px_40px_rgb(0_0_0/0.4)]">
      <div className="relative flex h-[264px] flex-col items-center overflow-hidden rounded-[20px] bg-[radial-gradient(circle_at_50%_35%,#3a4060,#12152a)] px-5 pt-6">
        <div className="relative p-1.5">
          {/* Scanner corners in the accent: the "selected" state. */}
          {["left-0 top-0 border-l-2 border-t-2", "right-0 top-0 border-r-2 border-t-2", "bottom-0 left-0 border-b-2 border-l-2", "bottom-0 right-0 border-b-2 border-r-2"].map((c) => (
            <span key={c} aria-hidden className={`absolute size-5 rounded-[3px] border-accent ${c}`} />
          ))}
          <Card src={img.get(HERO_CARDS.solRing)} width={102} />
        </div>
        <p className="absolute inset-x-2 bottom-2 rounded-[10px] bg-panel px-2.5 py-1.5 text-xs leading-snug text-foreground">
          <strong>Sol Ring</strong> added
          <br />
          <span className="text-foreground/70">Trade binder</span>
        </p>
      </div>
    </div>
  );
}

/** The commander, its role counts, and the card Suggest offers for what is short. */
function BuildPicture({ img }: { img: Images }) {
  return (
    <div className="w-full">
      <div className="flex items-center gap-4">
        <Card src={img.get(HERO_CARDS.omo)} width={74} className="shrink-0" />
        <div className="min-w-0 flex-1 space-y-2.5">
          {ROLES.map((r) => {
            const short = r.target - r.have;
            return (
              <div key={r.name} className="text-[13px]">
                <div className="flex justify-between gap-2">
                  <span className="truncate text-foreground/85">{r.name.replace("Targeted ", "")}</span>
                  <span className="shrink-0 tabular-nums">
                    {r.have}/{r.target}
                    {short > 0 && <strong className="ml-1.5 text-amber-400">{short} short</strong>}
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded bg-foreground/10">
                  <div className="h-full rounded" style={{ width: `${Math.min(100, (r.have / r.target) * 100)}%`, background: roleColor(r.name) }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-4 flex items-center gap-3 rounded-[10px] bg-panel-raised p-2.5">
        <Card src={img.get(HERO_CARDS.tatyova)} width={50} className="shrink-0" />
        <p className="min-w-0 text-[13px] leading-snug">
          <span className="flex items-center gap-1.5 font-bold text-accent">
            <DnaIcon size={14} />
            Suggested
          </span>
          <strong className="text-sm">Tatyova, Benthic Druid</strong>
          <br />
          Fills <strong style={{ color: roleColor("Card advantage") }}>Card advantage</strong>
        </p>
      </div>
    </div>
  );
}

/** An opening hand fanned out, centered in its tile (David, Dec 6). It deals in once (off for reduced motion). */
function PlaytestPicture({ img }: { img: Images }) {
  const mid = (HAND.length - 1) / 2;
  return (
    <div className="relative mx-auto h-[170px] w-[300px] max-w-full">
      {HAND.map((id, i) => {
        const o = i - mid;
        return (
          <div
            key={id}
            className="hand-fan absolute bottom-0 left-1/2"
            style={{
              ["--fan" as string]: `translateX(calc(-50% + ${o * 30}px)) translateY(${Math.abs(o) * 4}px) rotate(${o * 7}deg)`,
              animationDelay: `${120 + i * 50}ms`,
            }}
          >
            <Card src={img.get(id)} width={92} />
          </div>
        );
      })}
    </div>
  );
}

export function HomeHero({ img }: { img: Images }) {
  return (
    <section className="mx-auto max-w-[1280px] px-5 pb-16 pt-10 sm:px-6 sm:pt-16">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <h1 className="display max-w-[16ch] text-balance text-[2.6rem] leading-[0.98] sm:text-[4.25rem]">Commander decks, from binder to table.</h1>
        <div>
          <div className="flex flex-wrap gap-3">
            {/* Signed out, "Start building" opens the builder straight away (/try); signing in comes when they want to keep it. */}
            <Link href="/try" className="auth-out btn btn-accent min-h-13 px-7 text-base">
              Start building, free
            </Link>
            <Link href="/decks" className="auth-in btn btn-accent min-h-13 px-7 text-base">
              Go to my decks
            </Link>
            <Link href="/precons" className="btn min-h-13 px-7 text-base">
              Open a precon
            </Link>
          </div>
          <p className="auth-out mt-3 text-sm text-foreground/65">No account needed to start.</p>
        </div>
      </div>

      {/* Phones: a sideways row with the next tile peeking in, so all three jobs read as one first screen. */}
      <ul
        tabIndex={0}
        aria-label="Scan, Build and Playtest"
        className="no-scrollbar -mx-5 mt-8 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-1 sm:-mx-6 sm:px-6 md:mx-0 md:mt-10 md:grid md:grid-cols-3 md:overflow-visible md:px-0"
      >
        <Tile icon={Camera} title="Scan">
          <ScanPicture img={img} />
        </Tile>
        <Tile icon={Layers} title="Build">
          <BuildPicture img={img} />
        </Tile>
        <Tile icon={Swords} title="Playtest">
          <PlaytestPicture img={img} />
        </Tile>
      </ul>
    </section>
  );
}
