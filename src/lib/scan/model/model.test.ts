import { describe, expect, it } from "vitest";
import { pool, printingAt, printingImage, printingsOfArt, readCatalog, similarities, topArtworks } from "./catalog";
import { cropBox, DECIDE, judge, quadWidth, type Look } from "./decide";
import { modelResultsText, readModelResults, summarizeModel, type ModelResult } from "./results";

// A tiny catalog in the same file layout ml/scripts/export_web.py writes.
function makeCatalog(rows: { v: number[]; art: number; card: number; face?: number; id: string }[], names: string[], oracleIds: string[]) {
  const dim = rows[0].v.length;
  const q = new Int8Array(rows.length * dim);
  const scales = new Float32Array(rows.length);
  rows.forEach((r, i) => {
    const n = Math.hypot(...r.v);
    const u = r.v.map((x) => x / n);
    const m = Math.max(...u.map(Math.abs));
    scales[i] = m / 127;
    u.forEach((x, d) => (q[i * dim + d] = Math.round(x / scales[i])));
  });
  const uuid = (s: string) => Uint8Array.from(s.replace(/-/g, "").match(/../g)!.map((h) => parseInt(h, 16)));
  const blobs: [string, string, Uint8Array][] = [
    ["vectors", "int8", new Uint8Array(q.buffer)],
    ["scales", "float32", new Uint8Array(scales.buffer)],
    ["art", "uint32", new Uint8Array(Uint32Array.from(rows.map((r) => r.art)).buffer)],
    ["card", "uint32", new Uint8Array(Uint32Array.from(rows.map((r) => r.card)).buffer)],
    ["face", "uint8", Uint8Array.from(rows.map((r) => r.face ?? 0))],
    ["ids", "uuid", Uint8Array.from(rows.flatMap((r) => [...uuid(r.id)]))],
    ["oracleIds", "uuid", Uint8Array.from(oracleIds.flatMap((o) => [...uuid(o)]))],
  ];
  const sections: Record<string, { type: string; offset: number; bytes: number }> = {};
  let off = 0;
  for (const [key, type, b] of blobs) {
    sections[key] = { type, offset: off, bytes: b.length };
    off += Math.ceil(b.length / 4) * 4;
  }
  const header = { format: "dg-scan-catalog/1", version: "test", rows: rows.length, dim, names, prints: rows.map((_, i) => `set${i}|${i + 1}|en`), sections };
  let hj = new TextEncoder().encode(JSON.stringify(header));
  const pad = (4 - ((8 + hj.length) % 4)) % 4;
  hj = new Uint8Array([...hj, ...new Array(pad).fill(32)]);
  const out = new Uint8Array(8 + hj.length + off);
  out.set([68, 71, 83, 67]);
  new DataView(out.buffer).setUint32(4, hj.length, true);
  out.set(hj, 8);
  for (const [key, , b] of blobs) out.set(b, 8 + hj.length + sections[key].offset);
  return readCatalog(out.buffer);
}

const O1 = "11111111-1111-1111-1111-111111111111";
const O2 = "22222222-2222-2222-2222-222222222222";
const cat = makeCatalog(
  [
    { v: [1, 0, 0, 0], art: 0, card: 0, id: "aaaaaaaa-0000-0000-0000-000000000001" },
    { v: [0.95, 0.1, 0, 0], art: 0, card: 0, id: "aaaaaaaa-0000-0000-0000-000000000002" },
    { v: [0, 1, 0, 0], art: 1, card: 1, face: 1, id: "bbbbbbbb-0000-0000-0000-000000000001" },
    { v: [0, 0, 1, 0], art: 2, card: 1, id: "cccccccc-0000-0000-0000-000000000001" },
  ],
  ["Sol Ring", "Forest"],
  [O1, O2],
);
const unit = (v: number[]) => Float32Array.from(v.map((x) => x / Math.hypot(...v)));

describe("scanner catalog", () => {
  it("reads the file and its printings", () => {
    expect(cat.rows).toBe(4);
    const p = printingAt(cat, 2);
    expect(p).toMatchObject({ id: "bbbbbbbb-0000-0000-0000-000000000001", face: 1, oracleId: O2, name: "Forest", set: "set2", number: "3", lang: "en", art: 1 });
  });
  it("rejects other files", () => {
    expect(() => readCatalog(new Uint8Array(16).buffer)).toThrow();
  });
  it("finds the nearest artwork and keeps its printings together", () => {
    const sims = similarities(cat, unit([1, 0.05, 0, 0]));
    expect(sims[0]).toBeGreaterThan(0.98);
    const hits = topArtworks(cat, sims, 3, 4);
    expect(hits.map((h) => h.art)).toEqual([0, 1, 2]);
    expect(hits[0].rows).toEqual([0, 1]);
    expect(printingsOfArt(cat, 0, sims)).toEqual([0, 1]);
  });
  it("keeps the best rows when there are more than it looks at", () => {
    const sims = Float32Array.from([0.1, 0.9, 0.5, 0.7]);
    expect(topArtworks(cat, sims, 5, 2).map((h) => h.rows)).toEqual([[1], [3]]);
    expect(topArtworks(cat, Float32Array.from([0.1, 0.2, 0.3, 0.4, 0.5].slice(0, 4)), 5, 3).map((h) => h.rows)).toEqual([[3], [2], [1]]);
  });
  it("averages fingerprints back to length 1", () => {
    const p = pool([unit([1, 0, 0, 0]), unit([0, 1, 0, 0])])!;
    expect(Math.hypot(...p)).toBeCloseTo(1, 5);
    expect(p[0]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(pool([])).toBeNull();
  });
  it("points at Scryfall's picture of the face", () => {
    expect(printingImage("abcd", 1, "small")).toBe("https://cards.scryfall.io/small/back/a/b/abcd.jpg");
  });
});

describe("deciding", () => {
  const look = (v: number[]): Look => ({ fp: unit(v), art: 0, at: 0 });
  it("waits for enough frames, then is sure when one artwork is clearly ahead", () => {
    expect(judge(cat, [look([1, 0, 0, 0])])!.sure).toBe(false);
    const v = judge(cat, Array.from({ length: DECIDE.minFrames }, () => look([1, 0, 0, 0])))!;
    expect(v.sure).toBe(true);
    expect(v.hits[0].art).toBe(0);
  });
  it("isn't sure between two artworks", () => {
    const v = judge(cat, Array.from({ length: 4 }, () => ({ fp: unit([1, 1, 0, 0]), art: 0, at: 0 })))!;
    expect(v.gap).toBeLessThan(DECIDE.sureGap);
    expect(v.sure).toBe(false);
  });
  it("isn't sure when the single frames disagree", () => {
    const looks = [0, 1, 2].map((a) => ({ fp: unit([1, 0, 0, 0]), art: a + 5, at: 0 }));
    expect(judge(cat, looks)!.sure).toBe(false);
  });
  it("makes the corner finder's zoomed box like ml/scanner/refine.py", () => {
    const b = cropBox([[100, 100], [300, 100], [300, 380], [100, 380]]);
    expect(b.h).toBeCloseTo(375); // width 200 / 0.8, as a 2:3 box
    expect(b.w).toBeCloseTo(250);
    expect(b.x + b.w / 2).toBeCloseTo(200);
    expect(b.y + b.h / 2).toBeCloseTo(240);
    expect(quadWidth([[0, 0], [10, 0], [10, 20], [0, 20]])).toBe(10);
  });
});

describe("scanner results", () => {
  const row = (o: Partial<ModelResult>): ModelResult => ({
    at: "2026-11-29T10:00:00.000Z", guess: "a", truth: "a", rightCard: true, rightPrinting: true, sure: true, gap: 0.2, frames: 3,
    ms: 1000, runMs: 200, backend: "webgpu", saved: true, ...o,
  });
  it("counts what matters", () => {
    const rows = [row({}), row({ rightPrinting: false }), row({ rightCard: false, rightPrinting: false })];
    expect(summarizeModel(rows)).toMatchObject({ scans: 3, rightCard: 2, rightPrinting: 1, sure: 3, sureWrong: 1, saved: 3 });
    expect(modelResultsText(rows)).toContain("sure but wrong card 1");
  });
  it("reads saved results safely", () => {
    expect(readModelResults("nope")).toEqual([]);
    expect(readModelResults(JSON.stringify([row({}), { bad: 1 }]))).toHaveLength(1);
  });
});
