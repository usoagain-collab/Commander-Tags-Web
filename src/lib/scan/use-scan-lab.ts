"use client";

// Scan lab, older OCR methods: camera, tracking and scan runs (split from src/app/admin/scan-lab/scan-lab.tsx, refactor M5a), which draws it.
import { useCallback, useEffect, useRef, useState } from "react";
import { CARD_RATIO, houghCorners } from "@/core/scan/image";
import { LAB_KEY, readLabResults, type LabResult } from "@/core/scan/lab-results";
import { loadImage, nameIndex, ocrWorker, scanCard, straighten, type ScanOutput, type Straightened } from "@/lib/scan/pipeline";
import { isLocked, plausibleQuad, quadMove, startTrack, stepTrack, TRACK, type Quad4, type TrackState } from "@/core/scan/track";
import { FrameCollector } from "@/lib/scan/frames";

export function useScanLab() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camera, setCamera] = useState<"off" | "starting" | "on">("off");
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null); // null = this camera has no light control
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [out, setOut] = useState<ReviewInput | null>(null);
  const scans = useRef(0);
  const [rows, setRows] = useState<LabResult[]>([]);
  const [url, setUrl] = useState("");

  useEffect(() => {
    setRows(readLabResults(localStorage.getItem(LAB_KEY)));
    nameIndex().catch(() => {}); // fetch the card name list early, so the first scan doesn't wait for it
  }, []);
  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);

  // Live outline: find the card in the video about 7 times a second while the camera is on and nothing is scanning,
  // through the tracker (src/core/scan/track.ts), so it holds steady and locks once the card stays put.
  const [track, setTrack] = useState<TrackState>(startTrack);
  const live = track.shown;
  const liveRef = useRef<Quad4 | null>(null);
  const [quick, setQuick] = useState(false); // use the video picture instead of taking a full photo
  // Auto scan (round 7): no tap. While the outline is on a card, every frame goes into a stack (FrameCollector);
  // after 5 frames it reads the stacked picture, and if that finds nothing it keeps collecting and reads again with
  // more frames, for up to about 6 s. Then it beeps and shows the result, and waits for the card to be lifted.
  const [auto, setAuto] = useState(false);
  const autoRef = useRef(false);
  autoRef.current = auto;
  const [frames, setFrames] = useState(0);
  const collectorRef = useRef<FrameCollector | null>(null);
  const attemptRef = useRef(false); // a read is running
  const seenAtRef = useRef(0); // when the card now in view was first collected (0 = none)
  const tries = useRef(0); // reads of the card now in view
  const lastCardAt = useRef(0); // last frame with an outline
  const nextAtRef = useRef(5); // read again once the stack has this many frames
  const liftRef = useRef(false); // a card was just scanned: wait until it leaves the view
  const reviewOpenRef = useRef(false);
  const audioRef = useRef<AudioContext | null>(null);
  useEffect(() => {
    setQuick(localStorage.getItem("scan-lab:quick") === "1");
    setAuto(localStorage.getItem("scan-lab:auto") === "1");
  }, []);
  const busyRef = useRef(false);
  busyRef.current = step !== null;
  useEffect(() => {
    if (camera !== "on") {
      setTrack(startTrack());
      liveRef.current = null;
      return;
    }
    const scratch = document.createElement("canvas");
    let timer = 0;
    let stopped = false;
    let state = startTrack();
    const tick = () => {
      if (stopped) return;
      const video = videoRef.current;
      const t = performance.now();
      if (video && (!busyRef.current || autoRef.current)) {
        const prev = state.shown;
        state = stepTrack(state, trackCard(video, scratch));
        liveRef.current = state.shown;
        setTrack(state);
        if (autoRef.current) autoTickRef.current(video, prev, state);
      }
      // About every 140 ms, less often when finding the card takes longer on this phone.
      timer = window.setTimeout(tick, Math.max(60, 140 - (performance.now() - t)));
    };
    tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [camera]);

  // A short beep and buzz when auto scan has a card (high = found, low = gave up).
  const beep = (found: boolean) => {
    navigator.vibrate?.(found ? 60 : [40, 60, 40]);
    const ac = audioRef.current;
    if (!ac) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.frequency.value = found ? 1046 : 330;
    gain.gain.value = 0.15;
    osc.connect(gain).connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + 0.09);
  };

  const attempt = async (c: FrameCollector) => {
    const card = c.card();
    if (!card) return;
    attemptRef.current = true;
    const used = c.count;
    // Timed from when this card first came into view, kept apart from the collector, which starts over during a
    // read (round 7 counted from page load when the outline dropped mid-read: a 71 s average).
    const startedAt = (seenAtRef.current ||= c.firstAt);
    const collect = Math.round(performance.now() - startedAt);
    tries.current++;
    try {
      const result = await scanCard(card, setStep, c.crops());
      const waited = performance.now() - startedAt;
      const found = !!(result.nameMatch || result.linePrinting);
      // Round 8: stop when the name and the corner agree; with only one of them, look a little longer (more frames)
      // for the other; with neither, start a fresh stack, since the first frame everything lines up with may be bad.
      const both = !!(result.nameMatch && result.linePrinting && !result.disagree);
      if (both || (found && (waited > 3500 || tries.current >= 3)) || waited > 6000) {
        setOut({
          ...result,
          timing: { collect, ...result.timing },
          source: "auto",
          n: ++scans.current,
          foundBy: "tracked",
          totalMs: Math.round(waited),
          size: c.videoSize,
          frames: used,
        });
        reviewOpenRef.current = true;
        liftRef.current = true;
        c.reset();
        nextAtRef.current = 5;
        seenAtRef.current = 0;
        tries.current = 0;
        beep(found);
      } else if (found) {
        nextAtRef.current = c.count + 4; // half there: read again with more frames
      } else {
        c.reset(); // nothing: fresh stack, fresh edge measure
        nextAtRef.current = 5;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "The scan failed.");
    } finally {
      attemptRef.current = false;
      setStep(null);
    }
  };

  const autoTickRef = useRef<(video: HTMLVideoElement, prev: Quad4 | null, s: TrackState) => void>(() => {});
  autoTickRef.current = (video, prev, s) => {
    const c = (collectorRef.current ??= new FrameCollector());
    if (reviewOpenRef.current) return;
    const now = performance.now();
    if (!s.shown) {
      // A blink of the outline isn't a lifted card: only a gap of 0.4 s more (on top of the tracker's own hold)
      // resets the timer, otherwise a flickering outline could keep a card from ever timing out.
      if (now - lastCardAt.current < 400) return;
      // No card in view: start fresh, and the last card counts as lifted.
      if (c.count) c.reset();
      seenAtRef.current = 0;
      tries.current = 0;
      liftRef.current = false;
      nextAtRef.current = 5;
      setFrames(0);
      return;
    }
    lastCardAt.current = now;
    if (liftRef.current) return;
    if (prev && quadMove(prev, s.shown) >= TRACK.follow) {
      c.reset(); // the outline jumped: start the stack again (the give-up timer keeps running)
      nextAtRef.current = 5;
    }
    if (!c.count && s.steady < 1) return; // start once the outline settles
    c.add(video, s.shown);
    setFrames(c.count);
    if (!attemptRef.current && c.count >= nextAtRef.current) void attempt(c);
  };
  reviewOpenRef.current = out !== null;

  const save = (next: LabResult[]) => {
    setRows(next);
    localStorage.setItem(LAB_KEY, JSON.stringify(next));
  };

  const startCamera = async () => {
    setError(null);
    setCamera("starting");
    // Sound has to be switched on by a tap; this is one.
    try {
      audioRef.current ??= new AudioContext();
      void audioRef.current.resume();
    } catch {
      // no beep, the buzz still works on Android
    }
    ocrWorker().catch(() => {}); // start loading the reader while the camera opens
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      setSize({ w: video.videoWidth, h: video.videoHeight });
      const track = stream.getVideoTracks()[0];
      const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean };
      setTorch(caps.torch ? false : null);
      setCamera("on");
    } catch (e) {
      setCamera("off");
      setError(e instanceof Error ? `Couldn't open the camera: ${e.message}` : "Couldn't open the camera.");
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamera("off");
    setTorch(null);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  };

  // `found`: the straightened card; `t0`: the tap; `before`: ms spent before reading (the photo, finding the card).
  const run = useCallback(async (found: Straightened, source: Source, t0: number, before: Record<string, number>, size: string) => {
    setError(null);
    setOut(null);
    try {
      const result = await scanCard(found.card, setStep);
      const timing = { ...before, ...result.timing };
      setOut({ ...result, timing, source, n: ++scans.current, foundBy: found.foundBy, totalMs: Math.round(performance.now() - t0), size });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The scan failed.");
    } finally {
      setStep(null);
    }
  }, []);

  // Tap the preview (or Scan): take a full-resolution photo where the browser can (Chrome on Android), because the
  // corner print is too small for a video frame; otherwise use the current video frame (iPhone Safari).
  const capture = async () => {
    const video = videoRef.current;
    if (!video || !size || step !== null) return;
    const t0 = performance.now();
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    // Search around the live outline (wherever and however tilted the card is), else around the guide. The outline's
    // corners go along too, in case the photo itself doesn't show the edges clearly enough.
    const quad = liveRef.current;
    const guideBox = searchBox(quad, vw, vh);
    const videoTrack = streamRef.current?.getVideoTracks()[0];
    const Capture = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto(): Promise<Blob> } }).ImageCapture;
    if (Capture && videoTrack && !quick) {
      setStep("Taking the photo…");
      try {
        const bitmap = await createImageBitmap(await new Capture(videoTrack).takePhoto());
        // Only when the photo has the preview's shape (portrait or landscape); otherwise the outline can't be placed on it.
        if (bitmap.width > bitmap.height === vw > vh) {
          const photo = Math.round(performance.now() - t0);
          setStep("Finding the card…");
          const t1 = performance.now();
          const rect = onPhoto(guideBox, vw, vh, bitmap.width, bitmap.height);
          const corners = quad ? cornersOnPhoto(quad, vw, vh, bitmap.width, bitmap.height) : null;
          const found = await straighten(bitmap, bitmap.width, bitmap.height, rect, true, corners);
          const find = Math.round(performance.now() - t1);
          await run(found, "still", t0, { photo, find }, `${bitmap.width}×${bitmap.height}`);
          bitmap.close();
          return;
        }
        bitmap.close();
      } catch {
        // fall back to the video frame
      }
    }
    // Freeze the frame first: finding the card takes a moment and the video moves on.
    const frame = document.createElement("canvas");
    frame.width = vw;
    frame.height = vh;
    frame.getContext("2d")?.drawImage(video, 0, 0);
    const photo = Math.round(performance.now() - t0);
    setStep("Finding the card…");
    const t1 = performance.now();
    const corners = quad ? cornersOnPhoto(quad, vw, vh, vw, vh) : null;
    const found = await straighten(frame, vw, vh, guideBox, true, corners);
    await run(found, "camera", t0, { photo, find: Math.round(performance.now() - t1) }, `${vw}×${vh}`);
  };

  const fromFile = async (file: File | undefined) => {
    if (!file) return;
    const src = URL.createObjectURL(file);
    try {
      const t0 = performance.now();
      const img = await loadImage(src);
      const t1 = performance.now();
      const found = await straighten(img, img.naturalWidth, img.naturalHeight, null, true);
      await run(found, "photo", t0, { photo: Math.round(t1 - t0), find: Math.round(performance.now() - t1) }, `${img.naturalWidth}×${img.naturalHeight}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that photo.");
    } finally {
      URL.revokeObjectURL(src);
    }
  };

  const fromUrl = async () => {
    if (!url.trim()) return;
    try {
      const t0 = performance.now();
      const img = await loadImage(url.trim());
      const t1 = performance.now();
      // A Scryfall image has no surface around the card, so its edges are the picture's edges and the edge finder
      // takes inner lines (the name bar, the text box) instead. Lay it on white paper first, like a real photo.
      const pad = Math.round(img.naturalWidth * 0.08);
      const paper = document.createElement("canvas");
      paper.width = img.naturalWidth + 2 * pad;
      paper.height = img.naturalHeight + 2 * pad;
      const pctx = paper.getContext("2d");
      if (pctx) {
        pctx.fillStyle = "#f4f1ea";
        pctx.fillRect(0, 0, paper.width, paper.height);
        pctx.drawImage(img, pad, pad);
      }
      const found = await straighten(paper, paper.width, paper.height, null, true);
      await run(found, "url", t0, { photo: Math.round(t1 - t0), find: Math.round(performance.now() - t1) }, `${img.naturalWidth}×${img.naturalHeight}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load that image.");
    }
  };

  const guide = size ? guideRect(size.w, size.h) : null;
  const busy = step !== null;
  const locked = isLocked(track);
  return { camera, size, capture, videoRef, busy, step, auto, liftRef, frames, locked, live, guide, torch, toggleTorch, stopCamera, startCamera, fromFile, setAuto, collectorRef, audioRef, quick, setQuick, url, setUrl, fromUrl, error, out, save, rows, setOut };
}

// The guide box inside the video, in video pixels: a card shape filling 86% of the frame.
export function guideRect(vw: number, vh: number) {
  let h = vh * 0.86;
  let w = h * CARD_RATIO;
  if (w > vw * 0.86) {
    w = vw * 0.86;
    h = w / CARD_RATIO;
  }
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
}

// Find the card in the current video frame, on a copy at most 320 px on its long side, so the gold outline can follow
// the card at whatever angle David holds the phone (Nov 22, 2026: he tilts it so his shadow doesn't fall on the card).
// Round 6: 320 px instead of 240 (the outline sat a few pixels off), and skewed shapes are dropped before tracking.
export function trackCard(video: HTMLVideoElement, scratch: HTMLCanvasElement): Quad4 | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const s = Math.min(1, 320 / Math.max(vw, vh));
  scratch.width = Math.round(vw * s);
  scratch.height = Math.round(vh * s);
  const ctx = scratch.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, scratch.width, scratch.height);
  const corners = houghCorners(ctx.getImageData(0, 0, scratch.width, scratch.height), 1.5);
  const quad: Quad4 | null = corners ? corners.map(([x, y]) => [x / scratch.width, y / scratch.height]) : null;
  return quad && plausibleQuad(quad, vw / vh) ? quad : null;
}

// The area to search at capture: around the live outline when there is one (plus 15%), else the guide (plus 20%).
export function searchBox(quad: Quad4 | null, vw: number, vh: number) {
  if (!quad) return withMargin(guideRect(vw, vh), vw, vh, 0.2);
  const xs = quad.map((p) => p[0] * vw);
  const ys = quad.map((p) => p[1] * vh);
  const r = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  return withMargin(r, vw, vh, 0.15);
}

// The preview shows the middle of the photo when their shapes differ, so place the outline the same way on the photo.
export function onPhoto(r: { x: number; y: number; w: number; h: number }, vw: number, vh: number, pw: number, ph: number) {
  const k = Math.min(pw / vw, ph / vh);
  const ox = (pw - vw * k) / 2;
  const oy = (ph - vh * k) / 2;
  return { x: ox + r.x * k, y: oy + r.y * k, w: r.w * k, h: r.h * k };
}

// The live outline's corners in the picture's own pixels (the same placement as onPhoto).
export function cornersOnPhoto(q: Quad4, vw: number, vh: number, pw: number, ph: number): Corners {
  const k = Math.min(pw / vw, ph / vh);
  const ox = (pw - vw * k) / 2;
  const oy = (ph - vh * k) / 2;
  return q.map(([x, y]) => [ox + x * vw * k, oy + y * vh * k]) as Corners;
}

export type Source = LabResult["source"];

export type ReviewInput = ScanOutput & { source: Source; n: number; foundBy: string; totalMs: number; size: string; frames?: number };

// The crop handed on: the guide plus some room, so the card's own edges can be found inside it.
export function withMargin(r: { x: number; y: number; w: number; h: number }, vw: number, vh: number, share = 0.06) {
  const mx = r.w * share;
  const my = r.h * share;
  const x = Math.max(0, r.x - mx);
  const y = Math.max(0, r.y - my);
  return { x, y, w: Math.min(vw, r.x + r.w + mx) - x, h: Math.min(vh, r.y + r.h + my) - y };
}

export type Corners = [[number, number], [number, number], [number, number], [number, number]];
