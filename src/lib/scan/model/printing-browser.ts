// The printing step's browser side (Nov 29, 2026): the candidates' Scryfall pictures and the card flattened from
// the kept frames, both as gray 488 × 680, handed to printing.worker.ts. Browser-only (canvas, Worker).
import { homography, warp, type Pt } from "@/core/scan/image";
import { quadWidth } from "@/core/scan/model/decide";
import { printingImage } from "@/core/scan/model/catalog";
import { PH, PW, toGray, withPromoPrior } from "@/core/scan/model/printing";
import type { PrintingAnswer, PrintingJob } from "./printing.worker";

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

// A Scryfall picture (CORS allowed by its image server), stretched to 488 × 680, gray.
export async function pictureGray(url: string): Promise<Float32Array> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.src = url;
  await img.decode();
  const c = canvas(PW, PH);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, PW, PH);
  return toGray(ctx.getImageData(0, 0, PW, PH).data, PW, PH).px;
}

// The card in one kept frame (corners 0..1 of the frame, card's own top-left first), flattened to 488 × 680, gray.
// Same steps as the recognizer's flatten in runtime.ts: shrink the card's area first if it is much bigger, then warp.
export function flattenGray(src: CanvasImageSource, w: number, h: number, corners: [number, number][]): Float32Array {
  const quad = corners.map(([x, y]) => [x * w, y * h]) as Pt[];
  const xs = quad.map((p) => p[0]);
  const ys = quad.map((p) => p[1]);
  const bx = Math.max(0, Math.floor(Math.min(...xs)) - 2);
  const by = Math.max(0, Math.floor(Math.min(...ys)) - 2);
  const bw = Math.max(1, Math.min(w, Math.ceil(Math.max(...xs)) + 2) - bx);
  const bh = Math.max(1, Math.min(h, Math.ceil(Math.max(...ys)) + 2) - by);
  const f = Math.min(1, (1.2 * PW) / Math.max(1, quadWidth(quad)));
  const c = canvas(Math.max(1, Math.round(bw * f)), Math.max(1, Math.round(bh * f)));
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, bx, by, bw, bh, 0, 0, c.width, c.height);
  const px = ctx.getImageData(0, 0, c.width, c.height);
  const to = quad.map(([x, y]) => [(x - bx) * f, (y - by) * f]) as [Pt, Pt, Pt, Pt];
  return toGray(warp(px, homography(PW, PH, to), PW, PH), PW, PH).px;
}

// The candidates' pictures, kept for the visit (a much-reprinted card shows up again and again).
const pictures = new Map<string, Promise<Float32Array>>();
const KEEP_PICTURES = 80;
function cachedPicture(url: string): Promise<Float32Array> {
  let p = pictures.get(url);
  if (!p) {
    p = pictureGray(url);
    p.catch(() => pictures.delete(url));
    pictures.set(url, p);
    while (pictures.size > KEEP_PICTURES) pictures.delete(pictures.keys().next().value as string);
  }
  return p;
}

export interface PrintingCandidate {
  id: string;
  face: number;
  promo?: boolean; // a promo twin: starts a little behind (withPromoPrior)
}
const tag = (c: PrintingCandidate) => `${c.id}/${c.face}`;
// The same printings in a fixed order, so the key (and the worker's prep) doesn't change when the fingerprint
// reorders them from one frame to the next.
const canonical = (cands: PrintingCandidate[]) => [...cands].sort((a, b) => (tag(a) < tag(b) ? -1 : 1));
const keyOf = (sorted: PrintingCandidate[]) => sorted.map(tag).join(",");
const urlOf = (c: PrintingCandidate) => printingImage(c.id, c.face, "normal");

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, (a: PrintingAnswer) => void>();
const prepped = new Set<string>(); // keys whose prep was sent to the worker

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./printing.worker.ts", import.meta.url));
    worker.onmessage = (e: MessageEvent<PrintingAnswer>) => {
      waiting.get(e.data.id)?.(e.data);
      waiting.delete(e.data.id);
    };
    worker.onerror = (e) => {
      for (const [id, done] of waiting) done({ id, error: e.message || "The printing check stopped." });
      waiting.clear();
      prepped.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

// Start early: while the scanner is still deciding, fetch the leading artwork's printings and let the worker do the
// part that depends only on them. Calling it again for the same candidates does nothing.
let warming = "";
export function warmPrinting(given: PrintingCandidate[]): void {
  if (given.length < 2) return;
  const cands = canonical(given);
  const key = keyOf(cands);
  if (key === warming || prepped.has(key)) return;
  warming = key;
  void Promise.all(cands.map((c) => cachedPicture(urlOf(c))))
    .then((pics) => {
      if (prepped.has(key)) return;
      prepped.add(key);
      while (prepped.size > 4) prepped.delete(prepped.values().next().value as string);
      // copies: the cache keeps the originals, the worker gets its own
      const templates = pics.map((p) => p.slice());
      const job: PrintingJob = { type: "prep", key, templates };
      getWorker().postMessage(job, templates.map((t) => t.buffer));
    })
    .catch(() => {})
    .finally(() => {
      if (warming === key) warming = "";
    });
}

// Hand the worker a frame to vote on in the background, once the candidates' prep is on its way. `fid` names the
// frame; `flat` is its card flattened to gray 488 × 680 (flattenGray), not given away (a copy goes).
export function feedPrintingFrame(fid: number, flat: Float32Array, given: PrintingCandidate[]): void {
  if (given.length < 2) return;
  const key = keyOf(canonical(given));
  if (!prepped.has(key)) return;
  const photo = flat.slice();
  const job: PrintingJob = { type: "frame", key, frame: { fid, photo } };
  getWorker().postMessage(job, [photo.buffer]);
}

// Which of the candidates the frames show. Uses the warmed prep and the frames already voted on when there are any.
// The answer's indexes refer to `given`, in the caller's order.
export async function runPrintingStep(frames: { fid: number; flat: Float32Array }[], given: PrintingCandidate[]): Promise<PrintingAnswer> {
  const cands = canonical(given);
  const key = keyOf(cands);
  let templates: Float32Array[] | undefined;
  if (!prepped.has(key)) {
    templates = (await Promise.all(cands.map((c) => cachedPicture(urlOf(c))))).map((p) => p.slice());
    prepped.add(key);
  }
  const id = nextId++;
  const sent = frames.map((f) => ({ fid: f.fid, photo: f.flat.slice() }));
  const job: PrintingJob = { type: "vote", id, key, frames: sent, templates };
  const answer = await new Promise<PrintingAnswer>((resolve) => {
    waiting.set(id, resolve);
    getWorker().postMessage(job, [...sent.map((f) => f.photo), ...(templates ?? [])].map((a) => a.buffer));
  });
  if ("error" in answer) return answer;
  // back to the caller's order
  const at = given.map((g) => cands.findIndex((c) => tag(c) === tag(g)));
  const scores = at.map((i) => answer.pick.scores[i]);
  const pick = withPromoPrior({ ...answer.pick, scores, best: at.indexOf(answer.pick.best) }, given.map((g) => !!g.promo), frames.length);
  return { ...answer, pick };
}
