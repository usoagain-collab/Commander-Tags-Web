// Scanner v0.1 in the browser (Nov 29, 2026): loads the two models and the catalog, and turns one video frame into
// corners and a fingerprint. Browser-only (canvas, WebGPU, Cache Storage).
//
// - The models run with onnxruntime-web, loaded from the jsDelivr CDN on first use (like Tesseract), on WebGPU when the
//   phone has it, else on WebAssembly (one thread: the site isn't cross-origin isolated, which would break Scryfall
//   pictures). Phone tests (Nov 27, 2026): fp16 on WebGPU 110-189 ms a run, on WebAssembly 209-332 ms.
// - Files come from Cloudflare R2 (scripts/upload-scanner-r2.mjs), or the Supabase bucket "scanner" as a fallback, and
//   are kept in the browser's Cache Storage, so they download once per version (about 50 MB since v0.1.1).

import { homography, warp, type Pt } from "@/core/scan/image";
import { readCatalog, type Catalog } from "@/core/scan/model/catalog";
import { cropBox, quadWidth } from "@/core/scan/model/decide";
import { expandQ8 } from "@/core/scan/model/q8";

export const SCANNER_VERSION = "v0.1.1";
const ORT_VERSION = "1.23.2";
const ORT_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
const CACHE = "deck-genome-scanner";

// Files live on Cloudflare R2 (free egress) when NEXT_PUBLIC_SCANNER_BASE_URL is set (the bucket's public address),
// else in the public Supabase Storage bucket "scanner" (counts toward Supabase's 5 GB a month egress).
export function scannerBase(): string {
  const r2 = process.env.NEXT_PUBLIC_SCANNER_BASE_URL?.replace(/\/+$/, "");
  if (r2) return `${r2}/${SCANNER_VERSION}/`;
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/scanner/${SCANNER_VERSION}/`;
}

// The few parts of onnxruntime-web used here (its own types would need the whole package installed).
interface OrtTensor {
  data: Float32Array;
  dims: readonly number[];
}
interface OrtSession {
  run(feeds: Record<string, OrtTensor>): Promise<Record<string, OrtTensor>>;
  release(): Promise<void>;
}
interface Ort {
  env: { wasm: { wasmPaths: string; numThreads: number }; logLevel?: string };
  Tensor: new (type: "float32", data: Float32Array, dims: number[]) => OrtTensor;
  InferenceSession: { create(model: Uint8Array, opts: Record<string, unknown>): Promise<OrtSession> };
}

// A model file plus, for the packed recognizer, its rebuilt fp16 weights (ONNX external data).
interface ModelBytes {
  model: ArrayBuffer;
  weights?: { path: string; data: Uint8Array };
}

// Two separate copies of onnxruntime: the WebGPU build and the plain WebAssembly build. If WebGPU setup hangs on a
// computer's graphics driver, that copy can stay stuck mid-setup, so the WebAssembly fallback uses its own copy.
const ortPromises: Partial<Record<"webgpu" | "wasm", Promise<Ort>>> = {};
function loadOrt(kind: "webgpu" | "wasm"): Promise<Ort> {
  let p = ortPromises[kind];
  if (!p) {
    const file = kind === "webgpu" ? "ort.webgpu.min.mjs" : "ort.wasm.min.mjs";
    p = (import(/* webpackIgnore: true */ `${ORT_BASE}${file}`) as Promise<Ort & { default?: Ort }>).then((m) => {
      const ort = (m.default ?? m) as Ort;
      ort.env.wasm.wasmPaths = ORT_BASE;
      ort.env.wasm.numThreads = 1;
      ort.env.logLevel = "error";
      return ort;
    });
    ortPromises[kind] = p;
    p.catch(() => delete ortPromises[kind]);
  }
  return p;
}

export type Progress = (label: string, done: number, total: number) => void;
export type Stage = (text: string) => void;

// One file, from the browser's cache when it's there, else downloaded (with progress) and cached.
async function fetchFile(url: string, label: string, progress: Progress): Promise<ArrayBuffer> {
  const cache = typeof caches !== "undefined" ? await caches.open(CACHE).catch(() => null) : null;
  const hit = await cache?.match(url);
  if (hit) {
    const buf = await hit.arrayBuffer();
    progress(label, buf.byteLength, buf.byteLength);
    return buf;
  }
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Couldn't download ${label} (HTTP ${res.status}).`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let done = 0;
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    parts.push(value);
    done += value.length;
    progress(label, done, total || done);
  }
  const out = new Uint8Array(done);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  await cache?.put(url, new Response(out, { headers: { "content-type": "application/octet-stream" } })).catch(() => {});
  return out.buffer;
}

// Remove files the browser kept that the current manifest no longer names (they're big).
async function dropOthers(keep: Set<string>): Promise<void> {
  if (typeof caches === "undefined") return;
  const cache = await caches.open(CACHE).catch(() => null);
  if (!cache) return;
  for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
}

interface Manifest {
  version: string;
  recognizer: string;
  corners: string;
  catalog: string;
  recognizerWeights?: string; // v0.1.1+: recognizer.q8, expanded on the phone (see q8.ts)
  hashes?: Record<string, string>;
}

export interface FrameResult {
  quad: Pt[] | null; // frame pixels, card's own top-left first, clockwise
  present: number; // logit
  fp: Float32Array | null; // fingerprint (128, length 1)
  flat: ImageData | null; // what the recognizer saw (224 × 308)
  ms: { corners: number; recognize: number };
}

export interface Scanner {
  catalog: Catalog;
  backend: "webgpu" | "wasm";
  frame(src: CanvasImageSource, w: number, h: number): Promise<FrameResult>;
  release(): Promise<void>;
}

const CORNER_W = 256;
const CORNER_H = 384;
export const FLAT_W = 224;
export const FLAT_H = 308;

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

// RGB pixels -> 1 × 3 × h × w floats 0..1.
function toChw(img: ImageData): Float32Array {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    out[i] = data[i * 4] / 255;
    out[n + i] = data[i * 4 + 1] / 255;
    out[2 * n + i] = data[i * 4 + 2] / 255;
  }
  return out;
}

async function session(ort: Ort, m: ModelBytes, gpu: boolean): Promise<OrtSession> {
  return ort.InferenceSession.create(new Uint8Array(m.model), {
    executionProviders: [gpu ? "webgpu" : "wasm"],
    graphOptimizationLevel: "all",
    ...(m.weights ? { externalData: [m.weights] } : {}),
  });
}

const GPU_SETUP_MS = 30_000; // David's desktop (AMD, Chrome): under a second for both

// let the screen show the newest step before a long piece of work
const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timed out")), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export async function loadScanner(progress: Progress, stage: Stage = () => {}): Promise<Scanner> {
  stage("Downloading…");
  const base = scannerBase();
  const res = await fetch(`${base}manifest.json`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Couldn't read the scanner's file list (HTTP ${res.status}).`);
  const m = (await res.json()) as Manifest;
  const url = (file: string) => `${base}${file}?h=${m.hashes?.[file] ?? "0"}`;
  const urls = [url(m.recognizer), url(m.corners), url(m.catalog), ...(m.recognizerWeights ? [url(m.recognizerWeights)] : [])];
  void dropOthers(new Set(urls));
  const hasGpu = typeof navigator !== "undefined" && "gpu" in navigator;
  const [gpuOrt, recModel, cornerModel, catBuf, packed] = await Promise.all([
    hasGpu ? loadOrt("webgpu").catch(() => null) : Promise.resolve(null),
    fetchFile(urls[0], "recognizer", progress),
    fetchFile(urls[1], "corner finder", progress),
    fetchFile(urls[2], "catalog", progress),
    m.recognizerWeights ? fetchFile(urls[3], "recognizer weights", progress) : Promise.resolve(null),
  ]);
  stage("Unpacking the recognizer…");
  await nextFrame();
  const recBuf: ModelBytes = { model: recModel, ...(packed ? { weights: { path: "recognizer.weights", data: expandQ8(packed) } } : {}) };
  const cornerBuf: ModelBytes = { model: cornerModel };
  stage("Reading the card catalog…");
  await nextFrame();
  const catalog = readCatalog(catBuf);
  let gpu = !!gpuOrt;
  let ort: Ort;
  let rec: OrtSession;
  let corners: OrtSession;
  try {
    if (!gpuOrt) throw new Error("no WebGPU");
    stage("Starting the models on your graphics card…");
    // Some computers' graphics drivers never answer while WebGPU builds the models; don't wait on them forever.
    rec = await withTimeout(session(gpuOrt, recBuf, true), GPU_SETUP_MS);
    corners = await withTimeout(session(gpuOrt, cornerBuf, true), GPU_SETUP_MS);
    ort = gpuOrt;
  } catch {
    gpu = false;
    stage("Starting the models without the graphics card (slower)…");
    ort = await loadOrt("wasm");
    rec = await session(ort, recBuf, false);
    corners = await session(ort, cornerBuf, false);
  }
  stage("Ready");

  const small = canvas(CORNER_W, CORNER_H);
  const sctx = small.getContext("2d", { willReadFrequently: true })!;
  sctx.imageSmoothingQuality = "high";
  const big = canvas(1, 1);
  const bctx = big.getContext("2d", { willReadFrequently: true })!;

  // the corner finder on box (frame pixels) of the source, stretched to 256 × 384; corners back in frame pixels
  async function findCorners(src: CanvasImageSource, w: number, h: number, box: { x: number; y: number; w: number; h: number }) {
    sctx.fillStyle = "#000";
    sctx.fillRect(0, 0, CORNER_W, CORNER_H);
    // the part of the box inside the frame (outside stays black)
    const x0 = Math.max(0, box.x);
    const y0 = Math.max(0, box.y);
    const x1 = Math.min(w, box.x + box.w);
    const y1 = Math.min(h, box.y + box.h);
    if (x1 > x0 && y1 > y0) {
      const kx = CORNER_W / box.w;
      const ky = CORNER_H / box.h;
      sctx.drawImage(src, x0, y0, x1 - x0, y1 - y0, (x0 - box.x) * kx, (y0 - box.y) * ky, (x1 - x0) * kx, (y1 - y0) * ky);
    }
    const t = new ort.Tensor("float32", toChw(sctx.getImageData(0, 0, CORNER_W, CORNER_H)), [1, 3, CORNER_H, CORNER_W]);
    const out = await run("corners", { image: t });
    const c = out.corners.data;
    const quad: Pt[] = [0, 1, 2, 3].map((i) => [box.x + c[i * 2] * box.w, box.y + c[i * 2 + 1] * box.h]);
    return { quad, present: out.present.data[0] };
  }

  // The corner finder was trained on upright phone frames (taller than wide), stretched to 2:3. A computer's webcam
  // gives a wide 16:9 frame, which stretched to 2:3 squeezes the card to a third of its width, so the finder misses
  // it and the recognizer sees junk. For wide frames look at an unstretched 2:3 box instead: the middle of the frame
  // at full height (where people hold the card), and the whole width with black above and below; keep the surer one.
  // The box that last found a card is tried first, and the other only when it finds none, so a card held still costs
  // one pass here instead of two (it matters without a graphics card, where every pass blocks the page).
  let wideFirst = false;
  async function firstLook(src: CanvasImageSource, w: number, h: number) {
    if (w * 3 <= h * 2 * 1.15) return findCorners(src, w, h, { x: 0, y: 0, w, h });
    const boxes = [
      { x: (w - (h * 2) / 3) / 2, y: 0, w: (h * 2) / 3, h },
      { x: 0, y: (h - w * 1.5) / 2, w, h: w * 1.5 },
    ];
    const order = wideFirst ? [1, 0] : [0, 1];
    const a = await findCorners(src, w, h, boxes[order[0]]);
    if (a.present > 0) return a;
    const b = await findCorners(src, w, h, boxes[order[1]]);
    if (b.present > a.present) {
      wideFirst = order[1] === 1;
      return b;
    }
    return a;
  }

  // flatten the card to 224 × 308: first shrink its area so the card is about 270 px wide (no skipped pixels), then warp
  function flatten(src: CanvasImageSource, w: number, h: number, quad: Pt[]): ImageData {
    const xs = quad.map((p) => p[0]);
    const ys = quad.map((p) => p[1]);
    const bx = Math.max(0, Math.floor(Math.min(...xs)) - 2);
    const by = Math.max(0, Math.floor(Math.min(...ys)) - 2);
    const bw = Math.min(w, Math.ceil(Math.max(...xs)) + 2) - bx;
    const bh = Math.min(h, Math.ceil(Math.max(...ys)) + 2) - by;
    const f = Math.min(1, (1.2 * FLAT_W) / Math.max(1, quadWidth(quad)));
    big.width = Math.max(1, Math.round(bw * f));
    big.height = Math.max(1, Math.round(bh * f));
    bctx.imageSmoothingQuality = "high";
    bctx.drawImage(src, bx, by, bw, bh, 0, 0, big.width, big.height);
    const px = bctx.getImageData(0, 0, big.width, big.height);
    const to = quad.map(([x, y]) => [(x - bx) * f, (y - by) * f]) as [Pt, Pt, Pt, Pt];
    const data = warp(px, homography(FLAT_W, FLAT_H, to), FLAT_W, FLAT_H);
    return new ImageData(new Uint8ClampedArray(data), FLAT_W, FLAT_H);
  }

  // Some WebGPU drivers refuse a shader on the first real run; then start again on WebAssembly, once.
  async function run(which: "rec" | "corners", feeds: Record<string, OrtTensor>) {
    try {
      return await (which === "rec" ? rec : corners).run(feeds);
    } catch (e) {
      if (!gpu) throw e;
      gpu = false;
      scanner.backend = "wasm";
      void rec.release().catch(() => {});
      void corners.release().catch(() => {});
      ort = await loadOrt("wasm");
      rec = await session(ort, recBuf, false);
      corners = await session(ort, cornerBuf, false);
      // tensors belong to the copy of onnxruntime that made them
      const again: Record<string, OrtTensor> = {};
      for (const [k, t] of Object.entries(feeds)) again[k] = new ort.Tensor("float32", t.data, [...t.dims]);
      return (which === "rec" ? rec : corners).run(again);
    }
  }

  const scanner: Scanner = {
    catalog,
    backend: gpu ? "webgpu" : "wasm",
    async frame(src, w, h) {
      const t0 = performance.now();
      const first = await firstLook(src, w, h);
      let quad = first.quad;
      let present = first.present;
      if (present > -2) {
        const second = await findCorners(src, w, h, cropBox(quad));
        quad = second.quad;
        present = Math.max(present, second.present);
      }
      const t1 = performance.now();
      if (present <= 0 || quadWidth(quad) < 60) return { quad: present > 0 ? quad : null, present, fp: null, flat: null, ms: { corners: t1 - t0, recognize: 0 } };
      const flat = flatten(src, w, h, quad);
      const out = await run("rec", { image: new ort.Tensor("float32", toChw(flat), [1, 3, FLAT_H, FLAT_W]) });
      const fp = new Float32Array(out.fingerprint.data);
      return { quad, present, fp, flat, ms: { corners: t1 - t0, recognize: performance.now() - t1 } };
    },
    async release() {
      await Promise.allSettled([rec.release(), corners.release()]);
    },
  };
  return scanner;
}
