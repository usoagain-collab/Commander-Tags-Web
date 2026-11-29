// Checks the browser's printing step (src/lib/scan/model/printing.ts) against the laptop's reference
// (ml/scanner/printing.py) on the frames ml/scripts/printing_frames.py saved, and times it.
// Needs ml/data (laptop only). Usage: node scripts/run-ts.mjs scripts/printing-check.mts [--test]
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { detail, pickPrinting, printingCandidates, PH, PW, toGray, type Gray } from "@/lib/scan/model/printing";

const DIR = "ml/data/cache/printing";
interface Cand { id: string; face: number; set: string; number: string; lang: string; score: number }
interface Frame { frame: string; part: string; truth: string; right_printing: boolean; candidates: Cand[] }

const frames = JSON.parse(readFileSync(`${DIR}/frames.json`, "utf8")) as Frame[];
const parts = process.argv.includes("--test") ? ["dev", "test"] : ["dev"];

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
    if (cands.length > 1) {
      const tpl = await Promise.all(cands.map(pic));
      const t0 = performance.now();
      const r = pickPrinting([photo], tpl);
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
      const r = pickPrinting(g.slice(-5).map((f) => photos.get(f.frame)!), tpl);
      pooledMs.push(performance.now() - t0);
      chosen = cands[r.best].id;
    }
    if (chosen === g[0].truth) pooled++;
  }
  const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
  console.log(`${part}: single frame ${((100 * single) / fs.length).toFixed(1)}% (${fs.length}), per scan ${((100 * pooled) / groups.size).toFixed(1)}% (${groups.size}); ` +
    `time per frame median ${med(ms).toFixed(0)} ms, max ${Math.max(...ms).toFixed(0)} ms; per scan median ${med(pooledMs).toFixed(0)} ms, max ${Math.max(...pooledMs).toFixed(0)} ms`);
}
