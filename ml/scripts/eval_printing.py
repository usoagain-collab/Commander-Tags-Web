"""Score the printing step (scanner/printing.py) on frames saved by printing_frames.py.

Scores dev only unless --test is given. Tune on dev; run --test once settings are fixed.

Reports, single frame and pooled per scan (a site capture's 5 frames, or a video clip's 3-7):
right card, right printing from the fingerprint alone, and right printing with the printing step.
A pooled scan averages the fingerprints (as the phone does), then sums each frame's printing scores.

Needs the candidates' Scryfall pictures in data/cache/printing/normal/ (printing_frames.py lists them;
fetch_printing_pictures.py downloads them).

Run:
  uv run python -I scripts/eval_printing.py [--test] [--k 8]
"""

import argparse
import collections
import json
import sys
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ML))

import numpy as np  # noqa: E402
import torch  # noqa: E402
from PIL import Image  # noqa: E402

from scanner import printing  # noqa: E402
from scanner.recog_data import DATA  # noqa: E402

DIR = DATA / "cache" / "printing"


def load(path: Path, dev) -> torch.Tensor:
    with Image.open(path) as im:
        return torch.from_numpy(np.asarray(im.convert("RGB")).copy()).permute(2, 0, 1).float().div(255).to(dev)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--test", action="store_true", help="also score the locked test frames")
    ap.add_argument("--k", type=int, default=printing.MAX_CANDIDATES, help="printings compared at most")
    ap.add_argument("--lang", default="en", help="language setting ('' = any)")
    ap.add_argument("--show", action="store_true", help="list every printing miss")
    args = ap.parse_args()
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    frames = json.loads((DIR / "frames.json").read_text(encoding="utf-8"))
    parts = ("dev", "test") if args.test else ("dev",)
    pics: dict[str, torch.Tensor] = {}
    all_sets = {c["set"] for o in frames for c in o["candidates"]}

    def pic(c):
        key = f"{c['id']}_{c['face']}"
        if key not in pics:
            pics[key] = load(DIR / "normal" / f"{key}.jpg", dev)
        return pics[key]

    for part in parts:
        fs = [o for o in frames if o["part"] == part]
        single = []
        for o in fs:
            cands = o["candidates"]
            if args.lang:  # the scanner's language setting: only that language's printings, when there are any
                cands = [c for c in cands if c["lang"] == args.lang] or cands
            cands = cands[: args.k]
            prior = printing.prior([c["set"] for c in cands], [c["score"] for c in cands], all_sets)
            r = printing.pick(load(DIR / o["frame"], dev), torch.stack([pic(c) for c in cands]), prior) if len(cands) > 1 else None
            o["_scores"] = {c["id"]: float(r["scores"][i]) for i, c in enumerate(cands)} if r else {cands[0]["id"]: 1.0}
            o["_margin"] = r["margin"] if r else 1.0
            chosen = cands[r["best"]]["id"] if r else cands[0]["id"]
            single.append(chosen == o["truth"])
            if args.show and o["right_art"] and chosen != o["truth"]:
                print(f"  miss {o['frame']}: truth {o['truth_set']} {o['truth_number']}, chose "
                      f"{next(c['set'] + ' ' + c['number'] for c in cands if c['id'] == chosen)} "
                      f"(margin {o['_margin']:.3f}; truth in top {args.k}: {any(c['id'] == o['truth'] for c in cands)})")
        print(f"{part}, single frame ({len(fs)}): card {np.mean([o['right_card'] for o in fs]):.1%}, "
              f"printing from picture {np.mean([o['right_printing'] for o in fs]):.1%}, "
              f"with printing step {np.mean(single):.1%}")
        # pooled per scan: average fingerprints -> art via the frames' own candidate lists is not enough
        # (pooling can change the art), so pool the frame verdicts: majority art, summed printing scores
        groups = collections.defaultdict(list)
        for o in fs:
            groups[o["frame"].rsplit("_", 1)[0]].append(o)
        card_ok = pic_ok = step_ok = 0
        for g in groups.values():
            fp = np.mean([o["fp"] for o in g], 0)
            fp /= np.linalg.norm(fp)
            # the pooled pick: the candidate (from any frame's list) whose fingerprint score summed is best
            pool = collections.defaultdict(float)
            step = collections.defaultdict(float)
            for o in g:
                for c in o["candidates"]:
                    pool[c["id"]] += c["score"]
                for i, s in o["_scores"].items():
                    step[i] += s
            top = max(pool, key=pool.get)
            truth = g[0]["truth"]
            same_art = {c["id"] for o in g for c in o["candidates"] if top in {x["id"] for x in o["candidates"]}}
            card_ok += any(o["right_card"] for o in g if o["candidates"][0]["id"] == top) or top == truth
            pic_ok += top == truth
            best = max((i for i in step if i in same_art), key=step.get, default=top)
            step_ok += best == truth
        n = len(groups)
        print(f"{part}, pooled per scan ({n}): printing from picture {pic_ok / n:.1%}, with printing step {step_ok / n:.1%}")


if __name__ == "__main__":
    main()
