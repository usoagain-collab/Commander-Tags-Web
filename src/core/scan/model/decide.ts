// Scanner v0.1: when is the scanner sure? Each sharp frame gives a fingerprint; the last few frames of the same card
// are averaged (pooling), and the card counts as found once the averaged fingerprint's best artwork is clearly ahead
// of the next one and the single frames mostly agree. Numbers from ml/scripts/export_web.py on David's labeled frames
// (Nov 29, 2026). Pure code, tested in model.test.ts.

import { pool, topArtworks, similarities, type ArtworkHit, type Catalog } from "./catalog";

export const DECIDE = {
  pool: 5, // frames averaged
  minFrames: 3, // frames before it may decide on its own
  sureGap: 0.08, // averaged best artwork ahead of the next by this much
  agree: 2, // of the last 3 single frames, this many pick the same artwork
  giveUpMs: 6000, // after this long with a card in view, show the candidates anyway
  present: 0, // corner finder's "a card is here" logit must be above this
};

export interface Look {
  fp: Float32Array;
  art: number; // single frame's best artwork
  at: number; // ms
}

export interface Verdict {
  hits: ArtworkHit[]; // from the averaged fingerprint
  sims: Float32Array;
  gap: number;
  agree: number; // of the last 3 frames
  frames: number;
  sure: boolean;
}

export function judge(cat: Catalog, looks: Look[]): Verdict | null {
  const recent = looks.slice(-DECIDE.pool);
  const fp = pool(recent.map((l) => l.fp));
  if (!fp) return null;
  const sims = similarities(cat, fp);
  const hits = topArtworks(cat, sims, 6);
  if (!hits.length) return null;
  const gap = hits.length > 1 ? hits[0].score - hits[1].score : 1;
  const agree = looks.slice(-3).filter((l) => l.art === hits[0].art).length;
  const sure = looks.length >= DECIDE.minFrames && gap >= DECIDE.sureGap && agree >= DECIDE.agree;
  return { hits, sims, gap, agree, frames: looks.length, sure };
}

// pass 2 of the corner finder: a 2:3 portrait box (x, y, w, h, frame pixels) around the first pass's corners, in which
// the card's longer side fills 80%. Same as ml/scanner/refine.py crop_box.
export function cropBox(quad: [number, number][], fill = 0.8): { x: number; y: number; w: number; h: number } {
  const xs = quad.map((p) => p[0]);
  const ys = quad.map((p) => p[1]);
  const lo = [Math.min(...xs), Math.min(...ys)];
  const hi = [Math.max(...xs), Math.max(...ys)];
  const cx = (lo[0] + hi[0]) / 2;
  const cy = (lo[1] + hi[1]) / 2;
  const bw = hi[0] - lo[0];
  const bh = hi[1] - lo[1];
  const h = Math.max(bh / fill, ((bw / fill) * 384) / 256);
  const w = (h * 256) / 384;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

// The card's width in frame pixels (average of its top and bottom edges).
export function quadWidth(q: [number, number][]): number {
  return (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2;
}
