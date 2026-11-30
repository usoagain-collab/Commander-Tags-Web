// Scanner v0.1 (Nov 29, 2026): the catalog every scan is compared with. One row per printing (115,080): its
// fingerprint from the trained recognizer (128 numbers at 8 bits plus one scale), which artwork and card it belongs
// to, its Scryfall id and face, and set / number / language. Made on the laptop by ml/scripts/export_web.py; the file
// layout is written down there (write_catalog). Pure code, no browser APIs, so it runs in tests.
import { isPromoSet } from "./printing";

export interface Catalog {
  version: string;
  rows: number;
  dim: number;
  vectors: Int8Array; // rows × dim
  scales: Float32Array; // value = vector × scale
  art: Uint32Array; // artwork group per row
  card: Uint32Array; // card (oracle) group per row
  face: Uint8Array;
  ids: Uint8Array; // 16 bytes per row
  oracleIds: Uint8Array; // 16 bytes per card
  names: string[]; // per card
  prints: string[]; // per row: "set|number|lang"
  skip?: Uint8Array; // 1 = never a match (Art Series cards), from artSeriesRows
  promo?: Uint8Array; // 1 = a promo twin (The List, pneo next to neo), from promoRows: the printing check's prior
}

// Art Series cards ("a" + the parent set's code: AMH2, ALTC, AWOE…) are art cards, not playable cards, and many have
// Scryfall's "Reverse face not yet available" placeholder as a picture, which a blurry or odd camera frame can
// resemble. They're never what someone scans into a deck or collection.
// Promo twins of a main printing (isPromoSet in printing.ts), per row.
export function promoRows(prints: string[]): Uint8Array {
  const sets = new Set(prints.map((p) => p.split("|")[0]));
  return Uint8Array.from(prints, (p) => (isPromoSet(p.split("|")[0], sets) ? 1 : 0));
}

export function artSeriesRows(prints: string[]): Uint8Array {
  const sets = new Set(prints.map((p) => p.split("|")[0]));
  const out = new Uint8Array(prints.length);
  prints.forEach((p, r) => {
    const set = p.split("|")[0];
    if (set.length >= 4 && set[0] === "a" && sets.has(set.slice(1))) out[r] = 1;
  });
  return out;
}

interface Section {
  type: string;
  offset: number;
  bytes: number;
}

export function readCatalog(buf: ArrayBuffer): Catalog {
  const view = new DataView(buf);
  const magic = String.fromCharCode(...new Uint8Array(buf, 0, 4));
  if (magic !== "DGSC") throw new Error("Not a scanner catalog file.");
  const len = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))) as {
    format: string;
    version: string;
    rows: number;
    dim: number;
    names: string[];
    prints: string[];
    sections: Record<string, Section>;
  };
  if (header.format !== "dg-scan-catalog/1") throw new Error(`Unknown catalog format ${header.format}.`);
  const base = 8 + len;
  const s = (key: string) => {
    const sec = header.sections[key];
    if (!sec) throw new Error(`Catalog is missing ${key}.`);
    return { at: base + sec.offset, bytes: sec.bytes };
  };
  const { rows, dim } = header;
  const v = s("vectors");
  const sc = s("scales");
  const a = s("art");
  const c = s("card");
  const f = s("face");
  const i = s("ids");
  const o = s("oracleIds");
  return {
    version: header.version,
    rows,
    dim,
    vectors: new Int8Array(buf, v.at, rows * dim),
    scales: new Float32Array(buf, sc.at, rows),
    art: new Uint32Array(buf, a.at, rows),
    card: new Uint32Array(buf, c.at, rows),
    face: new Uint8Array(buf, f.at, rows),
    ids: new Uint8Array(buf, i.at, rows * 16),
    oracleIds: new Uint8Array(buf, o.at, o.bytes),
    names: header.names,
    prints: header.prints,
    skip: artSeriesRows(header.prints),
    promo: promoRows(header.prints),
  };
}

const HEX = Array.from({ length: 256 }, (_, n) => n.toString(16).padStart(2, "0"));

function uuidAt(bytes: Uint8Array, row: number): string {
  let h = "";
  for (let k = 0; k < 16; k++) h += HEX[bytes[row * 16 + k]];
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export interface CatalogPrinting {
  row: number;
  id: string; // Scryfall printing id
  face: number;
  oracleId: string;
  name: string;
  set: string;
  number: string;
  lang: string;
  art: number;
  card: number;
  score: number;
  promo: boolean; // a promo twin of a main printing
}

export function printingAt(cat: Catalog, row: number, score = 0): CatalogPrinting {
  const [set, number, lang] = (cat.prints[row] ?? "||").split("|");
  const card = cat.card[row];
  return {
    row,
    id: uuidAt(cat.ids, row),
    face: cat.face[row],
    oracleId: uuidAt(cat.oracleIds, card),
    name: cat.names[card] ?? "?",
    set,
    number,
    lang,
    art: cat.art[row],
    card,
    score,
    promo: cat.promo?.[row] === 1,
  };
}

// Similarity of a fingerprint (length 1) to every printing. About 15 million multiply-adds; 10-30 ms on a phone.
export function similarities(cat: Catalog, q: Float32Array): Float32Array {
  const { rows, dim, vectors, scales, skip } = cat;
  const out = new Float32Array(rows);
  for (let r = 0, o = 0; r < rows; r++, o += dim) {
    if (skip?.[r]) {
      out[r] = -Infinity;
      continue;
    }
    let s = 0;
    for (let d = 0; d < dim; d++) s += q[d] * vectors[o + d];
    out[r] = s * scales[r];
  }
  return out;
}

export interface ArtworkHit {
  art: number;
  score: number; // best printing of this artwork
  rows: number[]; // its printings, best first (only the ones among the top rows looked at)
}

// The best artworks, each with its printings, from the top `look` rows. The fingerprint was trained to tell
// artworks apart, not printings of one artwork (that's the corner reading's job), so the decision is per artwork.
export function topArtworks(cat: Catalog, sims: Float32Array, k = 6, look = 400): ArtworkHit[] {
  const n = Math.min(look, sims.length);
  // partial selection: keep the n best rows
  const best: number[] = [];
  let floor = -Infinity;
  for (let r = 0; r < sims.length; r++) {
    const s = sims[r];
    if (best.length < n) {
      best.push(r);
      if (best.length === n) {
        best.sort((a, b) => sims[b] - sims[a]);
        floor = sims[best[n - 1]];
      }
    } else if (s > floor) {
      let at = n - 1;
      while (at > 0 && sims[best[at - 1]] < s) at--;
      best.splice(at, 0, r);
      best.pop();
      floor = sims[best[n - 1]];
    }
  }
  if (best.length < n) best.sort((a, b) => sims[b] - sims[a]);
  const hits = new Map<number, ArtworkHit>();
  for (const r of best) {
    const a = cat.art[r];
    const h = hits.get(a);
    if (h) h.rows.push(r);
    else hits.set(a, { art: a, score: sims[r], rows: [r] });
  }
  return [...hits.values()].slice(0, k);
}

// Every printing of one artwork, best first (also the ones outside the top rows).
export function printingsOfArt(cat: Catalog, art: number, sims: Float32Array): number[] {
  const rows: number[] = [];
  for (let r = 0; r < cat.rows; r++) if (cat.art[r] === art && !cat.skip?.[r]) rows.push(r);
  return rows.sort((a, b) => sims[b] - sims[a]);
}

// The average of several frames' fingerprints, length 1 again.
export function pool(fps: Float32Array[]): Float32Array | null {
  if (!fps.length) return null;
  const out = new Float32Array(fps[0].length);
  for (const f of fps) for (let d = 0; d < out.length; d++) out[d] += f[d];
  let n = 0;
  for (let d = 0; d < out.length; d++) n += out[d] * out[d];
  n = Math.sqrt(n) || 1;
  for (let d = 0; d < out.length; d++) out[d] /= n;
  return out;
}

// Scryfall's picture of a printing (front or back face).
export function printingImage(id: string, face: number, size: "small" | "normal" = "normal"): string {
  return `https://cards.scryfall.io/${size}/${face === 1 ? "back" : "front"}/${id[0]}/${id[1]}/${id}.jpg`;
}
