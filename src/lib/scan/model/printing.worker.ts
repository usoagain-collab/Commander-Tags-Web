// Runs the printing step (printing.ts) off the page's main thread: a second or more of number crunching on a
// phone would freeze the screen.
//
// Most of the work happens while the scanner is still deciding which card it sees (Nov 30, 2026, for speed):
// - "prep": the leading artwork's printings (clean pictures, gray 488 × 680) under a key; the work that depends only
//   on them (where they differ) is done now and kept for the next few keys.
// - "frame": one flattened frame for a key; voted on in the background as soon as the worker is free, newest first.
// - "vote": the final answer for a key from the given frames. Frames already voted on are reused; only the rest are
//   worked out now. Carries the pictures too in case the prep for that key never arrived.
import { detail, preparePrinting, votePrinting, PH, PW, type PrintingPick, type PrintingPrep } from "@/core/scan/model/printing";

export interface PrintingFrame {
  fid: number;
  photo: Float32Array;
}
export type PrintingJob =
  | { type: "prep"; key: string; templates: Float32Array[] }
  | { type: "frame"; key: string; frame: PrintingFrame }
  | { type: "vote"; id: number; key: string; frames: PrintingFrame[]; templates?: Float32Array[] };
export type PrintingAnswer = { id: number; pick: PrintingPick; ms: number; ready: number } | { id: number; error: string };

const KEEP = 4;
const preps = new Map<string, PrintingPrep>();
const votes = new Map<string, number[]>(); // `${key}#${fid}` -> that frame's scores
const queue: { key: string; frame: PrintingFrame }[] = [];
const KEEP_QUEUE = 5;
const KEEP_VOTES = 60;

function prepFor(key: string, templates: Float32Array[]): PrintingPrep {
  const have = preps.get(key);
  if (have) return have;
  const prep = preparePrinting(templates.map((px) => detail({ w: PW, h: PH, px }, true)));
  preps.set(key, prep);
  while (preps.size > KEEP) preps.delete(preps.keys().next().value as string);
  return prep;
}

function voteFrame(key: string, prep: PrintingPrep, frame: PrintingFrame): number[] {
  const id = `${key}#${frame.fid}`;
  const have = votes.get(id);
  if (have) return have;
  const scores = votePrinting(prep, [detail({ w: PW, h: PH, px: frame.photo }, false)]).scores;
  votes.set(id, scores);
  while (votes.size > KEEP_VOTES) votes.delete(votes.keys().next().value as string);
  return scores;
}

let busy = false;
function work() {
  if (busy) return;
  const next = queue.pop(); // newest first: the final answer uses the latest frames
  if (!next) return;
  busy = true;
  try {
    const prep = preps.get(next.key);
    if (prep) voteFrame(next.key, prep, next.frame);
  } catch {
    // the final vote works it out again
  }
  busy = false;
  setTimeout(work, 0); // one frame per task, so a "vote" message can get in between
}

const post = (a: PrintingAnswer) => (self as unknown as Worker).postMessage(a);

self.onmessage = (e: MessageEvent<PrintingJob>) => {
  const job = e.data;
  if (job.type === "prep") {
    try {
      prepFor(job.key, job.templates);
    } catch {
      // the vote will try again with its own pictures
    }
    setTimeout(work, 0);
    return;
  }
  if (job.type === "frame") {
    queue.push(job);
    while (queue.length > KEEP_QUEUE) queue.shift();
    setTimeout(work, 0);
    return;
  }
  const t0 = performance.now();
  try {
    queue.length = 0;
    const prep = preps.get(job.key) ?? (job.templates ? prepFor(job.key, job.templates) : null);
    if (!prep) throw new Error("The printing check had no pictures to compare.");
    let ready = 0;
    const total = new Array(Math.max(prep.k, 1)).fill(0);
    for (const f of job.frames) {
      if (votes.has(`${job.key}#${f.fid}`)) ready++;
      voteFrame(job.key, prep, f).forEach((s, i) => (total[i] += s));
    }
    const order = total.map((_, i) => i).sort((a, b) => total[b] - total[a]);
    const pick: PrintingPick = { scores: total, best: order[0], margin: total.length > 1 ? total[order[0]] - total[order[1]] : 1, tiles: prep.voting.length };
    post({ id: job.id, pick, ms: performance.now() - t0, ready });
  } catch (err) {
    post({ id: job.id, error: err instanceof Error ? err.message : String(err) });
  }
};
