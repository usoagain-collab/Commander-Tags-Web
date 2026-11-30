// Scanner v0.1.1 (Nov 30, 2026): the recognizer ships 8-bit to halve the download (44.6 MB to 22 MB), and the phone
// expands it back to the exact fp16 weights the model always ran with, so WebGPU speed is unchanged. (ONNX's own 8-bit
// MatMulNBits gave the same answers but ran about 10x slower on WebGPU in Chrome.)
//
// recognizer.q8, little-endian: b"DGQ8", uint32 header length, header JSON, then one block of data per tensor.
// "q8" tensors: n int8 values, then n / block fp16 scales (value = q × scale). "f16" tensors: n raw fp16 values.
// The output is the external data file recognizer.graph.onnx points at: each tensor's fp16 bytes at its "w" offset.
// Made by ml/scripts/export_web.py (pack_q8). Pure code, so it runs in tests.

export interface Q8Header {
  format: string;
  block: number;
  weightsBytes: number;
  tensors: { name: string; mode: "q8" | "f16"; n: number; q: number; qb: number; w: number }[];
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

// float32 -> fp16 bits, round to nearest even (as numpy's astype(float16)).
export function toHalf(v: number): number {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = (x >>> 23) & 0xff;
  let mant = x & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x200 : 0);
  let e = exp - 127 + 15;
  if (e >= 0x1f) return sign | 0x7c00;
  if (e <= 0) {
    if (e < -10) return sign;
    mant |= 0x800000;
    const shift = 14 - e;
    let h = mant >>> shift;
    const rest = mant & ((1 << shift) - 1);
    const half = 1 << (shift - 1);
    if (rest > half || (rest === half && h & 1)) h++;
    return sign | h;
  }
  let h = mant >>> 13;
  const rest = mant & 0x1fff;
  if (rest > 0x1000 || (rest === 0x1000 && h & 1)) {
    h++;
    if (h === 0x400) {
      h = 0;
      e++;
      if (e >= 0x1f) return sign | 0x7c00;
    }
  }
  return sign | (e << 10) | h;
}

// fp16 bits -> number
export function fromHalf(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >>> 10) & 0x1f;
  const m = h & 0x3ff;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 0x1f) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

export function readQ8Header(buf: ArrayBuffer): { header: Q8Header; base: number } {
  const magic = String.fromCharCode(...new Uint8Array(buf, 0, 4));
  if (magic !== "DGQ8") throw new Error("Not a packed recognizer file.");
  const len = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))) as Q8Header;
  if (header.format !== "dg-q8/1") throw new Error(`Unknown recognizer pack ${header.format}.`);
  return { header, base: 8 + len };
}

// The fp16 weights file, rebuilt.
export function expandQ8(buf: ArrayBuffer): Uint8Array {
  const { header, base } = readQ8Header(buf);
  const out = new Uint8Array(header.weightsBytes);
  const out16 = new Uint16Array(out.buffer);
  const src = new Uint8Array(buf);
  const { block } = header;
  for (const t of header.tensors) {
    const at = base + t.q;
    if (t.mode === "f16") {
      out.set(src.subarray(at, at + t.n * 2), t.w);
      continue;
    }
    const q = new Int8Array(buf, at, t.n);
    const scales = new DataView(buf, at + t.n, (t.n / block) * 2);
    const w = t.w / 2; // offsets are 16-byte aligned
    for (let b = 0; b < t.n / block; b++) {
      const s = fromHalf(scales.getUint16(b * 2, true));
      const o = b * block;
      for (let k = 0; k < block; k++) out16[w + o + k] = toHalf(Math.fround(q[o + k] * s));
    }
  }
  return out;
}
