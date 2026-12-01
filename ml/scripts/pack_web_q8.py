"""Scanner v0.1.1 (Nov 30, 2026): shrink the browser recognizer from 44.6 MB to 22 MB with no change in what it runs.

Reads runs/web-v0.1/ (from export_web.py) and writes runs/web-v0.1.1/:
- recognizer.graph.onnx: the same fp16 graph with every weight moved out to external data "recognizer.weights".
- recognizer.q8: those weights, big tensors as 8-bit numbers in blocks of 128 with one fp16 scale per block, small
  tensors as plain fp16. The phone expands it back to fp16 (src/core/scan/model/q8.ts, byte for byte the same as
  recon.onnx here) and hands it to onnxruntime as external data, so the model runs exactly like v0.1 on WebGPU.
  (ONNX's MatMulNBits 8-bit gave the same answers but ran about 10x slower on WebGPU.)
- corners.onnx, catalog.bin, LICENSE-DINOv2.txt copied as they are, and a new manifest.json.
- recon.onnx (not uploaded): the expanded model, for scoring with the usual tools.

Scored Nov 30, 2026 on all 954 labeled frames (test + dev, David's 133 site captures included), phone pipeline,
one frame at a time: card 90.8% (v0.1: 90.7%), printing from the picture 75.9% (76.4%), 5-frame scans 99.5% (99.5%).

Run:  uv run python -I scripts/pack_web_q8.py   then   node --env-file=.env.local scripts/upload-scanner-r2.mjs
"""

import json
import shutil
import struct
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, numpy_helper

ML = Path(__file__).resolve().parent.parent
SRC = ML / "runs" / "web-v0.1"
OUT = ML / "runs" / "web-v0.1.1"
VERSION = "v0.1.1"
BLOCK = 128
MIN = 4096  # tensors smaller than this stay fp16


def pack(src: Path, out: Path) -> None:
    m = onnx.load(str(src))
    recon = onnx.load(str(src))
    rmap = {t.name: t for t in recon.graph.initializer}
    entries, blobs, off_q, off_w = [], [], 0, 0
    for t in m.graph.initializer:
        assert t.data_type == TensorProto.FLOAT16, (t.name, t.data_type)
        a = numpy_helper.to_array(t).astype(np.float16)
        n = a.size
        if n >= MIN and n % BLOCK == 0:
            blk = a.reshape(-1, BLOCK).astype(np.float32)
            sc = (np.abs(blk).max(1) / 127).astype(np.float16).astype(np.float32)
            sc[sc == 0] = 1
            q = np.round(blk / sc[:, None]).clip(-127, 127).astype(np.int8)
            data, mode = q.tobytes() + sc.astype("<f2").tobytes(), "q8"
            deq = (q.astype(np.float32) * sc[:, None]).reshape(a.shape).astype(np.float16)
        else:
            data, mode, deq = a.astype("<f2").tobytes(), "f16", a
        rmap[t.name].CopyFrom(numpy_helper.from_array(deq, t.name))
        entries.append({"name": t.name, "mode": mode, "n": int(n), "q": off_q, "qb": len(data), "w": off_w})
        blobs.append(data + b"\0" * ((-len(data)) % 4))
        off_q += len(blobs[-1])
        t.ClearField("raw_data")
        t.data_location = TensorProto.EXTERNAL
        del t.external_data[:]
        for k, v in (("location", "recognizer.weights"), ("offset", str(off_w)), ("length", str(n * 2))):
            e = t.external_data.add()
            e.key, e.value = k, v
        off_w += (n * 2 + 15) // 16 * 16
    hj = json.dumps({"format": "dg-q8/1", "block": BLOCK, "weightsBytes": off_w, "tensors": entries},
                    separators=(",", ":")).encode()
    hj += b" " * ((-len(hj)) % 4)
    with open(out / "recognizer.q8", "wb") as f:
        f.write(b"DGQ8" + struct.pack("<I", len(hj)) + hj + b"".join(blobs))
    onnx.save(m, str(out / "recognizer.graph.onnx"))
    onnx.save(recon, str(out / "recon.onnx"))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    pack(SRC / "recognizer.onnx", OUT)
    for name in ("corners.onnx", "catalog.bin", "LICENSE-DINOv2.txt"):
        shutil.copy2(SRC / name, OUT / name)
    old = json.loads((SRC / "manifest.json").read_text(encoding="utf-8"))
    files = ("recognizer.graph.onnx", "recognizer.q8", "corners.onnx", "catalog.bin")
    (OUT / "manifest.json").write_text(json.dumps({
        "version": VERSION, "recognizer": "recognizer.graph.onnx", "recognizerWeights": "recognizer.q8",
        "corners": "corners.onnx", "catalog": "catalog.bin", "input": old["input"],
        "bytes": {p: (OUT / p).stat().st_size for p in files},
    }, indent=1), encoding="utf-8")
    for p in files:
        print(f"{p}: {(OUT / p).stat().st_size / 2**20:.1f} MB")
    print("done:", OUT)


if __name__ == "__main__":
    main()
