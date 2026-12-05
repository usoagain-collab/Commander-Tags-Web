// Per scan report of the printing step on the saved frames (ml/data/cache/printing, laptop data): which scans miss,
// with what margin, site captures and video clips apart. Usage: node scripts/run-ts.mjs scripts/printing-misses.mts [--test]
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { detail, isPromoSet, preparePrinting, printingCandidates, votePrinting, withPromoPrior, PH, PW, toGray, type Gray } from "@/core/scan/model/printing";

const DIR = "ml/data/cache/printing";
interface Cand { id: string; face: number; set: string; number: string; lang: string; score: number }
interface Frame { frame: string; part: string; truth: string; truth_set: string; truth_number: string; candidates: Cand[] }
const frames = JSON.parse(readFileSync(`${DIR}/frames.json`, "utf8")) as Frame[];
const part = process.argv.includes("--test") ? "test" : "dev";
// Labels found wrong by looking at the frames (Nov 30, 2026): the card's corner reads otherwise.
const FIXED: Record<string, [string, string]> = { "site_20261129T191703-cc3d8563": ["cmm", "295"] };
// Art Series cards are never matched since PR 224: drop them like the site does.
const sets = new Set(frames.flatMap((f) => f.candidates.map((c) => c.set)));
for (const f of frames) f.candidates = f.candidates.filter((c) => !(c.set.length >= 4 && c.set.startsWith("a") && sets.has(c.set.slice(1))));
for (const f of frames) {
  const fix = FIXED[f.frame.replace(/_[^_]+$/, "")];
  const c = fix && f.candidates.find((c) => c.set === fix[0] && c.number === fix[1]);
  if (c) [f.truth, f.truth_set, f.truth_number] = [c.id, c.set, c.number];
}


async function gray(path: string): Promise<Gray> {
  const { data, info } = await sharp(path).resize(PW, PH, { fit: "fill", kernel: "linear" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return toGray(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height);
}
const groups = new Map<string, Frame[]>();
for (const f of frames.filter((f) => f.part === part)) {
  const k = f.frame.replace(/_[^_]+$/, "");
  groups.set(k, [...(groups.get(k) ?? []), f]);
}
const tally = { site: [0, 0, 0], video: [0, 0, 0] }; // scans, right from picture, right with step
const UNSURE = 0.012; // per frame, as card-scanner.tsx flags it
const rows: string[] = [];
const margins: [number, number][] = [];
for (const [name, g] of groups) {
  const sum = new Map<string, number>();
  for (const f of g) for (const c of f.candidates) sum.set(c.id, (sum.get(c.id) ?? 0) + c.score);
  if (!sum.size) {
    tally[name.startsWith("site") ? "site" : "video"][0]++; // nothing left once Art Series are dropped: a miss
    rows.push(`  MISS ${name}: no candidates`);
    continue;
  }
  const top = [...sum.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const owner = g.find((f) => f.candidates.some((c) => c.id === top))!;
  const cands = printingCandidates([...owner.candidates].sort((a, b) => (sum.get(b.id) ?? 0) - (sum.get(a.id) ?? 0)));
  let chosen = 0;
  let margin = 1;
  let scores: number[] = [1];
  if (cands.length > 1) {
    const tpl = await Promise.all(cands.map(async (c) => detail(await gray(`${DIR}/normal/${c.id}_${c.face}.jpg`), true)));
    const photos = await Promise.all(g.slice(-5).map(async (f) => detail(await gray(`${DIR}/${f.frame}`), false)));
    const r = withPromoPrior(votePrinting(preparePrinting(tpl), photos), cands.map((c) => isPromoSet(c.set, sets)), photos.length);
    chosen = r.best;
    margin = r.margin / photos.length; // per frame
    scores = r.scores.map((x) => x / photos.length);
  }
  if (cands.length > 1) margins.push([+margin.toFixed(4), cands[chosen].id === g[0].truth ? 1 : 0]);
  const t = tally[name.startsWith("site") ? "site" : "video"];
  const ok = cands[chosen].id === g[0].truth;
  t[0]++;
  t[1] += top === g[0].truth ? 1 : 0;
  t[2] += ok ? 1 : 0;
  if (!ok || margin < UNSURE) {
    const ti = cands.findIndex((c) => c.id === g[0].truth);
    rows.push(`${ok ? "  low " : "  MISS"} ${name} truth ${g[0].truth_set} ${g[0].truth_number} (${ti < 0 ? "not in list" : "score " + scores[ti].toFixed(3)}) chose ${cands[chosen].set} ${cands[chosen].number} ${scores[chosen].toFixed(3)} margin ${margin.toFixed(3)} of ${cands.length}: ${cands.map((c) => c.set + c.number).join(" ")}`);
  }
}
console.log(rows.join("\n"));
const wrong = margins.filter(([, ok]) => !ok).length;
const flagged = margins.filter(([m]) => m < UNSURE);
console.log(`flagged ${flagged.length} of ${margins.length} checked scans, wrong ones caught ${flagged.filter(([, ok]) => !ok).length} of ${wrong}`);
for (const [k, [n, p, s]] of Object.entries(tally)) console.log(`${part} ${k}: ${n} scans, picture ${((100 * p) / n).toFixed(1)}%, with step ${((100 * s) / n).toFixed(1)}%`);
