"use client";

// The card scanner for everyone (Nov 30, 2026): scanner v0.1 (src/lib/scan/model/) in a full-screen camera view.
// Hold a card up: when the scanner is sure of the card it adds it through `onAdd` with the picture's best printing,
// beeps, and keeps scanning. Which printing of that art it is gets checked in the background (David, Nov 30, 2026:
// waiting on it was the slow part); the tray swaps the copy when the frames show another printing, and marks it with a
// yellow "!" to pick by hand when the check isn't sure. The card just added is ignored until a different one shows up (David, Nov 30, 2026: waiting
// for an empty screen was too slow), so more copies of it go through + on the bottom bar. When it isn't sure after a
// few seconds it shows its guesses to tap. The bottom bar shows the latest card with its price; the tray above it
// holds the whole scan. Pause keeps the camera on but stops reading. The admin scan lab (src/app/admin/scan-lab/) keeps its own copy of the loop, with
// scoring and test captures; this one saves nothing but the cards.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { printingAt, printingImage, printingsOfArt, type Catalog, type CatalogPrinting } from "@/core/scan/model/catalog";
import { DECIDE, judge, type Look, type Verdict } from "@/core/scan/model/decide";

/** Without a graphics card a frame takes a second or more, so wait longer before giving up on a sure answer. */
const SLOW_GIVE_UP_MS = 15_000;
import { loadScanner, scannerBase, type Scanner } from "@/lib/scan/model/runtime";
import { printingCandidates } from "@/core/scan/model/printing";
import { feedPrintingFrame, flattenGray, runPrintingStep, warmPrinting } from "@/lib/scan/model/printing-browser";
import { searchCards } from "@/lib/scan/pipeline";
import { findTorchCamera, hasTorch, setTorch as setTorchOn } from "@/lib/scan/torch";
import { gpuTipFor, isDesktop } from "@/lib/scan/gpu-tip";

/** The printing the scanner settled on (or the one the person tapped). */
export type ScannedPrinting = { id: string; face: number; oracleId: string; name: string; set: string; number: string };
/** What `onAdd` reports: a line for the list (and how to take it back), or why it couldn't be added. */
export type ScanOutcome = { ok: true; label: string; price?: number | null; undo?: () => Promise<string | null> } | { ok: false; reason: string };

type Phase = "idle" | "loading" | "camera" | "scanning" | "adding" | "pick";
interface Shot {
  fid: number; // names the frame for the printing check
  flat?: Float32Array; // the card flattened for the printing check, made once
  bitmap: ImageBitmap;
  w: number;
  h: number;
  corners: [number, number][];
}
/** One printing (and finish) in the tray, with a way to take back each copy added. */
interface Added {
  key: number;
  p: ScannedPrinting;
  foil: boolean;
  label: string;
  image: string;
  price: number | null;
  count: number;
  undos: (() => Promise<string | null>)[];
  checking: number; // copies whose printing is still being checked in the background
  unsure?: ScannedPrinting[]; // the printing check wasn't sure: the printings of that art to pick from
}
const sameEntry = (a: Added, p: ScannedPrinting, foil: boolean) => a.p.id === p.id && a.p.face === p.face && a.foil === foil;
const money = (n: number) => `$${n.toFixed(2)}`;

const KEEP_SHOTS = 5;
const CAMERA: MediaTrackConstraints = { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } };
const FOIL_KEY = "scanner:foil";

// One scanner per visit: the models stay loaded between openings (they're also in Cache Storage across visits).
let shared: Promise<Scanner> | null = null;
let sharedStage: (text: string) => void = () => {};
function getScanner(progress: (label: string, done: number, total: number) => void, stage: (text: string) => void) {
  sharedStage = stage;
  if (!shared) {
    shared = loadScanner(progress, (t) => sharedStage(t));
    shared.catch(() => (shared = null));
  }
  return shared;
}

const toScanned = (p: CatalogPrinting): ScannedPrinting => ({ id: p.id, face: p.face, oracleId: p.oracleId, name: p.name, set: p.set, number: p.number });

const PRINTING_FRAMES = 5; // frames the printing check compares (they're voted on while scanning, so 5 costs little)
let nextFid = 1;
const leadingCandidates = (cat: Catalog, v: Verdict) => printingCandidates(printingsOfArt(cat, v.hits[0].art, v.sims).map((r) => printingAt(cat, r)));

// Below this the printing check counts as not sure, and the tray marks the card with a yellow "!" to check by hand.
// Its votes from 5 frames add up, so this is in those units; picked on the dev frames (scripts/printing-check.mts).
// Per frame. Dev and locked test together (Nov 30, 2026, collector strip and promo prior): flags 11 of 123 checked
// scans; 2 wrong ones stay unflagged, as many as the old 0.08 over 5 frames left while flagging 18.
const UNSURE_MARGIN = 0.012;

export function CardScanner({
  title,
  controls,
  onAdd,
  onClose,
}: {
  /** Where the cards go, e.g. "Scanning into Trade binder". */
  title: string;
  /** Extra choices under the title (the deck's board picker). */
  controls?: ReactNode;
  onAdd: (p: ScannedPrinting, foil: boolean) => Promise<ScanOutcome>;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [loadStage, setLoadStage] = useState("");
  const [loading, setLoading] = useState<Record<string, [number, number]>>({});
  const [live, setLive] = useState("");
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [added, setAdded] = useState<Added[]>([]);
  const [foil, setFoil] = useState(false);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [lightNote, setLightNote] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<ScannedPrinting[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);

  const scannerRef = useRef<Scanner | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const runningRef = useRef(false);
  const looksRef = useRef<Look[]>([]);
  const shotsRef = useRef<Shot[]>([]);
  const startRef = useRef(0);
  const audioRef = useRef<AudioContext | null>(null);
  // The artwork just added (or skipped): frames showing it are ignored until a different card comes into view.
  const lastArtRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const keyRef = useRef(0);
  const addedRef = useRef<Added[]>([]);
  const onAddRef = useRef(onAdd);
  onAddRef.current = onAdd;
  const foilRef = useRef(foil);
  foilRef.current = foil;

  useEffect(() => {
    try {
      setFoil(localStorage.getItem(FOIL_KEY) === "1");
    } catch {
      // per-device convenience only
    }
  }, []);

  const dropShots = useCallback(() => {
    for (const s of shotsRef.current) s.bitmap.close();
    shotsRef.current = [];
  }, []);
  const resetCard = useCallback(() => {
    looksRef.current = [];
    dropShots();
    startRef.current = 0;
  }, [dropShots]);
  const stopCamera = useCallback(() => {
    runningRef.current = false;
    for (const t of streamRef.current?.getTracks() ?? []) t.stop();
    streamRef.current = null;
    setTorch(null);
  }, []);

  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      stopCamera();
      dropShots();
    };
  }, [stopCamera, dropShots]);

  const beep = (good: boolean) => {
    navigator.vibrate?.(good ? 60 : [40, 60, 40]);
    const ac = audioRef.current;
    if (!ac) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.frequency.value = good ? 1046 : 330;
    gain.gain.value = 0.15;
    osc.connect(gain).connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + 0.12);
  };

  const draw = (quad: [number, number][] | null, vw: number, vh: number, sure: boolean) => {
    const c = overlayRef.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * devicePixelRatio);
    c.height = Math.round(r.height * devicePixelRatio);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!quad) return;
    const k = Math.min(c.width / vw, c.height / vh);
    const ox = (c.width - vw * k) / 2;
    const oy = (c.height - vh * k) / 2;
    ctx.strokeStyle = sure ? "#4ade80" : "#d4a64a";
    ctx.lineWidth = 3 * devicePixelRatio;
    ctx.beginPath();
    quad.forEach(([x, y], i) => (i ? ctx.lineTo(ox + x * k, oy + y * k) : ctx.moveTo(ox + x * k, oy + y * k)));
    ctx.closePath();
    ctx.stroke();
  };

  const setTray = (next: Added[]) => {
    addedRef.current = next;
    setAdded(next);
  };

  /** Adds one copy through the page. The same printing again joins its tray row, which moves to the front. */
  const addOne = useCallback(async (p: ScannedPrinting, foil = foilRef.current, opts: { checking?: boolean; quiet?: boolean; unsure?: ScannedPrinting[] } = {}) => {
    const out = await onAddRef.current(p, foil).catch((e: unknown): ScanOutcome => ({ ok: false, reason: e instanceof Error ? e.message : String(e) }));
    if (!out.ok) {
      setNote(out.reason);
      if (!opts.quiet) beep(false);
      return null;
    }
    setNote(null);
    if (!opts.quiet) beep(true);
    const list = addedRef.current;
    const had = list.find((a) => sameEntry(a, p, foil));
    const checking = opts.checking ? 1 : 0;
    const row: Added = had
      ? { ...had, count: had.count + 1, undos: out.undo ? [...had.undos, out.undo] : had.undos, price: out.price ?? had.price, checking: had.checking + checking, unsure: opts.unsure ?? had.unsure }
      : { key: ++keyRef.current, p, foil, label: out.label, image: printingImage(p.id, p.face, "small"), price: out.price ?? null, count: 1, undos: out.undo ? [out.undo] : [], checking, unsure: opts.unsure };
    setTray([row, ...list.filter((a) => a !== had)]);
    return { key: row.key, undo: out.undo ?? null };
  }, []);

  /** Takes one specific copy (by its undo) out of a tray row; true when it's out. */
  const takeOut = useCallback(async (key: number, undo: (() => Promise<string | null>) | null) => {
    if (!undo) return false;
    const failed = await undo();
    if (failed) {
      setNote(failed);
      return false;
    }
    const list = addedRef.current;
    const cur = list.find((a) => a.key === key);
    if (cur) setTray(cur.count <= 1 ? list.filter((a) => a !== cur) : list.map((a) => (a === cur ? { ...a, count: a.count - 1, undos: a.undos.filter((u) => u !== undo) } : a)));
    return true;
  }, []);

  const updateRow = useCallback((key: number, change: (a: Added) => Added) => setTray(addedRef.current.map((a) => (a.key === key ? change(a) : a))), []);

  // Printing checks still running in the background (Done waits for them).
  const pendingRef = useRef(new Set<Promise<void>>());
  const [pending, setPending] = useState(0);

  /** The card is in with the picture's guess; check the printing in the background and swap it when the frames show
   * another printing of that art. Not sure: the row gets a yellow "!". Scanning goes on meanwhile. */
  const checkInBackground = useCallback(
    (guess: ScannedPrinting, foil: boolean, added: { key: number; undo: (() => Promise<string | null>) | null }, frames: { fid: number; flat: Float32Array }[], cands: CatalogPrinting[]) => {
      const job = (async () => {
        try {
          const answer = await runPrintingStep(frames, cands);
          if ("error" in answer) throw new Error(answer.error);
          const pick = toScanned(cands[answer.pick.best]);
          const unsure = answer.pick.margin / Math.max(1, frames.length) < UNSURE_MARGIN ? cands.map(toScanned) : undefined;
          updateRow(added.key, (a) => ({ ...a, checking: Math.max(0, a.checking - 1) }));
          const other = pick.id !== guess.id || pick.face !== guess.face;
          if (other && (await takeOut(added.key, added.undo))) {
            // the frames show another printing: this copy moves to it
            await addOne(pick, foil, { quiet: true, unsure });
          } else if (unsure || other) {
            // not sure, or it couldn't be swapped: leave it for the person to check
            updateRow(added.key, (a) => ({ ...a, unsure: cands.map(toScanned) }));
          }
        } catch {
          // keep the picture's guess, marked to check by hand
          updateRow(added.key, (a) => ({ ...a, checking: Math.max(0, a.checking - 1), unsure: a.unsure ?? cands.map(toScanned) }));
        }
      })();
      pendingRef.current.add(job);
      setPending(pendingRef.current.size);
      void job.finally(() => {
        pendingRef.current.delete(job);
        setPending(pendingRef.current.size);
      });
    },
    [addOne, takeOut, updateRow],
  );

  const [fixing, setFixing] = useState<number | null>(null);
  /** The person picked the printing for a row marked "!": every copy in that row moves to it. */
  const fixPrinting = async (row: Added, to: ScannedPrinting) => {
    setFixing(null);
    if (to.id === row.p.id && to.face === row.p.face) return updateRow(row.key, (a) => ({ ...a, unsure: undefined }));
    for (const undo of [...row.undos].reverse()) {
      if (!(await takeOut(row.key, undo))) return;
      await addOne(to, row.foil, { quiet: true });
    }
  };

  /** Takes one copy of a tray row back out. */
  const minusOne = async (row: Added) => {
    const undo = row.undos[row.undos.length - 1];
    if (!undo) return;
    const failed = await undo();
    if (failed) return setNote(failed);
    const list = addedRef.current;
    const cur = list.find((a) => a.key === row.key);
    if (!cur) return;
    setTray(cur.count <= 1 ? list.filter((a) => a !== cur) : list.map((a) => (a === cur ? { ...a, count: a.count - 1, undos: a.undos.slice(0, -1) } : a)));
  };

  const loop = useCallback(async () => {
    const video = videoRef.current;
    const scanner = scannerRef.current;
    if (!video || !scanner) return;
    let misses = 0;
    let lastCenter: [number, number] | null = null;
    while (runningRef.current) {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh || video.readyState < 2) {
        await new Promise((r) => setTimeout(r, 100));
        continue;
      }
      let res;
      try {
        const t0 = performance.now();
        res = await scanner.frame(video, vw, vh);
        // Without a graphics card the models run on the page itself and each frame blocks it, and the promises they
        // return settle without giving the browser a turn. Rest at least as long as the frame took, so the page keeps
        // answering clicks; with a graphics card a zero wait is enough.
        const took = performance.now() - t0;
        await new Promise((r) => setTimeout(r, scanner.backend === "wasm" ? Math.min(1500, Math.max(60, took)) : 0));
      } catch (e) {
        setError(`The scanner stopped: ${e instanceof Error ? e.message : String(e)}`);
        runningRef.current = false;
        setPhase("idle");
        break;
      }
      if (!runningRef.current) break;
      draw(res.quad, vw, vh, false);
      if (!res.fp || !res.quad) {
        misses++;
        if (misses >= 3 && looksRef.current.length) resetCard();
        setLive(res.quad ? "Hold the card a little closer" : addedRef.current.length ? "Next card" : "Hold a card in view");
        continue;
      }
      misses = 0;
      const single = judge(scanner.catalog, [{ fp: res.fp, art: -1, at: 0 }]);
      const singleArt = single?.hits[0]?.art ?? -1;
      // still the card just added: wait for a different one (more copies go through + on the bottom bar)
      if (lastArtRef.current !== null && singleArt === lastArtRef.current) {
        if (looksRef.current.length) resetCard();
        setLive(addedRef.current.length ? "Next card (tap + below for another copy of this one)" : "Next card");
        continue;
      }
      const cx = res.quad.reduce((s, p) => s + p[0], 0) / 4 / vw;
      const cy = res.quad.reduce((s, p) => s + p[1], 0) / 4 / vh;
      if (lastCenter && Math.hypot(cx - lastCenter[0], cy - lastCenter[1]) > 0.25) resetCard();
      lastCenter = [cx, cy];
      if (!startRef.current) startRef.current = performance.now();
      try {
        const bitmap = await createImageBitmap(video);
        shotsRef.current.push({ fid: nextFid++, bitmap, w: vw, h: vh, corners: res.quad.map(([x, y]) => [x / vw, y / vh]) });
        while (shotsRef.current.length > KEEP_SHOTS) shotsRef.current.shift()?.bitmap.close();
      } catch {
        // the printing check uses the frames it has
      }
      looksRef.current.push({ fp: res.fp, art: singleArt, at: performance.now() });
      const v = judge(scanner.catalog, looksRef.current);
      // get the printing check ready while the scanner keeps looking: fetch the leading artwork's printings, and
      // let the worker vote on each frame as it comes, so little is left to do once the card is decided
      if (v) {
        const cands = leadingCandidates(scanner.catalog, v);
        warmPrinting(cands);
        const shot = shotsRef.current[shotsRef.current.length - 1];
        if (cands.length > 1 && shot) {
          try {
            shot.flat ??= flattenGray(shot.bitmap, shot.w, shot.h, shot.corners);
            feedPrintingFrame(shot.fid, shot.flat, cands);
          } catch {
            // the final check flattens it again
          }
        }
      }
      if (!v) continue;
      setLive(`Reading… ${printingAt(scanner.catalog, v.hits[0].rows[0]).name}?`);
      const waited = performance.now() - startRef.current;
      if (!v.sure && waited <= (scanner.backend === "wasm" ? SLOW_GIVE_UP_MS : DECIDE.giveUpMs)) continue;
      runningRef.current = false;
      draw(res.quad, vw, vh, v.sure);
      setVerdict(v);
      lastArtRef.current = v.hits[0].art;
      if (!v.sure) {
        beep(false);
        setFound(null);
        setQuery("");
        setPhase("pick");
        break;
      }
      setPhase("adding");
      const guess = toScanned(printingAt(scanner.catalog, v.hits[0].rows[0]));
      const cands = leadingCandidates(scanner.catalog, v);
      // the frames the printing check needs, copied now (the next card's frames replace them)
      let frames: { fid: number; flat: Float32Array }[] = [];
      if (cands.length > 1) {
        try {
          frames = shotsRef.current.slice(-PRINTING_FRAMES).map((s) => ({ fid: s.fid, flat: (s.flat ??= flattenGray(s.bitmap, s.w, s.h, s.corners)) }));
        } catch {
          frames = [];
        }
      }
      const foilNow = foilRef.current;
      const added = await addOne(guess, foilNow, { checking: frames.length > 0, unsure: cands.length > 1 && !frames.length ? cands.map(toScanned) : undefined });
      if (added && frames.length) checkInBackground(guess, foilNow, added, frames, cands);
      if (streamRef.current && !pausedRef.current) startScanning();
      else setPhase("scanning");
      break;
    }
    // startScanning is defined below and only reads refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetCard, addOne, checkInBackground]);

  const startScanning = useCallback(
    () => {
      resetCard();
      setPhase("scanning");
      runningRef.current = true;
      void loop();
    },
    [loop, resetCard],
  );

  const start = async () => {
    setError(null);
    try {
      audioRef.current ??= new AudioContext();
      void audioRef.current.resume();
    } catch {
      // no beep
    }
    try {
      if (!scannerRef.current) {
        setPhase("loading");
        scannerRef.current = await getScanner(
          (label, done, total) => setLoading((l) => ({ ...l, [label]: [done, total] })),
          setLoadStage,
        );
      }
      if (!streamRef.current) {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't open the camera here.");
        // On a computer the camera question is a small bubble by the address bar (or only an icon, with Chrome's quiet
        // prompts), and getUserMedia waits until it's answered, so say so instead of looking stuck on loading.
        setPhase("camera");
        const stream = await navigator.mediaDevices.getUserMedia({ video: CAMERA, audio: false });
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          // never wait forever on play(): the loop reads frames once the video has them
          await Promise.race([video.play().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
        }
        setTorch(false);
      }
      startScanning();
    } catch (e) {
      setPhase("idle");
      const msg = e instanceof Error ? e.message : String(e);
      setError(/denied|NotAllowed|Permission/i.test(msg) ? "The camera is blocked. Allow camera access for deckgenome.com in your browser, then try again." : msg);
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    setLightNote(null);
    if (hasTorch(track)) {
      const on = !torch;
      if (await setTorchOn(track, on)) setTorch(on);
      else setLightNote(on ? "The phone didn't turn the light on." : "The phone didn't turn the light off.");
      return;
    }
    setLightNote("Looking for a camera with a light…");
    const other = await findTorchCamera(track, CAMERA);
    if (!other) {
      setLightNote("This device doesn't let web pages use its light (iPhones never do). A lamp over the table works too.");
      return;
    }
    for (const t of streamRef.current?.getTracks() ?? []) if (!other.getTracks().includes(t)) t.stop();
    streamRef.current = other;
    const video = videoRef.current;
    if (video) {
      video.srcObject = other;
      await video.play().catch(() => {});
    }
    const ok = await setTorchOn(other.getVideoTracks()[0], true);
    setTorch(ok);
    setLightNote(ok ? null : "This device doesn't let web pages use its light. A lamp over the table works too.");
  };

  const [closing, setClosing] = useState(false);
  const close = async () => {
    stopCamera();
    if (pendingRef.current.size) {
      setClosing(true);
      await Promise.allSettled([...pendingRef.current]);
    }
    onClose();
  };

  const resume = () => {
    pausedRef.current = false;
    setPaused(false);
    if (streamRef.current) startScanning();
  };
  const pause = () => {
    pausedRef.current = true;
    setPaused(true);
    runningRef.current = false;
    resetCard();
    draw(null, 1, 1, false);
  };

  const choose = async (p: ScannedPrinting) => {
    setPhase("adding");
    await addOne(p);
    if (pausedRef.current) setPhase("scanning");
    else startScanning();
  };

  const cat = scannerRef.current?.catalog;
  const camera = phase === "scanning" || phase === "adding" || phase === "pick";
  const count = added.reduce((n, a) => n + a.count, 0);
  const total = added.reduce((n, a) => n + (a.price ?? 0) * a.count, 0);
  const latest = added[0];
  const unsureCount = added.filter((a) => a.unsure).length;

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-white/10 bg-background/95 px-4 py-3">
        <div className="min-w-0">
          <p className="eyebrow">Card scanner · beta</p>
          <h2 className="display truncate text-lg">{title}</h2>
        </div>
        <button type="button" className="btn btn-gold min-h-11 shrink-0 px-4" disabled={closing} onClick={() => void close()}>
          {closing ? `Checking ${pending} printing${pending === 1 ? "" : "s"}…` : `Done${count ? ` · ${count} added` : ""}`}
        </button>
      </div>

      <div className="mx-auto w-full max-w-2xl flex-1 px-4 pb-8">
        {controls && <div className="mt-3">{controls}</div>}

        <div className="relative mt-3 overflow-hidden rounded-lg bg-black" style={{ display: camera ? "block" : "none" }}>
          <video ref={videoRef} playsInline muted className="block h-auto max-h-[55vh] w-full object-contain" />
          <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" />
        </div>

        {phase === "idle" && (
          <div className="mt-4">
            <p className="text-sm opacity-80">
              Lay a card on a plain table, or hold it up, with the whole card in view. The scanner beeps when it knows the card and adds it, then you show the next one.
              The first start downloads about 47 MB once; this device keeps it.
            </p>
            <button type="button" className="btn btn-gold mt-3 min-h-12 w-full text-base" onClick={start}>
              📷 Start scanning
            </button>
          </div>
        )}
        {phase === "loading" && (
          <div className="mt-4 space-y-1 text-sm">
            <p>Getting the scanner ready…</p>
            {loadStage && <p className="opacity-90">{loadStage}</p>}
            {Object.entries(loading).map(([label, [done, total]]) => (
              <p key={label} className="opacity-75">
                {label}: {(done / 2 ** 20).toFixed(1)} of {(total / 2 ** 20).toFixed(1)} MB
              </p>
            ))}
          </div>
        )}

        {phase === "camera" && (
          <div className="mt-4 space-y-2 text-sm" role="status">
            <p>Waiting for the camera…</p>
            <p className="opacity-75">
              If your browser asks, allow the camera for deckgenome.com. On a computer the question sits next to the address bar, sometimes only as a
              small camera icon there. Click it and choose Allow. If another app (Zoom, Teams, the Camera app) has the camera open, close it.
            </p>
          </div>
        )}

        {camera && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span className="mr-auto opacity-85" role="status">
              {phase === "pick" ? "Not sure which card that is. Tap it below." : paused ? "Paused" : live || "Starting…"}
              {scannerRef.current?.backend === "wasm" && (
                <span className="block text-xs opacity-75">Running without your graphics card, so each card takes a few seconds. Hold it still.</span>
              )}
            </span>
            {phase !== "pick" && (
              <button type="button" className={`btn min-h-11 ${paused ? "btn-gold" : ""}`} onClick={paused ? resume : pause}>
                {paused ? "▶ Resume" : "❚❚ Pause"}
              </button>
            )}
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={foil}
                onChange={(e) => {
                  setFoil(e.target.checked);
                  try {
                    localStorage.setItem(FOIL_KEY, e.target.checked ? "1" : "0");
                  } catch {
                    // per-device convenience only
                  }
                }}
              />
              Foil
            </label>
            {torch !== null && (
              <button type="button" className="btn min-h-11" onClick={toggleTorch}>
                Light {torch ? "off" : "on"}
              </button>
            )}
          </div>
        )}
        {camera && scannerRef.current?.backend === "wasm" && <GpuTip />}
        {lightNote && torch !== null && <p className="mt-1 text-sm opacity-80">{lightNote}</p>}
        {note && <p className="mt-2 text-sm text-amber-300">{note}</p>}
        {error && <p className="mt-2 text-sm text-red-400">{error}</p>}

        {phase === "pick" && verdict && cat && (
          <div className="mt-3">
            <h3 className="eyebrow">Best guess and its printings</h3>
            <Tiles rows={printingsOfArt(cat, verdict.hits[0].art, verdict.sims).slice(0, 12).map((r) => toScanned(printingAt(cat, r)))} onPick={choose} />
            <h3 className="eyebrow mt-3">Or one of these</h3>
            <Tiles rows={verdict.hits.slice(1, 6).map((h) => toScanned(printingAt(cat, h.rows[0])))} onPick={choose} />
            <form
              className="mt-3 flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const list = await searchCards(query).catch(() => []);
                setFound(list.map((p) => ({ id: p.id, face: 0, oracleId: p.oracleId, name: p.name, set: p.set, number: p.number })));
              }}
            >
              <input className="min-h-11 flex-1 rounded-md border border-white/20 bg-transparent px-3" placeholder="Not here? Type the name" value={query} onChange={(e) => setQuery(e.target.value)} />
              <button className="btn min-h-11">Find</button>
            </form>
            {found && (found.length ? <Tiles rows={found} onPick={choose} /> : <p className="mt-2 text-sm opacity-75">Nothing found.</p>)}
            <button type="button" className="btn mt-3 min-h-12 w-full" onClick={() => (pausedRef.current ? setPhase("scanning") : startScanning())}>
              Skip this card
            </button>
          </div>
        )}

        <p className="mt-6 text-xs opacity-60">
          Beta: check what it adds, especially the printing. Card recognition built on DINOv2 by Meta AI,{" "}
          <a className="underline" href={`${scannerBase()}LICENSE-DINOv2.txt`} target="_blank" rel="noreferrer">
            Apache License 2.0
          </a>
          . Card pictures from Scryfall.
        </p>
      </div>

      {latest && (
        <div className="sticky bottom-0 z-10 border-t border-white/10 bg-background/95 backdrop-blur">
          {trayOpen && (
            <ul className="mx-auto max-h-[45vh] w-full max-w-2xl divide-y divide-white/10 overflow-y-auto px-4">
              {added.map((a) => (
                <TrayRow
                  key={a.key}
                  row={a}
                  onPlus={() => void addOne(a.p, a.foil)}
                  onMinus={() => void minusOne(a)}
                  fixing={fixing === a.key}
                  onFix={() => setFixing(fixing === a.key ? null : a.key)}
                  onPick={(p) => void fixPrinting(a, p)}
                />
              ))}
            </ul>
          )}
          <div className="mx-auto w-full max-w-2xl px-4">
            <button type="button" aria-expanded={trayOpen} className="flex min-h-11 w-full items-center justify-between text-sm" onClick={() => setTrayOpen((o) => !o)}>
              <span className="eyebrow">{trayOpen ? "▾ Hide scanned cards" : "▴ Scanned cards"}</span>
              <span className="opacity-85">
                {unsureCount > 0 && <span className="mr-2 font-semibold text-amber-300">! {unsureCount} to check</span>}
                {count} {count === 1 ? "card" : "cards"} · {money(total)}
              </span>
            </button>
            {!trayOpen && (
              <ul>
                <TrayRow
                  row={latest}
                  onPlus={() => void addOne(latest.p, latest.foil)}
                  onMinus={() => void minusOne(latest)}
                  big
                  fixing={fixing === latest.key}
                  onFix={() => setFixing(fixing === latest.key ? null : latest.key)}
                  onPick={(p) => void fixPrinting(latest, p)}
                />
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const GPU_TIP_KEY = "scanner:gpuTipHidden";

/** On a computer running without the graphics card: how to turn the browser's graphics acceleration on. Hidden for good by ✕. */
function GpuTip() {
  const [tip, setTip] = useState<ReturnType<typeof gpuTipFor> | null>(null);
  useEffect(() => {
    let hidden = false;
    try {
      hidden = localStorage.getItem(GPU_TIP_KEY) === "1";
    } catch {
      // per-device convenience only
    }
    if (!hidden && isDesktop(window)) setTip(gpuTipFor(navigator.userAgent));
  }, []);
  if (!tip) return null;
  const hide = () => {
    setTip(null);
    try {
      localStorage.setItem(GPU_TIP_KEY, "1");
    } catch {
      // per-device convenience only
    }
  };
  return (
    <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300/40 p-2 text-sm">
      <details className="mr-auto">
        <summary className="cursor-pointer">
          <span className="text-amber-300">Tip:</span> scanning can be much faster. Turn on graphics acceleration in {tip.browser} ›
        </summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 opacity-90">
          {tip.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </details>
      <button type="button" className="btn min-h-9 px-3" aria-label="Hide this tip" onClick={hide}>
        ✕
      </button>
    </div>
  );
}

function TrayRow({
  row,
  onPlus,
  onMinus,
  big,
  fixing,
  onFix,
  onPick,
}: {
  row: Added;
  onPlus: () => void;
  onMinus: () => void;
  big?: boolean;
  fixing: boolean;
  onFix: () => void;
  onPick: (p: ScannedPrinting) => void;
}) {
  return (
    <li className={`py-2 text-sm ${big ? "pb-3" : ""}`}>
      <div className="flex items-center gap-3">
        <img src={row.image} alt="" className={`${big ? "h-20 w-14" : "h-14 w-10"} shrink-0 rounded object-cover`} loading="lazy" />
        <span className="min-w-0 flex-1">
          <span className="block">{row.label}</span>
          <span className="opacity-75">
            {row.price == null ? "No price" : `${money(row.price)} each`}
            {row.checking > 0 && " · checking the printing…"}
          </span>
        </span>
        {row.unsure && (
          <button
            type="button"
            aria-label={`Not sure of the printing of ${row.p.name}: pick it`}
            aria-expanded={fixing}
            className="btn min-h-11 min-w-11 shrink-0 px-0 text-lg font-bold text-amber-300"
            onClick={onFix}
          >
            !
          </button>
        )}
        <span className="flex shrink-0 items-center gap-1">
          <button type="button" aria-label={`One less ${row.p.name}`} disabled={!row.undos.length} className="btn min-h-11 min-w-11 px-0" onClick={onMinus}>
            −
          </button>
          <span className="w-7 text-center font-semibold">{row.count}</span>
          <button type="button" aria-label={`One more ${row.p.name}`} className="btn min-h-11 min-w-11 px-0" onClick={onPlus}>
            +
          </button>
        </span>
      </div>
      {fixing && row.unsure && (
        <div className="mt-2">
          <p className="text-xs text-amber-300">Not sure which printing this is. Tap the one you have{row.count > 1 ? ` (moves all ${row.count})` : ""}.</p>
          <Tiles rows={row.unsure} onPick={onPick} current={row.p} />
        </div>
      )}
    </li>
  );
}

function Tiles({ rows, onPick, current }: { rows: ScannedPrinting[]; onPick: (p: ScannedPrinting) => void; current?: ScannedPrinting }) {
  return (
    <div className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-6">
      {rows.map((p) => (
        <button
          key={`${p.id}-${p.face}`}
          type="button"
          className={`rounded-md p-1 text-left text-xs hover:bg-white/5 ${current && current.id === p.id && current.face === p.face ? "ring-2 ring-[var(--color-gold,#d4a64a)]" : ""}`}
          onClick={() => onPick(p)}
        >
          <img src={printingImage(p.id, p.face, "small")} alt={p.name} className="w-full rounded" loading="lazy" />
          <span className="block truncate">{p.name}</span>
          <span className="opacity-70">
            {p.set.toUpperCase()} {p.number}
          </span>
        </button>
      ))}
    </div>
  );
}
