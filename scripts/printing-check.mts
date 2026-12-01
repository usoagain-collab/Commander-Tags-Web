// Checks the browser's printing step (src/core/scan/model/printing.ts) against the laptop's reference
// (ml/scanner/printing.py) on the frames ml/scripts/printing_frames.py saved, and times it.
// Needs ml/data (laptop only). Usage: node scripts/run-ts.mjs scripts/printing-check.mts [--test]
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { detail, pickPrinting, preparePrinting, printingCandidates, votePrinting, PH, PW, toGray, type Gray } from "@/core/scan/model/printing";

const DIR = "ml/data/cache/printing";
interface Cand { id: string; face: number; set: string; number: string; lang: string; score: number }
interface Frame { frame: string; part: string; truth: string; right_printing: boolean; candidates: Cand[] }

const frames = JSON.parse(readFileSync(`${DIR}/frames.json`, "utf8")) as Frame[];
const parts = process.argv.includes("--test") ? ["dev", "test"] : ["dev"];
// --frames N: frames per scan (the phone keeps 5); --shared: one search per tile (VoteOptions.shared); --scans: per scan only
const arg = (name: string) => process.argv[process.argv.indexOf(name) + 1];
const FRAMES = process.argv.includes("--frames") ? Number(arg("--frames")) : 5;
const OPTS = { shared: process.argv.includes("--shared") };
const SCANS_ONLY = process.argv.includes("--scans");

async function gray(path: string): Promise<Gray> {
  const { data, info } = await sharp(path).resize(PW, PH, { fit: "fill", kernel: "linear" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return toGray(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height);
}
const pics = new Map<string, Gray>();
async function pic(c: Cand): Promise<Gray> {
  const key = `${c.id}_${c.face}`;
  if (!pics.has(key)) pics.set(key, detail(await gray(`${DIR}/normal/${key}.jpg`), true));
  return pics.get(key)!;
}

for (const part of parts) {
  const fs = frames.filter((f) => f.part === part);
  let single = 0;
  const ms: number[] = [];
  const photos = new Map<string, Gray>();
  for (const f of fs) {
    const cands = printingCandidates(f.candidates);
    const photo = detail(await gray(`${DIR}/${f.frame}`), false);
    photos.set(f.frame, photo);
    let chosen = cands[0].id;
    if (cands.length > 1 && !SCANS_ONLY) {
      const tpl = await Promise.all(cands.map(pic));
      const t0 = performance.now();
      const r = pickPrinting([photo], tpl, OPTS);
      ms.push(performance.now() - t0);
      chosen = cands[r.best].id;
    }
    if (chosen === f.truth) single++;
  }
  // per scan, as the phone does it: the scan's top artwork (summed fingerprint scores), all its frames vote
  const groups = new Map<string, Frame[]>();
  for (const f of fs) groups.set(f.frame.replace(/_[^_]+$/, ""), [...(groups.get(f.frame.replace(/_[^_]+$/, "")) ?? []), f]);
  let pooled = 0;
  const pooledMs: number[] = [];
  const prepMs: number[] = [];
  const margins: [number, boolean][] = [];
  for (const g of groups.values()) {
    const sum = new Map<string, number>();
    for (const f of g) for (const c of f.candidates) sum.set(c.id, (sum.get(c.id) ?? 0) + c.score);
    const top = [...sum.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const owner = g.find((f) => f.candidates.some((c) => c.id === top))!;
    const cands = printingCandidates([...owner.candidates].sort((a, b) => (sum.get(b.id) ?? 0) - (sum.get(a.id) ?? 0)));
    let chosen = cands[0].id;
    if (cands.length > 1) {
      const tpl = await Promise.all(cands.map(pic));
      const t0 = performance.now();
      const prep = preparePrinting(tpl);
      const t1 = performance.now();
      const r = votePrinting(prep, g.slice(-FRAMES).map((f) => photos.get(f.frame)!), OPTS);
      pooledMs.push(performance.now() - t0);
      prepMs.push(t1 - t0);
      chosen = cands[r.best].id;
      margins.push([r.margin, chosen === g[0].truth]);
    }
    if (chosen === g[0].truth) pooled++;
  }
  // how sure the check was, right vs wrong: for the "not sure" mark
  for (const cut of [0.01, 0.02, 0.03, 0.05, 0.08, 0.12]) {
    const below = margins.filter(([m]) => m < cut);
    console.log(`margin < ${cut}: ${below.length} of ${margins.length} checked scans flagged, wrong caught ${below.filter(([, ok]) => !ok).length} of ${margins.filter(([, ok]) => !ok).length}`);
  }
  const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
  console.log(`${part}: single frame ${((100 * single) / fs.length).toFixed(1)}% (${fs.length}), per scan ${((100 * pooled) / groups.size).toFixed(1)}% (${groups.size}); ` +
    `time per frame median ${med(ms).toFixed(0)} ms, max ${Math.max(...ms).toFixed(0)} ms; per scan median ${med(pooledMs).toFixed(0)} ms (candidates part ${med(prepMs).toFixed(0)} ms), max ${Math.max(...pooledMs).toFixed(0)} ms; frames ${FRAMES}, shared ${OPTS.shared}`);
}
