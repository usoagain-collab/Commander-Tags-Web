// The printing step's browser side (Nov 29, 2026): the candidates' Scryfall pictures and the card flattened from
// the kept frames, both as gray 488 × 680, handed to printing.worker.ts. Browser-only (canvas, Worker).
import { homography, warp, type Pt } from "@/lib/scan/image";
import { quadWidth } from "./decide";
import { PH, PW, toGray } from "./printing";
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

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, (a: PrintingAnswer) => void>();

export function runPrintingStep(photos: Float32Array[], templates: Float32Array[]): Promise<PrintingAnswer> {
  if (!worker) {
    worker = new Worker(new URL("./printing.worker.ts", import.meta.url));
    worker.onmessage = (e: MessageEvent<PrintingAnswer>) => {
      waiting.get(e.data.id)?.(e.data);
      waiting.delete(e.data.id);
    };
    worker.onerror = (e) => {
      for (const [id, done] of waiting) done({ id, error: e.message || "The printing check stopped." });
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
  }
  const id = nextId++;
  const job: PrintingJob = { id, photos, templates };
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker!.postMessage(job, [...photos, ...templates].map((a) => a.buffer));
  });
}
