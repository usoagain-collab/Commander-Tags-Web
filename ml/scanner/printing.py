"""Stage 2: which printing of the winning artwork is this?

Same-art printings differ only in small details: the collector line in the bottom corner (set code,
number, foil star, The List's icon), the copyright line, the set symbol, sometimes the frame. The
recognizer's fingerprint (224 px wide) can't see those. So compare the flat photo with each candidate's
clean Scryfall picture at 488 x 680, only where the candidates differ from each other. Works on old cards
too (no set code in the corner before 2015), unlike reading the corner's text.

1. Both pictures go to gray "detail" (picture minus a blurred copy), so glare, haze and colour casts
   count for little and print and edges for a lot.
2. Line the photo up with the pictures: find where each textured tile of the candidates' average picture
   sits in the photo, fit a homography (corner errors move things by up to about 5% of the card's width).
3. Cut the card into small overlapping tiles and keep the ones where the candidates' pictures disagree
   (1 - correlation, with a few px of play because Scryfall's scans aren't lined up exactly).
4. Each kept tile votes: how much better each candidate matches the photo there than the candidates'
   average does, against how much the candidates differ there, so one changed digit counts fully.
5. The bottom band (collector line, copyright) averages its votes, the rest of the card averages its own,
   and the bottom counts 70%. Scryfall's pictures of foil-only printings carry printed-on shine in the art
   and title bar that real cards don't show, which outvoted the corner when every tile counted alike.

Settings tuned on the dev frames only (Nov 29, 2026); the locked test set was scored once afterwards.
This is the reference for the browser version (src/core/scan/model/printing.ts); keep them in step.
Nov 30, 2026: the browser version adds a collector-line strip vote and a promo-twin prior (see its STRIP and
PROMO_PRIOR), tuned on the dev frames with scripts/printing-misses.mts; not ported here yet.
"""

import torch
import torch.nn.functional as F

W, H = 488, 680
TILE = 24
STRIDE = 12
REST_STRIDE = 24     # outside the bottom band, every other tile (most of the work, and the vote is an average)
EDGE = 0.025         # skip tiles this close to the card's edge (rounded corners, sleeves)
BLUR = float(__import__("os").environ.get("PR_BLUR", "1.0"))
HIGHPASS = float(__import__("os").environ.get("PR_HP", "4.0"))
# alignment
ALIGN_STRIDE = 40
SEARCH = 24          # px searched around each alignment tile
MIN_TEXTURE = 0.01   # an alignment tile needs this much detail
MIN_MATCH = 0.4      # and must be found this clearly
SHIFT = 30           # px, most a tile may move after alignment
# voting
PLAY = 4             # px, each candidate's own extra shift after alignment
TPL_PLAY = 4         # px, between candidates' pictures when measuring how much a tile differs
MIN_DIFFER = 0.05    # tiles where the candidates agree better than this don't vote
BOTTOM_BAND = 0.86   # below this (share of the card's height): the collector line, artist and copyright
BOTTOM_SHARE = 0.7   # how much the bottom band's vote counts
import os
MAX_CANDIDATES = int(os.environ.get("PR_K", "12"))
PROMO = float(os.environ.get("PR_PROMO", "0"))
PICTURE = float(os.environ.get("PR_PIC", "0"))


def is_promo(code: str, sets: set) -> bool:
    """The List, and promo sets named after their main set (pneo next to neo)."""
    return code == "plst" or (code.startswith("p") and len(code) >= 4 and code[1:] in sets)


def prior(codes: list, scores: list, sets: set) -> list:
    """Before looking at details: promo twins are less likely than the main printing, and the fingerprint's own
    score says a little."""
    top = max(scores)
    return [-PROMO * is_promo(c, sets) + PICTURE * (s - top) for c, s in zip(codes, scores)]


def gray(x: torch.Tensor) -> torch.Tensor:
    """(..., 3, h, w) -> (..., 1, h, w)."""
    w = torch.tensor([0.299, 0.587, 0.114], device=x.device, dtype=x.dtype).view(3, 1, 1)
    return (x * w).sum(-3, keepdim=True)


def blur(x: torch.Tensor, s: float) -> torch.Tensor:
    k = int(s * 3) * 2 + 1
    t = torch.arange(k, device=x.device, dtype=x.dtype) - k // 2
    g = torch.exp(-t ** 2 / (2 * s * s))
    g = (g / g.sum()).view(1, 1, 1, k)
    x = F.conv2d(F.pad(x, (k // 2, k // 2, 0, 0), mode="replicate"), g)
    return F.conv2d(F.pad(x, (0, 0, k // 2, k // 2), mode="replicate"), g.transpose(2, 3))


def zncc_map(win: torch.Tensor, tpl: torch.Tensor) -> torch.Tensor:
    """Correlation of tpl (B, 1, th, tw) at every position of win (B, 1, wh, ww): (B, wh-th+1, ww-tw+1)."""
    b, _, th, tw = tpl.shape
    n = th * tw
    t = tpl - tpl.mean((2, 3), keepdim=True)
    tn = t.flatten(1).norm(dim=1).clamp_min(1e-6)
    num = F.conv2d(win.view(1, b, *win.shape[2:]), t, groups=b)[0]
    s1 = F.avg_pool2d(win, (th, tw), stride=1)[:, 0] * n
    s2 = F.avg_pool2d(win * win, (th, tw), stride=1)[:, 0] * n
    var = (s2 - s1 * s1 / n).clamp_min(1e-6)
    return num / (var.sqrt() * tn.view(b, 1, 1))


def tiles(stride: int) -> list[tuple[int, int]]:
    x0, y0 = int(W * EDGE), int(H * EDGE)
    return [(x, y) for y in range(y0, H - y0 - TILE + 1, stride) for x in range(x0, W - x0 - TILE + 1, stride)]


def prepare(img: torch.Tensor, sharp: bool) -> torch.Tensor:
    """(3, h, w) 0..1 -> (1, 1, H, W) gray detail. Clean pictures are blurred a little first."""
    g = F.interpolate(gray(img)[None], size=(H, W), mode="bilinear", align_corners=False, antialias=True)
    if sharp:
        g = blur(g, BLUR)
    return g - blur(g, HIGHPASS)


def fit_homography(src: torch.Tensor, dst: torch.Tensor, w: torch.Tensor) -> torch.Tensor:
    """Weighted least squares (N, 2) -> (N, 2), N >= 4: 3x3 matrix."""
    x, y, u, v = src[:, 0], src[:, 1], dst[:, 0], dst[:, 1]
    z, o = torch.zeros_like(x), torch.ones_like(x)
    a1 = torch.stack([x, y, o, z, z, z, -u * x, -u * y], -1)
    a2 = torch.stack([z, z, z, x, y, o, -v * x, -v * y], -1)
    A = torch.cat([a1, a2]) * torch.cat([w, w])[:, None]
    b = torch.cat([u, v]) * torch.cat([w, w])
    h = torch.linalg.lstsq(A, b[:, None]).solution[:, 0]
    return torch.cat([h, torch.ones(1, dtype=h.dtype, device=h.device)]).view(3, 3)


def apply(Hm: torch.Tensor, pts: torch.Tensor) -> torch.Tensor:
    p = torch.cat([pts, torch.ones_like(pts[:, :1])], 1) @ Hm.T
    return p[:, :2] / p[:, 2:3]


def crops(img: torch.Tensor, pos: list[tuple[int, int]], size: int) -> torch.Tensor:
    """img (1, 1, h, w) -> (N, 1, size, size) at the given top-left corners."""
    return torch.stack([img[0, :, y:y + size, x:x + size] for x, y in pos])


def where(p: torch.Tensor, mean: torch.Tensor) -> torch.Tensor:
    """Homography (picture px -> photo px) fitted to where each textured tile of the candidates' average
    picture is found in the photo (art included: it's shared)."""
    pos = tiles(ALIGN_STRIDE)
    tl = crops(mean, pos, TILE)
    ok = tl.flatten(1).std(1) >= MIN_TEXTURE
    pos = [q for q, o in zip(pos, ok.tolist()) if o]
    ident = torch.eye(3, device=p.device)
    if len(pos) < 6:
        return ident
    pp = F.pad(p, (SEARCH,) * 4, mode="replicate")
    m = zncc_map(crops(pp, pos, TILE + 2 * SEARCH), tl[ok]).flatten(1)
    best, arg = m.max(1)
    side = 2 * SEARCH + 1
    dy, dx = arg // side, arg % side
    c = TILE / 2
    src = torch.tensor([[x + c, y + c] for x, y in pos], device=p.device)
    dst = src + torch.stack([dx, dy], 1).float() - SEARCH
    good = best >= MIN_MATCH
    if int(good.sum()) < 6:
        return ident
    src, dst, w0 = src[good], dst[good], best[good]
    w = w0.clone()
    Hm = ident
    for _ in range(4):  # refit, dropping tiles that don't agree (repeated texture, glare)
        Hm = fit_homography(src, dst, w)
        r = (apply(Hm, src) - dst).norm(dim=1)
        keep = r < max(3.0, float(r.median()) * 2.5)
        if int(keep.sum()) < 6:
            return ident
        w = torch.where(keep, w0, torch.zeros_like(w0))
    return Hm


def differing(t: torch.Tensor) -> tuple[list[tuple[int, int]], torch.Tensor, torch.Tensor, torch.Tensor]:
    """Tiles where the candidates' pictures (K, 1, H, W) disagree: positions, how much they differ (N,),
    whether each is in the bottom band (N,), and the candidates' tiles (K, N, 1, T, T)."""
    k = t.shape[0]
    x0, y0 = tiles(STRIDE)[0]
    pos = [(x, y) for x, y in tiles(STRIDE)
           if (y + TILE / 2) / H > BOTTOM_BAND or ((x - x0) % REST_STRIDE == 0 and (y - y0) % REST_STRIDE == 0)]
    tl = torch.stack([crops(t[i:i + 1], pos, TILE) for i in range(k)])
    tp = F.pad(t, (TPL_PLAY,) * 4, mode="replicate")
    win = torch.stack([crops(tp[i:i + 1], pos, TILE + 2 * TPL_PLAY) for i in range(k)])
    dis = torch.zeros(len(pos), device=t.device)
    for i in range(k):
        for j in range(k):
            if i != j:
                dis = torch.maximum(dis, 1 - zncc_map(win[j], tl[i]).flatten(1).max(1).values)
    cy = torch.tensor([(y + TILE / 2) / H for _, y in pos], device=t.device)
    bottom = (cy > BOTTOM_BAND).float()
    keep = dis >= MIN_DIFFER
    return [q for q, o in zip(pos, keep.tolist()) if o], dis[keep], bottom[keep], tl[:, keep]


@torch.no_grad()
def pick(photo: torch.Tensor, templates: torch.Tensor, prior: list | None = None) -> dict:
    """photo (3, h, w) flat card 0..1; templates (K, 3, h', w') the candidates' clean pictures.
    Returns scores (K,), the chosen index, margin, and how many tiles voted."""
    k = templates.shape[0]
    if k == 1:
        return {"scores": torch.ones(1), "best": 0, "margin": 1.0, "tiles": 0}
    p = prepare(photo, False)                                        # (1, 1, H, W)
    t = torch.cat([prepare(x, True) for x in templates])            # (K, 1, H, W)
    Hm = where(p, t.mean(0, keepdim=True))
    pos, dis, bottom, tl = differing(t)
    if not pos:
        return {"scores": torch.zeros(k), "best": 0, "margin": 0.0, "tiles": 0}
    c = TILE / 2
    centers = torch.tensor([[x + c, y + c] for x, y in pos], device=p.device)
    off = (apply(Hm, centers) - centers).round().clamp(-SHIFT, SHIFT).long().tolist()
    S = SHIFT + PLAY
    pp = F.pad(p, (S,) * 4, mode="replicate")
    local = crops(pp, [(x + ox + SHIFT, y + oy + SHIFT) for (x, y), (ox, oy) in zip(pos, off)], TILE + 2 * PLAY)
    sc = torch.stack([zncc_map(local, tl[i]).flatten(1).max(1).values for i in range(k)], 1)   # (N, K)
    ev = ((sc - sc.mean(1, keepdim=True)) / dis.clamp_min(MIN_DIFFER)[:, None]).clamp(-1, 1)
    nb, nr = float(bottom.sum()), float((1 - bottom).sum())
    vb = (ev * bottom[:, None]).sum(0) / max(nb, 1)
    vr = (ev * (1 - bottom)[:, None]).sum(0) / max(nr, 1)
    s = vb if nr == 0 else vr if nb == 0 else BOTTOM_SHARE * vb + (1 - BOTTOM_SHARE) * vr
    if prior is not None:
        s = s + torch.tensor(prior, device=s.device, dtype=s.dtype)
    order = torch.argsort(s, descending=True)
    return {"scores": s.cpu(), "best": int(order[0]), "margin": float(s[order[0]] - s[order[1]]), "tiles": len(pos)}
