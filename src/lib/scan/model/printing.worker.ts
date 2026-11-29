// Runs the printing step (printing.ts) off the page's main thread: a second or more of number crunching on a
// phone would freeze the screen. Gets gray 488 × 680 pictures (photos of the card, candidates' clean pictures),
// answers with the pick.
import { detail, pickPrinting, PH, PW, type PrintingPick } from "./printing";

export interface PrintingJob {
  id: number;
  photos: Float32Array[];
  templates: Float32Array[];
}
export type PrintingAnswer = { id: number; pick: PrintingPick; ms: number } | { id: number; error: string };

self.onmessage = (e: MessageEvent<PrintingJob>) => {
  const { id, photos, templates } = e.data;
  const t0 = performance.now();
  try {
    const pick = pickPrinting(
      photos.map((px) => detail({ w: PW, h: PH, px }, false)),
      templates.map((px) => detail({ w: PW, h: PH, px }, true)),
    );
    (self as unknown as Worker).postMessage({ id, pick, ms: performance.now() - t0 } satisfies PrintingAnswer);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies PrintingAnswer);
  }
};
