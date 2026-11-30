// Scanner v0.2 (Nov 29, 2026): which printing of the winning artwork is this?
//
// Same-art printings differ only in small details: the collector line in the bottom corner (set code, number,
// foil star, The List's icon), the copyright line, the set symbol, sometimes the frame. The fingerprint (224 px
// wide) can't see those, so the flat photo is compared with each candidate's clean Scryfall picture at 488 × 680,
// only where the candidates differ. Works on old cards too (no set code in the corner before 2015).
//
// Port of ml/scanner/printing.py (the reference, with the reasons for each step); keep them in step. Two changes for
// speed, checked against the Python on the dev frames: the alignment search steps 2 px and then refines, and tile
// pairs that already match at no shift skip the shift search (a shift can only raise the match). Pure code on gray
// pixel arrays; the browser side (pictures, flattening) is in model-scanner.tsx. Tested in model.test.ts.

export const PW = 488;
export const PH = 680;
const TILE = 24;
const STRIDE = 12;
const REST_STRIDE = 24;
const EDGE = 0.025;
const BLUR = 1.0;
const HIGHPASS = 4.0;
const ALIGN_STRIDE = 40;
const SEARCH = 24;
const MIN_TEXTURE = 0.01;
const MIN_MATCH = 0.4;
const SHIFT = 30;
const ALIGN_STEP = 2; // searches step this many px, then look around the best (speed; same answers on dev)
const PLAY_STEP = 2;
const PLAY = 4;
const TPL_PLAY = 4;
const MIN_DIFFER = 0.05;
const BOTTOM_BAND = 0.86;
const BOTTOM_SHARE = 0.7;
export const PRINTING_MAX_CANDIDATES = 12; // 8 left out the right printing of much-reprinted cards (David's phone batch, Nov 29, 2026)

// A gray picture, values 0..1, row by row.
export interface Gray {
  w: number;
  h: number;
  px: Float32Array;
}

// RGBA bytes -> gray 0..1 (same weights as the Python).
export function toGray(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Gray {
  const px = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) px[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255;
  return { w, h, px };
}

function blur(g: Gray, s: number): Gray {
  const k = Math.floor(s * 3) * 2 + 1;
  const r = (k - 1) / 2;
  const ker = new Float32Array(k);
  let sum = 0;
  for (let i = 0; i < k; i++) sum += ker[i] = Math.exp(-((i - r) ** 2) / (2 * s * s));
  for (let i = 0; i < k; i++) ker[i] /= sum;
  const { w, h } = g;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = 0; i < k; i++) a += ker[i] * g.px[row + Math.min(w - 1, Math.max(0, x + i - r))];
      tmp[row + x] = a;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = 0; i < k; i++) a += ker[i] * tmp[Math.min(h - 1, Math.max(0, y + i - r)) * w + x];
      out[y * w + x] = a;
    }
  }
  return { w, h, px: out };
}

// Gray 488 × 680 -> detail (picture minus a blurred copy). `clean`: a Scryfall picture, blurred a little first to
// look like a photo.
export function detail(g: Gray, clean: boolean): Gray {
  if (g.w !== PW || g.h !== PH) throw new Error("printing: pictures must be 488 × 680");
  const base = clean ? blur(g, BLUR) : g;
  const low = blur(base, HIGHPASS);
  const px = new Float32Array(PW * PH);
  for (let i = 0; i < px.length; i++) px[i] = base.px[i] - low.px[i];
  return { w: PW, h: PH, px };
}

function tiles(stride: number): [number, number][] {
  const x0 = Math.floor(PW * EDGE);
  const y0 = Math.floor(PH * EDGE);
  const out: [number, number][] = [];
  for (let y = y0; y <= PH - y0 - TILE; y += stride) for (let x = x0; x <= PW - x0 - TILE; x += stride) out.push([x, y]);
  return out;
}

// Tiles that may vote: every 12 px in the bottom band, every 24 px elsewhere (the rest of the card's vote is an
// average, so fewer tiles barely change it, and it's most of the work).
function votingTiles(): [number, number][] {
  return tiles(STRIDE).filter(([x, y]) => (y + TILE / 2) / PH > BOTTOM_BAND || (x % REST_STRIDE === tiles(STRIDE)[0][0] % REST_STRIDE && y % REST_STRIDE === tiles(STRIDE)[0][1] % REST_STRIDE));
}

// A tile cut from a picture, mean taken off, with its length (for correlation).
interface Tile {
  v: Float32Array;
  norm: number;
  std: number;
}
function cut(g: Gray, x: number, y: number): Tile {
  const n = TILE * TILE;
  const v = new Float32Array(n);
  let m = 0;
  for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) m += v[j * TILE + i] = g.px[(y + j) * g.w + x + i];
  m /= n;
  let ss = 0;
  for (let i = 0; i < n; i++) {
    v[i] -= m;
    ss += v[i] * v[i];
  }
  return { v, norm: Math.max(1e-6, Math.sqrt(ss)), std: Math.sqrt(ss / (n - 1)) };
}

// A picture with a border of copied edge pixels (so searches near the edge read the nearest edge pixel, like the
// Python's replicate padding) and running sums of its values and squares (so each correlation only needs one
// multiply-add per pixel).
interface Padded {
  pad: number;
  stride: number;
  px: Float32Array;
  i1: Float64Array; // (stride + 1) × (rows + 1)
  i2: Float64Array;
}
function padded(g: Gray, pad: number): Padded {
  const stride = g.w + 2 * pad;
  const rows = g.h + 2 * pad;
  const px = new Float32Array(stride * rows);
  for (let y = 0; y < rows; y++) {
    const sy = Math.min(g.h - 1, Math.max(0, y - pad)) * g.w;
    for (let x = 0; x < stride; x++) px[y * stride + x] = g.px[sy + Math.min(g.w - 1, Math.max(0, x - pad))];
  }
  const iw = stride + 1;
  const i1 = new Float64Array(iw * (rows + 1));
  const i2 = new Float64Array(iw * (rows + 1));
  for (let y = 0; y < rows; y++) {
    let r1 = 0;
    let r2 = 0;
    for (let x = 0; x < stride; x++) {
      const p = px[y * stride + x];
      r1 += p;
      r2 += p * p;
      i1[(y + 1) * iw + x + 1] = i1[y * iw + x + 1] + r1;
      i2[(y + 1) * iw + x + 1] = i2[y * iw + x + 1] + r2;
    }
  }
  return { pad, stride, px, i1, i2 };
}

const N = TILE * TILE;

// Correlation of a tile with the picture at top-left (x, y), picture coordinates (may reach into the border).
function zncc(g: Padded, t: Tile, x: number, y: number): number {
  const X = x + g.pad;
  const Y = y + g.pad;
  const { stride, px } = g;
  const tv = t.v;
  let dot = 0;
  for (let j = 0; j < TILE; j++) {
    let o = (Y + j) * stride + X;
    let q = j * TILE;
    for (let i = 0; i < TILE; i++) dot += px[o++] * tv[q++];
  }
  const iw = stride + 1;
  const a = Y * iw + X;
  const b = (Y + TILE) * iw + X;
  const s1 = g.i1[b + TILE] - g.i1[b] - g.i1[a + TILE] + g.i1[a];
  const s2 = g.i2[b + TILE] - g.i2[b] - g.i2[a + TILE] + g.i2[a];
  const v = Math.max(1e-6, s2 - (s1 * s1) / N);
  return dot / (Math.sqrt(v) * t.norm);
}

// Best correlation within ±r px of (x, y); `step` > 1 searches coarsely, then refines around the best.
function best(g: Padded, t: Tile, x: number, y: number, r: number, step = 1): { s: number; dx: number; dy: number } {
  let out = { s: -Infinity, dx: 0, dy: 0 };
  for (let dy = -r; dy <= r; dy += step) {
    for (let dx = -r; dx <= r; dx += step) {
      const s = zncc(g, t, x + dx, y + dy);
      if (s > out.s) out = { s, dx, dy };
    }
  }
  if (step > 1) {
    const c = out;
    for (let dy = c.dy - step + 1; dy <= c.dy + step - 1; dy++) {
      for (let dx = c.dx - step + 1; dx <= c.dx + step - 1; dx++) {
        if (Math.abs(dx) > r || Math.abs(dy) > r || (dx === c.dx && dy === c.dy)) continue;
        const s = zncc(g, t, x + dx, y + dy);
        if (s > out.s) out = { s, dx, dy };
      }
    }
  }
  return out;
}

// Weighted least squares homography from point pairs (8 unknowns, normal equations).
function fitHomography(src: [number, number][], dst: [number, number][], w: number[]): number[] | null {
  const A = Array.from({ length: 8 }, () => new Float64Array(8));
  const b = new Float64Array(8);
  const add = (row: number[], rhs: number, wt: number) => {
    for (let i = 0; i < 8; i++) {
      b[i] += wt * wt * row[i] * rhs;
      for (let j = 0; j < 8; j++) A[i][j] += wt * wt * row[i] * row[j];
    }
  };
  src.forEach(([x, y], k) => {
    const [u, v] = dst[k];
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u, w[k]);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v, w[k]);
  });
  // Gaussian elimination with partial pivoting
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < 8; r++) {
      const f = A[r][c] / A[c][c];
      for (let j = c; j < 8; j++) A[r][j] -= f * A[c][j];
      b[r] -= f * b[c];
    }
  }
  const h = new Array(8).fill(0);
  for (let r = 7; r >= 0; r--) {
    let s = b[r];
    for (let j = r + 1; j < 8; j++) s -= A[r][j] * h[j];
    h[r] = s / A[r][r];
  }
  return [...h, 1];
}

function apply(H: number[], x: number, y: number): [number, number] {
  const z = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / z, (H[3] * x + H[4] * y + H[5]) / z];
}

const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// How the photo sits against the pictures: picture px -> photo px.
function where(p: Padded, mean: Gray): number[] {
  const src: [number, number][] = [];
  const dst: [number, number][] = [];
  const w0: number[] = [];
  const c = TILE / 2;
  for (const [x, y] of tiles(ALIGN_STRIDE)) {
    const t = cut(mean, x, y);
    if (t.std < MIN_TEXTURE) continue;
    const m = best(p, t, x, y, SEARCH, ALIGN_STEP);
    if (m.s < MIN_MATCH) continue;
    src.push([x + c, y + c]);
    dst.push([x + c + m.dx, y + c + m.dy]);
    w0.push(m.s);
  }
  if (src.length < 6) return IDENT;
  let w = [...w0];
  let H: number[] = IDENT;
  for (let it = 0; it < 4; it++) {
    const fit = fitHomography(src, dst, w);
    if (!fit) return IDENT;
    H = fit;
    const r = src.map(([x, y], k) => {
      const [u, v] = apply(H, x, y);
      return Math.hypot(u - dst[k][0], v - dst[k][1]);
    });
    const sorted = [...r].sort((a, b) => a - b);
    const med = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : sorted[sorted.length / 2 - 1]; // torch's lower median
    const lim = Math.max(3, med * 2.5);
    const keep = r.map((v) => v < lim);
    if (keep.filter(Boolean).length < 6) return IDENT;
    w = w0.map((v, k) => (keep[k] ? v : 0));
  }
  return H;
}

export interface PrintingPick {
  scores: number[]; // per candidate, higher = better
  best: number;
  margin: number; // best minus the next
  tiles: number; // tiles that voted
}

// photos: the flat card from one or more frames (detail pictures); templates: the candidates' clean pictures
// (detail pictures). With several frames each frame votes and the scores add up.
export function pickPrinting(photos: Gray[], templates: Gray[], opts: VoteOptions = {}): PrintingPick {
  return votePrinting(preparePrinting(templates), photos, opts);
}

// The part that depends only on the candidates (their pictures, the average picture for alignment, and the tiles
// where they differ). It can be made while the scanner is still deciding, and reused for every frame.
export interface PrintingPrep {
  k: number;
  mean: Gray;
  voting: { x: number; y: number; dis: number; bottom: boolean; tl: Tile[] }[];
}
export function preparePrinting(templates: Gray[]): PrintingPrep {
  const k = templates.length;
  const mean: Gray = { w: PW, h: PH, px: new Float32Array(PW * PH) };
  if (k <= 1) return { k, mean, voting: [] };
  const tp = templates.map((t) => padded(t, TPL_PLAY));
  for (const t of templates) for (let i = 0; i < mean.px.length; i++) mean.px[i] += t.px[i] / k;
  const voting: PrintingPrep["voting"] = [];
  for (const [x, y] of votingTiles()) {
    const tl = templates.map((t) => cut(t, x, y));
    let dis = 0;
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k; j++) {
        if (i === j) continue;
        const at0 = zncc(tp[j], tl[i], x, y);
        if (1 - at0 <= dis || at0 >= 1 - MIN_DIFFER) continue; // a shift can only raise the match
        dis = Math.max(dis, 1 - best(tp[j], tl[i], x, y, TPL_PLAY).s);
      }
    }
    if (dis >= MIN_DIFFER) voting.push({ x, y, dis, bottom: (y + TILE / 2) / PH > BOTTOM_BAND, tl });
  }
  return { k, mean, voting };
}

export interface VoteOptions {
  // find each tile's place once with the candidates' average tile, then let each candidate move 1 px around it
  // (instead of each candidate searching ±4 px on its own): about 3 times less work
  shared?: boolean;
}

// Each frame votes; the scores add up.
export function votePrinting(prep: PrintingPrep, photos: Gray[], opts: VoteOptions = {}): PrintingPick {
  const { k, voting, mean } = prep;
  if (k <= 1 || !photos.length) return { scores: new Array(Math.max(k, 1)).fill(1), best: 0, margin: 1, tiles: 0 };
  const total = new Array(k).fill(0);
  if (!voting.length) return { scores: total, best: 0, margin: 0, tiles: 0 };
  const meanTiles = opts.shared ? voting.map((v) => cut(mean, v.x, v.y)) : null;
  for (const raw of photos) {
    const photo = padded(raw, SHIFT + PLAY + 2);
    const H = where(photo, mean);
    const vb = new Array(k).fill(0);
    const vr = new Array(k).fill(0);
    let nb = 0;
    let nr = 0;
    const c = TILE / 2;
    voting.forEach((v, n) => {
      const [u, w] = apply(H, v.x + c, v.y + c);
      let ox = Math.max(-SHIFT, Math.min(SHIFT, Math.round(u - (v.x + c))));
      let oy = Math.max(-SHIFT, Math.min(SHIFT, Math.round(w - (v.y + c))));
      let sc: number[];
      if (meanTiles) {
        const m = best(photo, meanTiles[n], v.x + ox, v.y + oy, PLAY, PLAY_STEP);
        ox += m.dx;
        oy += m.dy;
        sc = v.tl.map((t) => best(photo, t, v.x + ox, v.y + oy, 1).s);
      } else {
        sc = v.tl.map((t) => best(photo, t, v.x + ox, v.y + oy, PLAY, PLAY_STEP).s);
      }
      const avg = sc.reduce((a, b) => a + b, 0) / k;
      const d = Math.max(v.dis, MIN_DIFFER);
      const into = v.bottom ? vb : vr;
      sc.forEach((s, i) => (into[i] += Math.max(-1, Math.min(1, (s - avg) / d))));
      if (v.bottom) nb++;
      else nr++;
    });
    for (let i = 0; i < k; i++) {
      const b = vb[i] / Math.max(nb, 1);
      const r = vr[i] / Math.max(nr, 1);
      total[i] += nr === 0 ? b : nb === 0 ? r : BOTTOM_SHARE * b + (1 - BOTTOM_SHARE) * r;
    }
  }
  const order = total.map((_, i) => i).sort((a, b) => total[b] - total[a]);
  return { scores: total, best: order[0], margin: total[order[0]] - total[order[1]], tiles: voting.length };
}

// Which printings to compare: the artwork's printings, best fingerprint score first, in the scanner's language
// when there are any (Spanish and English printings of one artwork differ in their rules text, not their look),
// at most PRINTING_MAX_CANDIDATES.
export function printingCandidates<T extends { lang: string }>(rows: T[], lang = "en"): T[] {
  const same = rows.filter((r) => r.lang === lang);
  return (same.length ? same : rows).slice(0, PRINTING_MAX_CANDIDATES);
}
