"""Pre-fill the labeling page with the model's guess for frames nobody has labeled yet.

For each frame in data/frames/cards/ without a label: the corner finder's
corners (2 passes) and the recognizer's best printing (DINOv2 + trained head),
plus its next 2 card guesses. Written to data/labels/guesses.json, which the
labeling page reads: an unlabeled frame opens with the guess filled in, and
nothing counts until David presses Save (a confirmation). Corners left as
guessed are saved with corners_guess: true, so corner training skips them.

Run:
  uv run python -I scripts/guess_labels.py --head runs/dino-head-v1/last.pt
"""

import argparse
import csv
import json
import sys
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML))

import numpy as np  # noqa: E402
import torch  # noqa: E402
from PIL import Image  # noqa: E402

from scanner.corner_model import CornerNet  # noqa: E402
from scanner.dino import features, load_backbone  # noqa: E402
from scanner.dino_head import DinoHead  # noqa: E402
from scanner.recog_data import CACHE, DATA  # noqa: E402
from scanner.refine import find_corners  # noqa: E402
from scanner.straighten import straighten  # noqa: E402


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--head", default="runs/dino-head-v1/last.pt")
    p.add_argument("--corners", default="runs/corners-v2/best.pt")
    p.add_argument("--all", action="store_true", help="also frames that already have a label")
    args = p.parse_args()
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    labels = json.loads((DATA / "labels" / "labels.json").read_text(encoding="utf-8"))
    frames = sorted(f for f in (DATA / "frames" / "cards").glob("*.jpg") if args.all or f.name not in labels)
    with open(CACHE / "recog_312.csv", encoding="utf-8", newline="") as f:
        index = list(csv.DictReader(f))
    z = np.load(ML / "runs" / "recog-v3" / "compare" / "dino_catalog.npz")
    clean = torch.from_numpy(np.stack([z["cls"], z["patch"]], 1)).to(dev)
    head = DinoHead().to(dev).eval()
    head.load_state_dict(torch.load(ML / args.head, map_location=dev)["head"])
    cat = head.embed(clean)
    backbone = load_backbone(dev)
    cnet = CornerNet(pretrained=False).to(dev).eval()
    cnet.load_state_dict(torch.load(ML / args.corners, map_location=dev)["model"])

    out = {}
    for path in frames:
        with Image.open(path) as im:
            im = im.convert("RGB")
            W, H = im.size
            t = torch.from_numpy(np.asarray(im).copy()).permute(2, 0, 1).float().div(255).to(dev)
        quad = find_corners(cnet, t, 2)[-1]["corners"]
        with torch.no_grad():
            q = head(features(backbone, straighten(t, quad)[None]))
            v, i = (q @ cat.T)[0].topk(100)
        picks, names = [], set()
        for c, s in zip(i.tolist(), v.tolist()):
            r = index[c]
            if r["name"] not in names:
                names.add(r["name"])
                picks.append({"id": r["id"], "face": int(r["face"]), "name": r["name"], "set": r["set"],
                              "collector_number": r["collector_number"], "score": round(s, 3)})
            if len(picks) == 3:
                break
        out[path.name] = {"corners": (quad.cpu() / torch.tensor([W, H])).tolist(), "printing": picks[0],
                          "others": picks[1:]}
        print(f"{path.name}: {picks[0]['name']} ({picks[0]['set']} {picks[0]['collector_number']}) "
              f"{picks[0]['score']:.3f}", flush=True)
    dest = DATA / "labels" / "guesses.json"
    dest.write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(f"{len(out)} guesses in {dest}")


if __name__ == "__main__":
    main()
