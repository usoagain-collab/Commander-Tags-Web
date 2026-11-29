"""Stage 2 groundwork: run the shipped scanner (runs/web-v0.1) on every labeled dev and test frame and
save what the printing step needs.

For each frame: corners-v2 corners (2 passes, like the phone), the shipped fp16 recognizer, the shipped
8-bit catalog, the winning artwork, and every printing of that artwork (set, number, language, score).
It also saves the card flattened at 630 x 880 (big enough to read the corner print) to
data/cache/printing/<frame>.jpg, so printing experiments don't need the models again.

Writes data/cache/printing/frames.json.

Run:
  uv run python -I scripts/printing_frames.py
"""

import json
import struct
import sys
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML))
sys.path.insert(0, str(ML / "scripts"))

import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402
import torch  # noqa: E402
import torch.nn.functional as F  # noqa: E402
from PIL import Image  # noqa: E402

from eval_recognizer import corner_quads  # noqa: E402
from scanner.recog_data import DATA  # noqa: E402
from scanner.straighten import straighten  # noqa: E402

WEB = ML / "runs" / "web-v0.1"
CORNERS = ML / "runs" / "corners-v2" / "best.pt"
OUT = DATA / "cache" / "printing"
BIG = (880, 630)


def read_catalog(path: Path) -> dict:
    b = path.read_bytes()
    assert b[:4] == b"DGSC"
    n = struct.unpack("<I", b[4:8])[0]
    h = json.loads(b[8:8 + n])
    base = 8 + n
    rows, dim = h["rows"], h["dim"]

    def sec(key, dtype, count=None):
        s = h["sections"][key]
        return np.frombuffer(b, dtype=dtype, count=count if count is not None else -1,
                             offset=base + s["offset"])[: (count if count is not None else s["bytes"] // np.dtype(dtype).itemsize)]

    vec = sec("vectors", np.int8, rows * dim).reshape(rows, dim).astype(np.float32)
    scale = sec("scales", "<f4", rows)
    ids = sec("ids", np.uint8, rows * 16).reshape(rows, 16)
    hexid = ["{}-{}-{}-{}-{}".format(*(lambda x: (x[:8], x[8:12], x[12:16], x[16:20], x[20:]))(r.tobytes().hex())) for r in ids]
    return {
        "vec": vec * scale[:, None],
        "art": sec("art", "<u4", rows).copy(),
        "card": sec("card", "<u4", rows).copy(),
        "face": sec("face", np.uint8, rows).copy(),
        "id": hexid,
        "prints": [p.split("|") for p in h["prints"]],
        "names": h["names"],
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    labels = json.loads((DATA / "labels" / "labels.json").read_text(encoding="utf-8"))
    split = json.loads((DATA / "labels" / "split.json").read_text(encoding="utf-8"))
    cat = read_catalog(WEB / "catalog.bin")
    row_of = {(i, int(f)): r for r, (i, f) in enumerate(zip(cat["id"], cat["face"]))}
    by_art: dict[int, list[int]] = {}
    for r, a in enumerate(cat["art"]):
        by_art.setdefault(int(a), []).append(r)
    sess = ort.InferenceSession(str(WEB / "recognizer.onnx"), providers=["CPUExecutionProvider"])
    print("corners ...")
    quads = corner_quads(CORNERS, 2, dev)
    out = []
    for part in ("dev", "test"):
        for name in sorted(split[part]):
            lab = labels.get(name) or {}
            pr = lab.get("printing") or {}
            truth = row_of.get((pr.get("id"), int(pr.get("face", 0))))
            if lab.get("skip") or truth is None or name not in quads:
                continue
            with Image.open(DATA / "frames" / "cards" / name) as im:
                t = torch.from_numpy(np.asarray(im.convert("RGB")).copy()).permute(2, 0, 1).float().div(255).to(dev)
            q = quads[name].to(dev)
            flat = straighten(t, q)
            x = F.interpolate(flat[None], size=(308, 224), mode="bilinear", align_corners=False, antialias=True)
            fp = sess.run(None, {"image": x.cpu().numpy()})[0][0]
            big = straighten(t, q, size=BIG)
            Image.fromarray((big.permute(1, 2, 0).cpu().numpy() * 255).round().astype(np.uint8)).save(OUT / name, quality=92)
            sims = cat["vec"] @ fp
            top = int(np.argmax(sims))
            art = int(cat["art"][top])
            rows = sorted(by_art[art], key=lambda r: -sims[r])
            nxt = max((sims[r] for r in np.argsort(-sims)[:400] if cat["art"][r] != art), default=0.0)
            out.append({
                "frame": name, "part": part, "source": lab.get("source", "video"), "fp": fp.round(5).tolist(),
                "truth": cat["id"][truth], "truth_set": cat["prints"][truth][0], "truth_number": cat["prints"][truth][1],
                "right_card": bool(cat["card"][top] == cat["card"][truth]),
                "right_art": bool(cat["art"][top] == cat["art"][truth]),
                "right_printing": top == truth,
                "gap": float(sims[top] - nxt),
                "candidates": [{"id": cat["id"][r], "face": int(cat["face"][r]), "set": cat["prints"][r][0],
                                "number": cat["prints"][r][1], "lang": cat["prints"][r][2], "score": float(sims[r])}
                               for r in rows],
            })
    (OUT / "frames.json").write_text(json.dumps(out), encoding="utf-8")
    for part in ("dev", "test"):
        f = [o for o in out if o["part"] == part]
        multi = [o for o in f if len(o["candidates"]) > 1]
        print(f"{part}: {len(f)} frames, card {np.mean([o['right_card'] for o in f]):.1%}, "
              f"printing {np.mean([o['right_printing'] for o in f]):.1%}, "
              f"{len(multi)} with 2+ printings of the art")
        for o in f:
            if o["right_art"] and not o["right_printing"]:
                c = o["candidates"]
                print(f"  {o['frame']}: truth {o['truth_set']} {o['truth_number']}; picked {c[0]['set']} {c[0]['number']}; "
                      f"{len(c)} printings: " + ", ".join(f"{x['set']} {x['number']} {x['lang']}" for x in c[:8]))


if __name__ == "__main__":
    main()
