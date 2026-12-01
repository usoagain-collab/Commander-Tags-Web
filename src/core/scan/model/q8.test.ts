import { describe, expect, it } from "vitest";
import { expandQ8, fromHalf, toHalf } from "./q8";

// a tiny pack built the way ml/scripts/pack_web_q8.py builds one
function pack(tensors: { mode: "q8" | "f16"; q?: number[]; scales?: number[]; raw?: number[] }[], block: number) {
  const entries: object[] = [];
  const parts: Uint8Array[] = [];
  let q = 0;
  let w = 0;
  for (const t of tensors) {
    let bytes: Uint8Array;
    let n: number;
    if (t.mode === "q8") {
      n = t.q!.length;
      bytes = new Uint8Array(n + t.scales!.length * 2);
      bytes.set(new Uint8Array(Int8Array.from(t.q!).buffer), 0);
      const dv = new DataView(bytes.buffer);
      t.scales!.forEach((s, i) => dv.setUint16(n + i * 2, toHalf(s), true));
    } else {
      n = t.raw!.length;
      bytes = new Uint8Array(n * 2);
      const dv = new DataView(bytes.buffer);
      t.raw!.forEach((v, i) => dv.setUint16(i * 2, toHalf(v), true));
    }
    const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    entries.push({ name: `t${entries.length}`, mode: t.mode, n, q, qb: bytes.length, w });
    parts.push(padded);
    q += padded.length;
    w += Math.ceil((n * 2) / 16) * 16;
  }
  let hj = new TextEncoder().encode(JSON.stringify({ format: "dg-q8/1", block, weightsBytes: w, tensors: entries }));
  const pad = (4 - (hj.length % 4)) % 4;
  hj = Uint8Array.from([...hj, ...new Array(pad).fill(32)]);
  const out = new Uint8Array(8 + hj.length + q);
  out.set([68, 71, 81, 56]);
  new DataView(out.buffer).setUint32(4, hj.length, true);
  out.set(hj, 8);
  let at = 8 + hj.length;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out.buffer;
}

describe("toHalf / fromHalf", () => {
  it("round-trips fp16 values and rounds to nearest even", () => {
    for (const v of [0, 1, -2, 0.5, 65504, 6.1035e-5, 5.96e-8, -0.33325195]) expect(fromHalf(toHalf(v))).toBeCloseTo(v, 6);
    expect(toHalf(1 + 2 ** -11)).toBe(toHalf(1)); // tie goes to even
    expect(toHalf(1 + 3 * 2 ** -11)).toBe(toHalf(1 + 2 ** -9));
    expect(toHalf(1e6)).toBe(0x7c00);
  });
});

describe("expandQ8", () => {
  it("rebuilds q8 and raw tensors at their offsets", () => {
    const buf = pack(
      [
        { mode: "q8", q: [1, -2, 127, 0, -127, 3, 4, 5], scales: [0.5, 0.25] },
        { mode: "f16", raw: [1.5, -3] },
      ],
      4,
    );
    const out = new Uint16Array(expandQ8(buf).buffer);
    expect(Array.from(out.slice(0, 8), fromHalf)).toEqual([0.5, -1, 63.5, 0, -31.75, 0.75, 1, 1.25]);
    expect(Array.from(out.slice(8, 10), fromHalf)).toEqual([1.5, -3]); // second tensor at byte 16
  });
});
