# Scanner models: training our own on the laptop

Draft, Nov 22, 2026; revised Nov 27, 2026 after the DINOv2 result and an architecture review. Goal from David: scanning as fast and accurate as ManaBox, or better. Research behind this: `docs/spec.md` → "Card scanner research" and "How ManaBox gets it fast and right".

## Summary

Two neural networks, trained or tuned on David's laptop from Scryfall's card images, running in the phone's browser:

1. **Corner finder**: looks at the camera picture and puts a dot on each of the card's 4 corners, even when the card is tilted, on a busy table, or under a finger. Replaces today's edge finder (`houghCorners`), our weakest step.
2. **Card recognizer**: looks at the straightened card and turns it into a "fingerprint" of numbers. The same printing gives nearly the same numbers in any light; different printings give different numbers. The closest fingerprint in a catalog of every printing, grouped by artwork, picks the card. Since Nov 27, 2026 it starts from Meta's DINOv2 ViT-S/14 (Apache 2.0), not our own EfficientNet (see Phase 3).
3. **The corner reading we already built** (set code and collector number) picks the printing among those that share the art (2015+ frames); older frames use the set symbol and border, and when it's still unclear the scanner shows the candidates as pictures for one tap.
4. **Several frames per card**, not one: blurred or glary frames are dropped and 3-5 sharp ones must agree before a card is added.

This is the design CardVision and CollectorVision use. Nothing is AGPL and nothing costs per scan.

**Size on the phone (to be measured, Phase 3):** about 3 MB corner finder + a 22-44 MB DINOv2 recognizer + a 15-44 MB catalog, downloaded once. If that's too big or too slow on iPhone Safari, we distill DINOv2 into a phone-sized model (planned 5 MB recognizer and 14-28 MB catalog).

**Rough time:** 4-6 weeks part-time was the Nov 22 estimate; at day 5 we are in phase 3. Revised: 2-3 more weeks if DINOv2 ships as is, 4-5 if it must be distilled for the phone. Most of it is unattended runs overnight. Each phase ends with a go / no-go on real photos of David's cards, so we find out early if something isn't working.

## The laptop

| Part | What it has | What it means |
| --- | --- | --- |
| Graphics card | GTX 1660 Ti Max-Q, 6 GB | Enough for small models. Slower than a desktop card: a training run is a night, not an hour |
| Processor | Ryzen 7 3750H, 4 cores | Too few to make fake photos fast enough for the graphics card, so the photo effects run on the graphics card too (kornia library) |
| Memory | 16 GB | Fine |
| Disk | 272 GB free | Needs about 15 GB (card images, fake photos, runs) |

Keep it plugged in and on a hard surface during runs; a thin laptop slows itself down when hot. If we ever want speed, a rented cloud graphics card costs a few dollars a run and the same code runs there unchanged.

## Ground rules

- **License-clean:** plain PyTorch and torchvision (BSD), kornia (Apache-2.0), onnxruntime (MIT), DINOv2 (Apache-2.0; credit and license text when shipped). **No Ultralytics YOLO** (AGPL) and no CollectorVision code or weights (AGPL). Starting weights: torchvision's ImageNet weights (the usual starting point for small models, used commercially all over).
- **Training pictures come from Scryfall's own card images**, which Scryfall provides for making Magic software. The catalog we ship is numbers worked out from those images, not the images. If in doubt, ask Scryfall.
- **Backgrounds come from David's own videos** of his tables, desk, playmats, binders and sofa, plus computer-made textures. No downloaded photo collections with unclear licenses.
- **Real photos decide everything.** Fake photos train the models; only David's real photos and videos say whether they're good.

## Where it lives

- New folder `ml/` in the repo: Python code, its own `README.md`, run with `uv` on Python 3.12 (PyTorch may not support the 3.14 already installed).
- Not committed: `ml/data/` (images, videos, fake photos) and `ml/runs/` (training output). Finished models (ONNX files, a few MB) and the catalog go to storage, not git (see open decisions).
- Browser side stays in `src/lib/scan/` and `/admin/scan-lab`, as now.

## Phase 0: set up (one evening)

- Install `uv`, Python 3.12, PyTorch with CUDA; a 1-minute check that training runs on the graphics card.
- Download Scryfall's `default_cards` list (every printing; we don't store all printings in our database, they don't fit) and keep paper printings with images: about 110,000.
- Download each printing's `normal` image (488 × 680), shrunk to 320 px tall and saved as JPEG: about 3 GB. At 10 a second that's about 3 hours, run unattended, resumable.
- **Done Nov 22, 2026** (`ml/`, see its README): the graphics card trains MobileNetV3-Small at **836 images a second** (full precision; the "channels last" layout made it 8 times slower on this card). 110,941 paper printings with pictures, 115,080 pictures counting back faces; the picture download (about 3.7 GB, 3.2 hours) runs from `scripts/download_images.py`.

## Phase 1: real test set (David, about 2 hours spread out)

Nothing else is trustworthy without this.

- **Surfaces:** about 10 short videos (30 s each) of places you'd scan on, with no cards: table, desk, towel, playmat, sofa, binder page, a stack of other cards. Frames from these become training backgrounds.
- **Cards:** short videos of about 150 of your own cards, one card each, held still then tilted, some with a finger on a corner, some sleeved, some in bad light. Mix: Star Trek foils, reprint-heavy staples (Sol Ring, Command Tower, basics), showcase and borderless, pre-2015 frames, a few non-English.
- **Labels:** (built Nov 22, 2026 as a page served from the laptop, `ml/scripts/label_server.py`, instead of a scan lab tab: frames and labels live in `ml/data/`, and browsers play HEVC phone video unreliably.) Originally planned as a new tab in the scan lab: pick a frame, tap the 4 corners (the current edge finder suggests them, you fix them), and pick the printing from its pictures (the lab already does this part). About 300 labeled frames in total. Some go into a fine-tune set, the rest are the test set the models never see.
- **Status Nov 27, 2026:** 101 frames of 25 cards, mostly Star Trek, Secret Lair and showcase frames. Too few and too narrow (one card moves a score 3-7%). Second shoot of about 150 everyday cards planned, with the checklist below. The split is by card and decided before training: about 100 cards locked as the test, the other 50 may train.

**Second shoot checklist (about 150 cards, one 5-8 s clip each):**

- **Cards:** 40 modern commons and uncommons (2015+ frames); 20 basics from different sets; 15 heavily reprinted staples (Sol Ring, Command Tower, Arcane Signet, Counterspell…); 20 from 2003-2014 frames; 10 old-border (pre-2003); 10 borderless, showcase or extended art; 10 foils (any etched too); 5 double-faced (both faces); 5 non-English; 10 that share art with another printing owned (shoot both).
- **Sleeves, spread across cards:** bare about 50%, matte sleeve 20%, glossy sleeve 15%, binder page 10%, toploader 5%.
- **Light:** daylight, warm overhead, dim lamp, a few with glare on purpose.
- **Surfaces:** table, playmat, held in hand, on top of a stack.
- **Angles:** about 10 clips upside-down, a few sideways. Hold still about 1 s, then tilt slowly.
- **Second phone:** about 20 cards on another phone, so the model doesn't learn one camera.
- **Names:** name each clip `card-name_set_sleeve_light.mov` (e.g. `sol-ring_c21_glossy_dim.mov`) or keep a list, so printings don't need labeling by hand.

## Phase 2: corner finder (1-2 weeks)

**Status (Nov 22, 2026):** fake photo generator (`ml/scanner/synth.py`), model (`ml/scanner/corner_model.py`) and training (`ml/scripts/train_corners.py`) built; first run `corners-v1` (40,000 steps, about 2.6 million fake photos, 384 x 256 portrait input instead of 256 x 256 because phone frames are portrait) started overnight. Two of the 10 surface videos are kept out of training as the "no card" test.

**Fake photos, made on the fly** (never the same twice):

- A card image with rounded corners, placed on a background frame at any rotation, tilted up to about 50° (perspective), 15-90% of the picture.
- Clutter: other cards around and under it, partly overlapping; a skin-colored finger shape over a corner or an edge.
- Camera effects: motion blur, out of focus, glare spots and sleeve sheen, foil rainbow sheen, shadows, dim and warm light, noise, JPEG blockiness.
- 20% with no card at all, so it learns to say "no card".

**Model:** MobileNetV3-Small (about 1.5 M settings to learn) with a small "heatmap" head that marks each corner, plus a "card present" score and a "this corner is hidden" score per corner. Input 256 × 256, corners named by the card's own top-left, so it also knows which way up the card is. About 3 MB.

**Training:** about 200,000 fake photos per run, a night each. Then a short fine-tune on the ~150 labeled real frames if the fake-only model falls short.

**Go / no-go on the real test set:**

- Corners within 2% of the card's width on average, 95% of frames within 4%.
- "No card" correct on 99% of empty frames.
- Under 50 ms a frame in Chrome on David's phone.
- Side by side with today's `houghCorners` in the lab: clearly better, or we stop and rethink.

## Phase 3: card recognizer (revised Nov 27, 2026)

**Where it stands:** our own trained models stalled on real frames; Meta's DINOv2 ViT-S/14 with no training beat them by nearly 3 times. The plan below starts from DINOv2 and measures before training anything.

### Results so far

All on the 101 real frames (25 cards, 3-7 frames each) with hand-labeled corners, searched against all 115,080 printings.

| Run | What it was | Right card (top 1 / top 5) | Right printing (top 1 / top 5) |
| --- | --- | --- | --- |
| recog-v1, Nov 26 | EfficientNet-B0, ArcFace, one class per printing | 16% at step 1,000, then 0% (collapsed: every picture got the same fingerprint) | - |
| recog-v2, Nov 26-27 | EfficientNet-B0, photo / clean-picture pairs (`pair_loss`), batch norm shift fixed at 0, backbone lr 1e-4 | 27.7% / 47.5% | 27.7% / 44.6% |
| recog-v3 best (step 2,000), Nov 27 | As v2, fakes made hazy, warm and phone-smoothed to match David's frames | 21.8% / 34.7% | 18.8% / 28.7% |
| recog-v3 last (step 28,000) | same | 15.8% / 33.7% | 9.9% / 29.7% |
| **DINOv2 ViT-S/14, no training**, Nov 27 | Meta's ready-made model, CLS token, L2-normalized, 224 wide | **76.2% / 82.2%** | **58.4% / 80.2%** |

DINOv2 with averaged patch tokens instead of the CLS token: 70.3% card, 57.4% printing. DINOv2 found 22 of the 25 cards at least once. Fingerprinting the whole catalog took 17 minutes on the laptop.

**What the runs taught us:**

- Fake photos were the weak link, not the model size. v2 and v3 scored 97-98% on fakes and under 30% on real frames. Matching the fakes' brightness, color and sharpness to David's frames (v3) made real frames worse.
- A model trained on 142 million general photos already sees past haze and color casts. Start from it.
- Every v2 miss was the wrong card. **All 18 of DINOv2's printing misses picked another printing of the same artwork**; it never picked a different artwork of the right card (right card 76.2% = right artwork 76.2%). The card-vs-printing gap is entirely a same-art problem, which is what Stage 2 is for.
- The catalog has **56,811 distinct artworks**, 2.03 printings each on average: 56% have one printing, 40% have 2-5, 4% have 6-20, the largest group 41.
- 25 cards is too few to trust: one card flipping moves the score 3-7%.

**License:** DINOv2 code and weights are Apache 2.0 (checked in the downloaded README). Shipping it (even fine-tuned or shrunk) needs the license text beside the model file and a credit line on the site ("Card recognition built on DINOv2 by Meta AI, Apache License 2.0"), and no suggestion that Meta endorses us. The same repository's X-ray DINO and Cell-DINO weights are noncommercial: never use them. Check the license of any other model (DINOv3 and others) before trying it.

### Design

**Stage 1, which card:** a DINOv2 fingerprint of the straightened card, searched against a catalog of every printing. Results are grouped by artwork (`illustration_id`) before deciding. The catalog stays one entry per printing (or per artwork plus frame style), because Scryfall gives a normal printing and its borderless, extended or showcase version the same `illustration_id`, and those look nothing alike as whole cards. The catalog is shrunk mainly by PCA and quantization, measured below. Three artwork options are compared: the main printing's fingerprint per artwork, the average per artwork, and every printing kept with scores grouped by artwork. One per artwork would halve the catalog (7.3 MB at 128 numbers and 8 bits, 21.8 MB at 384), not cut it to a third.

**Stage 2, which printing:** only among the printings that share the winning artwork (usually 2-20).

- 2015+ frames: the corner reading (set code and collector number) we already built picks one. Set codes are printed only since Magic 2015 and collector numbers only since Exodus (1998), and some same-art twins share a code (promo stamps, foil-only versions).
- Older frames (no bottom-left code): set symbol, border color and frame era from small crops, else the one-tap picker.
- Still unclear: show the candidates as pictures for one tap. Never save a guess silently.

**Several frames, not one:** a sharpness and glare gate drops blurred or blown-out frames. Then the fingerprints of 3-5 sharp frames are averaged (L2-normalized), or 2 of 3 frames must agree with a clear margin over the runner-up. Auto-add only past that bar. Our test frames from one clip are near-identical, so pooled scores overstate the gain from independent looks: report single-frame and pooled scores separately.

**Upside-down cards:** the corner finder labels the card's own top-left first, so it already predicts orientation. Measure how often it gets 180 degrees wrong; if it matters, also search the 180-degree turned crop and keep the better score.

**Training, only after the benchmarks below:**

1. Keep the DINOv2 backbone frozen. Train a small projection head (or a LoRA adapter) that maps camera fingerprints into the clean-picture space, on synthetic pairs from all 115,080 printings plus a small set of real frames.
2. Only if the head stalls on the locked test: tune the last few DINOv2 blocks at a low learning rate on synthetic pairs. The worry about forgetting applies to training on 150 real cards alone, not to the full synthetic set, but it is judged on the locked test only.
3. Never tune settings against the locked test.

**Real-frame split, decided by card before any training:** about 100 cards are the locked test (the current 25 plus 75 new). The other 50 cards' frames may be used for training. The same card is never in both. Measuring 98% honestly needs about 150 test cards at least (0 misses in 150 still allows up to 2% error at 95% confidence), and about 300 eventually. The head trains mainly on fakes; real frames only from cards outside the test set.

### Benchmarks to run first (no training)

**On the laptop, the 101 frames (then the new set):**

| Test | Variants | Answers |
| --- | --- | --- |
| Corner error vs recognizer error | DINOv2 on (a) hand corners, (b) corners-v2 corners, (c) corners-v2 plus the zoom pass (`refine.py`), (d) hand corners nudged 2% and 4%; right card, artwork and printing | How much of the 23.8% card miss is warp error, and whether corners-v2 crops cut off the collector line |
| Quality gate | Blur and glare measures against the misses | Whether a sharpness / glare gate would drop the bad frames |
| Catalog size | 384-dim fp16, 384-dim int8, PCA to 128 plus int8, product quantization; by printing vs grouped by artwork | Smallest catalog that keeps accuracy |
| Several frames | Average of 3-5 sharp frames; 2-of-3 agreement with a margin | Right card, and wrong-but-confident rate |
| Upside-down | Frames turned 180 degrees | Whether orientation needs its own check |
| Old method baseline | The scan lab's current OCR plus picture match, run in a headless browser on the laptop | The floor to beat |

**On David's phones (iPhone Safari, Android Chrome), a test page:**

- ViT-S/14 at fp32, fp16 and int8; WASM one thread, WASM threads, WebGPU where available.
- Measure: download size, cold start, peak memory (on iPhone, whether the tab survives), median time per card over 20 runs, and search time over 115,080 fingerprints at each catalog size; the corner finder runs alongside.
- WASM threads and WebGPU only work on a secure (https) page with cross-origin isolation, so the test files (22-88 MB) can't be served from a plain laptop address. Options: a temporary Cloudflare tunnel from the laptop (new software, David's OK), or Supabase Storage (50 MB per file limit, so split the catalog).
- **Pass:** under 300 ms per card, the tab survives on iPhone, first download under about 40 MB. Otherwise distill: train a phone-sized model to copy DINOv2's fingerprints on the synthetic pairs.

### Phone results (Nov 27, 2026)

**Android Chrome (David's phone: Android 10, 8 cores, 8 GB, cross-origin isolated, WebGPU, 4 threads): pass.**

| Model, backend | Download | Load | First run | Typical run | Page memory |
| --- | --- | --- | --- | --- | --- |
| int8, WASM | 22.9 MB, 6.9 s | 7.1 s | 478 ms | 223 ms | 72 MB |
| fp16, WASM | 42.2 MB, 11.3 s | 0.2 s | 325 ms | 332 ms | 211 MB |
| fp16, WebGPU | 42.2 MB, 10.7 s | 0.2 s | 447 ms | 189 ms | 212 MB |
| int8, WebGPU | 22.9 MB, 5.8 s | 0.1 s | 638 ms | 422 ms | 212 MB |

Catalog search in plain JavaScript: 9 ms for 56,811 artworks at 128-dim int8 (6.9 MB), 28 ms for 115,080 printings at 384-dim (42.1 MB). The tab survived every run.

Accuracy of the exported models on the 101 frames: fp16 matches the full model (76.2% card); the quick int8 conversion loses about 5 points (71.3% card / 53.5% printing). Reading: **fp16 on WebGPU** is the default (189 ms, 42 MB, no accuracy loss); fp16 on WASM (332 ms) is the fallback without WebGPU. A careful int8 conversion calibrated on card pictures may later recover the loss for phones without WebGPU. The 7 s first load was a one-time runtime start-up; later loads took 0.1-0.2 s. Load the model in the background worker when the scanner opens. A whole scan (corners, 3 pooled frames, search) is about 0.7-1 s per card. No distillation needed for Android. iPhone Safari: not tested yet.

**iPhone (iOS 18.7, 4 cores, cross-origin isolated, WebGPU, 4 threads; opened in the LINE app's built-in browser, which is Safari's WebKit engine): pass.**

| Model, backend | Download | Load | First run | Typical run |
| --- | --- | --- | --- | --- |
| int8, WASM | 22.9 MB, 5.8 s | 6.0 s | 480 ms | 177 ms |
| fp16, WASM | 42.2 MB, 9.8 s | 0.2 s | 238 ms | 209 ms |
| fp16, WebGPU | 42.2 MB, 9.7 s | 0.1 s | 606 ms | 110 ms |
| int8, WebGPU | 22.9 MB, 5.5 s | 0.1 s | 647 ms | 283 ms |

Memory isn't reported on iPhone, but the tab survived every run. Catalog search: 9 ms for 56,811 artworks at 128-dim, but 134-403 ms for the bigger catalogs, so the **artwork catalog at 128-dim int8 (6.9 MB) is the one to ship**. fp16 on WebGPU is the default on both phones; fp16 on WASM (209-332 ms) is the fallback. **Phone go / no-go: pass on both. No distillation needed.**

### Benchmark results (Nov 27, 2026, 101 frames, no training)

Raw output on the laptop: `ml/runs/recog-v3/compare/` (`ablations.txt`, `scanlab_hand.json`, `scanlab_cv2.json`; not committed).

| Method | Right card | Right printing |
| --- | --- | --- |
| DINOv2, hand corners | 76.2% | 58.4% |
| DINOv2, corners-v2 (1 pass / 2 passes) | 56.4% / 62.4% | 43.6% / 50.5% |
| DINOv2, 128 numbers, 8-bit, artwork-average catalog (7.3 MB) | 79.2% | 57.4% |
| DINOv2, average of 3 frames | 84.2% | 64.4% |
| Scan lab (OCR + picture), hand corners | 70.3% | 58.4% |
| Scan lab, its own edge finder | 4% | 3% |
| Scan lab, corners-v2 corners | 75.2% | 61.4% |
| **DINOv2 when sure (gap 0.03+), else scan lab, hand corners** | **90.1%** | |
| **Same, corners-v2 corners (end to end today)** | **80.2%** | |

- Confidence: at a gap of 0.03+ to the next artwork, DINOv2 alone decides 68% of frames with 0 wrong (0.02: 72%, 2 wrong).
- Only 9 of 101 frames fool both DINOv2 and the scan lab.
- Upside-down crops drop to 28%, but corners-v2 gets orientation right on 100 of 101 frames. The collector line is cut off on about 2% of corners-v2 crops.
- Blur and glare don't explain the misses; they are specific washed-out or showcase frames.
- The scan lab takes about 6.3 s a frame on the laptop (two OCR passes), so it runs only on unsure frames and same-art printings.

**What follows:** (1) the trained head is trained on fakes with corner-finder-sized errors, since DINOv2 loses 14 points on corners-v2 crops while the OCR copes; (2) the existing corner OCR is Stage 2 and the fallback; (3) pooling over frames; (4) a better corner finder is still worth 10-14 points to DINOv2. Catalog: artwork average, 128 numbers, 8 bits.

### Trained head and corner snapping (Nov 28, 2026)

- **Fakes with real-sized corner misses:** `scripts/corner_errors.py` measured corners-v2 on the 101 frames as the recognizer sees them: median 3.7% of the card width per corner, 90% under 7.6%. The old fakes missed by about half that. `RecogSynth` now copies a real miss (scaled 0.5-1.5, mirrored) on 70% of fakes.
- **Head on frozen DINOv2:** `build_dino_fakes.py` cached DINOv2 features of 4 fakes of every printing (460,320, about 100 minutes); `train_dino_head.py` trains a small residual head (CLS + patch mean -> 384) in 6.5 minutes, with 8,192 random printings plus the 32 nearest other artworks as wrong answers per step. It starts exactly at untrained DINOv2.
- **Snap and re-check:** `scanner/align.py` moves the 4 corners until the flattened photo matches a candidate's clean picture (gray and edge correlation, coarse to fine). `eval_pipeline.py` snaps onto each of the top 8 artworks, fingerprints again and picks the best. The match score separates right from wrong cards on 99% of frames.

| Method, 101 frames, single frame | Right card |
| --- | --- |
| Untrained DINOv2, corners-v2 corners | 62.4% |
| Untrained + snap and re-check (top 8) | 77.2% |
| **Head (last step, not picked on these frames), corners-v2** | **96.0%** (hand corners 97.0%, corners-v2 one pass 97.0%) |
| **Head + snap and re-check (top 8)** | **98.0%**; 93% decided on its own with 0 wrong (gap 0.10) |

Caveat: these 25 cards are now a dev set (they steered choices, and their corner misses shaped the fakes). The honest score comes from the second shoot, never seen in training or tuning. Snapping takes about 2.5 s a frame on the laptop in Python; on the phone it would run only on unsure frames, or be dropped if the head alone holds up on the new cards.

**Locked test (Nov 29, 2026):** 188 frames of 43 cards from the 49 videos never used for tuning (`data/labels/split.json`; David confirmed each frame in the labeling page, which opened with the model's guess; he changed 2 card names and 13 printings). Single frame, corners-v2 corners:

| Method | Right card | Right printing | Decided on its own, wrong |
| --- | --- | --- | --- |
| Untrained DINOv2 | 73.9% | 64.4% | |
| Untrained + snap and re-check (top 8) | 83.5% | 72.3% | 81%, 1 wrong (gap 0.10) |
| **Head (dino-head-v1, last step)** | **98.9%** | **93.1%** | 98%, 0 wrong (gap 0.10) |
| Head + snap and re-check | 98.9% | 93.1% | same |

The done check (90%+ right card, single frame, corner-finder corners) passes. Snapping adds nothing once the head is trained, so the phone can skip it (or keep its match score as a second confidence check). Limits: 43 cards is still small (2 misses, two frames of one clip); labels started from the model's guess; 68 foil and 99 sleeved frames. The second shoot (about 100 more cards) is still needed to measure 98% honestly.

### Where it stands and next steps (Nov 29, 2026)

**Done (scanner v0.1, PR 181):** recognizer = frozen DINOv2 ViT-S/14 + trained head; 98.9% right card and 93.1% right printing on single frames of 43 unseen cards with corners-v2 corners; phones run DINOv2 fp16 on WebGPU in 110-189 ms (Android and iPhone). The 90% single-frame done check passes. Not on the site yet: everything so far runs in Python on the laptop.

**Next, in order:**

1. **Second shoot (David): about 100 new cards**, checklist in Phase 1, clips in `ml/data/videos/cards2`. Extract frames, pre-fill guesses, David confirms. Those cards join the locked test (about 140 cards); about 50 of them may instead go to corner-finder training.
2. **Measure the go / no-go on the bigger test:** 98%+ right card after 3-5 frames, 90%+ right printing from the picture, 95%+ with the corner reading, under 1% wrong and confident.
3. **Printing (Stage 2): done Nov 29, 2026 (v0.2 printing check).** Reading the corner's text was dropped: many misses were pre-2015 cards (Fifth Dawn, Darksteel, Champions, Onslaught) with no set code in the corner. Instead the flat photo (488 x 680) is compared with each same-art printing's Scryfall picture, only where those printings differ (`ml/scanner/printing.py`, browser port `src/core/scan/model/printing.ts`, checked equal by `scripts/printing-check.mts`): gray detail (picture minus a blur), alignment by a homography fitted to tiles of the shared art, small tiles where the candidates disagree each vote (better than the candidates' average, against how much they differ), and the bottom band (collector line, copyright) counts 70% against the rest 30%. That split matters: Scryfall's pictures of foil-only printings (Star Trek lands) carry printed-on shine in the art and title bar that real cards don't show, which outvoted the corner. English printings only when there are any, at most 8 candidates. Tuned on dev only (per scan 84.6% to 100%), then the **locked test set scored once: right printing per scan (3-7 frames) 90.8% from the picture alone, 96.6% with the check** (single frame 84.2% to 88.6%; right card single frame is 92.1%, so that is near its ceiling). 4 test scans are still wrong. The single-frame printing misses are all old-frame cards (Legions, Scourge, Onslaught, Fifth Dawn, Torment) against 10th Edition, Commander and World Championship reprints, with tiny margins. The browser version gets the same 96.6% (single frame 89.3%); on the laptop it takes a median 1.75 s per scan (max 5.9 s with 8 candidates), so about 3 times that on a phone, in a Web Worker after the card is decided. Phone timing still to be measured.
4. **Export for the phone: done Nov 29, 2026.** `ml/scripts/export_web.py`: recognizer (DINOv2 + head + PCA to 128) as one fp16 ONNX file (44.6 MB), corner finder (4.3 MB), catalog of every printing at 128 numbers and 8 bits (20 MB, kept per printing so the printing pick still works). Packing cost nothing on the locked test (98.9% card, 93.1% printing, single frame; dev 97.0% / 83.2%). Hosted in Supabase Storage (`scanner/v0.1/`), with the DINOv2 license beside it and the credit line on the page.
5. **Scan lab (Phase 4): v0.1 live Nov 29, 2026** (`/admin/scan-lab`, "Scanner v0.1"). Runs on the main thread (WebGPU, else WebAssembly with one thread, no cross-origin isolation needed); 5 frames pooled; sure at a 0.08 gap with 2 of 3 frames agreeing (0 wrong on the locked test at that gap, single frame). Every labeled scan can be saved as a test capture for the second shoot (`scripts/pull-scan-captures.mjs`). Still to do: corner reading for same-art printings, auto-add, David's verdict against ManaBox, then the collection scanner.
6. **Corner finder fine-tune** on real frames from training cards (only if step 2 shows corners still cost points; snapping is the fallback, it already works without training).
7. **Nightly catalog update** for new sets (Phase 5).

### Size budget (replaces the 5 MB recognizer and 14-28 MB catalog)

| Part | Before | DINOv2, to be measured |
| --- | --- | --- |
| Recognizer | EfficientNet-B0, about 5 MB | ViT-S/14: about 88 MB fp32, 44 MB fp16, 22 MB int8 |
| Catalog, 115,080 printings | 128-dim: 28 MB fp16, 14 MB int8 | 384-dim: 88 MB fp16, 44 MB int8; PCA to 128 plus int8: about 15 MB |
| Corner finder | about 3 MB | same |

The ONNX runtime and card metadata come on top.

### Go / no-go on the locked test (unchanged)

- Right card: 98%+ (after several frames).
- Right printing: 90%+ from the picture alone; 95%+ with the corner reading.
- Wrong and confident: under 1%.
- Under 300 ms per recognition in the phone browser.
- Compared on the same cards against ManaBox and the scan lab's old method.

### Kept for the record

`train_recognizer.py` (pairs, default) and `--loss arcface` stay in the repo. ArcFace collapsed with one picture per class across 115k classes; pairs did not collapse but stalled on real frames.

## Phase 4: in the scan lab (1-2 weeks)

- Both models run in the browser with `onnxruntime-web` in a background worker (WASM; WebGPU if it proves reliable on phones).
- Every camera frame: corner finder, gold outline drawn on the card. Sharp, glare-free frames are straightened, recognized and searched (a plain comparison against 115,080 fingerprints; time measured in phase 3), and 3-5 of them must agree.
- **Frames agree and the card is clearly ahead of the runner-up:** add it, with a beep, no tap.
- **Several printings share the art:** read the corner (our existing code) on 2015+ frames, set symbol and border on older ones, to pick one.
- **Still unclear, or score low:** show the top candidates as pictures; one tap picks.
- Foil and language stay a one-tap switch and a batch setting; never guessed from glare.
- The lab records time per card and right / wrong, like now.

**Done when:** David's verdict on his own cards is "as good as ManaBox". Then the scanner leaves the lab and becomes the collection scanner (the v3 backlog item).

## Phase 5: keeping it current

- **New sets:** the nightly import embeds new printings with the same model (`onnxruntime-node` in the TypeScript import script, no Python on the server) and updates the catalog. The phone fetches only what changed.
- **Retrain** only when a new frame style trips it up (a few times a year at most), using the saved test set to make sure nothing got worse.

## Risks

| Risk | What we do |
| --- | --- |
| Fake photos don't look like real ones, so models that score well on fakes fail on the phone | **Happened (recog-v2, v3).** Start from DINOv2, which already handles real frames; frozen backbone plus a small head; real frames from training cards mixed in; the locked test decides |
| Same-art reprints stay hard (Sol Ring) | Stage 2 only among printings sharing the art: corner reading on 2015+ frames, set symbol and border on older ones, candidates for one tap; never save a guess silently |
| Laptop too slow or overheats | Smaller images or fewer passes first; a rented cloud graphics card as the fallback, same code |
| iPhone Safari runs the models slowly or runs out of memory | DINOv2 is about 4-9 times bigger than the planned recognizer. Phone test page before any training (phase 3); int8; recognition only on sharp, still frames; distill into a phone-sized model if it fails |
| The catalog download is big on mobile data | 384 numbers per printing is 44 MB at 8 bits. Measure PCA to 128 plus 8 bits (about 15 MB) and product quantization; say the size before downloading; browser keeps it |
| Fast in-browser threads need special page headers (cross-origin isolation) that can block outside images | Only on the scanner page; check that Scryfall images still load with them |
| The test set is too small to prove 98% | Lock about 100 cards now, grow toward 300; report every score with its card count |
| The corner finder (4.5% miss) spoils crops and clips the collector line | Benchmark DINOv2 on hand corners vs corners-v2 corners first; improve corners only if they cost real accuracy |

## Open decisions for David

1. **Where the catalog and model files live** (downloaded by every scanner user): Supabase Storage counts against the free plan's monthly download allowance; Cloudflare R2 has free downloads but is a new account; Vercel Blob is in the existing Vercel project. Recommendation: decide at phase 4, when the size is known.
2. **Fine-tune on real frames:** decided Nov 27, 2026, frozen DINOv2 plus a small head on synthetic pairs and the 50 training cards' frames, after the benchmarks.
4. **Where the phone test files live** (22-88 MB, needs https): a temporary Cloudflare tunnel from the laptop (new software) or Supabase Storage (50 MB per file). Recommendation: the tunnel, for testing only.
3. **Which printings:** all paper printings back to 1993 (recommended; old cards are where text reading fails worst), or skip some (art series, oversized, tokens) to shrink the catalog.

## What David does

- Phase 1 videos and labels (about 2 hours over a few days).
- Leave the laptop plugged in overnight during training runs.
- Try each phase's result on his phone and give the verdict.
- The catalog hosting decision.
