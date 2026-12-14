// A deck row's chosen printing and foil state (migration 0025). Pure logic; fetching lives in lib/scryfall/printings.ts.
// Images need no storage: Scryfall's CDN path comes from the printing id. Set, art and prices are copied at pick time.

import type { StorePrices } from "./store-prices";

export type ChosenPrinting = {
  id: string;
  set: string;
  set_name: string;
  number: string;
  illustration_id: string | null;
  /** Scryfall finishes: nonfoil, foil, etched. */
  finishes: string[];
  usd: number | null;
  usd_foil: number | null;
  usd_etched: number | null;
  foil: boolean;
  /** Scryfall's image version stamp; changes when Scryfall replaces the picture (a preview scan, say). */
  image_v?: string | null;
  /** The illustrator, for the art credit beside an art crop. Missing on rows saved before migration 0051 until the nightly import fills it. */
  artist?: string | null;
  /** This printing at Card Kingdom, Mana Pool and Cardmarket, from MTGJSON nightly (migration 0053). */
  stores?: StorePrices | null;
  /** What sets this printing apart (Scryfall promo_types, frame effects, "borderless"): prerelease, surge foil and so on. Copied at pick time; older rows have none. */
  variants?: string[] | null;
};

/**
 * Scryfall CDN image for a printing id: /<size>/<side>/<1st char>/<2nd char>/<id>.jpg, plus Scryfall's version stamp
 * when known, so a browser fetches the new picture once Scryfall replaces it.
 */
export const printingImage = (id: string, size: "small" | "normal" | "art_crop" = "normal", side: "front" | "back" = "front", version?: string | null) =>
  `https://cards.scryfall.io/${size}/${side}/${id[0]}/${id[1]}/${id}.jpg${version ? `?${version}` : ""}`;

/** The printing a default card image shows, read from its URL. */
export const printingIdFromImage = (url: string | null) =>
  url?.match(/\/(?:front|back)\/[0-9a-f]\/[0-9a-f]\/([0-9a-f-]{36})\./)?.[1] ?? null;

const hasNonfoil = (finishes: string[]) => finishes.includes("nonfoil");
export const hasFoil = (finishes: string[]) => finishes.includes("foil") || finishes.includes("etched");

/** The foil state a printing can actually have: a foil-only printing is always foil, one with no foil never is. */
export function foilFor(finishes: string[], wanted: boolean) {
  if (!hasFoil(finishes)) return false;
  return hasNonfoil(finishes) ? wanted : true;
}

/** What this printing costs as chosen. Etched counts as foil. Null when Scryfall has no price for it. */
export function printingPrice(p: ChosenPrinting) {
  return p.foil ? (p.usd_foil ?? p.usd_etched) : p.usd;
}

/** Export marker for a foil card: Moxfield and Archidekt write *F*, or *E* for etched. */
export function foilMarker(p: ChosenPrinting) {
  if (!p.foil) return "";
  return p.finishes.includes("foil") ? " *F*" : " *E*";
}

// Printing variants (Dec 7, 2026: a friend of David's couldn't tell the prerelease or surge foil printing apart in the
// scanner's list). Only the codes worth a label; the rest of Scryfall's promo_types stay unlabeled.
const VARIANT_LABELS: Record<string, string> = {
  prerelease: "Prerelease",
  datestamped: "Date stamped",
  promopack: "Promo pack",
  stamped: "Stamped",
  release: "Release promo",
  buyabox: "Buy-a-box",
  bundle: "Bundle",
  boxtopper: "Box topper",
  judgegift: "Judge promo",
  fnm: "FNM",
  serialized: "Serialized",
  surgefoil: "Surge foil",
  galaxyfoil: "Galaxy foil",
  textured: "Textured foil",
  gilded: "Gilded foil",
  halofoil: "Halo foil",
  confettifoil: "Confetti foil",
  stepandcompleat: "Step-and-compleat foil",
  oilslick: "Oil slick foil",
  neonink: "Neon ink",
  rainbowfoil: "Rainbow foil",
  raisedfoil: "Raised foil",
  fracturefoil: "Fracture foil",
  doublerainbow: "Double rainbow foil",
  ripplefoil: "Ripple foil",
  manafoil: "Mana foil",
  dragonscalefoil: "Dragonscale foil",
  singularityfoil: "Singularity foil",
  cosmicfoil: "Cosmic foil",
  silverfoil: "Silver foil",
  invisibleink: "Invisible ink",
  borderless: "Borderless",
  extendedart: "Extended art",
  showcase: "Showcase",
  etched: "Etched",
};
const FOIL_VARIANT = (code: string) => code.endsWith("foil") || code === "textured" || code === "gilded" || code === "stepandcompleat" || code === "doublerainbow" || code === "neonink" || code === "oilslick" || code === "invisibleink";

/** Scryfall fields that tell printings apart, as variant codes (kept in `variants`). */
export function variantCodes(c: { promo_types?: string[] | null; frame_effects?: string[] | null; border_color?: string | null; finishes?: string[] | null }): string[] {
  const out = [...(c.promo_types ?? []), ...(c.frame_effects ?? []).filter((f) => f === "extendedart" || f === "showcase" || f === "etched")];
  if (c.border_color === "borderless") out.push("borderless");
  if (c.finishes?.length === 1 && c.finishes[0] === "etched") out.push("etched");
  return [...new Set(out)].filter((code) => code in VARIANT_LABELS);
}

/**
 * Short labels for what sets a printing apart ("Prerelease", "Surge foil"). With no variants known (a scanner
 * candidate, an older saved row), the collector number still tells promo-set stamps: "123s" is the prerelease
 * stamp and "123p" the promo pack stamp, in Scryfall's promo sets ("p" + the set code).
 */
export function variantLabels(p: { variants?: string[] | null; set?: string; number?: string }): string[] {
  const codes = p.variants?.length ? p.variants : guessVariants(p.set, p.number);
  const labels = codes.filter((c) => !(c === "datestamped" && codes.includes("prerelease"))).map((c) => VARIANT_LABELS[c]).filter(Boolean);
  return [...new Set(labels)];
}

function guessVariants(set?: string, number?: string): string[] {
  if (!set || !number || set.length < 4 || set[0] !== "p") return [];
  if (/^\d+s$/.test(number)) return ["prerelease"];
  if (/^\d+p$/.test(number)) return ["promopack"];
  return [];
}

/** The name of a foil copy of this printing: "surge foil", "galaxy foil", or plain "foil" / "etched". */
export function foilName(p: Pick<ChosenPrinting, "finishes"> & { variants?: string[] | null }): string {
  const special = p.variants?.find(FOIL_VARIANT);
  if (special) return VARIANT_LABELS[special].toLowerCase();
  return p.finishes.includes("foil") ? "foil" : "etched";
}
