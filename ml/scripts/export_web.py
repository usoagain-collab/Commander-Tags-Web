"""Pack scanner v0.1 for the browser (the scan lab on deckgenome.com).

Writes to runs/web-v0.1/ (not committed; uploaded to Supabase Storage by scripts/upload-scanner.mjs):
- recognizer.onnx (fp16 weights, fp32 in and out): photo 1x3x308x224, 0..1, RGB
  -> fingerprint 1x128, length 1. Inside: DINOv2 ViT-S/14 (ImageNet normalization
  included), the trained head (runs/dino-head-v1/last.pt), then PCA down to 128 numbers.
- corners.onnx (fp32): photo 1x3x384x256, 0..1 -> corners 1x4x2 (0..1 of the input
  width and height, the card's own top-left first, clockwise) and present 1 (logit).
- catalog.bin: every printing's clean picture through the same recognizer, 128 numbers
  at 8 bits with one scale per row, plus ids, faces, artwork and card groups, names,
  set and collector number. Format in the header (see write_catalog).
- LICENSE-DINOv2.txt: Apache 2.0 text, shipped beside the model as the license asks.

Before writing, it scores the choices on David's labeled frames (test and dev splits,
corners-v2 corners, one frame at a time): full 384, PCA 128, PCA 128 at 8 bits, and
the exported fp16 ONNX file, so we know packing costs nothing.

Run:
  uv run python -I scripts/export_web.py
"""

import json
import struct
import sys
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML))
sys.path.insert(0, str(ML / "scripts"))

import numpy as np  # noqa: E402
import torch  # noqa: E402
import torch.nn.functional as F  # noqa: E402
from PIL import Image  # noqa: E402

from eval_recognizer import corner_quads  # noqa: E402
from scanner.corner_model import CornerNet  # noqa: E402
from scanner.dino import HUB, IN_H, IN_W, MEAN, STD, load_backbone  # noqa: E402
from scanner.dino_head import DinoHead  # noqa: E402
from scanner.recog_data import DATA, class_of, load_index  # noqa: E402
from scanner.straighten import straighten  # noqa: E402
from train_dino_head import clean_features  # noqa: E402

OUT = ML / "runs" / "web-v0.1"
HEAD = ML / "runs" / "dino-head-v1" / "last.pt"
CORNERS = ML / "runs" / "corners-v2" / "best.pt"
PCA_DIM = 128
VERSION = "v0.1"


class Recognizer(torch.nn.Module):
    """Photo 0..1 -> 128 numbers, length 1. Same math as scanner/dino.py + dino_head.py + PCA."""

    def __init__(self, backbone, head, mean, proj):
        super().__init__()
        self.backbone, self.head = backbone, head
        self.register_buffer("im_mean", MEAN.clone())
        self.register_buffer("im_std", STD.clone())
        self.register_buffer("pca_mean", mean)
        self.register_buffer("pca_proj", proj)

    def full(self, x):
        out = self.backbone.forward_features((x - self.im_mean) / self.im_std)
        cls = F.normalize(out["x_norm_clstoken"], dim=-1)
        patch = F.normalize(out["x_norm_patchtokens"].mean(1), dim=-1)
        return self.head(torch.stack([cls, patch], 1))

    def forward(self, x):
        return F.normalize((self.full(x) - self.pca_mean) @ self.pca_proj, dim=-1)


class Corners(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.m = model

    def forward(self, x):
        o = self.m(x)
        return o["corners"], o["present"]


def quantize(v: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Rows of length 1 -> int8 rows and one float32 scale each (value = q * scale)."""
    scale = np.abs(v).max(1) / 127.0
    q = np.round(v / scale[:, None]).clip(-127, 127).astype(np.int8)
    return q, scale.astype(np.float32)


def score(q: np.ndarray, cat: np.ndarray, truth: np.ndarray, oracle, art, label: str) -> None:
    sims = q @ cat.T
    card = printing = 0
    gaps = []
    for i in range(len(q)):
        order = np.argsort(-sims[i])[:200]
        top = order[0]
        card += oracle[top] == oracle[truth[i]]
        printing += top == truth[i]
        nxt = next((c for c in order if art[c] != art[top]), None)
        gaps.append((sims[i, top] - sims[i, nxt]) if nxt is not None else 1.0)
    gaps = np.array(gaps)
    right = np.array([oracle[np.argmax(sims[i])] == oracle[truth[i]] for i in range(len(q))])
    sure = ", ".join(f"gap {g:.2f}: sure {np.mean(gaps >= g):.0%} wrong {int(np.sum((gaps >= g) & ~right))}"
                     for g in (0.03, 0.05, 0.08, 0.10))
    print(f"  {label:<28} card {card / len(q):.1%}  printing {printing / len(q):.1%}  ({sure})")


def write_catalog(path: Path, q, scale, index, art_ids, oracle_ids) -> None:
    """Little-endian file: b'DGSC', uint32 header length, header JSON, then the arrays at the
    offsets the header lists (each 4-byte aligned)."""
    n, dim = q.shape
    arts = {a: i for i, a in enumerate(dict.fromkeys(art_ids))}
    oracles = {o: i for i, o in enumerate(dict.fromkeys(oracle_ids))}
    names = {}
    for r, o in zip(index, oracle_ids):
        names.setdefault(o, r["name"])
    ids = b"".join(bytes.fromhex(r["id"].replace("-", "")) for r in index)
    blobs = [
        ("vectors", "int8", q.tobytes()),
        ("scales", "float32", scale.astype("<f4").tobytes()),
        ("art", "uint32", np.array([arts[a] for a in art_ids], "<u4").tobytes()),
        ("card", "uint32", np.array([oracles[o] for o in oracle_ids], "<u4").tobytes()),
        ("face", "uint8", np.array([int(r["face"]) for r in index], "u1").tobytes()),
        ("ids", "uuid", ids),
        ("oracleIds", "uuid", b"".join(bytes.fromhex(o.replace("-", "")) for o in oracles)),
    ]
    header = {
        "format": "dg-scan-catalog/1", "version": VERSION, "rows": n, "dim": dim, "cards": len(oracles),
        "artworks": len(arts),
        "names": [names[o] for o in oracles],
        "prints": [f"{r['set']}|{r['collector_number']}|{r['lang']}" for r in index],
    }
    # offsets are relative to the start of the data section, which begins 4-byte aligned
    off, sections = 0, {}
    for key, kind, b in blobs:
        sections[key] = {"type": kind, "offset": off, "bytes": len(b)}
        off += (len(b) + 3) // 4 * 4
    header["sections"] = sections
    hj = json.dumps(header, separators=(",", ":")).encode()
    pad = (-(8 + len(hj))) % 4
    with open(path, "wb") as f:
        f.write(b"DGSC" + struct.pack("<I", len(hj) + pad) + hj + b" " * pad)
        for _, _, b in blobs:
            f.write(b + b"\0" * ((-len(b)) % 4))
    print(f"catalog.bin: {path.stat().st_size / 2**20:.1f} MB, {n} printings, {len(arts)} artworks, {len(oracles)} cards")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    index = load_index()
    classes = class_of(index)
    oracle = np.array([r["oracle_id"] for r in index])
    art = np.array([r["illustration_id"] or r["id"] + r["face"] for r in index])

    backbone = load_backbone(dev)
    head = DinoHead().to(dev).eval()
    head.load_state_dict(torch.load(HEAD, map_location=dev)["head"])
    with torch.no_grad():
        cat384 = head.embed(clean_features().to(dev)).cpu()
    mean = cat384.mean(0)
    _, _, v = torch.linalg.svd(cat384 - mean, full_matrices=False)
    proj = v[:PCA_DIM].T.contiguous()                      # (384, 128)
    cat128 = F.normalize((cat384 - mean) @ proj, dim=-1).numpy()
    q8, scale = quantize(cat128)
    cat8 = q8.astype(np.float32) * scale[:, None]
    rec = Recognizer(backbone, head, mean, proj).to(dev).eval()

    # David's frames, corners-v2 (2 passes), as the phone will see them
    labels = json.loads((DATA / "labels" / "labels.json").read_text(encoding="utf-8"))
    split = json.loads((DATA / "labels" / "split.json").read_text(encoding="utf-8"))
    quads = corner_quads(CORNERS, 2, dev)
    flats = {}
    for part in ("test", "dev"):
        imgs, truth = [], []
        for name in sorted(split[part]):
            lab = labels.get(name) or {}
            pr = lab.get("printing") or {}
            key = (pr.get("id"), str(pr.get("face", 0)))
            if lab.get("skip") or key not in classes or name not in quads:
                continue
            with Image.open(DATA / "frames" / "cards" / name) as im:
                t = torch.from_numpy(np.asarray(im.convert("RGB")).copy()).permute(2, 0, 1).float().div(255).to(dev)
            flat = straighten(t, quads[name].to(dev))
            imgs.append(F.interpolate(flat[None], size=(IN_H, IN_W), mode="bilinear", align_corners=False,
                                      antialias=True)[0].cpu())
            truth.append(classes[key])
        flats[part] = (torch.stack(imgs), np.array(truth))

    print("Packing choices, one frame at a time, corners-v2 corners:")
    for part, (imgs, truth) in flats.items():
        print(f" {part} ({len(truth)} frames):")
        with torch.no_grad():
            f384 = torch.cat([rec.full(imgs[i:i + 32].to(dev)) for i in range(0, len(imgs), 32)]).cpu()
            f128 = F.normalize((f384 - mean) @ proj, dim=-1).numpy()
        score(f384.numpy(), cat384.numpy(), truth, oracle, art, "full 384 (as tested)")
        score(f128, cat128, truth, oracle, art, "PCA 128")
        score(f128, cat8, truth, oracle, art, "PCA 128, 8 bits (shipped)")

    # ONNX: recognizer (fp32, then fp16 weights with fp32 in and out) and corner finder
    import onnx
    import onnxruntime as ort
    from onnxruntime.transformers.float16 import convert_float_to_float16

    rec_cpu = Recognizer(load_backbone("cpu"), head.cpu(), mean, proj).eval()
    x = torch.rand(1, 3, IN_H, IN_W)
    # The input size is fixed, so DINOv2's position table (stretched from its 518 px training size) is a constant.
    # Bake it in: left in the graph it's a Resize node whose WebGPU shader fails in fp16 (Nov 29, 2026, Chrome).
    bb = rec_cpu.backbone
    stretch = bb.interpolate_pos_encoding
    baked = {}

    def fixed_pos(t, w, h):
        if "pe" not in baked:
            baked["pe"] = stretch(t, w, h).detach()
        return baked["pe"]

    bb.interpolate_pos_encoding = fixed_pos
    with torch.no_grad():
        rec_cpu(x)
    fp32 = OUT / "recognizer_fp32.onnx"
    torch.onnx.export(rec_cpu, x, str(fp32), input_names=["image"], output_names=["fingerprint"],
                      opset_version=17, dynamo=False)
    onnx.checker.check_model(str(fp32))
    rec_path = OUT / "recognizer.onnx"
    onnx.save(convert_float_to_float16(onnx.load(str(fp32)), keep_io_types=True), str(rec_path))
    fp32.unlink()

    cn = CornerNet(pretrained=False)
    cn.load_state_dict(torch.load(CORNERS, map_location="cpu")["model"])
    cn_path = OUT / "corners.onnx"
    torch.onnx.export(Corners(cn.eval()), torch.rand(1, 3, 384, 256), str(cn_path), input_names=["image"],
                      output_names=["corners", "present"], opset_version=17, dynamo=False)
    onnx.checker.check_model(str(cn_path))

    sess = ort.InferenceSession(str(rec_path), providers=["CPUExecutionProvider"])
    for part, (imgs, truth) in flats.items():
        f = np.concatenate([sess.run(None, {"image": imgs[i:i + 1].numpy()})[0] for i in range(len(imgs))])
        score(f, cat8, truth, oracle, art, f"{part}: ONNX fp16, 8-bit catalog")
    cs = ort.InferenceSession(str(cn_path), providers=["CPUExecutionProvider"])
    xc = torch.rand(1, 3, 384, 256)
    with torch.no_grad():
        ref = cn(xc)["corners"].numpy()
    got = cs.run(None, {"image": xc.numpy()})[0]
    print(f"corners.onnx: {cn_path.stat().st_size / 2**20:.1f} MB, max difference {np.abs(got - ref).max():.2e}")
    print(f"recognizer.onnx: {rec_path.stat().st_size / 2**20:.1f} MB")

    write_catalog(OUT / "catalog.bin", q8, scale, index, list(art), list(oracle))
    lic = HUB / "LICENSE"
    if lic.exists():
        (OUT / "LICENSE-DINOv2.txt").write_text(lic.read_text(encoding="utf-8"), encoding="utf-8")
    else:
        print("WARNING: no DINOv2 LICENSE file found beside the torch hub copy; add it by hand")
    (OUT / "manifest.json").write_text(json.dumps({
        "version": VERSION, "recognizer": "recognizer.onnx", "corners": "corners.onnx", "catalog": "catalog.bin",
        "input": {"recognizer": [1, 3, IN_H, IN_W], "corners": [1, 3, 384, 256]},
        "bytes": {p.name: p.stat().st_size for p in OUT.iterdir() if p.suffix in (".onnx", ".bin")},
    }, indent=1), encoding="utf-8")
    print("done:", OUT)


if __name__ == "__main__":
    main()
