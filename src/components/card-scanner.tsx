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

import { useEffect, useState, type ReactNode } from "react";
import { printingAt, printingImage, printingsOfArt } from "@/core/scan/model/catalog";
import { scannerBase } from "@/lib/scan/model/runtime";
import { searchCards } from "@/lib/scan/pipeline";
import { gpuTipFor, isDesktop } from "@/lib/scan/gpu-tip";
import { useCardScanner, type ScannedPrinting, type ScanOutcome, type Added, FOIL_KEY, toScanned } from "@/lib/scan/use-card-scanner";
import { Camera } from "@/components/icons/camera";
import { Play } from "@/components/icons/play";
import { Pause } from "@/components/icons/pause";
import { ChevronDown } from "@/components/icons/chevron-down";
import { ChevronUp } from "@/components/icons/chevron-up";
import { X } from "@/components/icons/x";
export type { ScannedPrinting, ScanOutcome, Added } from "@/lib/scan/use-card-scanner";

const money = (n: number) => `$${n.toFixed(2)}`;

export function CardScanner(props: {
  /** Where the cards go, e.g. "Scanning into Trade binder". */
  title: string;
  /** Extra choices under the title (the deck's board picker). */
  controls?: ReactNode;
  onAdd: (p: ScannedPrinting, foil: boolean) => Promise<ScanOutcome>;
  onClose: () => void;
}) {
  const { title, closing, close, pending, count, controls, camera, videoRef, overlayRef, phase, start, loadStage, Object, loading, paused, live, scannerRef, resume, pause, foil, setFoil, torch, toggleTorch, lightNote, note, error, verdict, cat, choose, query, setFound, setQuery, found, pausedRef, setPhase, startScanning, latest, trayOpen, added, addOne, minusOne, fixing, setFixing, fixPrinting, setTrayOpen, unsureCount, total } = useCardScanner(props);

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-white/10 bg-background/95 px-4 py-3">
        <div className="min-w-0">
          <p className="eyebrow">Card scanner · beta</p>
          <h2 className="display truncate text-lg">{title}</h2>
        </div>
        <button type="button" className="btn btn-accent min-h-11 shrink-0 px-4" disabled={closing} onClick={() => void close()}>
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
            <button type="button" className="btn btn-accent mt-3 min-h-12 w-full text-base" onClick={start}>
              <Camera size={18} aria-hidden />
              Start scanning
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
              <button type="button" className={`btn min-h-11 ${paused ? "btn-accent" : ""}`} onClick={paused ? resume : pause}>
                {paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}
                {paused ? "Resume" : "Pause"}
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
              <input className="min-h-11 flex-1 rounded-md border border-white/20 bg-transparent px-3" placeholder="Not here? Type the name"
                aria-label="Card name" value={query} onChange={(e) => setQuery(e.target.value)} />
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
              <span className="eyebrow inline-flex items-center gap-1">{trayOpen ? <ChevronDown size={16} aria-hidden /> : <ChevronUp size={16} aria-hidden />}{trayOpen ? "Hide scanned cards" : "Scanned cards"}</span>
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
        <X size={16} />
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
          className={`rounded-md p-1 text-left text-xs hover:bg-white/5 ${current && current.id === p.id && current.face === p.face ? "ring-2 ring-accent" : ""}`}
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
