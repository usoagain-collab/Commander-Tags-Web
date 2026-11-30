"use client";

// Scanner v0.1 on the phone (Nov 29, 2026): the trained recognizer (DINOv2 + head) and the corner finder, running in
// the browser. Hold a card in view: every frame gets a gold outline and a fingerprint, a few frames are averaged, and
// it beeps when it's sure (or shows its best guesses after 6 s). Tap the printing you really scanned: that scores the
// scan, and (when "Save as test capture" is on) uploads the frames with that label so they join the locked test on
// the laptop (scripts/pull-scan-captures.mjs). Logic in src/lib/scan/model/.

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { printingAt, printingImage, printingsOfArt, type CatalogPrinting } from "@/lib/scan/model/catalog";
import { DECIDE, judge, type Look, type Verdict } from "@/lib/scan/model/decide";
import { loadScanner, scannerBase, SCANNER_VERSION, type Scanner } from "@/lib/scan/model/runtime";
import { MODEL_RESULTS_KEY, modelResultsText, readModelResults, summarizeModel, type CaptureMeta, type ModelResult } from "@/lib/scan/model/results";
import { searchCards, type Printing } from "@/lib/scan/pipeline";
import { printingCandidates } from "@/lib/scan/model/printing";
import { flattenGray, runPrintingStep, warmPrinting } from "@/lib/scan/model/printing-browser";
import { findTorchCamera, hasTorch, setTorch as setTorchOn } from "@/lib/scan/torch";

type Phase = "idle" | "loading" | "scanning" | "result";
interface Shot {
  bitmap: ImageBitmap;
  w: number;
  h: number;
  corners: [number, number][] | null;
  present: number;
}
// The printing step: among the winning artwork's printings, which one (compares the corner, copyright and frame
// with each printing's Scryfall picture; src/lib/scan/model/printing.ts).
type PrintStep =
  | { state: "running"; count: number }
  | { state: "done"; pick: CatalogPrinting; margin: number; ms: number; count: number }
  | { state: "failed"; message: string };

interface Truth {
  id: string;
  face: number;
  oracleId: string;
  name: string;
  set: string;
  number: string;
}

const KEEP_SHOTS = 5;
const CAMERA: MediaTrackConstraints = { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } };

const fromCatalog = (p: CatalogPrinting): Truth => ({ id: p.id, face: p.face, oracleId: p.oracleId, name: p.name, set: p.set, number: p.number });
const fromSearch = (p: Printing): Truth => ({ id: p.id, face: 0, oracleId: p.oracleId, name: p.name, set: p.set, number: p.number });

export function ModelScanner() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<Record<string, [number, number]>>({});
  const [live, setLive] = useState<string>("");
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [chosen, setChosen] = useState<Truth | null>(null);
  const [results, setResults] = useState<ModelResult[]>([]);
  const [save, setSave] = useState(true);
  const [foil, setFoil] = useState(false);
  const [sleeved, setSleeved] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Printing[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [torch, setTorch] = useState<boolean | null>(null); // light on / off; null = no camera open
  const [lightNote, setLightNote] = useState<string | null>(null);
  const [printStep, setPrintStep] = useState<PrintStep | null>(null);
  const printJobRef = useRef(0);

  const scannerRef = useRef<Scanner | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const runningRef = useRef(false);
  const looksRef = useRef<Look[]>([]);
  const shotsRef = useRef<Shot[]>([]);
  const startRef = useRef(0);
  const runMsRef = useRef<number[]>([]);
  const audioRef = useRef<AudioContext | null>(null);
  const waitClearRef = useRef(false); // after a scan: wait for that card to leave before reading the next

  useEffect(() => {
    setResults(readModelResults(localStorage.getItem(MODEL_RESULTS_KEY)));
    setSave(localStorage.getItem("scan-lab:model-save") !== "0");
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
    setLightNote(null);
  }, []);

  // The phone's light (Android Chrome; iPhone browsers don't offer it to web pages). It stays on between scans.
  // While the page has the camera, Android's own flashlight switch doesn't work, so this is the only way to get light.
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
    // this camera has no light: look for a back camera that has one (phones with several back cameras)
    setLightNote("Looking for a camera with a light…");
    const found = await findTorchCamera(track, CAMERA);
    const stream = found ?? (await navigator.mediaDevices.getUserMedia({ video: CAMERA, audio: false }).catch(() => null));
    if (!stream) {
      setLightNote("Couldn't open the camera again. Press Stop, then Start.");
      return;
    }
    for (const t of streamRef.current?.getTracks() ?? []) if (!stream.getTracks().includes(t)) t.stop();
    streamRef.current = stream;
    const video = videoRef.current;
    if (video) {
      video.srcObject = stream;
      await video.play().catch(() => {});
    }
    const next = stream.getVideoTracks()[0];
    if (found && (await setTorchOn(next, true))) {
      setTorch(true);
      setLightNote(null);
    } else {
      setTorch(false);
      setLightNote("This phone doesn't let web pages use its light (iPhones never do). A lamp over the table works too.");
    }
  };
  useEffect(
    () => () => {
      stopCamera();
      dropShots();
      void scannerRef.current?.release();
    },
    [stopCamera, dropShots],
  );

  const beep = (sure: boolean) => {
    navigator.vibrate?.(sure ? 60 : [40, 60, 40]);
    const ac = audioRef.current;
    if (!ac) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.frequency.value = sure ? 1046 : 330;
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
    // the card's own top-left corner, so a card held upside down shows it
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(ox + quad[0][0] * k, oy + quad[0][1] * k, 5 * devicePixelRatio, 0, Math.PI * 2);
    ctx.fill();
  };

  // Same-art printings look alike to the fingerprint; compare the kept frames with each printing's picture.
  const checkPrinting = useCallback((scanner: Scanner, v: Verdict) => {
    const job = ++printJobRef.current;
    const cat = scanner.catalog;
    const cands = printingCandidates(printingsOfArt(cat, v.hits[0].art, v.sims).map((r) => printingAt(cat, r)));
    if (cands.length < 2) {
      setPrintStep(null);
      return;
    }
    let photos: Float32Array[];
    try {
      // copy the pixels now: the kept frames are dropped when the next scan starts
      photos = shotsRef.current.filter((s) => s.corners).map((s) => flattenGray(s.bitmap, s.w, s.h, s.corners!));
    } catch (e) {
      setPrintStep({ state: "failed", message: e instanceof Error ? e.message : String(e) });
      return;
    }
    if (!photos.length) {
      setPrintStep(null);
      return;
    }
    setPrintStep({ state: "running", count: cands.length });
    void (async () => {
      try {
        const answer = await runPrintingStep(photos.map((flat, i) => ({ fid: -(job * 10 + i + 1), flat })), cands);
        if (job !== printJobRef.current) return;
        if ("error" in answer) throw new Error(answer.error);
        const pick = cands[answer.pick.best];
        setPrintStep({ state: "done", pick, margin: answer.pick.margin, ms: answer.ms, count: cands.length });
        // follow the check unless David already tapped another printing
        if (v.sure) setChosen((c) => (c && c.id === cands[0].id && c.face === cands[0].face ? fromCatalog(pick) : c));
      } catch (e) {
        if (job === printJobRef.current) setPrintStep({ state: "failed", message: e instanceof Error ? e.message : String(e) });
      }
    })();
  }, []);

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
        // give the page a turn between frames (see card-scanner.tsx)
        const took = performance.now() - t0;
        await new Promise((r) => setTimeout(r, scanner.backend === "wasm" ? Math.min(1500, Math.max(60, took)) : 0));
      } catch (e) {
        setError(`The model failed on a frame: ${e instanceof Error ? e.message : String(e)}`);
        runningRef.current = false;
        break;
      }
      if (!runningRef.current) break;
      draw(res.quad, vw, vh, false);
      if (!res.fp || !res.quad) {
        misses++;
        if (misses >= 3) {
          waitClearRef.current = false;
          if (looksRef.current.length) resetCard();
        }
        setLive(waitClearRef.current ? "Take the card away, then show the next one" : res.quad ? "Hold the card a little closer" : "Looking for a card…");
        continue;
      }
      if (waitClearRef.current) {
        misses = 0;
        setLive("Take the card away, then show the next one");
        continue;
      }
      misses = 0;
      const cx = res.quad.reduce((s, p) => s + p[0], 0) / 4 / vw;
      const cy = res.quad.reduce((s, p) => s + p[1], 0) / 4 / vh;
      if (lastCenter && Math.hypot(cx - lastCenter[0], cy - lastCenter[1]) > 0.25) resetCard();
      lastCenter = [cx, cy];
      if (!startRef.current) startRef.current = performance.now();
      runMsRef.current = [...runMsRef.current.slice(-30), res.ms.corners + res.ms.recognize];

      // keep the frame for a test capture
      try {
        const bitmap = await createImageBitmap(video);
        shotsRef.current.push({ bitmap, w: vw, h: vh, corners: res.quad.map(([x, y]) => [x / vw, y / vh]), present: res.present });
        while (shotsRef.current.length > KEEP_SHOTS) shotsRef.current.shift()?.bitmap.close();
      } catch {
        // no capture for this frame
      }

      const single = judge(scanner.catalog, [{ fp: res.fp, art: -1, at: 0 }]);
      looksRef.current.push({ fp: res.fp, art: single?.hits[0]?.art ?? -1, at: performance.now() });
      const v = judge(scanner.catalog, looksRef.current);
      if (v) warmPrinting(printingCandidates(printingsOfArt(scanner.catalog, v.hits[0].art, v.sims).map((r) => printingAt(scanner.catalog, r))));
      if (!v) continue;
      const best = printingAt(scanner.catalog, v.hits[0].rows[0]);
      setLive(`${v.frames} frames · ${best.name} · ahead by ${v.gap.toFixed(3)} · ${Math.round(res.ms.corners)} + ${Math.round(res.ms.recognize)} ms`);
      const waited = performance.now() - startRef.current;
      if (v.sure || waited > DECIDE.giveUpMs) {
        draw(res.quad, vw, vh, v.sure);
        runningRef.current = false;
        beep(v.sure);
        setVerdict(v);
        setChosen(v.sure ? fromCatalog(best) : null);
        checkPrinting(scanner, v);
        setFound(null);
        setQuery("");
        setPhase("result");
        break;
      }
    }
  }, [resetCard, checkPrinting]);

  const startScanning = useCallback((waitClear = false) => {
    waitClearRef.current = waitClear;
    resetCard();
    setVerdict(null);
    setChosen(null);
    setNote("");
    printJobRef.current++;
    setPrintStep(null);
    setPhase("scanning");
    runningRef.current = true;
    void loop();
  }, [loop, resetCard]);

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
        scannerRef.current = await loadScanner((label, done, total) => setLoading((l) => ({ ...l, [label]: [done, total] })));
      }
      if (!streamRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: CAMERA, audio: false });
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        setTorch(false);
      }
      startScanning();
    } catch (e) {
      setPhase("idle");
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const stop = () => {
    stopCamera();
    resetCard();
    setPhase("idle");
    draw(null, 1, 1, false);
  };

  const pictureGuess = verdict && scannerRef.current ? printingAt(scannerRef.current.catalog, verdict.hits[0].rows[0]) : null;
  const guess = printStep?.state === "done" ? printStep.pick : pictureGuess;

  const record = async () => {
    const scanner = scannerRef.current;
    if (!scanner || !verdict || !guess || !chosen) return;
    const rightCard = guess.oracleId === chosen.oracleId;
    const step = printStep?.state === "done" ? printStep : null;
    const rightPrinting = guess.id === chosen.id && guess.face === chosen.face;
    let saved = false;
    if (save && shotsRef.current.length) {
      setSaving("Saving the frames…");
      try {
        saved = await uploadCapture(shotsRef.current, {
          format: "dg-scan-capture/1",
          scanner: SCANNER_VERSION,
          captured_at: new Date().toISOString(),
          device: navigator.userAgent,
          frames: [],
          printing: { id: chosen.id, face: chosen.face, oracle_id: chosen.oracleId, name: chosen.name, set: chosen.set, collector_number: chosen.number },
          guess: { id: guess.id, sure: verdict.sure, gap: verdict.gap, right_card: rightCard, right_printing: rightPrinting },
          foil,
          sleeved,
          note: note.trim(),
        });
        setSaving(null);
      } catch (e) {
        setSaving(`Not saved: ${e instanceof Error ? e.message : String(e)}`);
        return;
      }
    }
    const runs = [...runMsRef.current].sort((a, b) => a - b);
    const row: ModelResult = {
      at: new Date().toISOString(),
      guess: guess.id,
      truth: chosen.id,
      rightCard,
      rightPrinting,
      sure: verdict.sure,
      gap: verdict.gap,
      frames: verdict.frames,
      ms: looksRef.current.length ? looksRef.current[looksRef.current.length - 1].at - startRef.current : 0,
      runMs: runs[Math.floor(runs.length / 2)] ?? 0,
      backend: scanner.backend,
      saved,
      pictureGuess: pictureGuess?.id,
      printingMs: step ? Math.round(step.ms) : undefined,
    };
    const next = [...results, row];
    setResults(next);
    localStorage.setItem(MODEL_RESULTS_KEY, JSON.stringify(next));
    startScanning(true);
  };

  const s = summarizeModel(results);
  const pct = (n: number) => (s.scans ? `${Math.round((n / s.scans) * 100)}%` : "-");
  const cat = scannerRef.current?.catalog;

  return (
    <section className="panel mt-6 p-4">
      <h2 className="display text-xl">Scanner v0.1 (trained model)</h2>
      <p className="mt-1 text-sm opacity-75">
        Hold one card in view. The gold outline follows it; when it&apos;s sure it beeps and shows the card. Then tap the printing
        you really scanned. The first start downloads about 47 MB once (the phone keeps it).
      </p>

      <div className="relative mt-3 overflow-hidden rounded-lg bg-black" style={{ display: phase === "idle" || phase === "loading" ? "none" : "block" }}>
        <video ref={videoRef} playsInline muted className="block h-auto max-h-[60vh] w-full object-contain" />
        <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" />
      </div>

      {phase === "idle" && (
        <button className="btn btn-gold mt-3 min-h-12 w-full text-base" onClick={start}>
          Start scanner
        </button>
      )}
      {phase === "loading" && (
        <div className="mt-3 space-y-1 text-sm">
          <p>Loading the scanner…</p>
          {Object.entries(loading).map(([label, [done, total]]) => (
            <p key={label} className="opacity-75">
              {label}: {(done / 2 ** 20).toFixed(1)} of {(total / 2 ** 20).toFixed(1)} MB
            </p>
          ))}
        </div>
      )}
      {phase === "scanning" && (
        <div className="mt-2 flex items-center justify-between gap-3 text-sm">
          <span className="opacity-80">{live || "Starting…"}</span>
          {torch !== null && (
            <button className="btn min-h-11 shrink-0" onClick={toggleTorch}>
              Light {torch ? "off" : "on"}
            </button>
          )}
          <button className="btn min-h-11 shrink-0" onClick={stop}>
            Stop
          </button>
        </div>
      )}
      {lightNote && torch !== null && (
        <p className="mt-1 text-sm opacity-80" role="status">
          {lightNote}
        </p>
      )}
      {error && <p className="mt-2 text-sm text-red-400">{error}</p>}

      {phase === "result" && verdict && guess && cat && (
        <div className="mt-3">
          <p className={`text-sm font-semibold ${verdict.sure ? "text-green-400" : "text-amber-300"}`}>
            {verdict.sure ? "Sure" : "Not sure"}: {guess.name} ({guess.set.toUpperCase()} {guess.number}) · ahead by {verdict.gap.toFixed(3)} · {verdict.frames} frames
          </p>
          {printStep && (
            <p className="mt-1 text-sm opacity-80" role="status">
              {printStep.state === "running" && `Checking which of ${printStep.count} printings of this art it is…`}
              {printStep.state === "done" &&
                `Printing check: ${printStep.pick.set.toUpperCase()} ${printStep.pick.number} of ${printStep.count} printings (ahead by ${printStep.margin.toFixed(3)}, ${(printStep.ms / 1000).toFixed(1)} s)${
                  pictureGuess && printStep.pick.row !== pictureGuess.row ? `; the picture alone said ${pictureGuess.set.toUpperCase()} ${pictureGuess.number}` : ""
                }`}
              {printStep.state === "failed" && `Printing check failed: ${printStep.message}`}
            </p>
          )}
          <p className="mt-1 text-sm opacity-75">Tap the printing you scanned{chosen ? `: ${chosen.name} (${chosen.set.toUpperCase()} ${chosen.number})` : ""}.</p>

          <h3 className="eyebrow mt-3">Best guess and its other printings</h3>
          <Tiles rows={printingsOfArt(cat, verdict.hits[0].art, verdict.sims).slice(0, 12).map((r) => printingAt(cat, r))} chosen={chosen} onPick={(p) => setChosen(fromCatalog(p))} />
          <h3 className="eyebrow mt-3">Other cards it considered</h3>
          <Tiles rows={verdict.hits.slice(1, 6).map((h) => printingAt(cat, h.rows[0], h.score))} chosen={chosen} onPick={(p) => setChosen(fromCatalog(p))} />

          <form
            className="mt-3 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setFound(await searchCards(query).catch(() => []));
            }}
          >
            <input className="min-h-11 flex-1 rounded-md border border-white/20 bg-transparent px-3" placeholder="Not here? Type the name" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button className="btn min-h-11">Find</button>
          </form>
          {found && (
            <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {found.length === 0 && <p className="col-span-3 text-sm opacity-75">Nothing found.</p>}
              {found.map((p) => (
                <button key={p.id} className={`rounded-md p-1 text-left text-xs ${chosen?.id === p.id ? "ring-2 ring-[var(--color-gold,#d4a64a)]" : ""}`} onClick={() => setChosen(fromSearch(p))}>
                  <img src={p.image} alt={p.name} className="w-full rounded" />
                  {p.set.toUpperCase()} {p.number}
                </button>
              ))}
            </div>
          )}
          {found && found.length > 0 && <p className="mt-1 text-xs opacity-60">Search shows one printing per card; pick it, then fix the printing on the laptop if needed.</p>}

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={save}
                onChange={(e) => {
                  setSave(e.target.checked);
                  localStorage.setItem("scan-lab:model-save", e.target.checked ? "1" : "0");
                }}
              />
              Save as test capture
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} /> Foil
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={sleeved} onChange={(e) => setSleeved(e.target.checked)} /> Sleeved
            </label>
          </div>
          <input className="mt-1 min-h-11 w-full rounded-md border border-white/20 bg-transparent px-3 text-sm" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          {saving && <p className="mt-2 text-sm opacity-80">{saving}</p>}
          <div className="mt-3 flex gap-2">
            <button className="btn btn-gold min-h-12 flex-1 text-base" disabled={!chosen} onClick={record}>
              {save ? "Save and scan next" : "Score and scan next"}
            </button>
            {torch !== null && (
              <button className="btn min-h-12" onClick={toggleTorch}>
                Light {torch ? "off" : "on"}
              </button>
            )}
            <button className="btn min-h-12" onClick={() => startScanning(true)}>
              Skip
            </button>
          </div>
        </div>
      )}

      <div className="mt-4 text-sm">
        <h3 className="eyebrow">This phone&apos;s results</h3>
        <p className="mt-1">
          {s.scans} scans · right card {pct(s.rightCard)} · right printing {pct(s.rightPrinting)} · sure on its own {pct(s.sure)}, of those wrong {s.sureWrong} · {s.saved} saved
          {s.scans ? ` · ${s.medianRunMs} ms a frame on ${results[results.length - 1].backend === "webgpu" ? "WebGPU" : "WebAssembly"}` : ""}
        </p>
        <div className="mt-2 flex gap-2">
          <button
            className="btn min-h-11"
            disabled={!results.length}
            onClick={async () => {
              await navigator.clipboard.writeText(modelResultsText(results)).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "Copied" : "Copy results"}
          </button>
          <button
            className="btn min-h-11"
            disabled={!results.length}
            onClick={() => {
              if (!confirm("Clear this phone's scanner v0.1 results? Saved test captures stay saved.")) return;
              setResults([]);
              localStorage.removeItem(MODEL_RESULTS_KEY);
            }}
          >
            Clear
          </button>
        </div>
        <p className="mt-3 text-xs opacity-60">
          Card recognition built on DINOv2 by Meta AI, <a className="underline" href={`${scannerBase()}LICENSE-DINOv2.txt`} target="_blank" rel="noreferrer">Apache License 2.0</a>. Card pictures from Scryfall.
        </p>
      </div>
    </section>
  );
}

function Tiles({ rows, chosen, onPick }: { rows: CatalogPrinting[]; chosen: Truth | null; onPick: (p: CatalogPrinting) => void }) {
  return (
    <div className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-6">
      {rows.map((p) => (
        <button
          key={`${p.id}-${p.face}`}
          className={`rounded-md p-1 text-left text-xs ${chosen?.id === p.id && chosen.face === p.face ? "ring-2 ring-[#d4a64a]" : ""}`}
          onClick={() => onPick(p)}
        >
          <img src={printingImage(p.id, p.face, "small")} alt={p.name} className="w-full rounded" loading="lazy" />
          <span className="block truncate">{p.name}</span>
          <span className="opacity-70">
            {p.set.toUpperCase()} {p.number}
            {p.lang !== "en" ? ` · ${p.lang}` : ""}
          </span>
        </button>
      ))}
    </div>
  );
}

// Frames as JPEG plus meta.json, straight to the private bucket through upload links from /api/scan-captures.
async function uploadCapture(shots: Shot[], meta: CaptureMeta): Promise<boolean> {
  const res = await fetch("/api/scan-captures", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ frames: shots.length }) });
  const body = (await res.json().catch(() => ({}))) as { uploads?: { name: string; path: string; token: string }[]; error?: string };
  if (!res.ok || !body.uploads) throw new Error(body.error ?? `HTTP ${res.status}`);
  const storage = createClient().storage.from("scan-captures");
  const c = document.createElement("canvas");
  const frames: CaptureMeta["frames"] = [];
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    c.width = s.w;
    c.height = s.h;
    c.getContext("2d")!.drawImage(s.bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.92));
    if (!blob) throw new Error("Couldn't make a JPEG of a frame.");
    const up = body.uploads.find((u) => u.name === `frame-${i}.jpg`)!;
    const { error } = await storage.uploadToSignedUrl(up.path, up.token, blob, { contentType: "image/jpeg" });
    if (error) throw new Error(error.message);
    frames.push({ file: up.name, width: s.w, height: s.h, corners: s.corners, present: s.present });
  }
  const m = body.uploads.find((u) => u.name === "meta.json")!;
  const { error } = await storage.uploadToSignedUrl(m.path, m.token, new Blob([JSON.stringify({ ...meta, frames }, null, 1)], { type: "application/json" }), {
    contentType: "application/json",
  });
  if (error) throw new Error(error.message);
  return true;
}
